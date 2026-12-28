// Isolated child process. Only the pg transport and listening address are
// replaced. Run the real auth routes, game store and Socket.IO handlers.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { Server } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { PGlite } from '@electric-sql/pglite'
import { Pool } from 'pg'
import { io } from 'socket.io-client'
import { initializeAuthDatabase } from '../../server/auth.ts'

const dir = await mkdtemp(join(tmpdir(),'kvartal-security-'))
const db = new PGlite()
const query = async (sql,args) => args ? db.query(sql,args) : (await db.exec(sql)).at(-1)
let pool, server
Pool.prototype.query = function(...args) { pool=this; return query(...args) }
Pool.prototype.connect = async () => Object.assign(new EventEmitter(),{ query, release(){} })
const listen = Server.prototype.listen
Server.prototype.listen = function(port) {
  server = this
  return listen.call(this,port,'127.0.0.1')
}
const probe=createServer().listen(0,'127.0.0.1')
await once(probe,'listening')
const port=probe.address().port
await new Promise(resolve=>probe.close(resolve))
const owner='AuditOwner', password=randomUUID()
Object.assign(process.env,{
  PORT:String(port),NODE_ENV:'production',RENDER:'false',AUTH_DATABASE_URL:'postgresql://localhost/localfixture',
  KVARTAL_GAME_STORAGE:'postgres',KVARTAL_DB:join(dir,'unused.sqlite'),KVARTAL_IMPORT_SQLITE:'',
  FIREBASE_API_KEY:'fixture',FIREBASE_PROJECT_ID:'local-fixture',FIREBASE_APP_ID:'',ADMIN_USERNAME:owner,ADMIN_PASSWORD:password,
})
const clients=[]
async function check() {
  await import('../../server/index.ts')
  const url='http://127.0.0.1:'+server.address().port
  const ready=()=>fetch(url+'/health/ready')
  const connect=pool.connect
  pool.connect=async()=>{ throw new Error('PRIVATE_FIXTURE') }
  assert.equal((await ready()).status,503)
  assert.equal((await fetch(url+'/health/live')).status,200)
  pool.connect=connect
  await pause(1050)
  assert.equal((await ready()).status,200)
  const request=(path,cookie='',body) => fetch(url+'/api/auth/'+path,{
    headers:{cookie,'Content-Type':'application/json'},method:body ? 'POST':'GET',body,
  })
  const overview=cookie=>request('admin/overview',cookie)
  const login=async password=>{
    const response=await request('admin/login','',JSON.stringify({username:owner,password}))
    assert.equal(response.status,200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  async function user(name) {
    const token=randomUUID(), id=randomUUID()
    await query("INSERT INTO kvartal_auth_users(id,username,email,role,email_verified_at) VALUES ($1,$2,$3,'user',NOW())",
      [id,name,name+'@example.invalid'])
    await query("INSERT INTO kvartal_auth_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL '2 hours')",
      [createHash('sha256').update(token).digest('hex'),id])
    return 'kvartal_auth='+token
  }
  async function client(cookie) {
    const socket=io(url,{autoConnect:false,reconnection:false,transports:['websocket'],extraHeaders:{Cookie:cookie}})
    clients.push(socket)
    socket.on('room',s=>{socket.snap=s})
    socket.on('sessionScope',id=>{socket.owner=id})
    socket.sendCommand=(event,payload)=>socket.timeout(5000).emitWithAck(event,payload)
    socket.connect()
    await once(socket,'lobbies',{signal:AbortSignal.timeout(8000)})
    return socket
  }
  assert.ok(pool.listenerCount('error')>0)
  pool.emit('error',new Error('PRIVATE_FIXTURE'))
  const malformed=await request('admin/login','','{"password":"PRIVATE_FIXTURE"')
  assert.equal(malformed.status,400)
  assert.doesNotMatch(await malformed.text(),/PRIVATE_FIXTURE/)
  const admin=await login(password)
  await initializeAuthDatabase(pool,owner,password)
  assert.equal((await overview(admin)).status,200)
  const adminSocket=await client(admin)
  assert.ok(adminSocket.owner)
  const replacement=randomUUID()
  await initializeAuthDatabase(pool,owner,replacement)
  assert.equal((await overview(admin)).status,403)
  const closed=once(adminSocket,'disconnect',{signal:AbortSignal.timeout(5000)})
  adminSocket.emit('resume','x'.repeat(43),()=>{})
  await closed
  assert.equal((await request('admin/login','',JSON.stringify({username:owner,password}))).status,401)
  assert.equal((await overview(await login(replacement))).status,200)
  const alice=await user('Alice'), bob=await user('Bob')
  assert.equal((await overview(alice)).status,403)
  const a=await client(alice), b=await client(bob), tab=await client(bob)
  const secret='PRIVATE_FIXTURE'
  const created=await a.sendCommand('create',{name:'Alice',color:0,password:secret,registeredOnly:true,listed:false})
  assert.ok(created.ok,created.error)
  const {code,playerId,token}=created.data
  const view=await b.sendCommand('join',{code,spectator:true,profile:{name:'Bob',color:1},password:secret})
  assert.ok(view.ok,view.error)
  assert.equal((await b.sendCommand('resume',token)).ok,false)
  assert.equal((await a.sendCommand('resume',view.data.token)).ok,false)
  assert.ok((await tab.sendCommand('resume',view.data.token)).ok)
  const snapshot=JSON.stringify(b.snap)
  assert.doesNotMatch(snapshot,/PRIVATE_FIXTURE|@example.invalid|passwordHash|accountId|commandVersions|token_hash|firebase_uid/)
  for (const value of [token,view.data.token,alice.split('=')[1],bob.split('=')[1]])
    assert.ok(!snapshot.includes(value))
  const message={code,player:playerId,version:a.snap.commandVersion,payload:'Одне повідомлення'}
  assert.ok((await a.sendCommand('chat',message)).ok)
  await pause(370)
  const duplicate=await a.sendCommand('chat',message)
  assert.equal(duplicate.ok,false)
  assert.match(duplicate.error,/Стан гри змінився/)
  assert.equal(a.snap.room.chat.filter(item=>item.text===message.payload).length,1)
  const action=(event,payload)=>a.sendCommand(event,{code,player:playerId,version:a.snap.commandVersion,payload})
  assert.ok((await action('cardAction',{type:'grant',revision:0,to:playerId,amount:100})).ok)
  assert.ok((await action('cardAction',{type:'minerStart',bet:10,count:2})).ok)
  assert.equal(a.snap.cardGame.miner.count,2)
  assert.equal('mines' in a.snap.cardGame.miner,false)
  assert.equal(b.snap.cardGame,undefined)
  assert.equal(b.snap.balances,undefined)
  const disconnected=[b,tab].map(s=>once(s,'disconnect',{signal:AbortSignal.timeout(5000)}))
  assert.equal((await request('logout',bob,'{}')).status,200)
  await Promise.all(disconnected)
  const guest=await client(bob)
  assert.equal(guest.owner,null)
  assert.equal((await guest.sendCommand('resume',view.data.token)).ok,false)
  assert.equal((await guest.sendCommand('join',{code,spectator:true,profile:{name:'Guest',color:2},password:secret})).ok,false)
  assert.ok(a.connected)
  const rules=await action('action',{type:'rules',revision:0,rules:a.snap.room.rules,
    access:{listed:false,registeredOnly:true,password:randomUUID()}})
  assert.ok(rules.ok,rules.error)
  const digest=createHash('sha256').update(view.data.token).digest('hex')
  assert.equal((await query('SELECT 1 FROM kvartal_game_sessions WHERE hash=$1',[digest])).rows.length,0)
  console.log('security checks passed')
}
try { await check() }
catch (error) { console.error(error); process.exitCode=1 }
finally {
  for (const socket of clients) socket.close()
  await rm(dir,{recursive:true,force:true})
  process.exit(process.exitCode ?? 0)
}
