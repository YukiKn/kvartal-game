import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { deriveKey } from './passwords.ts'
import express, { type Request, type Response } from 'express'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { communityRouter, communitySchema } from './community.ts'
import { listUserAchievements } from './achievements.ts'
import { z } from 'zod'

const sessionHours = 24 * 30
const cookieName = 'kvartal_auth'
const emailSchema = z.string().trim().email().max(254)
const credentialsSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).strict()
const registrationSchema = credentialsSchema.extend({ password: z.string().min(10).max(128), username: z.string().trim().min(3).max(20).regex(/^[\p{L}\p{N}_-]+$/u) }).strict()
const usernameSchema = z.object({ username: z.string().trim().min(3).max(20).regex(/^[\p{L}\p{N}_-]+$/u) }).strict()
const friendRequestSchema = z.object({ username: z.string().trim().min(3).max(20) }).strict()
const friendResponseSchema = z.object({ friendId: z.string().min(1).max(128), accept: z.boolean() }).strict()
const inviteSchema = z.object({ code: z.string().regex(/^[A-Z0-9]{5}$/), game: z.enum(['board','durak','poker','blackjack','miner','roulette','cups']) }).strict()
const adminLoginSchema = z.object({ username: z.string().trim().min(3).max(32), password: z.string().min(1).max(128) }).strict()

export type AuthRole = 'user' | 'admin'
export type AuthUser = { id: string; email: string | null; username: string | null; role: AuthRole; usernameChangeAvailable: boolean }
export type PlayerAccount = { id?: string; username?: string | null; role?: string } | null | undefined
export type FirebaseIdentity = { uid: string; email: string; emailVerified: boolean; provider?: string; authTime?: number }
type QueryResult = { rows: any[]; rowCount?: number | null }
export type AuthDatabase = { query(sql: string, values?: any[]): Promise<QueryResult> }
type AuthPool = AuthDatabase & {
  connect?(): Promise<AuthDatabase & { release(): void }>
}

type AuthOptions = {
  db?: AuthDatabase | null
  ready: () => boolean | Promise<boolean>
  firebaseApiKey?: string
  firebaseAuthDomain?: string
  firebaseProjectId?: string
  firebaseAppId?: string
  verifyFirebaseIdToken?: (idToken: string) => Promise<FirebaseIdentity>
  firebaseRequest?: (method: string, body: Record<string, unknown>) => Promise<Record<string, unknown>>
  sessionRevoked?: (tokenHash: string) => void
  secureCookies?: boolean
  adminUsername?: string
  adminPassword?: string
  notifyCommunity?: (kind:'chat'|'profiles',id?:string)=>void
  onlineIds?: ()=>string[]
  onlineActivity?: ()=>Map<string,{game?:string}>
  notifyDirect?: (userId:string,kind?:'direct'|'direct-new'|'direct-read')=>void
  canInviteToRoom?: (userId: string, code: string) => boolean | Promise<boolean>
}

const hashToken = (value: string) => createHash('sha256').update(value).digest('hex')
const emailKey = (value: string) => value.trim().toLowerCase()
const firebaseJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

export function isPlayableAccount(account: PlayerAccount, required = true, accountId?: string | null) {
  if (!required) return true
  return account?.role === 'user' && Boolean(account.username) && (accountId === undefined || account.id === accountId)
}

class FirebaseAuthError extends Error {
  readonly code: string
  constructor(code: string) { super(code); this.code = code }
}

type FirebaseRequest = (method: string, body: Record<string, unknown>) => Promise<Record<string, unknown>>

function createFirebaseRequest(apiKey: string): FirebaseRequest {
  return async (method, body) => {
    let response: globalThis.Response
    try {
      response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': 'uk' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      })
    } catch {
      throw new FirebaseAuthError('NETWORK_ERROR')
    }
    const result = await response.json().catch(() => ({})) as { error?: { message?: string } }
    if (!response.ok) throw new FirebaseAuthError(result.error?.message?.split(' : ')[0] ?? 'UNKNOWN_ERROR')
    return result as Record<string, unknown>
  }
}

function firebaseErrorResponse(response: Response, error: unknown, action: 'register' | 'login') {
  const code = error instanceof FirebaseAuthError ? error.code
    : error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === 'EMAIL_EXISTS') { response.status(409).json({ error: 'Ця пошта вже зареєстрована. Увійдіть у профіль.' }); return }
  if (code === 'INVALID_EMAIL') { response.status(400).json({ error: 'Перевірте адресу електронної пошти.' }); return }
  if (code === 'WEAK_PASSWORD') { response.status(400).json({ error: 'Пароль має містити щонайменше 10 символів.' }); return }
  if (code === 'OPERATION_NOT_ALLOWED') { response.status(503).json({ error: 'Вхід поштою тимчасово недоступний. Спробуйте пізніше.' }); return }
  if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') { response.status(429).json({ error: 'Забагато спроб. Спробуйте трохи пізніше.' }); return }
  if (code === 'INVALID_LOGIN_CREDENTIALS' || code === 'EMAIL_NOT_FOUND' || code === 'INVALID_PASSWORD') {
    response.status(401).json({ error: 'Електронна пошта або пароль неправильні.' }); return
  }
  if (code === 'USER_DISABLED') { response.status(403).json({ error: 'Цей обліковий запис вимкнено.' }); return }
  response.status(code === 'NETWORK_ERROR' ? 503 : action === 'register' ? 502 : 401).json({
    error: code === 'NETWORK_ERROR' ? 'Сервіс входу тимчасово недоступний. Спробуйте ще раз.' : 'Не вдалося перевірити акаунт. Спробуйте ще раз.',
  })
}

export async function verifyFirebaseIdToken(idToken: string, projectId: string): Promise<FirebaseIdentity> {
  const { payload } = await jwtVerify(idToken, firebaseJwks, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'auth_time'],
  })
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128 || typeof payload.email !== 'string' || typeof payload.auth_time !== 'number') {
    throw new Error('Firebase token is missing required identity fields.')
  }
  const firebase = z.object({ sign_in_provider: z.string() }).parse(payload.firebase)
  return { uid: payload.sub, email: payload.email, emailVerified: payload.email_verified === true,
    provider: firebase.sign_in_provider, authTime: payload.auth_time }
}

function derivePassword(password: string, salt: Buffer) {
  return deriveKey(password, salt, 64)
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

export async function initializeAuthDatabase(db: AuthPool, adminUsername?: string, adminPassword?: string) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS kvartal_auth_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      username TEXT UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK (role IN ('user', 'admin')),
      username_changes INTEGER NOT NULL DEFAULT 0 CHECK (username_changes BETWEEN 0 AND 1),
      email_verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ${communitySchema}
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
    ALTER TABLE kvartal_auth_users ADD COLUMN IF NOT EXISTS username_changes INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX IF NOT EXISTS kvartal_auth_username_casefold ON kvartal_auth_users (lower(username)) WHERE username IS NOT NULL;
    CREATE TABLE IF NOT EXISTS kvartal_auth_friendships (
      user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      friend_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('pending','accepted')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id,friend_id), CHECK (user_id <> friend_id)
    );
    CREATE TABLE IF NOT EXISTS kvartal_auth_game_stats (
      user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      game TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id,game)
    );
    CREATE TABLE IF NOT EXISTS kvartal_auth_stat_events (
      event_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      game TEXT NOT NULL, won BOOLEAN NOT NULL, PRIMARY KEY (event_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS kvartal_auth_invites (
      id TEXT PRIMARY KEY,
      inviter_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      invitee_id TEXT NOT NULL REFERENCES kvartal_auth_users(id) ON DELETE CASCADE,
      room_code TEXT NOT NULL, game TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
      accepted_at TIMESTAMPTZ, joined_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (inviter_id,invitee_id,room_code)
    );
    CREATE INDEX IF NOT EXISTS kvartal_auth_invite_inbox ON kvartal_auth_invites(invitee_id,expires_at);
  `)
  if (adminUsername && adminPassword) {
    const username = adminUsername.trim()
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) throw new Error('ADMIN_USERNAME must contain 3–32 letters, numbers, or underscores.')
    const previous = (await db.query(`SELECT password_hash FROM kvartal_auth_users
      WHERE lower(username)=lower($1) AND role='admin' AND email IS NULL`, [username])).rows[0]
    const unchanged = previous && await verifyPassword(adminPassword, previous.password_hash)
    const passwordHash = unchanged ? previous.password_hash : await hashPassword(adminPassword)
    // A fresh salt on every boot would falsely signal a rotation. Compare the
    // previous credential before updating, and revoke in the same SQL statement.
    const client = await db.connect?.()
    try {
      if (client) {
        await client.query('BEGIN')
        // Wait for any guarded login, then take a new READ COMMITTED snapshot
        // for the revocation. Never perform scrypt while holding this lock.
        await client.query(`SELECT id FROM kvartal_auth_users WHERE lower(username)=lower($1)
          AND role='admin' AND email IS NULL FOR UPDATE`, [username])
      }
      const admin = await (client ?? db).query(`
      WITH owner AS (
      INSERT INTO kvartal_auth_users (id, username, password_hash, role, email_verified_at)
      VALUES ($1, $2, $3, 'admin', NOW())
      ON CONFLICT (lower(username)) WHERE username IS NOT NULL DO UPDATE
        SET username = EXCLUDED.username, password_hash = EXCLUDED.password_hash, updated_at = NOW()
        WHERE kvartal_auth_users.role = 'admin' AND kvartal_auth_users.email IS NULL
          AND kvartal_auth_users.password_hash IS NOT DISTINCT FROM $4
      RETURNING id
      ), revoked AS (
        DELETE FROM kvartal_auth_sessions WHERE user_id IN (SELECT id FROM owner) AND $5::boolean
      ) SELECT id FROM owner
      `, [randomUUID(), username, passwordHash, previous?.password_hash ?? null, !unchanged])
      if (!admin.rows.length) console.warn('Акаунт власника не оновлено через конфлікт нікнейму.')
      await client?.query('COMMIT')
    } catch (error) {
      await client?.query('ROLLBACK')
      throw error
    } finally {
      client?.release()
    }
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

export function authTokenFromCookie(header: string | undefined) {
  const cookieHeader = header ?? ''
  for (const piece of cookieHeader.split(';')) {
    const [name, ...rest] = piece.trim().split('=')
    if (name === cookieName) return rest.join('=')
  }
  return ''
}
function cookieToken(request: Request) { return authTokenFromCookie(request.headers.cookie) }

function setSessionCookie(response: Response, token: string, secure: boolean) {
  const flags = [`${cookieName}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${sessionHours * 3600}`]
  if (secure) flags.push('Secure')
  const legacy = [`${cookieName}=`, 'Path=/api/auth', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  if (secure) legacy.push('Secure')
  response.setHeader('Set-Cookie', [flags.join('; '), legacy.join('; ')])
}

function clearSessionCookie(response: Response, secure: boolean) {
  const root = [`${cookieName}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  const legacy = [`${cookieName}=`, 'Path=/api/auth', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  if (secure) { root.push('Secure'); legacy.push('Secure') }
  response.setHeader('Set-Cookie', [root.join('; '), legacy.join('; ')])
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

function publicUser(row: { id: string; email: string | null; username: string | null; role: AuthRole; username_changes?: number }): AuthUser {
  return { id: row.id, email: row.email, username: row.username, role: row.role, usernameChangeAvailable: Number(row.username_changes ?? 0) < 1 }
}

export async function userForSessionToken(db: AuthDatabase | null, token: string, ready: () => boolean | Promise<boolean>) {
  if (!db || !token || !await ready()) return null
  const result = await db.query(`SELECT u.id,u.email,u.username,u.role,u.username_changes FROM kvartal_auth_sessions s
    JOIN kvartal_auth_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW()`, [hashToken(token)])
  return result.rows[0] ? publicUser(result.rows[0]) : null
}

// Re-read the account at the authorization boundary of a long-lived connection.
export async function activeSocketAccount(db: AuthDatabase | null, token: string, ready: () => boolean | Promise<boolean>, expectedId: string) {
  const user = await userForSessionToken(db, token, ready)
  return user?.id === expectedId ? user : null
}

export async function claimRoomInvite(db: AuthDatabase, userId: string, inviteId: string, code: string): Promise<string | null> {
  const result = await db.query(`UPDATE kvartal_auth_invites SET joined_at=clock_timestamp()
    WHERE id=$1 AND invitee_id=$2 AND room_code=$3 AND expires_at>NOW()
      AND accepted_at IS NOT NULL AND joined_at IS NULL RETURNING joined_at::text AS stamp`, [inviteId,userId,code])
  return result.rows[0]?.stamp ?? null
}

export async function releaseRoomInvite(db: AuthDatabase, userId: string, inviteId: string, code: string, stamp: string) {
  await db.query(`UPDATE kvartal_auth_invites SET joined_at=NULL
    WHERE id=$1 AND invitee_id=$2 AND room_code=$3 AND joined_at=$4::timestamptz`, [inviteId,userId,code,stamp])
}

export function createAuthRouter(options: AuthOptions) {
  const router = express.Router()
  const db = options.db ?? null
  const firebaseReady = Boolean(options.firebaseApiKey && options.firebaseProjectId && options.verifyFirebaseIdToken)
  const firebaseRequest = options.firebaseRequest ?? (options.firebaseApiKey ? createFirebaseRequest(options.firebaseApiKey) : undefined)
  const secure = options.secureCookies === true
  const databaseAvailable = async () => Boolean(db && await options.ready())
  const resetLimit = createRateLimit(4, 15 * 60_000)
  const registerLimit = createRateLimit(4, 15 * 60_000)
  const loginLimit = createRateLimit(8, 15 * 60_000)

  router.get('/config', async (_request, response) => {
    const ready = await databaseAvailable()
    const google = ready && firebaseReady && options.firebaseAuthDomain ? {
      apiKey: options.firebaseApiKey, projectId: options.firebaseProjectId,
      authDomain: options.firebaseAuthDomain, appId: options.firebaseAppId,
    } : undefined
    response.set('Cache-Control', 'no-store').json({ google, registrationEnabled: Boolean(ready && firebaseReady),
      adminEnabled: Boolean(ready && options.adminUsername && options.adminPassword) })
  })

  router.get('/me', async (request, response) => {
    if (!db || !await options.ready()) { response.set('Cache-Control', 'no-store').json({ user: null }); return }
    try {
      const token = cookieToken(request)
      if (!token) { response.set('Cache-Control', 'no-store').json({ user: null }); return }
      const result = await db.query(`SELECT u.id, u.email, u.username, u.role, u.username_changes
        FROM kvartal_auth_sessions s JOIN kvartal_auth_users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > NOW()`, [hashToken(token)])
      response.set('Cache-Control', 'no-store').json({ user: result.rows[0] ? publicUser(result.rows[0]) : null })
    } catch {
      response.status(503).set('Cache-Control', 'no-store').json({ user: null, error: 'Авторизація тимчасово недоступна.' })
    }
  })

  router.use(validateOrigin)

  async function findOrCreateFirebaseUser(identity: FirebaseIdentity, verified: boolean, username?: string) {
    const result = await db!.query(`
      INSERT INTO kvartal_auth_users (id, email, username, password_hash, role, email_verified_at)
      VALUES ($1, $2, $3, NULL, 'user', CASE WHEN $4 THEN NOW() ELSE NULL END)
      ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email,
        username = COALESCE(kvartal_auth_users.username, EXCLUDED.username),
        email_verified_at = CASE WHEN $4 THEN COALESCE(kvartal_auth_users.email_verified_at, NOW()) ELSE kvartal_auth_users.email_verified_at END,
        updated_at = NOW()
      WHERE kvartal_auth_users.role = 'user'
      RETURNING id, email, username, role, username_changes
    `, [identity.uid, emailKey(identity.email), username ?? null, verified])
    if (result.rows[0]) return result.rows[0]
    const existing = await db!.query('SELECT id FROM kvartal_auth_users WHERE email = $1 LIMIT 1', [emailKey(identity.email)])
    if (existing.rows[0] && String(existing.rows[0].id) !== identity.uid) throw new Error('This email is already linked to another account.')
    throw new Error('The account could not be synchronized.')
  }

  router.post('/register', registerLimit, async (request, response) => {
    if (!db || !await options.ready() || !firebaseReady || !firebaseRequest) { response.status(503).json({ error: 'Реєстрація ще налаштовується. Спробуйте пізніше.' }); return }
    const parsed = registrationSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Не вдалося перевірити новий акаунт.' }); return }
    let firebaseUser: Record<string, unknown> | null = null
    try {
      const duplicate = await db.query('SELECT id FROM kvartal_auth_users WHERE lower(username)=lower($1) LIMIT 1', [parsed.data.username])
      if (duplicate.rows[0]) { response.status(409).json({ error: 'Цей нікнейм уже зайнятий. Виберіть інший.' }); return }
      firebaseUser = await firebaseRequest('signUp', { email: emailKey(parsed.data.email), password: parsed.data.password, returnSecureToken: true })
      const uid = typeof firebaseUser.localId === 'string' ? firebaseUser.localId : ''
      const idToken = typeof firebaseUser.idToken === 'string' ? firebaseUser.idToken : ''
      const address = typeof firebaseUser.email === 'string' ? firebaseUser.email : parsed.data.email
      if (!uid || !idToken || !emailSchema.safeParse(address).success) throw new FirebaseAuthError('INVALID_RESPONSE')
      let user: { id: string; email: string; username: string | null; role: AuthRole }
      try {
        user = await findOrCreateFirebaseUser({ uid, email: address, emailVerified: false }, false, parsed.data.username)
      } catch (failure) {
        await firebaseRequest('delete', { idToken }).catch(() => undefined)
        throw failure
      }
      let verificationSent = true
      try {
        const origin = request.get('origin') || `${request.protocol}://${request.get('host')}`
        await firebaseRequest('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken, continueUrl: new URL('/?verified=1', origin).toString() })
      } catch {
        verificationSent = false
      }
      response.set('Cache-Control', 'no-store').json({ ok: true, user: publicUser(user), verificationSent })
    } catch (failure) {
      if (failure && typeof failure === 'object' && 'code' in failure && failure.code === '23505') {
        response.status(409).json({ error: 'Цей нікнейм уже зайнятий. Виберіть інший.' }); return
      }
      firebaseErrorResponse(response, failure, 'register')
    }
  })

  async function createSession(userId: string, response: Response, verifiedAdminHash?: string) {
    const token = randomBytes(32).toString('base64url')
    await db!.query('DELETE FROM kvartal_auth_sessions WHERE expires_at <= NOW()')
    const values = [hashToken(token), userId, sessionHours]
    if (verifiedAdminHash !== undefined) {
      const inserted = await db!.query(`INSERT INTO kvartal_auth_sessions (token_hash, user_id, expires_at)
        SELECT $1, id, NOW() + ($3 * INTERVAL '1 hour') FROM kvartal_auth_users
        WHERE id=$2 AND role='admin' AND email IS NULL AND password_hash=$4 FOR SHARE RETURNING user_id`,
      [...values, verifiedAdminHash])
      if (!inserted.rows.length) throw new Error('Admin credential changed')
    } else {
      await db!.query('INSERT INTO kvartal_auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + ($3 * INTERVAL \'1 hour\'))', values)
    }
    setSessionCookie(response, token, secure)
  }

  router.post('/password-reset', resetLimit, async (request, response) => {
    if (!firebaseReady || !firebaseRequest) { response.status(503).json({ error: 'Відновлення пароля тимчасово недоступне.' }); return }
    const parsed = z.object({ email: emailSchema }).strict().safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Перевірте адресу електронної пошти.' }); return }
    try {
      const origin = process.env.RENDER_EXTERNAL_URL || request.get('origin') || request.protocol + '://' + request.get('host')
      await firebaseRequest('sendOobCode', { requestType: 'PASSWORD_RESET', email: emailKey(parsed.data.email),
        continueUrl: new URL('/?reset=1', origin).toString() })
    } catch (failure) {
      const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : ''
      if (code !== 'EMAIL_NOT_FOUND' && code !== 'USER_DISABLED') {
        if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') { firebaseErrorResponse(response, failure, 'login'); return }
        response.status(503).json({ error: 'Не вдалося надіслати лист. Спробуйте пізніше.' }); return
      }
    }
    response.set('Cache-Control', 'no-store').json({ ok: true })
  })

  async function finishLogin(identity: FirebaseIdentity, idToken: string, response: Response) {
    const { users } = await firebaseRequest!('lookup', { idToken })
    const account = Array.isArray(users) && users[0]
    const validSince = Number(account?.validSince ?? 0)
    if (account?.localId !== identity.uid || account.disabled || !account.emailVerified ||
        emailKey(account.email) !== emailKey(identity.email) || (identity.authTime ?? 0) < validSince) {
      response.status(401).json({ error: 'Сеанс недійсний. Увійдіть ще раз.' }); return
    }
    const row = await findOrCreateFirebaseUser(identity, true)
    // Firebase resets invalidate its tokens. Retire older game sessions on the next login too.
    if (validSince > 0) {
      const expired = await db!.query('DELETE FROM kvartal_auth_sessions WHERE user_id=$1 AND created_at < to_timestamp($2) RETURNING token_hash', [row.id, validSince])
      for (const session of expired.rows) options.sessionRevoked?.(session.token_hash)
    }
    await createSession(String(row.id), response)
    response.set('Cache-Control', 'no-store').json({ user: publicUser(row) })
  }

  router.post('/google', loginLimit, async (request, response) => {
    if (!await databaseAvailable() || !firebaseReady || !firebaseRequest) { response.status(503).json({ error: 'Вхід через Google тимчасово недоступний.' }); return }
    const parsed = z.object({ idToken: z.string().min(80).max(8192) }).strict().safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Невірний формат запиту.' }); return }
    try {
      const identity = await options.verifyFirebaseIdToken!(parsed.data.idToken)
      const age = Date.now() / 1000 - (identity.authTime ?? 0)
      if (identity.provider !== 'google.com' || !identity.emailVerified || !emailSchema.safeParse(identity.email).success ||
          !Number.isFinite(age) || age < -60 || age > 300) {
        response.status(401).json({ error: 'Повторіть вхід через Google з підтвердженою поштою.' }); return
      }
      await finishLogin(identity, parsed.data.idToken, response)
    } catch (failure) {
      if (failure && typeof failure === 'object' && 'code' in failure && failure.code === '23505') {
        response.status(409).json({ error: 'Ця пошта вже прив’язана до іншого профілю. Увійдіть за паролем.' }); return
      }
      response.status(401).json({ error: 'Не вдалося підтвердити вхід через Google. Спробуйте ще раз.' })
    }
  })

  router.post('/login', loginLimit, async (request, response) => {
    if (!db || !await options.ready() || !firebaseReady || !firebaseRequest) { response.status(503).json({ error: 'Вхід тимчасово недоступний.' }); return }
    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Не вдалося перевірити обліковий запис.' }); return }
    try {
      const firebaseUser = await firebaseRequest('signInWithPassword', { email: emailKey(parsed.data.email), password: parsed.data.password, returnSecureToken: true })
      const idToken = typeof firebaseUser.idToken === 'string' ? firebaseUser.idToken : ''
      if (!idToken) throw new FirebaseAuthError('INVALID_LOGIN_CREDENTIALS')
      const identity = await options.verifyFirebaseIdToken!(idToken)
      if (typeof firebaseUser.localId === 'string' && firebaseUser.localId !== identity.uid) throw new FirebaseAuthError('INVALID_LOGIN_CREDENTIALS')
      if (!identity.emailVerified) {
        const origin = request.get('origin') || `${request.protocol}://${request.get('host')}`
        await firebaseRequest('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken, continueUrl: new URL('/?verified=1', origin).toString() }).catch(() => undefined)
        response.status(403).json({ error: 'Пошта ще не підтверджена. Перевірте лист, а за потреби повторіть вхід для нового посилання.' }); return
      }
      await finishLogin(identity, idToken, response)
    } catch (failure) {
      if (failure instanceof FirebaseAuthError) { firebaseErrorResponse(response, failure, 'login'); return }
      response.status(401).json({ error: 'Сеанс недійсний. Перевірте пошту й пароль та спробуйте ще раз.' })
    }
  })

  async function signedIn(request: Request) {
    return userForSessionToken(db, cookieToken(request), options.ready)
  }

  if (db) router.use('/community', communityRouter(db, signedIn, options.notifyCommunity, options.onlineIds, options.notifyDirect, options.canInviteToRoom, options.onlineActivity))

  router.put('/profile', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Профіль тимчасово недоступний.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    const parsed = usernameSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Нікнейм має містити 3–20 літер, цифр, дефісів або підкреслень.' }); return }
    if (user.username === parsed.data.username) { response.set('Cache-Control','no-store').json({ user }); return }
    if (user.username && !user.usernameChangeAvailable) { response.status(409).json({ error: 'Нікнейм можна змінити лише один раз.' }); return }
    try {
      const result = await db.query(`UPDATE kvartal_auth_users SET username=$1,
          username_changes=username_changes+CASE WHEN username IS NULL THEN 0 ELSE 1 END,updated_at=NOW()
        WHERE id=$2 AND role='user' AND (username IS NULL OR username_changes<1) RETURNING id,email,username,role,username_changes`, [parsed.data.username, user.id])
      if (!result.rows[0]) { response.status(409).json({ error: 'Нікнейм уже змінено. Залишити можна лише новий.' }); return }
      options.notifyCommunity?.('profiles')
      response.set('Cache-Control','no-store').json({ user: publicUser(result.rows[0]) })
    } catch (failure) {
      if (failure && typeof failure === 'object' && 'code' in failure && failure.code === '23505') {
        response.status(409).json({ error: 'Цей нікнейм уже зайнятий. Виберіть інший.' }); return
      }
      response.status(503).json({ error: 'Не вдалося зберегти профіль.' })
    }
  })

  router.get('/social', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Соціальні функції тимчасово недоступні.' }); return }
    const user = await signedIn(request)
    if (!user) { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    try {
      const [stats, friends, incoming, outgoing, invites, achievements, recentMatches, blocked, muted] = await Promise.all([
        db.query('SELECT game,played,wins FROM kvartal_auth_game_stats WHERE user_id=$1 ORDER BY game', [user.id]),
        db.query(`SELECT DISTINCT u.id,u.username FROM kvartal_auth_friendships f JOIN kvartal_auth_users u
          ON u.id=CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END
          WHERE f.status='accepted' AND (f.user_id=$1 OR f.friend_id=$1) ORDER BY u.username`, [user.id]),
        db.query(`SELECT u.id,u.username FROM kvartal_auth_friendships f JOIN kvartal_auth_users u ON u.id=f.user_id
          WHERE f.friend_id=$1 AND f.status='pending' ORDER BY f.created_at`, [user.id]),
        db.query(`SELECT u.id,u.username FROM kvartal_auth_friendships f JOIN kvartal_auth_users u ON u.id=f.friend_id
          WHERE f.user_id=$1 AND f.status='pending' ORDER BY f.created_at`, [user.id]),
        db.query(`SELECT i.id,i.room_code AS code,i.game,u.username AS inviter FROM kvartal_auth_invites i
          JOIN kvartal_auth_users u ON u.id=i.inviter_id WHERE i.invitee_id=$1 AND i.expires_at>NOW()
          AND i.joined_at IS NULL ORDER BY i.created_at DESC`, [user.id]),
        listUserAchievements(db, user.id),
        db.query(`SELECT id::text, game, won, opponents, played_at AS "playedAt"
          FROM kvartal_match_history WHERE user_id=$1 ORDER BY played_at DESC, id DESC LIMIT 15`, [user.id]),
        db.query(`SELECT u.id,u.username FROM kvartal_user_blocks b JOIN kvartal_auth_users u ON u.id=b.blocked_id
          WHERE b.blocker_id=$1 ORDER BY b.created_at DESC`, [user.id]),
        db.query(`SELECT u.id,u.username FROM kvartal_user_mutes m JOIN kvartal_auth_users u ON u.id=m.target_id
          WHERE m.user_id=$1 ORDER BY m.created_at DESC`, [user.id]),
      ])
      const online = new Set(options.onlineIds?.())
      const activityMap = options.onlineActivity?.() ?? new Map<string, { game?: string }>()
      response.set('Cache-Control','no-store').json({
        user,
        stats: stats.rows,
        achievements,
        recentMatches: recentMatches.rows,
        blocked: blocked.rows,
        muted: muted.rows,
        friends: friends.rows.map(friend => {
          const act = activityMap.get(friend.id)
          const activity = act ? { state: 'in-game' as const, game: act.game } : { state: online.has(friend.id) ? 'online' as const : 'offline' as const }
          return { ...friend, online: activity.state !== 'offline', activity }
        }),
        incoming: incoming.rows,
        outgoing: outgoing.rows,
        invites: invites.rows,
      })
    } catch (error) {
      console.warn('Не вдалося завантажити соціальний профіль.')
      response.status(503).json({ error: 'Не вдалося завантажити профіль.' })
    }
  })

  router.get('/notifications', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Сповіщення тимчасово недоступні.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    try {
      const [friendRequests, invites] = await Promise.all([
        db.query(`SELECT u.id,u.username FROM kvartal_auth_friendships f JOIN kvartal_auth_users u ON u.id=f.user_id
          WHERE f.friend_id=$1 AND f.status='pending' ORDER BY f.created_at DESC`, [user.id]),
        db.query(`SELECT i.id,i.room_code AS code,i.game,u.username AS inviter FROM kvartal_auth_invites i
          JOIN kvartal_auth_users u ON u.id=i.inviter_id WHERE i.invitee_id=$1 AND i.expires_at>NOW()
          AND i.joined_at IS NULL ORDER BY i.created_at DESC`, [user.id]),
      ])
      response.set('Cache-Control','no-store').json({ friendRequests: friendRequests.rows, invites: invites.rows })
    } catch (error) {
      console.warn('Не вдалося завантажити сповіщення.')
      response.status(503).json({ error: 'Не вдалося завантажити сповіщення.' })
    }
  })

  router.post('/friends/request', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Список друзів тимчасово недоступний.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    const parsed = friendRequestSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Введіть коректний нікнейм.' }); return }
    try {
      const match = await db.query(`SELECT id,username FROM kvartal_auth_users WHERE lower(username)=lower($1) AND role='user' LIMIT 1`, [parsed.data.username])
      const friendId = String(match.rows[0]?.id ?? '')
      if (!friendId) { response.status(404).json({ error: 'Користувача з таким нікнеймом не знайдено.' }); return }
      if (friendId === user.id) { response.status(400).json({ error: 'Не можна додати себе до друзів.' }); return }
      const blocked = await db.query('SELECT 1 FROM kvartal_user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1) LIMIT 1', [user.id, friendId])
      if (blocked.rows.length) { response.status(403).json({ error: 'Неможливо надіслати запит цьому користувачу.' }); return }
      const reverse = await db.query(`SELECT status FROM kvartal_auth_friendships WHERE user_id=$1 AND friend_id=$2`, [friendId,user.id])
      if (reverse.rows[0]?.status === 'pending') {
        await db.query(`UPDATE kvartal_auth_friendships SET status='accepted' WHERE user_id=$1 AND friend_id=$2`, [friendId,user.id])
        await db.query(`INSERT INTO kvartal_auth_friendships (user_id,friend_id,status) VALUES ($1,$2,'accepted')
          ON CONFLICT (user_id,friend_id) DO UPDATE SET status='accepted'`, [user.id,friendId])
        response.json({ status: 'accepted', username: match.rows[0].username }); return
      }
      const existing = await db.query(`SELECT status FROM kvartal_auth_friendships WHERE user_id=$1 AND friend_id=$2`, [user.id,friendId])
      if (existing.rows[0]?.status === 'accepted') { response.status(409).json({ error: 'Цей користувач уже є у друзях.' }); return }
      await db.query(`INSERT INTO kvartal_auth_friendships (user_id,friend_id,status) VALUES ($1,$2,'pending')
        ON CONFLICT (user_id,friend_id) DO NOTHING`, [user.id,friendId])
      response.json({ status: 'pending', username: match.rows[0].username })
    } catch { response.status(503).json({ error: 'Не вдалося надіслати запит у друзі.' }) }
  })

  router.post('/friends/respond', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Список друзів тимчасово недоступний.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    const parsed = friendResponseSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Запит у друзі недійсний.' }); return }
    try {
      const incoming = await db.query(`SELECT status FROM kvartal_auth_friendships WHERE user_id=$1 AND friend_id=$2`, [parsed.data.friendId,user.id])
      if (incoming.rows[0]?.status !== 'pending') { response.status(404).json({ error: 'Запит уже оброблено.' }); return }
      if (parsed.data.accept) {
        await db.query(`UPDATE kvartal_auth_friendships SET status='accepted' WHERE user_id=$1 AND friend_id=$2`, [parsed.data.friendId,user.id])
        await db.query(`INSERT INTO kvartal_auth_friendships (user_id,friend_id,status) VALUES ($1,$2,'accepted')
          ON CONFLICT (user_id,friend_id) DO UPDATE SET status='accepted'`, [user.id,parsed.data.friendId])
      } else await db.query(`DELETE FROM kvartal_auth_friendships WHERE user_id=$1 AND friend_id=$2`, [parsed.data.friendId,user.id])
      response.json({ ok: true })
    } catch { response.status(503).json({ error: 'Не вдалося оновити запит у друзі.' }) }
  })

  router.delete('/friends/:friendId', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Список друзів тимчасово недоступний.' }); return }
    const user = await signedIn(request)
    const friendId = z.string().min(1).max(128).safeParse(request.params.friendId)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    if (!friendId.success) { response.status(400).json({ error: 'Користувача не знайдено.' }); return }
    try {
      await db.query(`DELETE FROM kvartal_auth_friendships WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)`, [user.id,friendId.data])
      response.json({ ok: true })
    } catch { response.status(503).json({ error: 'Не вдалося видалити друга.' }) }
  })

  router.post('/invites', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Запрошення тимчасово недоступні.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    const parsed = inviteSchema.safeParse(request.body)
    if (!parsed.success || !await options.canInviteToRoom?.(user.id, parsed.success ? parsed.data.code : '')) {
      response.status(403).json({ error: 'Запрошувати друзів можна з власного активного лобі.' }); return
    }
    try {
      const friends = await db.query(`SELECT f.friend_id FROM kvartal_auth_friendships f
        WHERE f.user_id=$1 AND f.status='accepted'
          AND NOT EXISTS (SELECT 1 FROM kvartal_user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=f.friend_id) OR (b.blocker_id=f.friend_id AND b.blocked_id=$1))`, [user.id])
      let sent = 0
      for (const friend of friends.rows) {
        await db.query(`INSERT INTO kvartal_auth_invites (id,inviter_id,invitee_id,room_code,game,expires_at)
          VALUES ($1,$2,$3,$4,$5,NOW()+INTERVAL '7 days') ON CONFLICT (inviter_id,invitee_id,room_code)
          DO UPDATE SET game=EXCLUDED.game,expires_at=EXCLUDED.expires_at,accepted_at=NULL,joined_at=NULL`,
        [randomUUID(),user.id,String(friend.friend_id),parsed.data.code,parsed.data.game])
        sent++
      }
      response.json({ sent })
    } catch { response.status(503).json({ error: 'Не вдалося надіслати запрошення.' }) }
  })

  router.post('/invites/:inviteId/accept', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Запрошення тимчасово недоступні.' }); return }
    const user = await signedIn(request)
    const inviteId = z.string().uuid().safeParse(request.params.inviteId)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    if (!inviteId.success) { response.status(400).json({ error: 'Запрошення недійсне.' }); return }
    try {
      const result = await db.query(`UPDATE kvartal_auth_invites SET accepted_at=COALESCE(accepted_at,NOW())
        WHERE id=$1 AND invitee_id=$2 AND expires_at>NOW() AND joined_at IS NULL RETURNING id,room_code AS code,game`, [inviteId.data,user.id])
      if (!result.rows[0]) { response.status(404).json({ error: 'Запрошення застаріло або вже використане.' }); return }
      response.json({ inviteId: result.rows[0].id, code: result.rows[0].code, game: result.rows[0].game })
    } catch { response.status(503).json({ error: 'Не вдалося відкрити запрошення.' }) }
  })

  router.delete('/invites/:inviteId', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Запрошення тимчасово недоступні.' }); return }
    const user = await signedIn(request)
    if (!user || user.role !== 'user') { response.status(401).json({ error: 'Увійдіть у профіль.' }); return }
    try {
      await db.query('DELETE FROM kvartal_auth_invites WHERE id=$1 AND invitee_id=$2', [request.params.inviteId,user.id])
      response.json({ ok: true })
    } catch { response.status(503).json({ error: 'Не вдалося відхилити запрошення.' }) }
  })

  router.post('/admin/login', loginLimit, async (request, response) => {
    if (!db || !await options.ready() || !options.adminUsername || !options.adminPassword) { response.status(503).json({ error: 'Вхід адміністратора ще не налаштовано.' }); return }
    const parsed = adminLoginSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Перевірте логін і пароль.' }); return }
    try {
      const result = await db.query('SELECT id, email, username, role, password_hash FROM kvartal_auth_users WHERE username = $1 AND role = \'admin\' LIMIT 1', [options.adminUsername])
      const row = result.rows[0]
      const valid = await verifyPassword(parsed.data.password, row?.password_hash)
      if (!row || row.role !== 'admin' || row.email !== null ||
          parsed.data.username.toLowerCase() !== String(row.username).toLowerCase() || !valid) {
        response.status(401).json({ error: 'Логін або пароль адміністратора неправильні.' }); return
      }
      await createSession(String(row.id), response, row.password_hash)
      response.set('Cache-Control', 'no-store').json({ user: publicUser(row) })
    } catch {
      response.status(503).json({ error: 'Вхід адміністратора тимчасово недоступний.' })
    }
  })

  router.post('/logout', async (request, response) => {
    const token = cookieToken(request)
    if (token) {
      try {
        if (!db || !await options.ready()) throw new Error('database unavailable')
        const hash = hashToken(token)
        await db.query('DELETE FROM kvartal_auth_sessions WHERE token_hash = $1', [hash])
        options.sessionRevoked?.(hash)
      } catch {
        response.status(503).json({error:'Не вдалося завершити сеанс. Спробуйте ще раз.'})
        return
      }
    }
    clearSessionCookie(response, secure)
    response.set('Cache-Control', 'no-store').json({ ok: true })
  })

  router.get('/admin/overview', async (request, response) => {
    if (!db || !await options.ready()) { response.status(503).json({ error: 'Панель тимчасово недоступна.' }); return }
    try {
      const token = cookieToken(request)
      const session = token ? await db.query(`SELECT u.id, u.email, u.username, u.role, u.username_changes FROM kvartal_auth_sessions s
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
