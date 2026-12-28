// Exercise the real app against a new localhost-only TLS cluster. Never use a supplied DB.
import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { Server } from 'node:http'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { cluster, freePort } from './cluster.mjs'
import { createRoom, playerFor } from '../../server/game.ts'
import { openStore } from '../../server/store.ts'

if (process.send && process.argv[2] === 'child') {
  const target = new URL(process.env.AUTH_DATABASE_URL)
  assert.equal(target.hostname,'127.0.0.1')
  assert.equal(target.pathname,'/kvartal_test')
  assert.equal(target.search,'')
  const listen = Server.prototype.listen
  Server.prototype.listen = function(port) { return listen.call(this,port,'127.0.0.1') }
  await import(pathToFileURL(resolve('server/index.ts')).href)
  process.send('started')
} else {
  const t = await cluster()
  let child, base
  const db = t.db
  const data = join(t.dir,'db')
  const cert = join(data,'server.crt')
  const source = join(t.dir,'source.sqlite')
  const cwd = process.cwd()
  async function stop() {
    if (child && child.exitCode === null && !child.signalCode) {
      const exited = once(child,'exit')
      child.kill()
      await exited
    }
  }
  async function start(path=cwd, firebase=true) {
    const port = await freePort()
    base = 'http://127.0.0.1:'+port
    const env = {...t.env, PORT:String(port), NODE_ENV:'production', RENDER:'false',
      KVARTAL_GAME_STORAGE:'postgres',KVARTAL_DB:source, NODE_EXTRA_CA_CERTS:cert,
      AUTH_DATABASE_URL:t.url.split('?')[0], PGAPPNAME:'kv-release'}
    delete env.PGSSLMODE
    delete env.NODE_TLS_REJECT_UNAUTHORIZED
    if (!child) env.KVARTAL_IMPORT_SQLITE = source
    if (firebase) Object.assign(env,{FIREBASE_API_KEY:'fixture',FIREBASE_PROJECT_ID:'local-fixture'})
    child = fork(new URL(import.meta.url),['child'],{cwd:path,env,execArgv:[],silent:true,windowsHide:true})
    child.stdout.resume()
    child.stderr.pipe(process.stderr)
    const startup = new AbortController()
    const timer = setTimeout(()=>startup.abort(),30000)
    const abort = () => startup.abort()
    child.once('exit',abort)
    try {
      assert.equal((await once(child,'message',{signal:startup.signal}))[0],'started')
    } finally {
      child.off('exit',abort)
      clearTimeout(timer)
    }
    const info = await get('/api/info')
    assert.equal((await info.json()).game,'kvartal')
    const tls = await db.query("SELECT ssl,version FROM pg_stat_ssl JOIN pg_stat_activity USING(pid) WHERE application_name='kv-release'")
    assert.ok(tls.rows.length && tls.rows.every(row=>row.ssl))
    console.log('PASS app startup, /api/info,',tls.rows[0].version)
  }
  const get = path => fetch(base+path,{signal:AbortSignal.timeout(7000),redirect:'error'})
  async function check(name,status) {
    const response = await get('/health/'+name)
    assert.equal(response.status,status)
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.deepEqual(await response.json(),{status:status===503?'unavailable':name})
    console.log('PASS',name,status)
  }
  const readRoom = async () => (await db.query("SELECT state FROM kvartal_game_rooms WHERE code='TLS22'")).rows[0].state
  try {
    execFileSync(process.env.OPENSSL_BIN || 'openssl',['req','-x509','-newkey','rsa:2048','-nodes',
      '-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1',
      '-keyout',join(data,'server.key'),'-out',cert],{stdio:'pipe',windowsHide:true})
    await db.query("ALTER SYSTEM SET ssl='on'")
    await db.query('SELECT pg_reload_conf()')
    await wait(500)
    assert.equal((await db.query('SHOW ssl')).rows[0].ssl,'on')
    const local = openStore(source)
    local.save(createRoom('TLS22',playerFor('tester',{name:'Tester',color:0}),Date.now()))
    local.close()
    await start()
    await check('live',200)
    await check('ready',200)
    const snapshot = await readRoom()
    const barrier = await db.connect()
    try {
      await barrier.query('BEGIN')
      await barrier.query('LOCK TABLE kvartal_game_rooms IN ACCESS EXCLUSIVE MODE')
      await wait(1200)
      const before = performance.now()
      const blocked = check('ready',503)
      await wait(200)
      await check('live',200)
      await blocked
      const elapsed = Math.round(performance.now()-before)
      console.log('Readiness under lock (ms)',elapsed)
      assert.ok(elapsed>=1800 && elapsed<3000)
    } finally {
      await barrier.query('ROLLBACK')
      barrier.release()
    }
    await wait(1200)
    await check('ready',200)
    const killed = await db.query("SELECT pg_terminate_backend(pid) AS done FROM pg_stat_activity WHERE application_name='kv-release' AND state='idle'")
    assert.ok(killed.rows.some(r=>r.done))
    await wait(1200)
    await check('live',200)
    await check('ready',200)
    console.log('PASS idle disconnect')
    await stop()
    await start(cwd,false)
    await check('live',200)
    await check('ready',503)
    await stop()
    if (process.argv[2]) {
      // Optional trusted, already-built checkout of the preceding release.
      await start(resolve(process.argv[2]))
      const probe = await get('/health/ready')
      console.log('Previous release readiness path',probe.status,probe.headers.get('content-type'))
      if (probe.status !== 200 || (await probe.json().catch(()=>null))?.status !== 'ready') {
        console.error('FAIL rollback target incompatible with /health/ready')
        process.exitCode = 1
      }
      assert.deepEqual(await readRoom(),snapshot)
      await stop()
      console.log('PASS previous app startup on candidate schema, lobby unchanged')
    }
    await start()
    await check('ready',200)
    assert.deepEqual(await readRoom(),snapshot)
    console.log('PASS candidate restart, lobby unchanged')
  } finally {
    try { await stop() } finally { await t.stop() }
  }
}
