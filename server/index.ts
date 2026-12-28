import { coversHistory, historyLimit, historyUpdate } from '../shared/history.ts'
import { stickerIds, stickerCaption, type Badge } from '../shared/community.ts'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, resolve } from 'node:path'
import express from 'express'
import { Pool } from 'pg'
import { Server } from 'socket.io'
import type { Socket } from 'socket.io'
import { z } from 'zod'
import { actionSchema, arcadeRulesSchema, botSpecSchema, codeSchema, profileSchema, rulesSchema } from '../shared/validation.ts'
import { defaultArcadeRules, type LobbyInfo, type PublicRoom, type Result, type RoomState, type Session, type Snapshot } from '../shared/protocol.ts'
import { isBot } from '../shared/bots.ts'
import { displayMoneyInText } from '../shared/money.ts'
import { addBotToRoom, applyAction, createRoom, GameError, log, playerFor, tick, withdrawPlayer } from './game.ts'
import { createBotMemory, findNextBotAction, stepBot, type BotRoomMemory } from './bots.ts'
import { applyCardAction, cardActionSchema, cardView } from './cardGames.ts'
import { confirmRouletteBet, ensureRouletteRound, settleRoulette, rouletteSchema } from './roulette.ts'
import { applyCupsAction, cupsSchema } from './cups.ts'
import { cardHandAchievements, cupsRoundAchievements, minerRoundAchievements, roulettePaymentAchievements, statsAchievements, syncUserAchievements } from './achievements.ts'
import type { AchievementId } from '../shared/achievements.ts'
import { blackjackAction, blackjackSchema, blackjackTick, blackjackView, pokerAction, pokerSchema, pokerView, pokerTick, removePokerPlayer } from './poker.ts'
import { durakAction, durakSchema, durakTick, durakView, finishAbandonedDurak } from './durak.ts'
import { roomCommands, modeLabels, type GameMode } from '../shared/protocol.ts'
import { postgresStore, type gameQueries } from './postgresStore.ts'
import { openStore } from './store.ts'
import { activeSocketAccount, authTokenFromCookie, claimRoomInvite, createAuthRouter, initializeAuthDatabase, isPlayableAccount, userForSessionToken, releaseRoomInvite, verifyFirebaseIdToken } from './auth.ts'
import type { AuthDatabase } from './auth.ts'
import { PasswordBusy, hashRoomPassword, verifyRoomPassword } from './passwords.ts'
import { commandLimits, protectedJoins } from './socketLimits.ts'
import { handFinished, hasWonCardHand } from './stats.ts'
import { checkPostgres, checkSQLite, healthRoutes, readiness } from './health.ts'

const defaultPort = 3011
const requestedPort = Number(process.env.PORT ?? defaultPort)
if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
  throw new Error('PORT має бути числом від 1 до 65535.')
}
let port = requestedPort
function localAddresses(activePort: number) {
  return [...new Set(Object.values(networkInterfaces()).flatMap(interfaces =>
    (interfaces ?? []).filter(address => address.family === 'IPv4' && !address.internal
      && !address.address.startsWith('169.254.')).map(address => `http://${address.address}:${activePort}`)))].sort()
}
const production = !process.argv.includes('--dev')
const requirePlayerAccount = production && !(process.env.NODE_ENV === 'test' && process.env.KVARTAL_TEST_GUEST_PLAYERS === '1')
const dist = resolve('dist')
const index = resolve(dist, 'index.html')
if (production && !existsSync(index)) throw new Error('Спершу зберіть гру командою npm run build.')
// Server modules stay in memory, whereas Express serves the latest client build from disk.
const runtime = createHash('sha256')
runtime.update(readFileSync(new URL('health.ts', import.meta.url)))
for (const file of ['../package.json', 'index.ts', 'socketLimits.ts', 'passwords.ts', 'wallet.ts', 'auth.ts', 'community.ts', '../shared/community.ts', 'achievements.ts', '../shared/achievements.ts', 'stats.ts', 'game.ts', 'bots.ts', '../shared/bots.ts', 'poker.ts', 'durak.ts', 'roulette.ts', 'cups.ts', '../shared/cups.ts', '../shared/cupsLimits.ts', '../shared/poker.ts', 'cardGames.ts', '../shared/cards.ts', 'store.ts', 'postgresStore.ts', '../shared/board.ts',
  '../shared/city.ts', '../shared/money.ts', '../shared/protocol.ts', '../shared/history.ts', '../shared/lobby.ts', '../shared/roomSettings.ts', '../shared/trade.ts', '../shared/validation.ts']) {
  runtime.update(readFileSync(new URL(file, import.meta.url)))
}
function currentBuild() {
  return runtime.copy().update(production ? readFileSync(index) : 'dev').digest('hex').slice(0, 16)
}
const authHost = process.env.FIREBASE_AUTH_DOMAIN || (process.env.FIREBASE_PROJECT_ID + '.firebaseapp.com')
const firebaseAuthDomain = process.env.FIREBASE_PROJECT_ID && /^[a-z0-9.-]+$/i.test(authHost) ? authHost : undefined
const firebaseFrame = firebaseAuthDomain ? 'https://' + firebaseAuthDomain : ''
const firebaseConfigured = Boolean(process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID)
const web = express()
web.disable('x-powered-by')
web.set('trust proxy', 1)
web.use((_request, response, next) => {
  response.set('X-Content-Type-Options', 'nosniff')
  response.set('Referrer-Policy', 'no-referrer')
  if (production) response.set('Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://apis.google.com; frame-src 'self' " + firebaseFrame + "; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  next()
})
web.use(express.json({ limit: '16kb', strict: true }))
const authPool = process.env.AUTH_DATABASE_URL ? new Pool({
  connectionString: process.env.AUTH_DATABASE_URL,
  max: 3,
  connectionTimeoutMillis: 6000,
  idleTimeoutMillis: 30_000,
  ssl: { rejectUnauthorized: true },
}) : null
authPool?.on('error', () => console.error('Втрачено неактивне з’єднання з PostgreSQL.'))
let authDatabaseReady = false
let authInitialization: Promise<boolean> | null = null
async function ensureAuthDatabase() {
  if (!authPool) return false
  if (authDatabaseReady) return true
  if (!authInitialization) authInitialization = (async () => {
    try {
      await initializeAuthDatabase(authPool, process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD)
      authDatabaseReady = true
      console.log('Авторизація · база підключена')
      return true
    } catch (error) {
      console.error('Авторизація · не вдалося підготувати базу.')
      return false
    } finally {
      authInitialization = null
    }
  })()
  return authInitialization
}
if (authPool) await ensureAuthDatabase()
web.use('/api/auth', createAuthRouter({
  db: authPool as unknown as AuthDatabase | null,
  ready: ensureAuthDatabase,
  firebaseApiKey: process.env.FIREBASE_API_KEY,
  firebaseAuthDomain,
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
  firebaseAppId: process.env.FIREBASE_APP_ID,
  verifyFirebaseIdToken: process.env.FIREBASE_PROJECT_ID
    ? (idToken: string) => verifyFirebaseIdToken(idToken, process.env.FIREBASE_PROJECT_ID!)
    : undefined,
  secureCookies: production,
  sessionRevoked: hash => {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.authHash === hash) socket.conn.close()
    }
  },
  adminUsername: process.env.ADMIN_USERNAME,
  adminPassword: process.env.ADMIN_PASSWORD,
  notifyCommunity: (kind,id) => {
    io.emit('communityChanged',kind)
    if (id) void loadBadges([id])
  },
  onlineIds: () => [...presence.keys()],
  onlineActivity: () => {
    const map = new Map<string, { game?: string }>()
    for (const socket of io.sockets.sockets.values()) {
      const id: string | undefined = socket.data.authUser?.id
      if (!id || !socket.data.identity?.code) continue
      map.set(id, { game: socket.data.mode ?? 'board' })
    }
    return map
  },
  notifyDirect: (id, kind='direct') => io.to('account:'+id).emit('communityChanged',kind),
  canInviteToRoom: async (userId, code) => {
    const room = await store.get(code)
    return Boolean(room && room.status !== 'finished' && room.players.some(p => p.accountId === userId && !p.withdrawn))
  },
}))
web.get('/api/avatars/:key', async (req,res)=>{
  if (!authPool || !z.string().uuid().safeParse(req.params.key).success) {res.sendStatus(404);return}
  try {
    const result=await authPool.query('SELECT photo_bytes FROM kvartal_auth_users WHERE photo=$1',[req.params.key])
    if (!result.rows[0]?.photo_bytes) {res.sendStatus(404);return}
    res.set('Cache-Control','public, max-age=3600').type('image/webp').send(result.rows[0].photo_bytes)
  } catch {res.sendStatus(503)}
})
healthRoutes(web, readiness(async signal => {
  if (!usePostgres) checkSQLite(dbPath)
  if (usePostgres || authPool) {
    if (!authPool || !authDatabaseReady) throw new Error('Auth unavailable')
    await checkPostgres(authPool,signal,usePostgres)
  }
  if (production && (usePostgres || authPool) && !firebaseConfigured)
    throw new Error('Auth not configured')
}))
web.get('/api/info', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({ game: 'kvartal', build: currentBuild(), local: process.env.RENDER === 'true' ? [] : localAddresses(port) })
})
if (production) {
  const immutable = 'public, max-age=31536000, immutable'
  const hashed = /-[a-zA-Z0-9_-]{8}\.(js|css|svg|woff2|webp)$/
  web.get(/^\/assets\/[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8}\.(js|css|svg)$/, (req, res, next) => {
    res.vary('Accept-Encoding')
    if (!req.acceptsEncodings('gzip') || req.headers.range) return next()
    res.sendFile(req.path + '.gz', {
      root: dist,
      headers: {
        'Content-Encoding': 'gzip',
        'Content-Type': req.path.endsWith('.js') ? 'text/javascript' : req.path.endsWith('.css') ? 'text/css' : 'image/svg+xml',
        'Cache-Control': immutable,
      },
    }, error => {
      if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') next()
      else if (error) next(error)
    })
  })
  web.use(express.static(dist, { setHeaders(response, path) {
    const versioned = dirname(path) === resolve(dist, 'assets') && hashed.test(path)
    const revalidate = /\.(webp|svg|png|woff2)$/.test(path)
    response.setHeader('Cache-Control', versioned ? immutable : revalidate ? 'public, no-cache' : 'no-store')
  } }))
} else {
  const { createServer: viteServer } = await import('vite')
  const vite = await viteServer({ server: { middlewareMode: true, allowedHosts: true }, appType: 'spa' })
  web.use(vite.middlewares)
}
// Parser errors can contain the entire request body. Never echo or log them.
web.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) { res.end(); return }
  const status = (error as { status?: number } | null)?.status
  if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500) {
    res.status(status).json({ error: 'Перевірте дані запиту.' })
    return
  }
  res.status(500).json({ error: 'Помилка сервера. Спробуйте ще раз.' })
})
const dbPath = resolve(process.env.KVARTAL_DB ?? 'data/kvartal.sqlite')
mkdirSync(dirname(dbPath), { recursive: true })
const usePostgres = process.env.RENDER === 'true' || process.env.KVARTAL_GAME_STORAGE === 'postgres'
async function openGameStore() {
  if (!usePostgres) return openStore(dbPath)
  if (!authPool || !await ensureAuthDatabase()) throw new Error('Для збереження ігор потрібне підключення до PostgreSQL.')
  const source = process.env.KVARTAL_IMPORT_SQLITE || (process.env.RENDER === 'true' && existsSync(dbPath) ? dbPath : undefined)
  return postgresStore(authPool, source)
}
const store = await openGameStore()
type GameTx = (ReturnType<typeof gameQueries> | Omit<ReturnType<typeof openStore>, 'write'>) & {
  afterCommit(callback: () => void): void
}
async function write<T>(work: (tx: GameTx) => Promise<T>) {
  const callbacks: Array<() => void> = []
  const result = await store.write(tx => work({...tx, afterCommit: callback => callbacks.push(callback)}))
  for (const callback of callbacks) callback()
  return result
}
const http = createServer(web)
const io = new Server(http, {
  maxHttpBufferSize: 8_192,
  allowRequest: (request, accept) => {
    try {
      const origin = request.headers.origin
      accept(null, !origin || new URL(origin).host === request.headers.host)
    } catch {
      accept(null, false)
    }
  },
})
type Identity = { code: string; player: string | null; name: string }
const maxSpectators = 50
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const roomSockets = (code: string) => {
  const ids = io.sockets.adapter.rooms.get(code) ?? []
  return [...ids].map(id => io.sockets.sockets.get(id)!).filter(Boolean)
}
const onlinePlayers = (code: string) => new Set<string>(roomSockets(code).flatMap(socket =>
  socket.data.identity?.player ? [socket.data.identity.player] : []))
const onlineForRoom = (room: RoomState) => new Set<string>([
  ...onlinePlayers(room.code),
  ...room.players.filter(isBot).map(player => player.id),
])
const botMemory = new Map<string, BotRoomMemory>()
const botSchedule = new Map<string, number>()
function getBotMemory(code: string) {
  let memory = botMemory.get(code)
  if (!memory) {
    memory = createBotMemory()
    botMemory.set(code, memory)
  }
  return memory
}
function botDelayMs(phase: RoomState['phase']) {
  const override = Number(process.env.KVARTAL_BOT_DELAY_MS)
  if (Number.isFinite(override) && override >= 0) return override
  return phase === 'auction' || phase === 'draw' || phase === 'roulette' ? 550 : 750
}
function scheduleBots(room: RoomState, now = Date.now()) {
  if (room.status === 'finished') {
    botSchedule.delete(room.code)
    botMemory.delete(room.code)
    return
  }
  if (room.status !== 'playing' || !room.players.some(isBot) || !onlinePlayers(room.code).size) {
    botSchedule.delete(room.code)
    return
  }
  const memory = getBotMemory(room.code)
  if (findNextBotAction(room, now, memory)) {
    const target = now + botDelayMs(room.phase)
    const existing = botSchedule.get(room.code)
    if (existing === undefined || existing > target) botSchedule.set(room.code, target)
  } else {
    botSchedule.delete(room.code)
  }
}
const badges = new Map<string,Badge>()
const presence = new Map<string,number>()
async function loadBadges(ids:string[]) {
  if(!authPool || !ids.length)return
  try {
    const result=await authPool.query('SELECT id,avatar,tone,photo,tags FROM kvartal_auth_users WHERE id=ANY($1::text[])',[ids])
    const changed=new Set<string>()
    for(const {id,...fields} of result.rows) {
      const badge={...fields,profileId:id}
      if(JSON.stringify(badges.get(id))===JSON.stringify(badge))continue
      badges.set(id,badge as Badge)
      changed.add(id)
    }
    if(!changed.size)return
    // The first broadcast reads the badge map itself. For later changes,
    // fetch only rooms that displayed one of the updated profiles.
    for (const [code, state] of lastBroadcast) {
      if (!io.sockets.adapter.rooms.has(code) || !state.accounts.some(id => changed.has(id))) continue
      const room = await store.get(code)
      if (room?.players.some(p => p.accountId && changed.has(p.accountId))) await broadcast(room)
    }
  } catch { console.warn('Не вдалося оновити аватари гравців.') }
}
function publicRoom(room: RoomState, logs: PublicRoom['logs'], chat: PublicRoom['chat']): PublicRoom {
  const { decks, players, rouletteGame } = room
  const pending = rouletteGame?.pending
  const modes = new Map<string,Set<GameMode>>()
  const viewers = new Map<string,PublicRoom['viewers'][number]>()
  for (const socket of roomSockets(room.code)) {
    const member = socket.data.identity as Identity
    const mode:GameMode = room.rules.miniGames ? socket.data.mode ?? 'board' : 'board'
    if (member.player) {
      const current = modes.get(member.player) ?? new Set<GameMode>()
      modes.set(member.player,current.add(mode))
    } else viewers.set(socket.data.hash,{name:member.name,mode})
  }
  return {
    // Only project public fields. New server metadata must not be broadcast by default.
    version: room.version, settingsRevision: room.settingsRevision, settingsNotice: room.settingsNotice,
    grantRevision: room.grantRevision, code: room.code, host: room.host, rules: room.rules,
    status: room.status, listed: room.listed, registeredOnly: room.registeredOnly, arcadeRules: room.arcadeRules,
    turn: room.turn, round: room.round, turnNumber: room.turnNumber, phase: room.phase, deadline: room.deadline,
    dice: room.dice, roller: room.roller, rollNumber: room.rollNumber, doubles: room.doubles, extra: room.extra,
    assets: room.assets, auction: room.auction, debt: room.debt, rentCharge: room.rentCharge,
    builtThisTurn: room.builtThisTurn, tradeHint: room.tradeHint, trades: room.trades, pot: room.pot,
    winner: room.winner, estateAuction: room.estateAuction, pendingDeck: room.pendingDeck,
    roulette: room.roulette, rouletteUsed: room.rouletteUsed, movement: room.movement, cupsGame: room.cupsGame,
    rouletteGame: rouletteGame && {
      serial: rouletteGame.serial, history: rouletteGame.history,
      pending: pending && { opensAt: pending.opensAt, deadline: pending.deadline, bets: pending.bets.map(({player}) => ({player})) },
    },
    passwordProtected: Boolean(room.passwordHash),
    card: room.card && { ...room.card, detail: displayMoneyInText(room.card.detail) },
    deckCounts: [decks[0].length, decks[1].length],
    logs, chat,
    players: players.map(player => ({
      id: player.id, name: player.name, color: player.color, token: player.token, ready: player.ready,
      position: player.position, cash: player.cash, jailed: player.jailed, jailAttempts: player.jailAttempts,
      bankrupt: player.bankrupt, estateFees: player.estateFees, lapsCompleted: player.lapsCompleted,
      withdrawn: player.withdrawn, bot: player.bot,
      badge: player.accountId ? badges.get(player.accountId) : undefined,
      passes: player.passes.length,
      online: isBot(player) ? true : modes.has(player.id),
      modes: isBot(player) ? ['board' as GameMode] : Array.from(modes.get(player.id) ?? []),
    })),
    spectators:viewers.size, viewers:[...viewers.values()],
  }
}
function publicLogs(entries: RoomState['logs']) {
  return entries.map(entry => ({ ...entry, text: displayMoneyInText(entry.text) }))
}
async function publicHistory(code: string, before: number) {
  return publicLogs(await store.history(code, 'log', before, historyLimit))
}
async function recordGameStats(
  tx: GameTx,
  room: Pick<RoomState, 'players' | 'winner' | 'cardGames' | 'blackjack' | 'poker' | 'durak'>,
  game: GameMode,
  onlyPlayerId?: string,
  completedWon?: boolean,
  extraAchievementsByAccount?: Map<string, AchievementId[]>,
) {
  if (!authPool) return
  async function persist(db: AuthDatabase, notify: (callback: () => void) => void) {
    const eventId = randomUUID()
    const winners = new Set(game === 'board' && room.winner ? [room.winner] : [])
    const participantsIds = game === 'board' ? room.players.map(player => player.id)
      : game === 'miner' || game === 'roulette' || game === 'cups' ? (onlyPlayerId ? [onlyPlayerId] : [])
      : room[game]?.hand?.seats.map(seat => seat.id) ?? []
    const participants = room.players.filter(player => player.accountId && !player.withdrawn && participantsIds.includes(player.id))
    let profileUpdated = false
    for (const player of participants) {
      const won = game === 'board' ? winners.has(player.id)
        : game === 'miner' ? room.cardGames?.[player.id]?.miner?.status === 'won'
        : game === 'roulette' ? completedWon ?? false
        : game === 'cups' ? completedWon ?? room.cardGames?.[player.id]?.cups?.status === 'won'
        : hasWonCardHand(room[game]?.hand?.seats ?? [], player.id, game)
      await db.query(`WITH inserted AS (
        INSERT INTO kvartal_auth_stat_events(event_id,user_id,game,won) VALUES($1,$2,$3,$4)
        ON CONFLICT(event_id,user_id) DO NOTHING RETURNING user_id,game,won
      ) INSERT INTO kvartal_auth_game_stats(user_id,game,played,wins)
        SELECT user_id,game,1,CASE WHEN won THEN 1 ELSE 0 END FROM inserted
        ON CONFLICT(user_id,game) DO UPDATE SET played=kvartal_auth_game_stats.played+1,
          wins=kvartal_auth_game_stats.wins+EXCLUDED.wins`, [eventId, player.accountId, game, won])
      const opponents = Math.max(0, participantsIds.length - 1)
      await db.query(`INSERT INTO kvartal_match_history(event_id,user_id,game,won,opponents)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(event_id,user_id) DO NOTHING`,
      [eventId, player.accountId, game, won, opponents])
      const extras = extraAchievementsByAccount?.get(player.accountId!)
        ?? (game === 'miner' ? minerRoundAchievements(room.cardGames?.[player.id]?.miner)
          : game === 'cups' ? cupsRoundAchievements(won)
          : game === 'poker' || game === 'blackjack' || game === 'durak' ? cardHandAchievements(room, game, player.id)
          : [])
      const newlyUnlocked = await syncUserAchievements(db, player.accountId!, extras)
      if (newlyUnlocked.length > 0) {
        profileUpdated = true
        notify(() => io.to('account:' + player.accountId!).emit('achievementUnlocked', newlyUnlocked))
      }
    }
    if (profileUpdated) notify(() => io.emit('communityChanged', 'profiles'))
  }
  if ('db' in tx) {
    await persist(tx.db, tx.afterCommit)
  } else {
    // Local SQLite can be used with a separate profile database.
    const profiles = authPool
    tx.afterCommit(() => {
      void persist(profiles, callback => callback()).catch(() => console.warn('Статистика партій не збережена.'))
    })
  }
}
function refreshSeats(state: RoomState) {
  for (const t of [state.poker,state.blackjack,state.durak]) if (t) t.waiting = t.waiting.filter(p=>(state.cardGames?.[p.id]?.balance ?? 0)>=p.buy)
}
// Keep each committed stack until the hand pays out. A departed seat uses
// the existing timeout action immediately, without blocking the other players.
function resolveDepartures(room: RoomState, now: number) {
  const present = new Set(room.players.filter(p => !p.withdrawn).map(p => p.id))
  finishAbandonedDurak(room, present)
  const playing = new Set<string>()
  for (const [table, timeout] of [[room.poker, pokerTick], [room.blackjack, blackjackTick], [room.durak, durakTick]] as const) {
    if (!table) continue
    table.waiting = table.waiting.filter(p => present.has(p.id))
    const hand = table.hand
    if (!hand?.deadline) continue
    if (!hand.seats.some(p => present.has(p.id))) {
      delete table.hand
      continue
    }
    for (let n = 0; n < 36 && hand.deadline && !present.has(hand.seats[hand.turn].id); n++) {
      hand.deadline = now
      timeout(room, now)
    }
    if (hand.deadline) for (const seat of hand.seats) playing.add(seat.id)
  }
  for (const id of Object.keys(room.cardGames ?? {})) {
    if (!present.has(id) && !playing.has(id)) delete room.cardGames![id]
  }
}
// Keep only short descriptions of live rooms. A saved game is private until
// the host opts in, and a spectator alone cannot keep its listing alive.
const menuChannel = 'kvartal:menu'
const lobbies = new Map<string, LobbyInfo>()
function showDirectory(socket: Socket) {
  void socket.join(menuChannel)
  socket.emit('lobbies', [...lobbies.values()])
}
function updateDirectory(room: PublicRoom) {
  const host = room.players.find(p => p.id === room.host)
  const members = room.players.filter(p => !p.withdrawn)
  const onlineHumans = members.filter(p => !isBot(p) && p.online)
  if (!room.listed || !host || room.status === 'finished' || !onlineHumans.length) {
    if (!lobbies.delete(room.code)) return
  } else {
    const modes = [...new Set([...host.modes, ...onlineHumans.flatMap(p => p.modes)])]
    if (modes.length === 0) modes.push('board')
    const players = [...members].sort((a, b) => Number(b.id === room.host) - Number(a.id === room.host)).map(p => ({
      name: p.name, color: p.color, token: p.token, online: p.online, host: p.id === room.host,
      ready: p.ready, modes: p.modes, ...(p.badge ? { badge: p.badge } : {}), ...(p.bot ? { bot: p.bot } : {}),
    }))
    const entry: LobbyInfo = {
      code: room.code, host: host.name, badge:host.badge, modes, seats: members.length, playing: room.status === 'playing',
      passwordProtected: room.passwordProtected, registeredOnly: room.registeredOnly,
      players, rules: room.rules, arcadeRules: room.arcadeRules ?? defaultArcadeRules,
    }
    if (JSON.stringify(lobbies.get(room.code)) === JSON.stringify(entry)) return
    lobbies.set(room.code, entry)
  }
  io.to(menuChannel).emit('lobbies', [...lobbies.values()])
}
const lastBroadcast = new Map<string, { version: number; accounts: string[]; idleSince?: number }>()
let nextCleanup = 0
function releaseIdleRooms(now: number) {
  if (now < nextCleanup) return
  nextCleanup = now + 60_000
  const needed = new Set<string>()
  for (const [code, state] of lastBroadcast) {
    if (io.sockets.adapter.rooms.has(code)) {
      state.idleSince = undefined
      for (const id of state.accounts) needed.add(id)
    } else {
      state.idleSince ??= now
      // Keep the ordering guard and bot decisions through brief reconnects.
      if (now - state.idleSince < 300_000) continue
      lastBroadcast.delete(code)
      botSchedule.delete(code)
      botMemory.delete(code)
    }
  }
  for (const id of badges.keys()) if (!needed.has(id)) badges.delete(id)
}

// Only show the net change on settlement. A host who can grant chips must
// not be able to infer a private stake from consecutive balance updates.
function hostBalances(room: RoomState) {
  return Object.fromEntries(room.players.map(({id}) => {
    const wallet = room.cardGames?.[id]
    let amount = wallet?.balance ?? 0
    if (id !== room.host) {
      amount += room.rouletteGame?.pending?.bets.find(b => b.player === id)?.stake ?? 0
      if (wallet?.cups?.status === 'playing') amount += wallet.cups.bet
      if (wallet?.miner?.status === 'playing') amount += wallet.miner.bet
    }
    return [id, amount]
  }))
}

async function broadcast(room: RoomState) {
  const stale = () => (room.version ?? 0) < (lastBroadcast.get(room.code)?.version ?? 0)
  if (stale()) return
  let sockets = roomSockets(room.code)
  let logs: PublicRoom['logs'] = []
  let chat: PublicRoom['chat'] = []
  // No await on the fast path: a new listener cannot join between the
  // cursor check and emit. After database I/O, reread membership and version.
  // A saved RoomState retains the new entries from this commit. Older cursors,
  // fresh bindings and legacy clients still need the full persisted window.
  if (!sockets.every(socket => coversHistory(room, socket.data.historySequence))) {
    const before = room.sequence + 1
    ;[logs, chat] = await Promise.all([
      publicHistory(room.code, before),
      store.history(room.code, 'chat', before, historyLimit),
    ])
    if (stale()) return
    sockets = roomSockets(room.code)
  } else if (room.logs.length || room.chat.length) {
    logs = publicLogs(room.logs)
    chat = room.chat
  }
  const view = publicRoom(room, logs, chat)
  lastBroadcast.set(room.code, {
    version: room.version ?? 0,
    accounts: room.players.flatMap(player => player.accountId ? [player.accountId] : []),
  })
  scheduleBots(room)
  updateDirectory(view)
  for (const socket of sockets) {
    if (!room.rules.miniGames) socket.data.mode = 'board'
    const you = socket.data.identity?.player ?? null
    if (!you && !room.rules.allowSpectators) {
      socket.emit('left', room.code)
      void detach(socket)
      continue
    }
    const wager = you && room.rouletteGame?.pending?.bets.find(bet => bet.player === you)
    const wheel = view.rouletteGame
    const personal = wager && wheel?.pending ? { ...view, rouletteGame: { ...wheel, pending: {
      ...wheel.pending, bets: wheel.pending.bets.map(bet => bet.player === you ? wager : bet),
    } } } : view
    const snapshot: Snapshot = { commandVersion: room.commandVersions?.[you ?? socket.data.hash] ?? 0, room: personal, you, durak:durakView(room,you), poker: pokerView(room,you), blackjack: blackjackView(room,you), serverTime: Date.now(), cardGame: you ? cardView(room.cardGames?.[you]) : undefined,
      balances: you === room.host ? hostBalances(room) : undefined }
    if (socket.handshake.auth?.historyV1 === true) {
      socket.emit('room', historyUpdate(snapshot, socket.data.historySequence, room.sequence))
      socket.data.historySequence = room.sequence
    } else {
      socket.emit('room', snapshot)
    }
  }
}
async function detach(socket: Socket) {
  const previous = socket.data.identity as Identity | undefined
  if (!previous) return
  void socket.leave(previous.code)
  delete socket.data.mode
  delete socket.data.historySequence
  delete socket.data.identity
  delete socket.data.hash
  const room = await store.get(previous.code)
  if (room) await broadcast(room)
  if (socket.connected) showDirectory(socket)
}
const hasRouletteViewers = (code: string) =>
  roomSockets(code).some(s => (s.data.mode ?? 'board') === 'roulette')
async function startRouletteIfActive(code: string): Promise<RoomState | undefined> {
  if (!hasRouletteViewers(code)) return undefined
  return await write(async tx => {
    const state = await tx.get(code)
    if (!state || !state.rules.miniGames || !ensureRouletteRound(state, Date.now())) return undefined
    await tx.save(state)
    return state
  })
}
async function bind(socket: Socket, hash: string, identity: Identity, room: RoomState, mode?: GameMode) {
  if (socket.data.identity?.code !== identity.code) await detach(socket)
  if (!socket.connected) return
  if (!identity.player) {
    const current = requireValue(await store.get(identity.code), 'Кімнату не знайдено.')
    if (!current.rules.allowSpectators) throw new GameError('Організатор вимкнув перегляд.')
    if (current.registeredOnly && !room.registeredOnly) throw new GameError('Умови входу змінилися. Увійдіть знову.')
    if (!await store.session(hash)) throw new GameError('Сесію не знайдено.')
    if (roomSockets(identity.code).filter(s => s !== socket && !s.data.identity?.player).length >= maxSpectators)
      throw new GameError('Досягнуто ліміту глядачів.')
    room = current
  }
  if (!socket.connected) return
  void socket.leave(menuChannel)
  socket.data.mode = room.rules.miniGames ? (mode ?? socket.data.mode ?? 'board') : 'board'
  socket.data.hash = hash
  delete socket.data.historySequence
  socket.data.identity = identity
  void socket.join(identity.code)
  void loadBadges(room.players.flatMap(p=>p.accountId?[p.accountId]:[]))
  let activeRoom = await startRouletteIfActive(identity.code) ?? room
  // A commit may have been broadcast between reading the session and joining its channel.
  if ((lastBroadcast.get(identity.code)?.version ?? 0) > (activeRoom.version ?? 0)) {
    activeRoom = requireValue(await store.get(identity.code), 'Кімнату не знайдено.')
  }
  await broadcast(activeRoom)
}
function requireValue<T>(value: T | undefined | null, error: string): T {
  if (value === undefined || value === null) throw new GameError(error)
  return value
}
async function mint(tx: GameTx, room: RoomState, player: string | null, name: string, viewerAccountId: string | null = null, recoveryToken?: string) {
  const token = recoveryToken ?? randomBytes(32).toString('base64url')
  const hash = digest(token)
  await tx.save(room)
  const accountId = player ? room.players.find(item => item.id === player)?.accountId ?? null : viewerAccountId
  await tx.addSession(hash, room.code, player, name, accountId)
  return { session: { code: room.code, token, playerId: player } satisfies Session, hash, identity: { code: room.code, player, name }, room }
}
const modeSchema = z.enum(Object.keys(modeLabels) as GameMode[])
const resumeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const commandSchema = z.object({
  code: codeSchema, player: z.uuid().nullable(), version: z.number().int().nonnegative(), payload: z.unknown(),
}).strict()
const createSchema = profileSchema.extend({
  recoveryToken: resumeSchema.optional(), listed: z.boolean().optional(), registeredOnly: z.boolean().optional(), password: z.string().trim().min(4).max(72).optional(),
  mode: modeSchema.optional(), rules: rulesSchema.optional(), arcadeRules: arcadeRulesSchema.optional(),
  bots: z.array(botSpecSchema).max(5).optional(), autoStart: z.boolean().optional(),
})
const joinSchema = z.object({
  recoveryToken: resumeSchema.optional(), code: codeSchema, profile: profileSchema, mode: modeSchema.optional(), spectator: z.boolean(), fromList: z.boolean().optional(),
  autoColor: z.boolean().optional(),
  password: z.string().trim().max(72).optional(), inviteId: z.uuid().optional(),
}).strict()

const chatSchema = z.union([
  z.string().trim().min(1).max(280).regex(/^[^\p{C}]+$/u),
  z.object({sticker:z.enum(stickerIds)}).strict()
])
const historySchema = z.object({ channel: z.enum(['log', 'chat']), before: z.number().int().positive() }).strict()
async function nicknameTaken(name:string,accountId:string|null=null,code?:string) {
  if(await store.nameTaken(name,accountId,code)) return true
  if(!authPool) return false
  if(!await ensureAuthDatabase()) throw new GameError('Не вдалося перевірити нікнейм. Спробуйте ще раз.')
  try {
    const result=await authPool.query('SELECT id FROM kvartal_auth_users WHERE lower(username)=lower($1) AND ($2::text IS NULL OR id<>$2) LIMIT 1',[name.trim(),accountId])
    return Boolean(result.rows[0])
  } catch { throw new GameError('Не вдалося перевірити нікнейм. Спробуйте ще раз.') }
}

io.use((socket,next)=>{
  const token=authTokenFromCookie(socket.request.headers.cookie)
  void userForSessionToken(authPool as unknown as AuthDatabase | null,token,ensureAuthDatabase)
    .then(user=>{socket.data.authUser=user; if (user) socket.data.authHash=digest(token); next()})
    .catch(() => { socket.conn.close() })
})

const takeCommand = commandLimits()
const allowProtectedJoin = protectedJoins()

io.on('connection', socket => {
  const accountId:string|undefined=socket.data.authUser?.id
  socket.emit('sessionScope', accountId ?? null)
  if(accountId && socket.data.authUser.username){
    void socket.join('account:'+accountId)
    const count=presence.get(accountId)??0
    presence.set(accountId,count+1)
    if(!count)io.emit('communityChanged','presence')
    socket.once('disconnect',()=>{
      const remaining=(presence.get(accountId)??1)-1
      if(remaining)presence.set(accountId,remaining)
      else {presence.delete(accountId);io.emit('communityChanged','presence')}
    })
  }
  async function refreshAccount() {
    if (!accountId) return
    const user = await activeSocketAccount(authPool as unknown as AuthDatabase | null,
      authTokenFromCookie(socket.request.headers.cookie), ensureAuthDatabase, accountId)
    if (!user || !socket.connected) {
      socket.conn.close()
      throw new GameError('Сеанс завершено. Увійдіть ще раз.')
    }
    socket.data.authUser = user
  }
  if (accountId) {
    const timer = setInterval(() => { void refreshAccount().catch(() => socket.conn.close()) }, 60_000)
    socket.once('disconnect', () => clearInterval(timer))
  }
  let previous: Promise<void> = Promise.resolve()
  showDirectory(socket)
  // One command runs at a time on this socket. Verify the version under the room lock
  // as well, since another tab may hold the same session.
  let command: z.infer<typeof commandSchema> | undefined
  async function lockedRoom(tx: GameTx, member: Identity) {
    const room = requireValue(await tx.get(member.code), 'Кімнату не знайдено.')
    const hash = socket.data.hash
    if (!hash || !(await tx.session(hash)) || !socket.connected) throw new GameError('Сесію не знайдено.')
    const actor = member.player ?? hash
    const versions = room.commandVersions ??= {}
    const current = versions[actor] ?? 0
    if (command && (command.code !== member.code || command.player !== member.player || command.version !== current))
      throw new GameError('Стан гри змінився. Оновлюємо дані.')
    versions[actor] = current + 1
    return room
  }
  function handle<I, O>(event: string, schema: z.ZodType<I>, fn: (value: I) => O | Promise<O>, cooldown = 0) {
    socket.on(event, (raw: unknown, respond?: (result: Result<O>) => void) => {
      if (typeof respond !== 'function') return
      const release = takeCommand(socket.id, accountId, event, cooldown)
      if (!release) {
        respond({ ok: false, error: 'Забагато запитів. Спробуйте за мить.' })
        return
      }
      const mutatesRoom = roomCommands.has(event)
      const envelope = mutatesRoom ? commandSchema.safeParse(raw) : undefined
      if (mutatesRoom && (requirePlayerAccount || accountId) && !envelope?.success) {
        release()
        respond({ok:false, error:'Оновіть сторінку, щоб продовжити гру.'})
        return
      }
      const parsed = schema.safeParse(envelope?.success ? envelope.data.payload : raw)
      if (!parsed.success) { release(); respond({ ok: false, error: 'Перевірте введені дані та спробуйте ще раз.' }); return }
      previous = previous.then(async () => {
        if (!socket.connected) return
        await refreshAccount()
        if (!socket.connected) return
        command = envelope?.success ? envelope.data : undefined
        const data = await fn(parsed.data)
        respond({ ok: true, data })
      }).catch(error => {
        if (error instanceof PasswordBusy) {
          respond({ok:false, error:'Забагато запитів. Спробуйте за мить.'})
          return
        }
        if (!(error instanceof GameError)) console.error('Помилка обробки команди', event)
        respond({ ok: false, error: error instanceof GameError ? error.message : 'Помилка сервера. Спробуйте ще раз.' })
      }).finally(release)
    })
  }
  function requireMiniGames(room: RoomState) {
    if (!room.rules.miniGames) throw new GameError('Мініігри в цій кімнаті вимкнено.')
  }
  async function identity() {
    const member=requireValue(await store.session(socket.data.hash ?? ''), 'Увійдіть до кімнати.')
    const room = member.player ? undefined : await store.get(member.code)
    const account=socket.data.authUser as {id?:string;role?:string}|undefined
    if(member.player && !isPlayableAccount(account,requirePlayerAccount || !!member.accountId,member.accountId))
      throw new GameError('Увійдіть у свій зареєстрований акаунт, щоб грати.')
    if(room && !room.rules.allowSpectators) throw new GameError('Організатор вимкнув перегляд.')
    if(!member.player && ((member.accountId && account?.id !== member.accountId) || (room?.registeredOnly && !isPlayableAccount(account,true,member.accountId))))
      throw new GameError('Ця кімната доступна лише після входу в зареєстрований акаунт.')
    return member
  }
  handle('solo', z.object({
    key: z.uuid(), version: z.number().int().nonnegative().optional(),
    action: z.union([cardActionSchema, cupsSchema, z.object({ type: z.enum(['load', 'refill']) }).strict()]),
  }).strict(), async ({ key, action, version }) => {
    const account = socket.data.authUser as { id: string; username: string | null; role: string } | undefined
    if (!isPlayableAccount(account, requirePlayerAccount) || (requirePlayerAccount && !account?.username))
      throw new GameError('Увійдіть і виберіть нікнейм, щоб грати.')
    const owner = account?.id ?? 'dev:' + key
    const { state, game, localUnlocked, commandVersion } = await write(async tx => {
      const saved = await tx.solo(owner)
      let commandVersion = saved.version ?? 0
      if (action.type !== 'load') {
        if ((requirePlayerAccount || accountId || version !== undefined) && version !== commandVersion)
          throw new GameError('Стан гри змінився. Оновлюємо дані.')
        commandVersion++
      }
      const { game, cupsGame } = saved
      const player = playerFor('solo', { name: account?.username ?? 'Гравець', color: 0 })
      player.accountId = account?.id
      const state = { host: player.id, players: [player], cardGames: { solo: game }, cupsGame, winner: null }
      let completed: 'cups' | 'miner' | undefined
      let won = false
      const localSet = new Set<string>(saved.achievements ?? [])
      const localUnlocked: string[] = []
      switch (action.type) {
        case 'grant': throw new GameError('Видача фішок недоступна.')
        case 'load': break
        case 'refill':
          if (game.balance || game.miner?.status === 'playing' || game.cups?.status === 'playing')
            throw new GameError('Поповнення доступне після завершення раундів із нульовим балансом.')
          game.balance = 1000
          break
        case 'start':
        case 'pick': {
          const outcome = applyCupsAction(state, player.id, action)
          if (outcome.type === 'pick') {
            completed = 'cups'
            won = outcome.won
          }
          break
        }
        default: {
          const wasPlaying = game.miner?.status === 'playing'
          applyCardAction(state, player.id, action)
          const status = game.miner?.status
          if (wasPlaying && (status === 'won' || status === 'lost')) {
            completed = 'miner'
            won = status === 'won'
          }
        }
      }
      if (!authPool && completed) {
        const candidates = completed === 'miner' ? minerRoundAchievements(game.miner) : cupsRoundAchievements(won)
        const wins = candidates.length > 0 ? statsAchievements([{ game: completed, wins: 1 }]) : []
        for (const id of [...candidates, ...wins]) {
          if (!localSet.has(id)) { localSet.add(id); localUnlocked.push(id) }
        }
      }
      if (action.type !== 'load') {
        await tx.saveSolo(owner, { version: commandVersion, game, cupsGame: state.cupsGame, achievements: [...localSet] })
      }
      if (completed) await recordGameStats(tx, state, completed, 'solo', won)
      return { state, game, localUnlocked, commandVersion }
    })
    return {
      commandVersion, game: cardView(game),
      cupsGame: state.cupsGame,
      ...(localUnlocked.length ? { unlockedAchievements: localUnlocked } : {}),
    }
  })
  handle('create', createSchema, async ({ recoveryToken, listed, registeredOnly, password, mode, rules, arcadeRules, bots, autoStart, ...profile }) => {
    const account = socket.data.authUser as {id:string;username:string|null;role:string}|undefined
    if (!isPlayableAccount(account,requirePlayerAccount)) throw new GameError('Увійдіть або зареєструйтеся, щоб створити кімнату й грати.')
    if (requirePlayerAccount && !account?.username) throw new GameError('Спершу збережіть у профілі унікальний нікнейм.')
    if (registeredOnly && !isPlayableAccount(account)) throw new GameError('Щоб обмежити доступ, увійдіть в акаунт із нікнеймом.')
    if (mode && mode !== 'board' && rules?.miniGames === false) throw new GameError('Для обраного режиму ввімкніть мініігри.')
    if(account?.role==='user' && account.username) profile.name=account.username
    if(!account?.username && await nicknameTaken(profile.name,account?.id ?? null)) throw new GameError('Цей нікнейм уже використовує інший гравець. Виберіть інший.')
    const passwordHash = password ? await hashRoomPassword(password) : undefined
    if (passwordHash) await refreshAccount()
    if (!socket.connected) throw new GameError('З’єднання перервано.')
    const member = await write(async tx => {
      let code: string
      do {
        code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('')
      } while (await tx.get(code))
      const player = playerFor(randomUUID(), profile)
      if (account) player.accountId=account.id
      const now = Date.now()
      const room = createRoom(code, player, now)
      if (rules) room.rules = rules
      if (arcadeRules) room.arcadeRules = arcadeRules
      room.listed = listed === true
      room.registeredOnly = registeredOnly === true
      if (passwordHash) room.passwordHash = passwordHash
      if (bots?.length) {
        for (const spec of bots) addBotToRoom(room, spec.difficulty, spec.profile, now)
        if (autoStart && room.players.length >= 2) {
          player.ready = true
          applyAction(room, player.id, { type: 'start' }, now, new Set([...onlineForRoom(room), player.id]))
        }
      }
      return mint(tx, room, player.id, player.name, null, recoveryToken)
    })
    await bind(socket, member.hash, member.identity, member.room, mode)
    return member.session
  }, 500)
  handle('usedColors', codeSchema, async code => {
    const room = await store.get(code)
    if (!room || room.passwordHash || (room.registeredOnly && !isPlayableAccount(socket.data.authUser))) return []
    return room.players.map(player => player.color)
  }, 150)
  handle('listing', z.boolean(), async listed => {
    const member = await identity()
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      if (state.host !== member.player) throw new GameError('Видимість лобі змінює організатор.')
      if (state.status !== 'lobby') throw new GameError('Налаштування закриті після старту.')
      applyAction(state, state.host, { type:'rules', rules:state.rules, access:{ listed, registeredOnly:!!state.registeredOnly } }, Date.now())
      await tx.save(state)
      return state
    })
    await broadcast(room)
  })
  handle('arcadeRules', arcadeRulesSchema, async rules => {
    const member=await identity()
    const room=await write(async tx => {
      const state = await lockedRoom(tx, member)
      if(state.host!==member.player) throw new GameError('Додаткові правила змінює організатор.')
      if (state.status !== 'lobby') throw new GameError('Налаштування закриті після старту.')
      requireMiniGames(state)
      applyAction(state, state.host, { type:'rules', rules:state.rules, arcadeRules:rules }, Date.now())
      await tx.save(state)
      return state
    })
    await broadcast(room)
  })
  handle('join', joinSchema, async ({ recoveryToken, code, profile, mode, spectator, fromList, autoColor, password, inviteId }) => {
    const account = socket.data.authUser as {id:string;username:string|null;role:string}|undefined
    if(!spectator && !isPlayableAccount(account,requirePlayerAccount)) throw new GameError('Увійдіть або зареєструйтеся, щоб приєднатися й грати.')
    if(account?.role==='user' && !account.username && !spectator) throw new GameError('Спершу збережіть у профілі унікальний нікнейм.')
    if (account?.role==='user' && account.username) profile.name=account.username
    if(!spectator && !account?.username && await nicknameTaken(profile.name,null,code)) throw new GameError('Цей нікнейм уже використовує інший гравець. Виберіть інший.')
    // Do expensive work before taking a database connection or SQLite write lock.
    // The transaction below must still validate the exact credential we checked.
    let verifiedHash: string | undefined
    if (!inviteId) {
      const preview = await store.get(code)
      if (preview?.passwordHash) {
        if (!allowProtectedJoin(code, socket.id, accountId))
          throw new GameError('Забагато спроб входу. Спробуйте за хвилину.')
        if (!password || !await verifyRoomPassword(password, preview.passwordHash))
          throw new GameError('Пароль кімнати неправильний.')
        verifiedHash = preview.passwordHash
        await refreshAccount()
      }
    }
    const inviteDb = authPool as unknown as AuthDatabase | null
    const inviteUser = account?.role === 'user' ? account.id : null
    const reservation = !usePostgres && inviteId && inviteDb && inviteUser
      ? await claimRoomInvite(inviteDb, inviteUser, inviteId, code) : null
    let member: Awaited<ReturnType<typeof mint>>
    try {
      if (!socket.connected) throw new GameError('З’єднання перервано.')
      member = await write(async tx => {
        const room = requireValue(await tx.get(code), 'Кімнату не знайдено. Перевірте код.')
        const invited = 'db' in tx && inviteId && inviteUser
          ? await claimRoomInvite(tx.db,inviteUser,inviteId,code) : reservation
        if (inviteId && !invited) throw new GameError('Запрошення більше недоступне.')
        if (!invited && room.passwordHash !== verifiedHash) throw new GameError('Пароль кімнати неправильний.')
        if (room.registeredOnly && !isPlayableAccount(account)) throw new GameError('До цієї кімнати можуть приєднатися лише зареєстровані гравці з нікнеймом.')
        if (fromList && (!room.listed || room.status === 'finished' || !onlinePlayers(code).size))
          throw new GameError('Лобі вже недоступне. Виберіть інше зі списку.')
        if (mode && mode !== 'board') requireMiniGames(room)
        if (spectator) {
          if (!room.rules.allowSpectators) throw new GameError('Організатор вимкнув перегляд.')
          if (roomSockets(code).filter(item => !item.data.identity?.player).length >= maxSpectators) throw new GameError('Досягнуто ліміту глядачів.')
          return mint(tx, room, null, profile.name, account?.id ?? null, recoveryToken)
        }
        const watch = room.rules.allowSpectators ? ' Підключіться як глядач.' : ''
        if (room.status !== 'lobby') throw new GameError('Партія вже почалася.' + watch)
        if (room.players.length >= room.rules.maxPlayers) throw new GameError('Усі місця зайняті.' + watch)
        if (account?.role==='user' && room.players.some(player=>player.accountId===account.id && !player.withdrawn)) throw new GameError('Ваш акаунт уже є в цій кімнаті.')
        const occupied = new Set(room.players.map(player => player.color))
        if (occupied.has(profile.color)) {
          if (!fromList && !autoColor) throw new GameError('Цей колір зайнятий. Виберіть інший.')
          profile.color = [0,1,2,3,4,5].find(color => !occupied.has(color))!
        }
        const player = playerFor(randomUUID(), profile)
        if (account) player.accountId=account.id
        room.players.push(player)
        if (room.players.length === 1) room.host = player.id
        log(room, `${player.name} приєднується до кімнати.`, 'room', Date.now())
        return mint(tx, room, player.id, player.name, null, recoveryToken)
      })
    } catch (error) {
      if (!usePostgres && reservation && inviteId && inviteDb && inviteUser) await releaseRoomInvite(inviteDb, inviteUser, inviteId, code, reservation)
      throw error
    }
    await bind(socket, member.hash, member.identity, member.room, mode)
    return member.session
  }, 500)
  handle('resume', resumeSchema, async token => {
    const hash = digest(token)
    const member = requireValue(await store.session(hash), 'Сесію не знайдено.')
    const savedRoom=await store.get(member.code)
    const account=socket.data.authUser as {id?:string;role?:string}|undefined
    if(member.player && !isPlayableAccount(account,requirePlayerAccount || !!member.accountId,member.accountId))
      throw new GameError('Увійдіть у свій зареєстрований акаунт, щоб повернутися до гри.')
    if((member.accountId && account?.id !== member.accountId) || (savedRoom?.registeredOnly && !isPlayableAccount(account,true,member.accountId)))
      throw new GameError('Ця кімната доступна лише після входу в зареєстрований акаунт.')
    const room = await write(async tx => {
      const state = requireValue(await tx.get(member.code), 'Кімнату не знайдено.')
      requireValue(await tx.session(hash), 'Сесію не знайдено.')
      if (!member.player && !state.rules.allowSpectators) throw new GameError('Організатор вимкнув перегляд.')
      if (state.registeredOnly && !isPlayableAccount(account, true, member.accountId)) throw new GameError('Потрібен відповідний акаунт.')
      const now = Date.now()
      let adjusted = false
      if (member.player && !onlinePlayers(member.code).size) {
        for (const table of [state.poker,state.blackjack,state.durak]) {
          if (table?.hand?.deadline && table.hand.deadline<=now && !('pendingCheat' in table.hand && table.hand.pendingCheat)) {
            table.hand.deadline = now + 60000
            adjusted = true
          }
        }
      }
      if (member.player && onlinePlayers(member.code).size === 0 && state.deadline !== null && state.deadline <= now) {
        state.deadline = now + 1000 * (state.phase === 'auction' ? state.rules.auctionSeconds : state.rules.turnSeconds)
        adjusted = true
      }
      if (adjusted) await tx.save(state)
      return state
    })
    await bind(socket, hash, member, room)
    return { code: member.code, token, playerId: member.player } satisfies Session
  })
  handle('mode', modeSchema, async mode => {
    const member = await identity()
    if (mode !== 'board') requireMiniGames(requireValue(await store.get(member.code), 'Кімнату не знайдено.'))
    if (socket.data.mode === mode && (mode !== 'roulette' || (await store.get(member.code))?.rouletteGame?.pending)) return
    socket.data.mode = mode
    const room = (mode === 'roulette' ? await startRouletteIfActive(member.code) : undefined) ?? await store.get(member.code)
    if (room) await broadcast(room)
  })
  handle('detach', z.null(), () => detach(socket))
  handle('leave', z.null(), async () => {
    const member = await identity()
    const hash = socket.data.hash as string
    await write(async tx => {
      const room = await lockedRoom(tx, member)
      if (member.player) {
        const now = Date.now()
        if (room.rouletteGame?.pending?.bets.some(bet => bet.player === member.player))
          throw new GameError('Дочекайтеся результату рулетки перед виходом.')
        const wasFinished = room.status === 'finished'
        const tables = ['poker','blackjack','durak'] as const
        const hands = tables.map(game => ({game,deadline:room[game]?.hand?.deadline}))
        withdrawPlayer(room, member.player, onlineForRoom(room), now)
        resolveDepartures(room, now)
        await tx.save(room)
        // A departure can settle several independent hands in the same commit.
        for (const {game,deadline} of hands)
          if (handFinished(deadline,room[game]?.hand)) await recordGameStats(tx,room,game)
        if (!wasFinished && room.status === 'finished') await recordGameStats(tx,room,'board')
      }
      await tx.removeSession(hash)
    })
    for (const connection of roomSockets(member.code)) if (connection.data.hash === hash) {
      if (connection !== socket) connection.emit('left', member.code)
      await detach(connection)
    }
  })
  handle('action', actionSchema, async action => {
    const member = await identity()
    const player = requireValue(member.player, 'Глядачі можуть лише спостерігати й спілкуватися.')
    if(action.type==='profile') {
      const current=(await store.get(member.code))?.players.find(item=>item.id===player)
      if(current?.accountId) {
        const auth=socket.data.authUser as {id:string;username:string|null}|undefined
        if(!auth || auth.id!==current.accountId || !auth.username || action.profile.name!==auth.username)
          throw new GameError('Нікнейм акаунта змінюйте у налаштуваннях профілю.')
      } else if(current?.name.toLocaleLowerCase('uk-UA')!==action.profile.name.toLocaleLowerCase('uk-UA') && await nicknameTaken(action.profile.name,null,member.code))
        throw new GameError('Цей нікнейм уже використовує інший гравець.')
    }
    let newPasswordHash: string | undefined
    if (action.type === 'rules' && action.access?.password) {
      const current = await store.get(member.code)
      if (!current || current.status !== 'lobby' || current.host !== player)
        throw new GameError('Пароль змінює організатор у лобі.')
      newPasswordHash = await hashRoomPassword(action.access.password)
      await refreshAccount()
    }
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      const wasFinished=state.status==='finished'
      if (action.type === 'rules' && state.status === 'lobby') {
        if (player !== state.host) throw new GameError('Правила налаштовує організатор.')
        const hasViewers = roomSockets(state.code).some(s => !s.data.identity?.player)
        if (!action.rules.allowSpectators && hasViewers)
          throw new GameError('Спочатку дочекайтеся виходу глядачів.')
        if (action.access?.registeredOnly && !state.registeredOnly && (hasViewers || state.players.some(p => !isBot(p) && !p.accountId)))
          throw new GameError('Для обмеження доступу потрібні акаунти всіх гравців і вихід глядачів.')
      }
      if ((action.type === 'ready' || action.type === 'rules') && command && state.settingsRevision && action.revision === undefined)
        throw new GameError('Правила змінилися. Оновіть сторінку та перевірте налаштування.')
      const revokeViewers = action.type === 'rules' && (
        !!newPasswordHash || (!action.rules.allowSpectators && state.rules.allowSpectators)
        || (action.access?.registeredOnly && !state.registeredOnly))
      applyAction(state, player, action, Date.now(), onlineForRoom(state))
      if (action.type === 'rules' && action.access?.password !== undefined) {
        if (action.access.password === null) delete state.passwordHash
        else state.passwordHash = requireValue(newPasswordHash, 'Не вдалося зберегти пароль.')
      }
      if (revokeViewers) {
        await tx.removeSpectators(state.code)
        tx.afterCommit(() => {
          for (const viewer of roomSockets(state.code)) {
            if (viewer.data.identity?.player) continue
            viewer.emit('left', state.code)
            void detach(viewer).catch(() => viewer.conn.close())
          }
        })
      }
      const completed=!wasFinished && state.status==='finished'
      if (action.type === 'removeOffline') {
        if (state.rouletteGame?.pending?.bets.some(bet => bet.player === action.id))
          throw new GameError('Дочекайтеся результату рулетки.')
        removePokerPlayer(state,action.id)
        removePokerPlayer(state,action.id,'blackjack')
        removePokerPlayer(state,action.id,'durak')
        await tx.removePlayerSession(state.code, action.id)
        if (state.cardGames) delete state.cardGames[action.id]
      }
      await tx.save(state)
      if (completed) await recordGameStats(tx,state,'board')
      return state
    })
    await broadcast(room)
  })
  async function tableMove<T>(game:'durak'|'poker'|'blackjack',action:T, play:(state:RoomState,player:string,action:T,online:Set<string>,now:number)=>void) {
    const member = await identity()
    const player = requireValue(member.player, 'Глядачі не беруть участі у роздачі.')
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      const now = Date.now()
      requireMiniGames(state)
      const previousHand = state[game]?.hand
      const beforeDeadline = previousHand?.deadline
      play(state,player,action,onlinePlayers(state.code),now)
      resolveDepartures(state, now)
      refreshSeats(state)
      const hand = state[game]?.hand
      const completed = handFinished(beforeDeadline,hand) || (hand !== previousHand && hand?.deadline === null && hand.turn === -1)
      await tx.save(state)
      if (completed) await recordGameStats(tx,state,game)
      return state
    })
    await broadcast(room)
  }
  handle('durak', durakSchema, action => tableMove('durak',action,durakAction))
  handle('blackjack', blackjackSchema, action => tableMove('blackjack',action,blackjackAction))
  handle('poker', pokerSchema, action => tableMove('poker',action,pokerAction))
  handle('roulette', rouletteSchema, async action => {
    const member = await identity()
    const player = requireValue(member.player, 'Глядачі не беруть участі у грі.')
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      requireMiniGames(state)
      confirmRouletteBet(state, player, action)
      refreshSeats(state)
      await tx.save(state)
      return state
    })
    await broadcast(room)
  })
  handle('cups', cupsSchema, async action => {
    const member = await identity()
    const player = requireValue(member.player, 'Глядачі не беруть участі у грі.')
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      requireMiniGames(state)
      const outcome = applyCupsAction(state, player, action)
      refreshSeats(state)
      await tx.save(state)
      if (outcome.type === 'pick') await recordGameStats(tx,state,'cups',player,outcome.won)
      return state
    })
    await broadcast(room)
  })
  handle('cardAction', cardActionSchema, async action => {
    const member = await identity()
    const player = requireValue(member.player, 'Глядачі не можуть грати в карти.')
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      requireMiniGames(state)
      const before=state.cardGames?.[player]?.miner?.status
      applyCardAction(state, player, action)
      const after=state.cardGames?.[player]?.miner?.status
      const completed=before==='playing' && (after==='won' || after==='lost')
      refreshSeats(state)
      await tx.save(state)
      if (completed) await recordGameStats(tx,state,'miner',player)
      return state
    })
    await broadcast(room)
  })
  handle('chat', chatSchema, async message => {
    const member = await identity()
    const room = await write(async tx => {
      const state = await lockedRoom(tx, member)
      const player = state.players.find(item => item.id === member.player)
      const content = typeof message==='string' ? {text:message} : {sticker:message.sticker,text:stickerCaption(message.sticker)}
      state.chat.push({ id: ++state.sequence, at: Date.now(), name: player?.name ?? member.name, color: player?.color ?? null, ...content })
      await tx.save(state)
      return state
    })
    await broadcast(room)
  }, 350)
  handle('history', historySchema, async ({ channel, before }) => {
    const member = await identity()
    return channel === 'log' ? publicHistory(member.code, before) : store.history(member.code, channel, before, historyLimit)
  }, 180)
  socket.on('disconnect', () => { void detach(socket).catch(() => console.warn('Не вдалося оновити присутність.')) })
})

function loopbackBusy(candidate: number, host: string) {
  return new Promise<boolean>(resolve => {
    const socket = createConnection({ host, port: candidate })
    function finish(busy: boolean) {
      socket.destroy()
      resolve(busy)
    }
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.setTimeout(750, () => finish(true))
  })
}

function bindPort(candidate: number) {
  return new Promise<void>((resolve, reject) => {
    function onError(error: NodeJS.ErrnoException) {
      http.off('listening', onListen)
      reject(error)
    }
    function onListen() {
      http.off('error', onError)
      resolve()
    }
    http.once('error', onError)
    http.once('listening', onListen)
    http.listen(candidate, '0.0.0.0')
  })
}

async function existingGame(candidate: number): Promise<'same' | 'different' | false> {
  const root = `http://127.0.0.1:${candidate}`
  const options = { signal: AbortSignal.timeout(1500), redirect: 'error' as const }
  try {
    const health = await fetch(root + '/api/info', options)
    if (!health.ok || !health.headers.get('content-type')?.includes('application/json')) return false
    const info: unknown = await health.json()
    if (!info || typeof info !== 'object') return false
    if ('game' in info) {
      if (info.game !== 'kvartal') return false
      return 'build' in info && info.build === currentBuild() ? 'same' : 'different'
    }
    // Earlier releases exposed only the address list on this endpoint.
    if (!('local' in info) || !Array.isArray(info.local)) return false
    const home = await fetch(root, options)
    return home.ok && (await home.text()).includes('<title>Квартал — міська стратегія</title>') ? 'different' : false
  } catch {
    return false
  }
}

async function tryPort(candidate: number) {
  // A wildcard IPv4 bind can succeed alongside a loopback-only listener on
  // Windows. The browser may then hit that other process via localhost.
  const [ipv4, ipv6] = await Promise.all([
    loopbackBusy(candidate, '127.0.0.1'), loopbackBusy(candidate, '::1'),
  ])
  if (ipv6) return false // This server only listens on IPv4.
  if (ipv4) return existingGame(candidate)
  try {
    await bindPort(candidate)
    return 'started' as const
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    return existingGame(candidate)
  }
}

function announce(reused: boolean) {
  const address = `http://localhost:${port}`
  console.log(reused ? `\nКВАРТАЛ уже працює  ·  ${address}` : `\nКВАРТАЛ  ·  ${address}`)
  for (const local of localAddresses(port)) console.log(`Локальна мережа  ·  ${local}`)
  if (!reused) console.log('Збереження  ·  ' + (usePostgres ? 'PostgreSQL' : dbPath))
  console.log('')
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const open = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', address], {
      stdio: 'ignore', windowsHide: true, detached: true,
    })
    open.on('error', () => console.log('Відкрийте посилання у браузері  ·  ' + address))
    open.unref()
  }
}

async function start() {
  const autoPort = process.env.PORT === undefined
  const lastPort = autoPort ? defaultPort + 10 : requestedPort
  const portFile = dbPath + '.port'
  // When the original port becomes available again, a second click should
  // still return to the server hosting the active room on a fallback port.
  if (autoPort && existsSync(portFile)) {
    const previous = Number(readFileSync(portFile, 'utf8'))
    if (Number.isInteger(previous) && previous > defaultPort && previous <= lastPort
        && await existingGame(previous) === 'same' && !await loopbackBusy(previous, '::1')) {
      port = previous
      announce(true)
      return false
    }
  }
  for (port = requestedPort; port <= lastPort; port++) {
    try {
      const existing = await tryPort(port)
      if (existing === 'same') {
        announce(true)
        return false
      }
      if (existing !== 'started') {
        const reason = existing === 'different' ? `На порту ${port} працює інша версія «Кварталу».` : `Порт ${port} зайнято іншою програмою.`
        if (port === lastPort) {
          console.error(reason + ' Звільніть порт або змініть PORT.')
          process.exitCode = 1
          return false
        }
        console.log(reason + ` Перевіряємо порт ${port + 1}.`)
        continue
      }
      if (autoPort && (port !== defaultPort || existsSync(portFile))) {
        try { writeFileSync(portFile, String(port)) }
        catch { console.warn('Не вдалося записати порт для повторного запуску.') }
      }
      announce(false)
      return true
    } catch (error) {
      console.error(`Не вдалося запустити сервер на порту ${port}. ${(error as Error).message}`)
      process.exitCode = 1
      return false
    }
  }
  console.error(`Не вдалося знайти вільний порт. Змініть PORT або звільніть порт ${requestedPort}.`)
  process.exitCode = 1
  return false
}

if (await start()) {
  async function processTimers() {
    const now = Date.now()
    releaseIdleRooms(now)
    for (const code of store.due(now, code => onlinePlayers(code).size > 0)) {
      const hasSockets = roomSockets(code).length > 0
      const online = onlinePlayers(code).size > 0
      const rouletteActive = hasRouletteViewers(code)
      try {
        const updated = await write(async tx => {
          const state = await tx.get(code)
          if (!state) return undefined
          const hadPending = Boolean(state.rouletteGame?.pending)
          const spin = settleRoulette(state, now, undefined, state.rules.miniGames && rouletteActive)
          for (const pay of spin?.results ?? []) {
            const seat = state.players.find(item => item.id === pay.player)
            const extras = new Map<string, AchievementId[]>()
            if (seat?.accountId) extras.set(seat.accountId, roulettePaymentAchievements(pay))
            await recordGameStats(tx,state, 'roulette', pay.player, pay.payout > pay.stake, extras)
          }
          const clearedIdleRoulette = hadPending && !state.rouletteGame?.pending && !spin
          if (!online) {
            if (!spin && !clearedIdleRoulette) return undefined
            await tx.save(state)
            return state
          }
          const before = { poker: state.poker?.hand?.deadline, blackjack: state.blackjack?.hand?.deadline, durak: state.durak?.hand?.deadline }
          const wasFinished = state.status === 'finished'
          const bjChanged = blackjackTick(state, now)
          const dChanged = durakTick(state, now)
          const changed = pokerTick(state, now) || bjChanged || dChanged
          const boardChanged = tick(state, now)
          if (!boardChanged && !changed && !spin && !clearedIdleRoulette) return undefined
          if (changed) resolveDepartures(state, now)
          const completedGames: GameMode[] = []
          if (handFinished(before.poker, state.poker?.hand)) completedGames.push('poker')
          if (handFinished(before.blackjack, state.blackjack?.hand)) completedGames.push('blackjack')
          if (handFinished(before.durak, state.durak?.hand)) completedGames.push('durak')
          if (!wasFinished && state.status === 'finished') completedGames.push('board')
          for (const game of completedGames) await recordGameStats(tx,state,game)
          await tx.save(state)
          return state
        })
        if (updated) {
          if (hasSockets) await broadcast(updated)
        }
      } catch (error) {
        console.error('Помилка таймера кімнати.')
      }
    }
    const dueBots: string[] = []
    for (const [code, at] of botSchedule) {
      if (at <= now) dueBots.push(code)
    }
    for (const code of dueBots) {
      botSchedule.delete(code)
      if (!onlinePlayers(code).size) continue
      try {
        const updated = await write(async tx => {
          const state = await tx.get(code)
          if (!state || state.status !== 'playing' || !state.players.some(isBot)) return undefined
          const stepped = stepBot(state, Date.now(), onlineForRoom(state), getBotMemory(code))
          if (!stepped) return undefined
          await tx.save(state)
          if ((state as RoomState).status === 'finished') await recordGameStats(tx, state, 'board')
          return state
        })
        if (updated) await broadcast(updated)
      } catch (error) {
        console.error('Помилка ходу бота.')
      }
    }
  }
  const tickIntervalMs = (() => {
    const botOverride = Number(process.env.KVARTAL_BOT_DELAY_MS)
    if (Number.isFinite(botOverride) && botOverride > 0 && botOverride < 300) return Math.max(20, botOverride)
    return 300
  })()
  let ticking = false
  const timer = setInterval(() => {
    if (ticking) return
    ticking = true
    void processTimers().catch(() => console.warn('Таймери тимчасово недоступні.')).finally(() => { ticking = false })
  }, tickIntervalMs)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      clearInterval(timer)
      void io.close(async () => { await store.close(); process.exit(0) })
    })
  }
} else {
  await store.close()
}
