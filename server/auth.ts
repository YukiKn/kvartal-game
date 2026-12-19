import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import express, { type Request, type Response } from 'express'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'

const sessionHours = 24 * 30
const cookieName = 'kvartal_auth'
const emailSchema = z.string().trim().email().max(254)
const firebaseTokenSchema = z.object({ idToken: z.string().min(100).max(4096) }).strict()
const adminLoginSchema = z.object({ username: z.string().trim().min(3).max(32), password: z.string().min(1).max(128) }).strict()

export type AuthRole = 'user' | 'admin'
export type AuthUser = { id: string; email: string | null; username: string | null; role: AuthRole }
export type FirebaseIdentity = { uid: string; email: string; emailVerified: boolean }
type QueryResult = { rows: any[]; rowCount?: number | null }
export type AuthDatabase = { query(sql: string, values?: any[]): Promise<QueryResult> }

type AuthOptions = {
  db?: AuthDatabase | null
  ready: () => boolean | Promise<boolean>
  firebaseApiKey?: string
  firebaseAuthDomain?: string
  firebaseProjectId?: string
  firebaseAppId?: string
  verifyFirebaseIdToken?: (idToken: string) => Promise<FirebaseIdentity>
  secureCookies?: boolean
  adminUsername?: string
  adminPassword?: string
}

const hashToken = (value: string) => createHash('sha256').update(value).digest('hex')
const emailKey = (value: string) => value.trim().toLowerCase()
const firebaseJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

export async function verifyFirebaseIdToken(idToken: string, projectId: string): Promise<FirebaseIdentity> {
  const { payload } = await jwtVerify(idToken, firebaseJwks, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  })
  if (typeof payload.sub !== 'string' || payload.sub.length > 128 || typeof payload.email !== 'string') {
    throw new Error('Firebase token is missing required identity fields.')
  }
  return { uid: payload.sub, email: payload.email, emailVerified: payload.email_verified === true }
}

function derivePassword(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, { maxmem: 64 * 1024 * 1024 }, (error, key) => {
    if (error) reject(error)
    else resolve(key)
  }))
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await derivePassword(password, salt)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}

export async function verifyPassword(password: string, encoded: string | undefined) {
  const parts = encoded?.split('$')
  if (!parts || parts.length !== 3 || parts[0] !== 'scrypt') {
    await derivePassword(password, Buffer.from('kvartal-invalid-password-salt'))
    return false
  }
  let salt: Buffer
  let expected: Buffer
  try {
    salt = Buffer.from(parts[1], 'base64url')
    expected = Buffer.from(parts[2], 'base64url')
  } catch {
    await derivePassword(password, Buffer.from('kvartal-invalid-password-salt'))
    return false
  }
  if (salt.length !== 16 || expected.length !== 64) {
    await derivePassword(password, Buffer.from('kvartal-invalid-password-salt'))
    return false
  }
  const actual = await derivePassword(password, salt)
  return timingSafeEqual(actual, expected)
}

export async function initializeAuthDatabase(db: AuthDatabase, adminUsername?: string, adminPassword?: string) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS kvartal_auth_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      username TEXT UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK (role IN ('user', 'admin')),
      email_verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS kvartal_auth_verification_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS kvartal_auth_verification_expiry ON kvartal_auth_verification_tokens(expires_at);
    CREATE TABLE IF NOT EXISTS kvartal_auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS kvartal_auth_sessions_expiry ON kvartal_auth_sessions(expires_at);
    ALTER TABLE kvartal_auth_users ALTER COLUMN password_hash DROP NOT NULL;
  `)
  if (adminUsername && adminPassword) {
    const username = adminUsername.trim()
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) throw new Error('ADMIN_USERNAME must contain 3–32 letters, numbers, or underscores.')
    const passwordHash = await hashPassword(adminPassword)
    await db.query(`
      INSERT INTO kvartal_auth_users (id, username, password_hash, role, email_verified_at)
      VALUES ($1, $2, $3, 'admin', NOW())
      ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash,
        role = 'admin', email_verified_at = COALESCE(kvartal_auth_users.email_verified_at, NOW()), updated_at = NOW()
    `, [randomUUID(), username, passwordHash])
  }
}

type RateWindow = { count: number; expiresAt: number }
function createRateLimit(limit: number, windowMs: number) {
  const entries = new Map<string, RateWindow>()
  return (request: Request, response: Response, next: express.NextFunction) => {
    const now = Date.now()
    const key = request.ip || request.socket.remoteAddress || 'unknown'
    let state = entries.get(key)
    if (!state || state.expiresAt <= now) state = { count: 0, expiresAt: now + windowMs }
    state.count++
    entries.set(key, state)
    if (entries.size > 5000) for (const [ip, value] of entries) if (value.expiresAt <= now) entries.delete(ip)
    if (state.count > limit) {
      response.status(429).json({ error: 'Забагато спроб. Спробуйте пізніше.' })
      return
    }
    next()
  }
}

function cookieToken(request: Request) {
  const header = request.headers.cookie ?? ''
  for (const piece of header.split(';')) {
    const [name, ...rest] = piece.trim().split('=')
    if (name === cookieName) return rest.join('=')
  }
  return ''
}

function setSessionCookie(response: Response, token: string, secure: boolean) {
  const flags = [`${cookieName}=${token}`, `Path=/api/auth`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${sessionHours * 3600}`]
  if (secure) flags.push('Secure')
  response.setHeader('Set-Cookie', flags.join('; '))
}

function clearSessionCookie(response: Response, secure: boolean) {
  const flags = [`${cookieName}=`, 'Path=/api/auth', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  if (secure) flags.push('Secure')
  response.setHeader('Set-Cookie', flags.join('; '))
}

function validateOrigin(request: Request, response: Response, next: express.NextFunction) {
  const origin = request.get('origin')
  if (origin) {
    try {
      if (new URL(origin).host !== request.get('host')) {
        response.status(403).json({ error: 'Запит із цього сайту не дозволений.' })
        return
      }
    } catch {
      response.status(403).json({ error: 'Запит із цього сайту не дозволений.' })
      return
    }
  }
  next()
}

function publicUser(row: { id: string; email: string | null; username: string | null; role: AuthRole }): AuthUser {
  return { id: row.id, email: row.email, username: row.username, role: row.role }
}

export function createAuthRouter(options: AuthOptions) {
  const router = express.Router()
  const db = options.db ?? null
  const firebaseReady = Boolean(options.firebaseApiKey && options.firebaseAuthDomain && options.firebaseProjectId && options.firebaseAppId && options.verifyFirebaseIdToken)
  const secure = options.secureCookies === true
  const databaseAvailable = async () => Boolean(db && await options.ready())
  const registerLimit = createRateLimit(4, 15 * 60_000)
  const loginLimit = createRateLimit(8, 15 * 60_000)

  router.get('/config', async (_request, response) => {
    const ready = await databaseAvailable()
    const firebase = firebaseReady ? {
      apiKey: options.firebaseApiKey,
      authDomain: options.firebaseAuthDomain,
      projectId: options.firebaseProjectId,
      appId: options.firebaseAppId,
    } : null
    response.set('Cache-Control', 'no-store').json({ registrationEnabled: Boolean(ready && firebaseReady), adminEnabled: Boolean(ready && options.adminUsername && options.adminPassword), firebase })
  })

  router.get('/me', async (request, response) => {
    if (!db || !await options.ready()) { response.set('Cache-Control', 'no-store').json({ user: null }); return }
    try {
      const token = cookieToken(request)
      if (!token) { response.set('Cache-Control', 'no-store').json({ user: null }); return }
      const result = await db.query(`SELECT u.id, u.email, u.username, u.role
        FROM kvartal_auth_sessions s JOIN kvartal_auth_users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > NOW()`, [hashToken(token)])
      response.set('Cache-Control', 'no-store').json({ user: result.rows[0] ? publicUser(result.rows[0]) : null })
    } catch {
      response.status(503).set('Cache-Control', 'no-store').json({ user: null, error: 'Авторизація тимчасово недоступна.' })
    }
  })

  router.use(validateOrigin)

  async function findOrCreateFirebaseUser(identity: FirebaseIdentity, verified: boolean) {
    const result = await db!.query(`
      INSERT INTO kvartal_auth_users (id, email, password_hash, role, email_verified_at)
      VALUES ($1, $2, NULL, 'user', CASE WHEN $3 THEN NOW() ELSE NULL END)
      ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email,
        email_verified_at = CASE WHEN $3 THEN COALESCE(kvartal_auth_users.email_verified_at, NOW()) ELSE kvartal_auth_users.email_verified_at END,
        updated_at = NOW()
      WHERE kvartal_auth_users.role = 'user'
      RETURNING id, email, username, role
    `, [identity.uid, emailKey(identity.email), verified])
    if (result.rows[0]) return result.rows[0]
    const existing = await db!.query('SELECT id FROM kvartal_auth_users WHERE email = $1 LIMIT 1', [emailKey(identity.email)])
    if (existing.rows[0] && String(existing.rows[0].id) !== identity.uid) throw new Error('This email is already linked to another account.')
    throw new Error('The account could not be synchronized.')
  }

  router.post('/register', registerLimit, async (request, response) => {
    if (!db || !await options.ready() || !firebaseReady) { response.status(503).json({ error: 'Реєстрація ще налаштовується. Спробуйте пізніше.' }); return }
    const parsed = firebaseTokenSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Не вдалося перевірити новий акаунт.' }); return }
    try {
      const identity = await options.verifyFirebaseIdToken!(parsed.data.idToken)
      if (!emailSchema.safeParse(identity.email).success) { response.status(400).json({ error: 'Firebase не повернув коректну адресу пошти.' }); return }
      const user = await findOrCreateFirebaseUser(identity, identity.emailVerified)
      response.set('Cache-Control', 'no-store').json({ ok: true, user: publicUser(user) })
    } catch {
      response.status(401).json({ error: 'Не вдалося перевірити акаунт. Спробуйте ще раз.' })
    }
  })

  async function createSession(userId: string, response: Response) {
    const token = randomBytes(32).toString('base64url')
    await db!.query('DELETE FROM kvartal_auth_sessions WHERE expires_at <= NOW()')
    await db!.query('INSERT INTO kvartal_auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + ($3 * INTERVAL \'1 hour\'))', [hashToken(token), userId, sessionHours])
    setSessionCookie(response, token, secure)
  }

  router.post('/login', loginLimit, async (request, response) => {
    if (!db || !await options.ready() || !firebaseReady) { response.status(503).json({ error: 'Вхід тимчасово недоступний.' }); return }
    const parsed = firebaseTokenSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Не вдалося перевірити обліковий запис.' }); return }
    try {
      const identity = await options.verifyFirebaseIdToken!(parsed.data.idToken)
      if (!identity.emailVerified) { response.status(403).json({ error: 'Спершу підтвердьте електронну пошту з листа.' }); return }
      const row = await findOrCreateFirebaseUser(identity, true)
      await createSession(String(row.id), response)
      response.set('Cache-Control', 'no-store').json({ user: publicUser(row) })
    } catch {
      response.status(401).json({ error: 'Сеанс Firebase недійсний або застарів. Увійдіть ще раз.' })
    }
  })

  router.post('/admin/login', loginLimit, async (request, response) => {
    if (!db || !await options.ready() || !options.adminUsername || !options.adminPassword) { response.status(503).json({ error: 'Вхід адміністратора ще не налаштовано.' }); return }
    const parsed = adminLoginSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Перевірте логін і пароль.' }); return }
    try {
      const result = await db.query('SELECT id, email, username, role, password_hash FROM kvartal_auth_users WHERE username = $1 AND role = \'admin\' LIMIT 1', [options.adminUsername])
      const row = result.rows[0]
      const valid = await verifyPassword(parsed.data.password, row?.password_hash)
      if (!row || parsed.data.username.toLowerCase() !== String(row.username).toLowerCase() || !valid) {
        response.status(401).json({ error: 'Логін або пароль адміністратора неправильні.' }); return
      }
      await createSession(String(row.id), response)
      response.set('Cache-Control', 'no-store').json({ user: publicUser(row) })
    } catch {
      response.status(503).json({ error: 'Вхід адміністратора тимчасово недоступний.' })
    }
  })

  router.post('/logout', async (request, response) => {
    if (db && await options.ready()) {
      const token = cookieToken(request)
      if (token) try { await db.query('DELETE FROM kvartal_auth_sessions WHERE token_hash = $1', [hashToken(token)]) } catch { /* Cookie is still cleared below. */ }
    }
    clearSessionCookie(response, secure)
    response.set('Cache-Control', 'no-store').json({ ok: true })
  })

  router.get('/admin/overview', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Панель тимчасово недоступна.' }); return }
    try {
      const token = cookieToken(request)
      const session = token ? await db.query(`SELECT u.id, u.email, u.username, u.role FROM kvartal_auth_sessions s
        JOIN kvartal_auth_users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > NOW()`, [hashToken(token)]) : { rows: [] }
      if (session.rows[0]?.role !== 'admin') { response.status(403).json({ error: 'Потрібен доступ адміністратора.' }); return }
      const stats = await db.query(`SELECT COUNT(*)::int AS users, COUNT(*) FILTER (WHERE email_verified_at IS NOT NULL AND role = 'user')::int AS verified
        FROM kvartal_auth_users WHERE role = 'user'`)
      response.set('Cache-Control', 'no-store').json({ users: stats.rows[0]?.users ?? 0, verified: stats.rows[0]?.verified ?? 0 })
    } catch {
      response.status(503).json({ error: 'Панель тимчасово недоступна.' })
    }
  })

  return router
}
