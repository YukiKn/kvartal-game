import express, { type Request } from 'express'
import { z } from 'zod'
import { avatars, tones } from '../shared/community.ts'
import type { AuthDatabase, AuthUser } from './auth.ts'

export const communitySchema = `
  ALTER TABLE kvartal_auth_users
    ADD COLUMN IF NOT EXISTS delegated BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT 'tram',
    ADD COLUMN IF NOT EXISTS tone TEXT NOT NULL DEFAULT 'pine',
    ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS muted_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_post TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS kvartal_global_chat (
    id BIGSERIAL PRIMARY KEY,
    author TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
    created TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`

const plain = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]*$/u)
const appearance = z.object({ bio: plain(160), avatar: z.enum(avatars), tone: z.enum(tones) }).strict()
const tag = z.object({ name: plain(22).min(1), tone: z.enum(tones) }).strict()
const moderation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('tags'), tags: z.array(tag).max(3) }).strict(),
  z.object({ action: z.literal('admin'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('mute'), enabled: z.boolean() }).strict(),
])
const member = `u.id,u.username,u.avatar,u.tone,u.bio,u.tags,(u.role='admin' OR u.delegated) AS admin,u.role='admin' AS owner`
const visible = 'u.email_verified_at IS NOT NULL AND u.username IS NOT NULL'
const authorized = `EXISTS (SELECT 1 FROM kvartal_auth_users a WHERE a.id=$1 AND (a.role='admin' OR a.delegated))`

export function communityRouter(db: AuthDatabase, signedIn: (request: Request) => Promise<AuthUser | null>,
  notify?: (kind: 'chat'|'profiles') => void) {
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
    const result = await db.query(`SELECT ${member} FROM kvartal_auth_users u
      WHERE ${visible} AND u.role='user' AND u.id<>$1 AND strpos(lower(u.username),lower($2))>0
        AND (NOT $3::boolean OR u.delegated)
      ORDER BY lower(u.username)=lower($2) DESC, strpos(lower(u.username),lower($2)),lower(u.username) LIMIT 30`,
      [res.locals.user.id,query.data,req.query.admins==='1'])
    res.json({players:result.rows})
  })

  router.get('/players/:id', async (req,res) => {
    const viewer: AuthUser = res.locals.user
    const result = await db.query(`SELECT ${member},
      CASE WHEN (u.id=$1 OR ${authorized}) AND u.muted_until>NOW() THEN u.muted_until END AS "mutedUntil",
      (SELECT CASE WHEN f.status='accepted' THEN 'accepted' WHEN f.friend_id=$1 THEN 'incoming' ELSE 'pending' END
        FROM kvartal_auth_friendships f WHERE (f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id)
        ORDER BY f.status LIMIT 1) AS relationship,
      COALESCE((SELECT json_agg(json_build_object('game',game,'played',played,'wins',wins) ORDER BY game)
        FROM kvartal_auth_game_stats WHERE user_id=u.id),'[]') AS stats,
      ${authorized} AS "canModerate"
      FROM kvartal_auth_users u WHERE u.id=$2 AND ${visible}`,[viewer.id,req.params.id])
    if (!result.rows.length) { res.status(404).json({error:'Профіль не знайдено.'}); return }
    res.json(result.rows[0])
  })

  router.put('/appearance',async (req,res) => {
    const parsed = appearance.safeParse(req.body)
    if (!parsed.success) { res.status(400).json({error:'Перевірте оформлення та опис профілю.'}); return }
    const {avatar,tone,bio} = parsed.data
    await db.query('UPDATE kvartal_auth_users SET avatar=$2,tone=$3,bio=$4,updated_at=NOW() WHERE id=$1',
      [res.locals.user.id,avatar,tone,bio])
    notify?.('profiles')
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
    notify?.('profiles')
    res.json({ok:true})
  })

  router.get('/chat',async (_req,res) => {
    const viewer = res.locals.user
    const messages = await db.query(`SELECT c.id::text,c.body,c.created, row_to_json(p) AS author
      FROM kvartal_global_chat c JOIN LATERAL (SELECT ${member} FROM kvartal_auth_users u WHERE u.id=c.author) p ON TRUE
      ORDER BY c.id DESC LIMIT 80`)
    const access = await db.query(`SELECT (role='admin' OR delegated) AS admin,
      CASE WHEN muted_until>NOW() THEN muted_until END AS "mutedUntil" FROM kvartal_auth_users WHERE id=$1`,[viewer.id])
    res.json({messages:messages.rows.reverse(),...access.rows[0]})
  })

  router.post('/chat', async (req,res) => {
    const parsed = z.object({body:plain(500).min(1)}).strict().safeParse(req.body)
    if (!parsed.success) { res.status(400).json({error:'Введіть від 1 до 500 символів.'}); return }
    const result = await db.query(`WITH sender AS (
      UPDATE kvartal_auth_users SET last_post=NOW() WHERE id=$1
        AND (muted_until IS NULL OR muted_until<=NOW()) AND (last_post IS NULL OR last_post<=NOW()-INTERVAL '2 seconds')
      RETURNING id
    ), posted AS (
      INSERT INTO kvartal_global_chat(author,body) SELECT id,$2 FROM sender RETURNING id
    ), cleanup AS (
      DELETE FROM kvartal_global_chat WHERE id <= (SELECT id-500 FROM posted)
    ) SELECT id::text FROM posted`,[res.locals.user.id,parsed.data.body])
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
    res.status(503).json({error:'Спільнота тимчасово недоступна. Спробуйте ще раз.'})
  }
  router.use(unavailable)
  return router
}
