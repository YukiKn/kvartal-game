import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import test from 'node:test'
import { activeSocketAccount, createAuthRouter, hashPassword, initializeAuthDatabase, isPlayableAccount, verifyPassword } from '../server/auth.ts'
import type { AuthDatabase, FirebaseIdentity } from '../server/auth.ts'

test('пароль зберігається як сольований scrypt-хеш і перевіряється без прямого порівняння', async () => {
  const password = 'A strong test password 42'
  const encoded = await hashPassword(password)
  assert.match(encoded, /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/)
  assert.notEqual(encoded, password)
  assert.equal(await verifyPassword(password, encoded), true)
  assert.equal(await verifyPassword('other password', encoded), false)
  assert.equal(await verifyPassword(password, undefined), false)
})

test('гра доступна акаунту з нікнеймом, а гість і адміністратор не отримують місце гравця', () => {
  assert.equal(isPlayableAccount({id:'user-1',role:'user',username:'MistoFox'}),true)
  assert.equal(isPlayableAccount({id:'user-1',role:'user',username:'MistoFox'},true,'user-2'),false)
  assert.equal(isPlayableAccount({id:'user-1',role:'user',username:null}),false)
  assert.equal(isPlayableAccount({id:'admin-1',role:'admin',username:'Admin'}),false)
  assert.equal(isPlayableAccount(null),false)
  assert.equal(isPlayableAccount(null,false),true)
})

test('ініціалізація створює таблиці та кладе в базу лише хеш адміністратора', async () => {
  const calls: Array<{ sql: string; values?: any[] }> = []
  const db = { query: async (sql: string, values?: any[]) => { calls.push({ sql, values }); return { rows: [] } } }
  await initializeAuthDatabase(db, 'AdminTester', 'Another test password 73')
  assert.match(calls[0].sql, /CREATE TABLE IF NOT EXISTS kvartal_auth_users/)
  const admin = calls.at(-1)!
  assert.match(admin.sql, /WHERE kvartal_auth_users.role = 'admin'/)
  assert.equal(admin.values?.[1], 'AdminTester')
  assert.match(String(admin.values?.[2]), /^scrypt\$/)
  assert.notEqual(admin.values?.[2], 'Another test password 73')
})

test('ініціалізація відхиляє некоректний admin username', async () => {
  const db = { query: async () => ({ rows: [] }) }
  await assert.rejects(initializeAuthDatabase(db, 'bad name', 'Another test password 73'), /ADMIN_USERNAME/)
})

class MemoryAuthDatabase implements AuthDatabase {
  readonly users = new Map<string, any>()
  readonly usersByEmail = new Map<string, any>()
  readonly verificationTokens = new Map<string, { userId: string; expiresAt: number }>()
  readonly sessions = new Map<string, { userId: string; expiresAt: number; createdAt: number }>()

  async query(sql: string, values: any[] = []) {
    const text = sql.replace(/\s+/g, ' ').trim()
    if (text.startsWith('SELECT id FROM kvartal_auth_users WHERE lower(username)')) {
      const user=[...this.users.values()].find(item=>item.username?.toLowerCase()===String(values[0]).toLowerCase() && item.id!==values[1])
      return { rows: user ? [{id:user.id}] : [] }
    }
    if (text.startsWith('INSERT INTO kvartal_auth_users (id, email, username, password_hash, role, email_verified_at)')) {
      const [id, email, username, verified] = values
      const previous = this.users.get(id)
      const previousEmail = this.usersByEmail.get(email)
      if ((previousEmail && previousEmail.id !== id) || (previous && previous.role !== 'user') ||
        [...this.users.values()].some(item=>item.id!==id && item.username?.toLowerCase()===String(username).toLowerCase())) return { rows: [] }
      const user = previous ?? { id, email, username: null, password_hash: null, role: 'user', username_changes: 0, email_verified_at: null }
      user.email = email
      user.username = user.username ?? username
      if (verified) user.email_verified_at = user.email_verified_at ?? new Date()
      this.users.set(id, user)
      this.usersByEmail.set(email, user)
      return { rows: [{ id: user.id, email: user.email, username: user.username, role: user.role, username_changes: user.username_changes ?? 0 }] }
    }
    if (text.startsWith('SELECT id FROM kvartal_auth_users WHERE email')) {
      const user = this.usersByEmail.get(values[0])
      return { rows: user ? [{ id: user.id }] : [] }
    }
    if (text.startsWith('SELECT id, email, username, role, password_hash, email_verified_at FROM kvartal_auth_users WHERE email')) {
      const user = this.usersByEmail.get(values[0])
      return { rows: user ? [{ ...user }] : [] }
    }
    if (text.startsWith('DELETE FROM kvartal_auth_sessions WHERE expires_at')) {
      for (const [token, session] of this.sessions) if (session.expiresAt <= Date.now()) this.sessions.delete(token)
      return { rows: [] }
    }
    if (text.startsWith('DELETE FROM kvartal_auth_sessions WHERE user_id=')) {
      for (const [key, session] of this.sessions) {
        if (session.userId === values[0] && session.createdAt < values[1] * 1000) this.sessions.delete(key)
      }
      return { rows: [] }
    }
    if (text.startsWith('INSERT INTO kvartal_auth_sessions')) {
      this.sessions.set(values[0], { createdAt: Date.now(), userId: values[1], expiresAt: Date.now() + Number(values[2]) * 3_600_000 })
      return { rows: [] }
    }
    if ((text.startsWith('SELECT u.id,u.email,u.username,u.role') || text.startsWith('SELECT u.id, u.email, u.username, u.role')) && text.includes('FROM kvartal_auth_sessions')) {
      const session = this.sessions.get(values[0])
      const user = session && session.expiresAt > Date.now() ? this.users.get(session.userId) : null
      return { rows: user ? [{ id: user.id, email: user.email, username: user.username, role: user.role, username_changes: user.username_changes ?? 0 }] : [] }
    }
    if (text.startsWith('UPDATE kvartal_auth_users SET username=$1, username_changes=')) {
      const user=this.users.get(values[1])
      if(!user || (user.username && Number(user.username_changes??0)>=1)) return {rows:[]}
      if(user.username) user.username_changes=Number(user.username_changes??0)+1
      user.username=values[0]
      return {rows:[{id:user.id,email:user.email,username:user.username,role:user.role,username_changes:user.username_changes??0}]}
    }
    if (text.startsWith('SELECT game,played,wins FROM kvartal_auth_game_stats')) return { rows: [] }
    if (text.startsWith('SELECT game, wins FROM kvartal_auth_game_stats')) return { rows: [] }
    if (text.startsWith('SELECT achievement_id AS id, unlocked_at AS "unlockedAt" FROM kvartal_user_achievements')) return { rows: [] }
    if (text.startsWith('SELECT id::text, game, won, opponents, played_at AS "playedAt" FROM kvartal_match_history')) return { rows: [] }
    if (text.startsWith('SELECT u.id,u.username FROM kvartal_user_blocks')) return { rows: [] }
    if (text.startsWith('SELECT u.id,u.username FROM kvartal_user_mutes')) return { rows: [] }
    if (text.startsWith('SELECT DISTINCT u.id,u.username FROM kvartal_auth_friendships')) return { rows: [] }
    if (text.startsWith('SELECT u.id,u.username FROM kvartal_auth_friendships')) return { rows: [] }
    if (text.startsWith('SELECT i.id,i.room_code AS code,i.game,u.username AS inviter FROM kvartal_auth_invites')) return { rows: [] }
    if (text.startsWith('DELETE FROM kvartal_auth_sessions WHERE token_hash')) {
      this.sessions.delete(values[0])
      return { rows: [] }
    }
    throw new Error(`Unexpected SQL in test: ${text}`)
  }
}

test('Firebase-ідентичність зберігається в PostgreSQL, а вхід дозволений лише після підтвердження пошти', async t => {
  const db = new MemoryAuthDatabase()
  const revoked:string[]=[]
  const firebaseTokens = new Map<string, FirebaseIdentity>([
    ['pending'.repeat(20), { uid: 'firebase-user-1', email: 'Player@Example.com', emailVerified: false }],
  ])
  const firebaseCalls: Array<{ method: string; body: Record<string, unknown> }> = []
  const app = express()
  app.use(express.json())
  app.use('/api/auth', createAuthRouter({
    db, ready: () => true, sessionRevoked: hash => revoked.push(hash), firebaseApiKey: 'public-test-key', firebaseAuthDomain: 'test.firebaseapp.com',
    firebaseProjectId: 'test-project', firebaseAppId: 'test-app-id',
    verifyFirebaseIdToken: async token => {
      const identity = firebaseTokens.get(token)
      if (!identity) throw new Error('invalid test token')
      return identity
    },
    firebaseRequest: async (method, body) => {
      firebaseCalls.push({ method, body })
      if (method === 'lookup') {
        const identity = firebaseTokens.get(String(body.idToken))!
        return { users: [{ localId: identity.uid, email: identity.email, emailVerified: identity.emailVerified, validSince: '1' }] }
      }
      if (body.email === 'unknown@example.org') throw Object.assign(new Error(), { code: 'EMAIL_NOT_FOUND' })
      if (method === 'signUp') return { localId: 'firebase-user-1', email: 'Player@Example.com', idToken: 'pending'.repeat(20) }
      if (method === 'signInWithPassword') return { localId: 'firebase-user-1', idToken: 'pending'.repeat(20) }
      if (method === 'sendOobCode') return { email: 'Player@Example.com' }
      if (method === 'delete') return {}
      throw new Error(`Unexpected Firebase action ${method}`)
    }, secureCookies: true,
  }))
  const server = createServer(app)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const base = `http://127.0.0.1:${address.port}/api/auth`
  const post = (path: string, payload: unknown, origin = `http://127.0.0.1:${address.port}`) => fetch(`${base}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(payload),
  })

  const config = await fetch(`${base}/config`)
  const configBody = await config.json() as any
  assert.equal(configBody.registrationEnabled, true)
  assert.deepEqual(configBody.google, { projectId: 'test-project', apiKey: 'public-test-key', authDomain: 'test.firebaseapp.com', appId: 'test-app-id' })

  await t.test('відновлення не розкриває наявність акаунта й обмежує запити', async () => {
    const path = '/password-reset'
    assert.equal((await post(path, { email: 'oops' })).status, 400)
    assert.equal((await post(path, { email: 'test@example.org' }, 'https://other.example')).status, 403)
    const reset = await post(path, { email: ' Player@Example.com ' })
    assert.deepEqual(firebaseCalls.at(-1), { method: 'sendOobCode', body: { requestType: 'PASSWORD_RESET',
      email: 'player@example.com', continueUrl: new URL('/?reset=1', process.env.RENDER_EXTERNAL_URL || base).href } })
    const missing = await post(path, { email: 'unknown@example.org' })
    assert.equal(reset.status, 200)
    assert.equal(missing.status, reset.status)
    assert.deepEqual(await missing.json(), await reset.json())
    assert.equal((await post(path, { email: 'test@example.org', continueUrl: 'https://other.example' })).status, 400)
    assert.equal((await post(path, { email: 'test@example.org' })).status, 429)
    assert.equal(db.sessions.size, 0)
  })

  const pendingToken = 'pending'.repeat(20)
  const registration = await post('/register', { email:'Player@Example.com', password:'Strong password 42', username:'PlayerOne' })
  assert.equal(registration.status, 200)
  assert.equal((await registration.json() as any).verificationSent, true)
  assert.equal(db.usersByEmail.get('player@example.com')?.id, 'firebase-user-1')
  const beforeVerify = await post('/login', { email:'Player@Example.com', password:'Strong password 42' })
  assert.equal(beforeVerify.status, 403)
  assert.ok(firebaseCalls.some(call => call.method === 'sendOobCode'))
  firebaseTokens.set(pendingToken, { uid: 'firebase-user-1', email: 'player@example.com', emailVerified: true, authTime: Math.floor(Date.now()/1000) })
  db.sessions.set('before-reset', { userId: 'firebase-user-1', createdAt: 0, expiresAt: Date.now() + 60_000 })
  const login = await post('/login', { email:'Player@Example.com', password:'Strong password 42' })
  assert.equal(login.status, 200)
  assert.equal(db.sessions.has('before-reset'), false)
  const cookie = login.headers.get('set-cookie')
  assert.match(cookie ?? '', /HttpOnly/)
  assert.match(cookie ?? '', /Secure/)
  assert.match(cookie ?? '', /SameSite=Strict/)
  const token = cookie?.match(/kvartal_auth=([^;]+)/)?.[1]
  assert.ok(token)

  const me = await fetch(`${base}/me`, { headers: { Cookie: `kvartal_auth=${token}` } })
  assert.deepEqual(await me.json(), { user: { id: 'firebase-user-1', email: 'player@example.com', username: 'PlayerOne', role: 'user', usernameChangeAvailable: true } })
  await t.test('Google приймає лише свіжий підтверджений вхід і зберігає наявний профіль', async () => {
    const idToken = 'google'.repeat(20)
    const google = { uid: 'firebase-user-1', email: 'player@example.com', emailVerified: true, provider: 'google.com', authTime: Math.floor(Date.now()/1000) }
    for (const change of [{ provider: 'password' }, { authTime: google.authTime - 350 }, { emailVerified: false }]) {
      firebaseTokens.set(idToken, { ...google, ...change })
      assert.equal((await post('/google', { idToken })).status, 401)
    }
    assert.equal(db.sessions.size, 1)
    firebaseTokens.set(idToken, google)
    const same = await post('/google', { idToken })
    assert.equal(same.status, 200)
    assert.match(same.headers.get('set-cookie') ?? '', /HttpOnly/)
    assert.equal((await same.json() as any).user.username, 'PlayerOne')
    firebaseTokens.set(idToken, { ...google, uid: 'new-user', email: 'new@example.com' })
    const fresh = await post('/google', { idToken })
    assert.equal(fresh.status, 200)
    assert.deepEqual((await fresh.json() as any).user, { id: 'new-user', email: 'new@example.com', username: null, role: 'user', usernameChangeAvailable: true })
  })
  const rename = await fetch(`${base}/profile`, { method:'PUT', headers:{'Content-Type':'application/json',Origin:`http://127.0.0.1:${address.port}`,Cookie:`kvartal_auth=${token}`}, body:JSON.stringify({username:'PlayerTwo'}) })
  assert.equal(rename.status,200)
  assert.deepEqual((await rename.json() as any).user,{id:'firebase-user-1',email:'player@example.com',username:'PlayerTwo',role:'user',usernameChangeAvailable:false})
  const renameAgain = await fetch(`${base}/profile`, { method:'PUT', headers:{'Content-Type':'application/json',Origin:`http://127.0.0.1:${address.port}`,Cookie:`kvartal_auth=${token}`}, body:JSON.stringify({username:'PlayerThree'}) })
  assert.equal(renameAgain.status,409)
  const keepName = await fetch(`${base}/profile`, { method:'PUT', headers:{'Content-Type':'application/json',Origin:`http://127.0.0.1:${address.port}`,Cookie:`kvartal_auth=${token}`}, body:JSON.stringify({username:'PlayerTwo'}) })
  assert.equal(keepName.status,200)
  const social = await fetch(`${base}/social`, { headers: { Cookie: `kvartal_auth=${token}` } })
  assert.equal(social.status, 200)
  const socialBody = await social.json() as any
  assert.deepEqual(socialBody.stats, [])
  assert.deepEqual(socialBody.achievements, [])
  const notifications = await fetch(`${base}/notifications`, { headers: { Cookie: `kvartal_auth=${token}` } })
  assert.deepEqual(await notifications.json(), { friendRequests: [], invites: [] })
  const blocked = await post('/login', { email:'Player@Example.com', password:'Strong password 42' }, 'https://attacker.example')
  assert.equal(blocked.status, 403)
  const active = () => activeSocketAccount(db,token,()=>true,'firebase-user-1')
  assert.equal((await active())?.username,'PlayerTwo')
  assert.equal(await activeSocketAccount(db,token,()=>true,'different-account'),null)
  const headers = {Cookie:'kvartal_auth='+token}
  const logout = await fetch(base+'/logout',{method:'POST',headers})
  assert.equal(logout.status,200)
  assert.equal(revoked.length,1)
  assert.equal(await active(),null)
  assert.equal((await fetch(base+'/social',{headers})).status,401)
})

test('помилка мережі Firebase показується як тимчасова помилка сервісу', async t => {
  const db = new MemoryAuthDatabase()
  const app = express()
  app.use(express.json())
  app.use('/api/auth', createAuthRouter({
    db, ready: () => true, firebaseApiKey: 'public-test-key', firebaseProjectId: 'test-project',
    verifyFirebaseIdToken: async () => ({ uid: 'firebase-user-1', email: 'test@example.com', emailVerified: false }),
    firebaseRequest: async () => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }) },
  }))
  const server = createServer(app)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${address.port}` },
    body: JSON.stringify({ email:'test@example.com', password:'Strong password 42', username:'PlayerOne' }),
  })
  assert.equal(response.status, 503)
  assert.match((await response.json() as any).error, /тимчасово недоступний/)
})
