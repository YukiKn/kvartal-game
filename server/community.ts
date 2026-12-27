import express, { type Request } from 'express'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { avatars, tones, stickerIds, stickerCaption } from '../shared/community.ts'
import type { AuthDatabase, AuthUser } from './auth.ts'
import { listUserAchievements } from './achievements.ts'

export const communitySchema = `
  ALTER TABLE kvartal_auth_users
    ADD COLUMN IF NOT EXISTS delegated BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS photo TEXT,
    ADD COLUMN IF NOT EXISTS photo_bytes BYTEA,
    ADD COLUMN IF NOT EXISTS last_direct TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT 'tram',
    ADD COLUMN IF NOT EXISTS tone TEXT NOT NULL DEFAULT 'pine',
    ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS muted_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_post TIMESTAMPTZ;
  CREATE UNIQUE INDEX IF NOT EXISTS kvartal_photo ON kvartal_auth_users(photo) WHERE photo IS NOT NULL;
  CREATE TABLE IF NOT EXISTS kvartal_direct (
    id BIGSERIAL PRIMARY KEY,
    sender TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    recipient TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
    created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    seen BOOLEAN NOT NULL DEFAULT FALSE,
    CHECK (sender<>recipient)
  );
  ALTER TABLE kvartal_direct ADD COLUMN IF NOT EXISTS sticker TEXT;
  CREATE INDEX IF NOT EXISTS kvartal_direct_from ON kvartal_direct(sender,recipient,id DESC);
  CREATE INDEX IF NOT EXISTS kvartal_direct_to ON kvartal_direct(recipient,sender,id DESC);
  CREATE INDEX IF NOT EXISTS kvartal_direct_new ON kvartal_direct(recipient) WHERE NOT seen;
  CREATE TABLE IF NOT EXISTS kvartal_global_chat (
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
    created TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE kvartal_global_chat ADD COLUMN IF NOT EXISTS sticker TEXT;
  CREATE TABLE IF NOT EXISTS kvartal_user_achievements (
    user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL,
    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, achievement_id)
  );
  CREATE TABLE IF NOT EXISTS kvartal_user_blocks (
    blocker_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
  );
  CREATE INDEX IF NOT EXISTS kvartal_user_blocks_blocked ON kvartal_user_blocks(blocked_id);
  CREATE TABLE IF NOT EXISTS kvartal_user_mutes (
    user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, target_id),
    CHECK (user_id <> target_id)
  );
  CREATE TABLE IF NOT EXISTS kvartal_match_history (
    id BIGSERIAL PRIMARY KEY,
    event_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    game TEXT NOT NULL,
    won BOOLEAN NOT NULL,
    opponents INTEGER NOT NULL DEFAULT 0,
    played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (event_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS kvartal_match_history_user ON kvartal_match_history(user_id, played_at DESC);
`

const plain = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]*$/u)
const chatContent = (max:number) => z.union([
  z.object({body:plain(max).min(1)}).strict(),
  z.object({sticker:z.enum(stickerIds)}).strict()
]).transform(value=>'sticker' in value
  ? {sticker:value.sticker,body:stickerCaption(value.sticker)}
  : {sticker:null,body:value.body})
const directContent = chatContent(1000)
const globalContent = chatContent(500)
const appearance = z.object({ removePhoto:z.boolean().optional(), bio: plain(160), avatar: z.enum(avatars), tone: z.enum(tones) }).strict()
const tag = z.object({ name: plain(22).min(1), tone: z.enum(tones) }).strict()
const moderation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('tags'), tags: z.array(tag).max(3) }).strict(),
  z.object({ action: z.literal('admin'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('mute'), enabled: z.boolean() }).strict(),
])
const member = `u.id,u.username,u.avatar,u.tone,u.photo,u.bio,u.tags,(u.role='admin' OR u.delegated) AS admin,u.role='admin' AS owner`
const visible = 'u.email_verified_at IS NOT NULL AND u.username IS NOT NULL'
const authorized = `EXISTS (SELECT 1 FROM kvartal_auth_users a WHERE a.id=$1 AND (a.role='admin' OR a.delegated))`
const validGames = ['board', 'durak', 'poker', 'blackjack', 'miner', 'roulette', 'cups'] as const

function computeStreaks(rows: readonly { won: boolean }[]) {
  let current = 0
  let best = 0
  let running = 0
  for (const row of rows) {
    if (row.won) {
      running++
      if (running > best) best = running
    } else running = 0
  }
  for (const row of rows) {
    if (row.won) current++
    else break
  }
  return { current, best }
}

export function communityRouter(db: AuthDatabase, signedIn: (request: Request) => Promise<AuthUser | null>,
  notify?: (kind: 'chat'|'profiles',id?:string) => void, onlineIds:()=>string[]=()=>[],
  direct?:(id:string,kind?:'direct'|'direct-new'|'direct-read')=>void, canInviteToRoom?:(userId:string,code:string)=>boolean | Promise<boolean>,
  onlineActivity?:()=>Map<string,{game?:string}>) {
  const presenceFor = (id: string, onlineSet?: Set<string>, activityMap?: Map<string, { game?: string }>) => {
    const act = (activityMap ?? onlineActivity?.())?.get(id)
    if (act) return { state: 'in-game' as const, game: act.game }
    const isOnline = onlineSet ? onlineSet.has(id) : onlineIds().includes(id)
    return { state: isOnline ? 'online' as const : 'offline' as const }
  }
  const withActivity = <T extends { id: string; online?: boolean }>(rows: T[]) => {
    const onlineSet = new Set(onlineIds())
    const activityMap = onlineActivity?.() ?? new Map<string, { game?: string }>()
    return rows.map(row => {
      const activity = presenceFor(row.id, onlineSet, activityMap)
      return { ...row, online: activity.state !== 'offline', activity }
    })
  }
  const isBlockedBetween = async (a: string, b: string) => {
    const check = await db.query(
      'SELECT 1 FROM kvartal_user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1) LIMIT 1',
      [a, b],
    )
    return check.rows.length > 0
  }
  const router = express.Router()
  router.use(async (req, res, next) => {
    res.set('Cache-Control','no-store')
    const user = await signedIn(req)
    if (!user) { res.status(401).json({error:'Увійдіть у профіль.'}); return }
    if (!user.username) { res.status(403).json({error:'Спершу збережіть нікнейм у профілі.'}); return }
    res.locals.user = user
    next()
  })

  router.get('/players', async (req,res) => {
    const query = plain(20).safeParse(req.query.q ?? '')
    if (!query.success) { res.status(400).json({error:'Перевірте нікнейм.'}); return }
    const online=onlineIds()
    const result = await db.query(`SELECT ${member},u.id=ANY($4::text[]) AS online FROM kvartal_auth_users u
      WHERE ${visible} AND u.role='user' AND u.id<>$1 AND strpos(lower(u.username),lower($2))>0
        AND (NOT $3::boolean OR u.delegated) AND (NOT $5::boolean OR u.id=ANY($4::text[]))
      ORDER BY lower(u.username)=lower($2) DESC, strpos(lower(u.username),lower($2)),lower(u.username) LIMIT 30`,
      [res.locals.user.id,query.data,req.query.admins==='1',online,req.query.online==='1'])
    res.json({players:withActivity(result.rows)})
  })

  router.get('/leaderboard', async (req, res) => {
    const gameParam = String(req.query.game ?? 'all')
    const gameFilter = gameParam === 'all' ? null : (validGames as readonly string[]).includes(gameParam) ? gameParam : undefined
    if (gameFilter === undefined) { res.status(400).json({ error: 'Невідомий режим гри.' }); return }
    const friendsOnly = req.query.scope === 'friends'
    const me = res.locals.user.id
    const scopeClause = friendsOnly
      ? `AND (u.id=$1 OR EXISTS (SELECT 1 FROM kvartal_auth_friendships f WHERE f.user_id=$1 AND f.friend_id=u.id AND f.status='accepted'))`
      : ''
    const gameClause = gameFilter ? 'AND s.game=$2' : ''
    const params = gameFilter ? [me, gameFilter] : [me]
    const result = await db.query(`
      WITH agg AS (
        SELECT s.user_id, SUM(s.played)::int AS played, SUM(s.wins)::int AS wins
        FROM kvartal_auth_game_stats s
        WHERE 1=1 ${gameClause}
        GROUP BY s.user_id
        HAVING SUM(s.played) > 0
      ), ranked AS (
        SELECT ${member}, a.played, a.wins,
          ROUND((a.wins::numeric / GREATEST(a.played, 1)) * 100)::int AS "winRate",
          ROW_NUMBER() OVER (ORDER BY a.wins DESC, (a.wins::numeric / GREATEST(a.played, 1)) DESC, a.played DESC, lower(u.username))::int AS rank
        FROM agg a
        JOIN kvartal_auth_users u ON u.id=a.user_id
        WHERE ${visible} AND u.role='user' ${scopeClause}
      )
      SELECT * FROM ranked WHERE rank <= 25 OR id=$1 ORDER BY rank
    `, params)
    const enriched = withActivity(result.rows)
    res.json({
      game: gameFilter ?? 'all',
      scope: friendsOnly ? 'friends' : 'all',
      leaders: enriched.filter(row => row.rank <= 25),
      me: enriched.find(row => row.id === me) ?? null,
    })
  })

  router.get('/blocks', async (_req, res) => {
    const result = await db.query(`SELECT ${member} FROM kvartal_user_blocks b
      JOIN kvartal_auth_users u ON u.id=b.blocked_id
      WHERE b.blocker_id=$1 AND ${visible} ORDER BY b.created_at DESC`, [res.locals.user.id])
    res.json({ players: result.rows })
  })

  router.post('/blocks/:id', async (req, res) => {
    const me = res.locals.user.id
    const target = req.params.id
    if (me === target) { res.status(400).json({ error: 'Не можна заблокувати себе.' }); return }
    const user = await db.query(`SELECT id,role FROM kvartal_auth_users u WHERE u.id=$1 AND ${visible}`, [target])
    if (!user.rows.length) { res.status(404).json({ error: 'Користувача не знайдено.' }); return }
    if (user.rows[0].role === 'admin') { res.status(403).json({ error: 'Не можна заблокувати власника платформи.' }); return }
    await db.query('INSERT INTO kvartal_user_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [me, target])
    await db.query('DELETE FROM kvartal_auth_friendships WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)', [me, target])
    await db.query('DELETE FROM kvartal_auth_invites WHERE (inviter_id=$1 AND invitee_id=$2) OR (inviter_id=$2 AND invitee_id=$1)', [me, target])
    notify?.('profiles', me)
    res.json({ blocked: true })
  })

  router.delete('/blocks/:id', async (req, res) => {
    await db.query('DELETE FROM kvartal_user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [res.locals.user.id, req.params.id])
    notify?.('profiles', res.locals.user.id)
    res.json({ blocked: false })
  })

  router.get('/mutes', async (_req, res) => {
    const result = await db.query(`SELECT ${member} FROM kvartal_user_mutes m
      JOIN kvartal_auth_users u ON u.id=m.target_id
      WHERE m.user_id=$1 AND ${visible} ORDER BY m.created_at DESC`, [res.locals.user.id])
    res.json({ players: result.rows })
  })

  router.post('/mutes/:id', async (req, res) => {
    const me = res.locals.user.id
    const target = req.params.id
    if (me === target) { res.status(400).json({ error: 'Не можна вимкнути повідомлення від себе.' }); return }
    const user = await db.query(`SELECT id FROM kvartal_auth_users u WHERE u.id=$1 AND ${visible}`, [target])
    if (!user.rows.length) { res.status(404).json({ error: 'Користувача не знайдено.' }); return }
    await db.query('INSERT INTO kvartal_user_mutes(user_id,target_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [me, target])
    notify?.('profiles', me)
    direct?.(me, 'direct')
    res.json({ muted: true })
  })

  router.delete('/mutes/:id', async (req, res) => {
    await db.query('DELETE FROM kvartal_user_mutes WHERE user_id=$1 AND target_id=$2', [res.locals.user.id, req.params.id])
    notify?.('profiles', res.locals.user.id)
    direct?.(res.locals.user.id, 'direct')
    res.json({ muted: false })
  })

  router.get('/players/:id', async (req,res) => {
    const viewer: AuthUser = res.locals.user
    const result = await db.query(`SELECT ${member},
      CASE WHEN (u.id=$1 OR ${authorized}) AND u.muted_until>NOW() THEN u.muted_until END AS "mutedUntil",
      (SELECT CASE WHEN f.status='accepted' THEN 'accepted' WHEN f.friend_id=$1 THEN 'incoming' ELSE 'pending' END
        FROM kvartal_auth_friendships f WHERE (f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id)
        ORDER BY f.status LIMIT 1) AS relationship,
      EXISTS (SELECT 1 FROM kvartal_user_blocks b WHERE b.blocker_id=$1 AND b.blocked_id=u.id) AS blocked,
      EXISTS (SELECT 1 FROM kvartal_user_blocks b WHERE b.blocker_id=u.id AND b.blocked_id=$1) AS "blockedByPeer",
      EXISTS (SELECT 1 FROM kvartal_user_mutes m WHERE m.user_id=$1 AND m.target_id=u.id) AS muted,
      COALESCE((SELECT json_agg(json_build_object('game',game,'played',played,'wins',wins) ORDER BY game)
        FROM kvartal_auth_game_stats WHERE user_id=u.id),'[]') AS stats,
      ${authorized} AS "canModerate"
      FROM kvartal_auth_users u WHERE u.id=$2 AND ${visible}`,[viewer.id,req.params.id])
    if (!result.rows.length) { res.status(404).json({error:'Профіль не знайдено.'}); return }
    const [achievements, historyRows] = await Promise.all([
      listUserAchievements(db, req.params.id),
      db.query(`SELECT id::text, game, won, opponents, played_at AS "playedAt"
        FROM kvartal_match_history WHERE user_id=$1 ORDER BY played_at DESC, id DESC LIMIT 15`, [req.params.id]),
    ])
    const activity = presenceFor(req.params.id)
    res.json({
      ...result.rows[0],
      online: activity.state !== 'offline',
      activity,
      achievements,
      recentMatches: historyRows.rows,
      winStreak: computeStreaks(historyRows.rows),
    })
  })

  router.post('/players/:id/invite',async (req,res)=>{
    const viewer:AuthUser=res.locals.user
    const parsed=z.object({code:z.string().regex(/^[A-Z0-9]{5}$/),game:z.enum(validGames)}).strict().safeParse(req.body)
    if(!parsed.success||viewer.role!=='user'||req.params.id===viewer.id||!await canInviteToRoom?.(viewer.id,parsed.success?parsed.data.code:'')){
      res.status(403).json({error:'Запрошувати можна лише з власної активної кімнати.'});return
    }
    try {
      if (await isBlockedBetween(viewer.id, req.params.id)) {
        res.status(403).json({ error: 'Неможливо запросити цього користувача.' }); return
      }
      const target=await db.query(`SELECT id FROM kvartal_auth_users u WHERE u.id=$1 AND u.role='user' AND ${visible}`,[req.params.id])
      if(!target.rows.length){res.status(404).json({error:'Гравця не знайдено.'});return}
      await db.query(`INSERT INTO kvartal_auth_invites (id,inviter_id,invitee_id,room_code,game,expires_at)
        VALUES ($1,$2,$3,$4,$5,NOW()+INTERVAL '7 days') ON CONFLICT (inviter_id,invitee_id,room_code)
        DO UPDATE SET game=EXCLUDED.game,expires_at=EXCLUDED.expires_at,accepted_at=NULL,joined_at=NULL`,
        [randomUUID(),viewer.id,req.params.id,parsed.data.code,parsed.data.game])
      res.status(201).json({sent:true})
    } catch {res.status(503).json({error:'Не вдалося надіслати запрошення.'})}
  })

  router.put('/appearance',express.raw({type:'multipart/form-data',limit:'6mb'}),async (req,res) => {
    let fields=req.body
    let photo:Buffer|undefined
    if (Buffer.isBuffer(fields)) {
      try {
        const form=await new Response(new Uint8Array(fields),{headers:{'Content-Type':req.get('content-type')!}}).formData()
        fields=JSON.parse(String(form.get('style')))
        const file=form.get('image')
        if (!(file instanceof File) || file.size>5*1024*1024) throw new Error()
        const bytes=Buffer.from(await file.arrayBuffer())
        if (!['ffd8ff','89504e470d0a1a0a','52494646'].some(prefix=>bytes.subarray(0,8).toString('hex').startsWith(prefix))) throw new Error()
        const image=sharp(bytes,{limitInputPixels:25_000_000,failOn:'warning'})
        const info=await image.metadata()
        if(!['jpeg','webp','png'].includes(info.format))throw new Error()
        photo=await image.rotate().resize(256,256,{fit:'cover'}).webp({quality:84}).toBuffer()
      } catch {
        res.status(400).json({error:'Виберіть справне фото JPG, PNG або WebP до 5 МБ і 25 Мп.'});return
      }
    }
    const parsed = appearance.safeParse(fields)
    if (!parsed.success) { res.status(400).json({error:'Перевірте оформлення та опис профілю.'}); return }
    const {avatar,tone,bio} = parsed.data
    await db.query(`UPDATE kvartal_auth_users SET avatar=$2,tone=$3,bio=$4,updated_at=NOW(),
      photo=CASE WHEN $5 THEN $6 ELSE photo END,photo_bytes=CASE WHEN $5 THEN $7 ELSE photo_bytes END WHERE id=$1`,
      [res.locals.user.id,avatar,tone,bio,Boolean(photo||parsed.data.removePhoto),photo?randomUUID():null,photo??null])
    notify?.('profiles',res.locals.user.id)
    res.json({ok:true})
  })

  router.put('/players/:id',async (req,res) => {
    const viewer: AuthUser = res.locals.user
    const parsed = moderation.safeParse(req.body)
    if (!parsed.success) { res.status(400).json({error:'Перевірте налаштування гравця.'}); return }
    const edit = parsed.data
    if (edit.action==='admin' && !edit.enabled && viewer.role!=='admin') {
      res.status(403).json({error:'Лише власник може відкликати права.'}); return
    }
    if (edit.action==='tags' && new Set(edit.tags.map(t=>t.name.toLowerCase())).size!==edit.tags.length) {
      res.status(400).json({error:'Теги не мають повторюватися.'}); return
    }
    if (edit.action==='tags' && edit.tags.some(t=>/^(адмін|адміністратор|власник|admin|owner)$/iu.test(t.name))) {
      res.status(400).json({error:'Ця назва зарезервована для ролі. Виберіть іншу.'}); return
    }
    const change = edit.action==='tags' ? 'tags=$3::jsonb' : edit.action==='admin'
      ? 'delegated=$3, muted_until=CASE WHEN $3 THEN NULL ELSE muted_until END'
      : "muted_until=CASE WHEN $3 THEN NOW()+INTERVAL '1 hour' ELSE NULL END"
    const result = await db.query(`UPDATE kvartal_auth_users u SET ${change}, updated_at=NOW()
      WHERE ${authorized} AND u.id=$2 AND u.id<>$1 AND u.role='user' AND ${visible}
      AND (NOT u.delegated OR $4::boolean) RETURNING u.id`,
      [viewer.id,req.params.id,edit.action==='tags'?JSON.stringify(edit.tags):edit.enabled,viewer.role==='admin'])
    if (!result.rows.length) { res.status(403).json({error:'Ви не можете змінити цей профіль.'}); return }
    notify?.('profiles',req.params.id)
    res.json({ok:true})
  })

  router.get('/direct/unread',async (_req,res)=>{
    const result=await db.query(`SELECT COUNT(*)::int AS unread FROM kvartal_direct d
      WHERE d.recipient=$1 AND NOT d.seen
        AND NOT EXISTS (SELECT 1 FROM kvartal_user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=d.sender) OR (b.blocker_id=d.sender AND b.blocked_id=$1))
        AND NOT EXISTS (SELECT 1 FROM kvartal_user_mutes m WHERE m.user_id=$1 AND m.target_id=d.sender)`,[res.locals.user.id])
    res.json(result.rows[0])
  })

  router.get('/direct',async (_req,res)=>{
    const result=await db.query(`WITH history AS (
      SELECT id,body,sticker,created,sender=$1 AS mine,CASE WHEN sender=$1 THEN recipient ELSE sender END AS peer,
        recipient=$1 AND NOT seen AS unread FROM kvartal_direct WHERE sender=$1 OR recipient=$1
    ), recent AS (
      SELECT DISTINCT ON(peer) *, (COUNT(*) FILTER(WHERE unread) OVER(PARTITION BY peer))::int AS pending
      FROM history ORDER BY peer,id DESC
    ) SELECT row_to_json(p) AS peer,r.pending AS unread,
      json_build_object('id',r.id::text,'body',r.body,'sticker',r.sticker,'created',r.created,'mine',r.mine) AS latest
      FROM recent r JOIN LATERAL (SELECT ${member},u.id=ANY($2::text[]) AS online
        FROM kvartal_auth_users u WHERE u.id=r.peer) p ON TRUE ORDER BY r.id DESC`,[res.locals.user.id,onlineIds()])
    res.json({conversations:result.rows})
  })

  router.get('/direct/:peer',async (req,res)=>{
    const me=res.locals.user.id
    const peer=req.params.peer
    const user=await db.query(`SELECT ${member} FROM kvartal_auth_users u WHERE u.id=$1 AND ${visible}`,[peer])
    if(me===peer||!user.rows.length){res.status(404).json({error:'Співрозмовника не знайдено.'});return}
    const before=req.query.before
    if(before!==undefined && !z.string().regex(/^[1-9]\d{0,17}$/).safeParse(before).success){
      res.status(400).json({error:'Некоректний номер повідомлення.'});return
    }
    const result=await db.query(`SELECT id::text,body,sticker,created,sender=$1 AS mine FROM kvartal_direct d
      WHERE ((sender=$1 AND recipient=$2) OR (recipient=$1 AND sender=$2))
      AND ($3::bigint IS NULL OR d.id<$3) ORDER BY d.id DESC LIMIT 60`,[me,peer,before??null])
    const blockState=await db.query(`SELECT
      EXISTS (SELECT 1 FROM kvartal_user_blocks WHERE blocker_id=$1 AND blocked_id=$2) AS blocked,
      EXISTS (SELECT 1 FROM kvartal_user_blocks WHERE blocker_id=$2 AND blocked_id=$1) AS "blockedByPeer",
      EXISTS (SELECT 1 FROM kvartal_user_mutes WHERE user_id=$1 AND target_id=$2) AS muted`,[me,peer])
    const activity = presenceFor(peer)
    res.json({peer:{...user.rows[0],online:activity.state!=='offline',activity,...blockState.rows[0]},messages:result.rows.reverse()})
  })

  router.put('/direct/:peer/read',async (req,res)=>{
    const through=z.string().regex(/^[1-9]\d{0,17}$/).safeParse(req.body?.through)
    if(!through.success){res.status(400).json({error:'Перевірте повідомлення.'});return}
    const me=res.locals.user.id
    const result=await db.query(`UPDATE kvartal_direct SET seen=true
      WHERE recipient=$1 AND sender=$2 AND id<=$3 AND NOT seen RETURNING id`,[me,req.params.peer,through.data])
    if(result.rows.length){direct?.(me,'direct');direct?.(req.params.peer,'direct-read')}
    res.json({ok:true})
  })

  router.post('/direct/:peer',async (req,res)=>{
    const me=res.locals.user.id
    const peer=req.params.peer
    const parsed=directContent.safeParse(req.body)
    if(!parsed.success||me===peer){res.status(400).json({error:'Виберіть іншого гравця та надішліть наліпку або текст до 1000 символів.'});return}
    if (await isBlockedBetween(me, peer)) {
      res.status(403).json({ error: 'Неможливо надіслати повідомлення цьому користувачу.' }); return
    }
    const result=await db.query(`WITH sender AS (
      UPDATE kvartal_auth_users SET last_direct=NOW() WHERE id=$1
        AND (last_direct IS NULL OR last_direct<=NOW()-INTERVAL '750 milliseconds') RETURNING id
    ) INSERT INTO kvartal_direct(sender,recipient,body,sticker)
      SELECT sender.id,u.id,$3,$4 FROM sender JOIN kvartal_auth_users u ON u.id=$2 WHERE ${visible}
      RETURNING id::text`,[me,peer,parsed.data.body,parsed.data.sticker])
    if(!result.rows.length){res.status(429).json({error:'Перевірте отримувача та повторіть за секунду.'});return}
    direct?.(me,'direct');direct?.(peer,'direct-new')
    res.status(201).json(result.rows[0])
  })

  router.get('/chat',async (_req,res) => {
    const viewer = res.locals.user
    const messages = await db.query(`SELECT c.id::text,c.body,c.sticker,c.created, row_to_json(p) AS author
      FROM kvartal_global_chat c JOIN LATERAL (SELECT ${member} FROM kvartal_auth_users u WHERE u.id=c.author) p ON TRUE
      WHERE NOT EXISTS (SELECT 1 FROM kvartal_user_blocks b WHERE b.blocker_id=$1 AND b.blocked_id=c.author)
        AND NOT EXISTS (SELECT 1 FROM kvartal_user_mutes m WHERE m.user_id=$1 AND m.target_id=c.author)
      ORDER BY c.id DESC LIMIT 80`,[viewer.id])
    const access = await db.query(`SELECT (role='admin' OR delegated) AS admin,
      CASE WHEN muted_until>NOW() THEN muted_until END AS "mutedUntil" FROM kvartal_auth_users WHERE id=$1`,[viewer.id])
    res.json({messages:messages.rows.reverse(),...access.rows[0]})
  })

  router.post('/chat', async (req,res) => {
    const parsed = globalContent.safeParse(req.body)
    if (!parsed.success) { res.status(400).json({error:'Виберіть наліпку або введіть від 1 до 500 символів.'}); return }
    const {body,sticker} = parsed.data
    const result = await db.query(`WITH sender AS (
      UPDATE kvartal_auth_users SET last_post=NOW() WHERE id=$1
        AND (muted_until IS NULL OR muted_until<=NOW()) AND (last_post IS NULL OR last_post<=NOW()-INTERVAL '2 seconds')
      RETURNING id
    ), posted AS (
      INSERT INTO kvartal_global_chat(author,body,sticker) SELECT id,$2,$3 FROM sender RETURNING id
    ), cleanup AS (
      DELETE FROM kvartal_global_chat WHERE id <= (SELECT id-500 FROM posted)
    ) SELECT id::text FROM posted`,[res.locals.user.id,body,sticker])
    if (!result.rows.length) {
      const muted = await db.query('SELECT id FROM kvartal_auth_users WHERE id=$1 AND muted_until>NOW()',[res.locals.user.id])
      if (muted.rows.length) res.status(403).json({error:'Вам тимчасово заборонено писати в чат.'})
      else res.status(429).json({error:'Зачекайте дві секунди між повідомленнями.'})
      return
    }
    notify?.('chat')
    res.status(201).json(result.rows[0])
  })

  router.delete('/chat/:id',async (req,res) => {
    if (!/^[1-9]\d{0,17}$/.test(req.params.id)) { res.status(400).json({error:'Некоректний номер повідомлення.'}); return }
    const result = await db.query(`DELETE FROM kvartal_global_chat WHERE id=$2 AND (author=$1 OR ${authorized}) RETURNING id`,
      [res.locals.user.id,req.params.id])
    if (!result.rows.length) { res.status(403).json({error:'Не вдалося видалити повідомлення.'}); return }
    notify?.('chat')
    res.json({ok:true})
  })
  const unavailable: express.ErrorRequestHandler = (_err,_req,res,_next) => {
    if(_err?.status===413){res.status(413).json({error:'Завелике фото. Ліміт 5 МБ.'});return}
    res.status(503).json({error:'Спільнота тимчасово недоступна. Спробуйте ще раз.'})
  }
  router.use(unavailable)
  return router
}
