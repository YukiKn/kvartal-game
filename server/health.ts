import { DatabaseSync } from 'node:sqlite'
import type { Express } from 'express'
import type { Pool } from 'pg'

export function checkSQLite(path: string) {
  // Independent read-only handle with no busy wait on the event loop.
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=0')
    db.prepare('SELECT code FROM rooms LIMIT 1').get()
  } finally { db.close() }
}

export async function checkPostgres(pool: Pick<Pool, 'connect'>, signal: AbortSignal, games=true) {
  const client = await pool.connect()
  let released = false
  function discard() {
    if (released) return
    released = true
    client.release(true)
  }
  client.once('error', discard)
  try {
    // Acquisition can finish after the HTTP deadline. Never start a late query.
    signal.throwIfAborted()
    signal.addEventListener('abort', discard, { once: true })
    const result = await client.query(`SELECT current_setting('transaction_read_only') AS readonly,
      (SELECT 1 FROM kvartal_auth_sessions LIMIT 1) AS sessions` +
      (games ? ', (SELECT 1 FROM kvartal_game_rooms LIMIT 1) AS rooms' : ''))
    if (released || result.rows[0]?.readonly !== 'off') throw new Error('Storage unavailable')
  } finally {
    client.removeListener('error',discard)
    signal.removeEventListener('abort', discard)
    if (!released) client.release()
  }
}

export function readiness(check: (signal: AbortSignal) => Promise<void>, timeout=2000, ttl=1000) {
  let active: Promise<boolean> | undefined
  let expires = 0
  let cached = false
  return () => {
    if (active) return active
    if (Date.now() < expires) return Promise.resolve(cached)
    const controller = new AbortController()
    const work = Promise.resolve().then(() => check(controller.signal)).then(() => true, () => false)
    let timer: ReturnType<typeof setTimeout>
    const deadline = new Promise<boolean>(resolve => {
      timer = setTimeout(() => { resolve(false); controller.abort() }, timeout)
    })
    active = Promise.race([work,deadline]).then(ok => {
      clearTimeout(timer)
      cached = ok
      expires = Date.now() + ttl
      return ok
    })
    // Even after timeout, share the failed result until pool acquisition drains.
    void Promise.all([active,work]).then(() => { active = undefined })
    return active
  }
}

export function healthRoutes(app: Express, ready: () => Promise<boolean>) {
  app.get('/health/live', (_req,res) => {
    res.set('Cache-Control','no-store').json({status:'live'})
  })
  app.get('/health/ready', async (_req,res) => {
    const ok = await ready()
    res.set('Cache-Control','no-store').status(ok ? 200 : 503).json({status:ok ? 'ready' : 'unavailable'})
  })
}
