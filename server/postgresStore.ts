import { DatabaseSync } from 'node:sqlite'
import { decodeRoom, encodeRoom, roomDeadline, type SoloState } from './store.ts'
import type { Entry, Message, RoomState } from '../shared/protocol.ts'

type Sql = { query(sql: string, values?: unknown[]): Promise<{rows: Record<string, any>[]}> }
type GamePool = Sql & {
  connect(): Promise<Sql & {release(): void}>
  end(): Promise<void>
}
type SessionRow = { code: string; player: string | null; name: string; accountId: string | null }

export const gameSchema = `
  CREATE TABLE IF NOT EXISTS kvartal_game_rooms (
    code text PRIMARY KEY, state text NOT NULL, deadline bigint
  );
  CREATE TABLE IF NOT EXISTS kvartal_game_sessions (
    hash text PRIMARY KEY, code text NOT NULL REFERENCES kvartal_game_rooms(code),
    player text, name text NOT NULL, account_id text
  );
  CREATE INDEX IF NOT EXISTS kvartal_game_sessions_room ON kvartal_game_sessions(code,player);
  CREATE TABLE IF NOT EXISTS kvartal_game_history (
    code text NOT NULL REFERENCES kvartal_game_rooms(code), id bigint NOT NULL,
    channel text NOT NULL, payload text NOT NULL, PRIMARY KEY(code,id)
  );
  CREATE INDEX IF NOT EXISTS kvartal_game_history_channel ON kvartal_game_history(code,channel,id);
  CREATE TABLE IF NOT EXISTS kvartal_game_solo (owner text PRIMARY KEY, state text NOT NULL);
  CREATE TABLE IF NOT EXISTS kvartal_game_imports (source text PRIMARY KEY, imported_at timestamptz DEFAULT now());
`

// Production reads go directly to PostgreSQL. Lock the current snapshot before applying game rules.
export function gameQueries(db: Sql, locked = false, observe?: (room: RoomState) => void) {
  const lock = locked ? ' FOR UPDATE' : ''
  const loaded = new Set<string>()
  return {
    db,
    async get(code: string) {
      const {rows} = await db.query('SELECT state FROM kvartal_game_rooms WHERE code=$1' + lock, [code])
      if (!rows.length) return
      if (locked) loaded.add(code)
      const room = decodeRoom(rows[0].state)
      observe?.(room)
      return room
    },
    async save(room: RoomState) {
      room.version = (room.version ?? 0) + 1
      const {state, deadline} = encodeRoom(room)
      // A concurrently created code must fail its unique constraint, never overwrite another room.
      await db.query(loaded.has(room.code)
        ? 'UPDATE kvartal_game_rooms SET state=$2,deadline=$3 WHERE code=$1'
        : 'INSERT INTO kvartal_game_rooms(code,state,deadline) VALUES($1,$2,$3)', [room.code,state,deadline])
      loaded.add(room.code)
      observe?.(room)
      const entries = [
        ...room.logs.map(entry => [entry.id,'log',JSON.stringify(entry)]),
        ...room.chat.map(entry => [entry.id,'chat',JSON.stringify(entry)]),
      ]
      if (entries.length) await db.query(`INSERT INTO kvartal_game_history(code,id,channel,payload)
        SELECT $1,(item->>0)::bigint,item->>1,item->>2 FROM json_array_elements($2::json) item`,
        [room.code,JSON.stringify(entries)])
    },
    async history<C extends 'log' | 'chat'>(code: string, channel: C, before: number, limit: number) {
      const {rows} = await db.query(`SELECT payload FROM kvartal_game_history
        WHERE code=$1 AND channel=$2 AND id<$3 ORDER BY id DESC LIMIT $4`, [code,channel,before,limit])
      return rows.reverse().map(row => JSON.parse(row.payload) as (C extends 'log' ? Entry : Message))
    },
    async session(hash: string) {
      const {rows} = await db.query('SELECT code,player,name,account_id AS "accountId" FROM kvartal_game_sessions WHERE hash=$1',[hash])
      return rows[0] as SessionRow | undefined
    },
    async addSession(hash: string, code: string, player: string | null, name: string, accountId: string | null = null) {
      await db.query('INSERT INTO kvartal_game_sessions(hash,code,player,name,account_id) VALUES($1,$2,$3,$4,$5)',
        [hash,code,player,name,accountId])
    },
    async removeSession(hash: string) {
      await db.query('DELETE FROM kvartal_game_sessions WHERE hash=$1',[hash])
    },
    async removeSpectators(code: string) {
      await db.query('DELETE FROM kvartal_game_sessions WHERE code=$1 AND player IS NULL',[code])
    },
    async removePlayerSession(code: string, player: string) {
      await db.query('DELETE FROM kvartal_game_sessions WHERE code=$1 AND player=$2',[code,player])
    },
    async nameTaken(name: string, accountId: string | null = null, code?: string) {
      if (!accountId && !code) return false
      const {rows} = await db.query(`SELECT 1 FROM kvartal_game_sessions WHERE lower(name)=lower($1)
        AND ${accountId ? 'account_id<>$2' : 'code=$2'} LIMIT 1`, [name.trim(),accountId ?? code])
      return rows.length > 0
    },
    async solo(owner: string): Promise<SoloState> {
      if (locked) await db.query(`INSERT INTO kvartal_game_solo(owner,state) VALUES($1,$2)
        ON CONFLICT(owner) DO NOTHING`,[owner,JSON.stringify({game:{balance:1000}})])
      const {rows} = await db.query('SELECT state FROM kvartal_game_solo WHERE owner=$1' + lock,[owner])
      return rows.length ? JSON.parse(rows[0].state) : {game:{balance:1000}}
    },
    async saveSolo(owner: string, state: SoloState) {
      await db.query('UPDATE kvartal_game_solo SET state=$2 WHERE owner=$1',[owner,JSON.stringify(state)])
    },
  }
}

export async function postgresStore(pool: GamePool, legacyPath?: string) {
  await pool.query(gameSchema)
  // Wake only for live tables or a pending roulette payout. Idle games must not
  // keep a serverless database awake with an unconditional poll every 300 ms.
  const deadlines = new Map<string, {at: number; roulette?: number}>()
  if (legacyPath) await write(tx => importLegacyGames(tx.db, legacyPath))
  const pending = await pool.query(`SELECT code,deadline,state::json->'rouletteGame'->'pending'->>'deadline' AS wheel
    FROM kvartal_game_rooms WHERE deadline IS NOT NULL`)
  for (const row of pending.rows) {
    deadlines.set(row.code,{at:Number(row.deadline),roulette:row.wheel ? Number(row.wheel) : undefined})
  }
  function schedule(room: RoomState) {
    const deadline = roomDeadline(room)
    if (deadline === null) deadlines.delete(room.code)
    else deadlines.set(room.code,{at:deadline,roulette:room.rouletteGame?.pending?.deadline})
  }
  async function write<T>(work: (tx: ReturnType<typeof gameQueries>) => Promise<T>) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const touched = new Map<string,RoomState>()
      const result = await work(gameQueries(client,true,room => touched.set(room.code,room)))
      await client.query('COMMIT')
      for (const room of touched.values()) schedule(room)
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
  return {
    ...gameQueries(pool),
    write,
    due(now: number, active: (code: string) => boolean) {
      const ready: string[] = []
      for (const [code, timer] of deadlines) {
        if (timer.at <= now && (active(code) || (timer.roulette ?? Infinity) <= now)) ready.push(code)
      }
      return ready
    },
    close: () => pool.end(),
  }
}

// Run inside a PostgreSQL transaction, with the old server stopped. Reject conflicts as a unit.
async function importLegacyGames(db: Sql, path: string) {
  const marker = await db.query(`INSERT INTO kvartal_game_imports(source) VALUES('sqlite-v1')
    ON CONFLICT DO NOTHING RETURNING source`)
  if (!marker.rows.length) return false
  const source = new DatabaseSync(path, {readOnly:true})
  try {
    source.exec('BEGIN')
    for (const row of source.prepare('SELECT * FROM rooms').iterate()) {
      const room = decodeRoom(String(row.state))
      if (room.code !== row.code) throw new Error('Код кімнати не збігається зі збереженням.')
      await db.query('INSERT INTO kvartal_game_rooms(code,state,deadline) VALUES($1,$2,$3)',[row.code,row.state,encodeRoom(room).deadline])
    }
    for (const row of source.prepare('SELECT * FROM sessions').iterate()) {
      await db.query('INSERT INTO kvartal_game_sessions(hash,code,player,name,account_id) VALUES($1,$2,$3,$4,$5)',
        [row.hash,row.code,row.player,row.name,row.account_id ?? null])
    }
    for (const row of source.prepare('SELECT * FROM history').iterate()) {
      await db.query('INSERT INTO kvartal_game_history(code,id,channel,payload) VALUES($1,$2,$3,$4)',
        [row.code,row.id,row.channel,row.payload])
    }
    if (source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_games'").get()) {
      for (const row of source.prepare('SELECT * FROM solo_games').iterate()) {
        JSON.parse(String(row.state))
        await db.query('INSERT INTO kvartal_game_solo(owner,state) VALUES($1,$2)',[row.owner,row.state])
      }
    }
    return true
  } finally {
    source.close()
  }
}
