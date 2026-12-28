import { DatabaseSync } from 'node:sqlite'
import { quoteValid } from '../shared/trade.ts'
import { tokenIds } from '../shared/city.ts'
import { defaultArcadeRules, defaultRules } from '../shared/protocol.ts'
import type { CardGameState, CupsGameState, Entry, Message, RoomState, RoulettePayment } from '../shared/protocol.ts'

export type SoloState = { version?: number; game: CardGameState; cupsGame?: CupsGameState; achievements?: string[] }

export function decodeRoom(serialized: string) {
  const room = JSON.parse(serialized) as RoomState
  // Return the committed stake once when migrating an unfinished solo game.
  for (const wallet of Object.values(room.cardGames ?? {})) {
    const previous = wallet as typeof wallet & Partial<Record<'poker'|'blackjack'|'durak',{status:string;bet:number}>>
    if (previous.durak?.status === 'playing') wallet.balance += previous.durak.bet
    delete previous.durak
    if (previous.blackjack?.status === 'playing') wallet.balance += previous.blackjack.bet
    delete previous.blackjack
    if (previous.poker?.status === 'playing') wallet.balance += previous.poker.bet
    delete previous.poker
  }
  // Legacy roulette history stored a single payment per spin.
  for (const spin of room.rouletteGame?.history ?? []) {
    if (Array.isArray(spin.results)) continue
    const { player, kind, value, stake, payout } = spin as unknown as RoulettePayment
    spin.results = [{ player, kind, value, stake, payout }]
  }
  room.turnNumber ??= room.status === 'playing' ? 1 : 0
  room.arcadeRules ??= { ...defaultArcadeRules }
  room.registeredOnly ??= false
  room.rules = { ...defaultRules, ...room.rules }
  room.roulette ??= null
  room.rouletteUsed ??= false
  room.pendingDeck ??= null
  if (typeof room.card?.deck !== 'number') room.card = null
  room.roller ??= null
  room.rentCharge ??= null
  room.builtThisTurn ??= false
  for (const player of room.players) {
    player.token ??= tokenIds[player.color] ?? tokenIds[0]
    player.lapsCompleted ??= 0
    if ('rentBonus' in player) delete player.rentBonus
  }
  for (const asset of Object.values(room.assets)) {
    if (!asset.mortgaged) continue
    asset.mortgagedAtTurn ??= room.turnNumber
    // Legacy saves without a deadline used six full table turns.
    asset.mortgageReleaseTurn ??= asset.mortgagedAtTurn + 7
  }
  // Do not silently reprice legacy asset offers.
  room.trades = (room.trades ?? []).filter(t => quoteValid(room.assets, t))
  return room
}

export function roomDeadline(state: RoomState) {
  const deadlines = [state.deadline, state.poker?.hand?.deadline, state.blackjack?.hand?.deadline, state.durak?.hand?.deadline, state.rouletteGame?.pending?.deadline].filter((d): d is number => d != null)
  return deadlines.length ? Math.min(...deadlines) : null
}

export function encodeRoom(room: RoomState) {
  const { logs: _logs, chat: _chat, ...state } = room
  return { state: JSON.stringify({ ...state, logs: [], chat: [] }), deadline: roomDeadline(room) }
}

export function openStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS solo_games (
      owner TEXT PRIMARY KEY,
      state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      deadline INTEGER
    );
    CREATE INDEX IF NOT EXISTS rooms_deadline ON rooms(deadline) WHERE deadline IS NOT NULL;
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY,
      code TEXT NOT NULL REFERENCES rooms(code),
      player TEXT,
      name TEXT NOT NULL,
      account_id TEXT
    );
    CREATE TABLE IF NOT EXISTS history (
      code TEXT NOT NULL REFERENCES rooms(code),
      id INTEGER NOT NULL,
      channel TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (code, id)
    );
    CREATE INDEX IF NOT EXISTS history_channel ON history(code, channel, id);
  `)
  const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]
  if (!sessionColumns.some(column => column.name === 'account_id')) db.exec('ALTER TABLE sessions ADD COLUMN account_id TEXT')
  const getSolo = db.prepare('SELECT state FROM solo_games WHERE owner = ?')
  const setSolo = db.prepare('INSERT INTO solo_games VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET state = excluded.state')
  const getRoom = db.prepare('SELECT state FROM rooms WHERE code = ?')
  const setRoom = db.prepare(`INSERT INTO rooms VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET state = excluded.state, deadline = excluded.deadline`)
  const append = db.prepare('INSERT INTO history VALUES (?, ?, ?, ?)')
  const read = db.prepare('SELECT payload FROM history WHERE code = ? AND channel = ? AND id < ? ORDER BY id DESC LIMIT ?')
  const getSession = db.prepare('SELECT code, player, name, account_id AS accountId FROM sessions WHERE hash = ?')
  const sessionInsert = db.prepare('INSERT INTO sessions (hash,code,player,name,account_id) VALUES (?,?,?,?,?)')
  const sessionDelete = db.prepare('DELETE FROM sessions WHERE hash = ?')
  const removePlayer = db.prepare('DELETE FROM sessions WHERE code = ? AND player = ?')
  const due = db.prepare('SELECT code FROM rooms WHERE deadline <= ?')
  const local = {
    close: () => db.close(),
    solo(owner: string): SoloState {
      const row = getSolo.get(owner)
      return row ? JSON.parse(String(row.state)) as SoloState : { game: { balance: 1000 } }
    },
    saveSolo(owner: string, state: SoloState) {
      setSolo.run(owner, JSON.stringify(state))
    },
    transaction<T>(fn: () => T): T {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = fn()
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    get(code: string): RoomState | undefined {
      const row = getRoom.get(code)
      if (!row) return undefined
      return decodeRoom(String(row.state))
    },
    save(room: RoomState) {
      room.version = (room.version ?? 0) + 1
      const { logs, chat } = room
      const { state, deadline } = encodeRoom(room)
      setRoom.run(room.code, state, deadline)
      for (const entry of logs) append.run(room.code, entry.id, 'log', JSON.stringify(entry))
      for (const entry of chat) append.run(room.code, entry.id, 'chat', JSON.stringify(entry))
    },
    history<C extends 'log' | 'chat'>(code: string, channel: C, before: number, limit: number) {
      return read.all(code, channel, before, limit).reverse()
        .map(row => JSON.parse(String(row.payload)) as (C extends 'log' ? Entry : Message))
    },
    session: (hash: string) => getSession.get(hash) as { code: string; player: string | null; name: string; accountId: string | null } | undefined,
    addSession: (hash: string, code: string, player: string | null, name: string, accountId: string | null = null) => sessionInsert.run(hash, code, player, name, accountId),
    nameTaken: (name: string, accountId: string | null = null, code?:string) => Boolean(accountId
      ? db.prepare('SELECT 1 FROM sessions WHERE lower(name) = lower(?) AND account_id IS NOT NULL AND account_id <> ? LIMIT 1').get(name.trim(), accountId)
      : code ? db.prepare('SELECT 1 FROM sessions WHERE lower(name) = lower(?) AND code=? LIMIT 1').get(name.trim(),code) : false),
    removePlayerSession: (code: string, player: string) => removePlayer.run(code, player),
    removeSession: (hash: string) => sessionDelete.run(hash),
    removeSpectators: (code: string) => db.prepare('DELETE FROM sessions WHERE code=? AND player IS NULL').run(code),
    due: (now: number) => due.all(now).map(row => String(row.code)),
  }
  // All SQL work in a local write runs in microtasks, without network I/O.
  let tail = Promise.resolve()
  function write<T>(work: (tx: typeof local) => Promise<T>) {
    const result = tail.then(async () => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = await work(local)
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
    tail = result.then(() => {}, () => {})
    return result
  }
  return { ...local, write }
}
