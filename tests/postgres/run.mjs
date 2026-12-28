import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { cluster, freePort } from './cluster.mjs'
import { initializeAuthDatabase } from '../../server/auth.ts'
import { createRoom, playerFor, log, applyAction } from '../../server/game.ts'
import { applyCupsAction } from '../../server/cups.ts'
import { pokerAction } from '../../server/poker.ts'
import { confirmRouletteBet } from '../../server/roulette.ts'
import { openStore } from '../../server/store.ts'
import { postgresStore } from '../../server/postgresStore.ts'

const hash = data=>createHash('sha256').update(data).digest('hex')
const token = ()=>randomBytes(32).toString('base64url')
const player = (name,color)=>({...playerFor(randomUUID(),{name,color}),accountId:randomUUID()})
const alice=player('Alice',0), bob=player('Bob',1)
const cookie = new Map([[alice,token()],[bob,token()]])
const seat = new Map([[alice,token()],[bob,token()]])
const code='TEST2'
const test = await cluster()
const {dir,env,run} = test
let {db,restore} = test
const rows = async (sql,params) => (await db.query(sql,params)).rows
const count = async (table,game) => (await rows('SELECT count(*)::int AS n FROM '+table+' WHERE game=$1',[game]))[0].n
const sockets = []
let child, base
async function until(predicate) {
  const deadline = Date.now()+10000
  do {
    if (await predicate()) return
    await wait(40)
  } while (Date.now()<deadline)
  throw new Error('Timed out waiting for database state')
}

async function start(point='') {
  const port = await freePort()
  base='http://127.0.0.1:'+port
  child=fork(new URL('./server.mjs',import.meta.url),[],{
    env:{...env,PORT:String(port),RENDER:'false',NODE_ENV:'production',AUTH_DATABASE_URL:test.url,
      KVARTAL_GAME_STORAGE:'postgres',KVARTAL_DB:join(dir,'unused.sqlite'),CRASH_POINT:point,
      FIREBASE_API_KEY:'fixture',FIREBASE_PROJECT_ID:'local-fixture'},
    execArgv:[],silent:true,windowsHide:true,
  })
  child.stderr.pipe(process.stderr)
  child.stdout.resume()
  const [msg]=await once(child,'message',{signal:AbortSignal.timeout(20000)})
  assert.equal(msg.point,'started')
  assert.equal((await fetch(base+'/health/ready')).status,200)
}
async function interrupt() {
  if (child && child.exitCode===null && !child.signalCode) {
    const stopped=once(child,'exit',{signal:AbortSignal.timeout(10000)})
    assert.ok(child.kill('SIGKILL'))
    await stopped
  }
  for (const socket of sockets.splice(0)) socket.close()
}
async function connect(who,roomToken=seat.get(who)) {
  const s=io(base,{autoConnect:false,reconnection:false,forceNew:true,transports:['websocket'],
    extraHeaders:{Cookie:'kvartal_auth='+cookie.get(who)}})
  sockets.push(s)
  s.on('room',snap=>{s.snap=snap})
  s.connect()
  await once(s,'lobbies',{signal:AbortSignal.timeout(10000)})
  s.call=(event,body)=>s.timeout(8000).emitWithAck(event,body)
  s.command=async (event,payload)=>{
    const {room,you,commandVersion}=s.snap
    const result=await s.call(event,{code:room.code,player:you,version:commandVersion,payload})
    assert.ok(result.ok,event+' '+result.error)
    return result.data
  }
  const reply=await s.call('resume',roomToken)
  assert.ok(reply.ok,reply.error)
  assert.equal(s.snap.you,who.id)
  return s
}
async function outcome(game,won=true) {
  for (const table of ['kvartal_auth_stat_events','kvartal_match_history']) {
    assert.equal(await count(table,game),1,table+' '+game)
  }
  assert.deepEqual(await rows(`SELECT s.played,s.wins,e.won,h.won AS recorded
    FROM kvartal_auth_game_stats s JOIN kvartal_auth_stat_events e USING(user_id,game)
    JOIN kvartal_match_history h USING(user_id,game,event_id) WHERE s.game=$1 AND s.user_id=$2`,
    [game,alice.accountId]),[{played:1,wins:Number(won),won,recorded:won}])
}
async function achievements(){
  return (await rows('SELECT achievement_id FROM kvartal_user_achievements WHERE user_id=$1 ORDER BY 1',
    [alice.accountId])).map(r=>r.achievement_id)
}
async function snapshot(pool) {
  const result={}
  const tables=await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'kvartal_%' ORDER BY 1")
  for (const {tablename} of tables.rows) {
    assert.match(tablename,/^kvartal_[a-z_]+$/)
    const {rows}=await pool.query('SELECT to_jsonb(t)::text AS item FROM '+tablename+' t ORDER BY 1')
    result[tablename]={count:rows.length,digest:hash(JSON.stringify(rows))}
  }
  return result
}
function pendingRoom(auction) {
  const r=createRoom(auction?'BIDS2':'SWAP2',structuredClone(alice),1000)
  r.players.push(structuredClone(bob))
  const online=new Set([alice.id,bob.id])
  for (const id of online) applyAction(r,id,{type:'ready',ready:true},1000,online)
  applyAction(r,alice.id,{type:'start'},1000,online,(_min,max)=>max-1)
  const dice=[1,2]
  applyAction(r,alice.id,{type:'roll'},1100,online,()=>dice.shift())
  if (auction) {
    applyAction(r,alice.id,{type:'decline'},1200,online)
    applyAction(r,alice.id,{type:'bid',amount:100},1300,online)
  } else {
    applyAction(r,alice.id,{type:'buy'},1200,online)
    applyAction(r,alice.id,{type:'trade',to:bob.id,offer:{cash:0,passes:0,cells:[3]},
      want:{cash:40,passes:0,cells:[]}},1300,online)
  }
  return r
}

async function resumeDecisions(recovered) {
  for (const key of ['BIDS2','SWAP2']) {
    const before=await recovered.get(key)
    assert.deepEqual(before,await games.get(key))
    assert.ok(recovered.due(before.deadline,()=>true).includes(key))
    const action=key==='BIDS2'?{type:'pass'}:{type:'accept',id:before.trades[0].id}
    const decide=()=>recovered.write(async tx=>{
      const state=await tx.get(key)
      applyAction(state,bob.id,action,1400)
      await tx.save(state)
    })
    await decide()
    const after=await recovered.get(key)
    assert.equal(after.assets[3].owner,key==='BIDS2'?alice.id:bob.id)
    assert.equal(after.players[0].cash,before.players[0].cash+(key==='BIDS2'?-100:40))
    await assert.rejects(decide,/завершився|недоступна/)
    assert.deepEqual(await recovered.get(key),after)
  }
  console.log('PASS restored trade, auction, deadlines and duplicate decisions')
}

async function backup() {
  const archive=join(dir,'test.dump')
  env.PGSERVICEFILE=join(dir,'services.conf')
  writeFileSync(env.PGSERVICEFILE,'[kvartal_backup]\ndbname=kvartal_test\n[kvartal_restore_test]\ndbname=kvartal_restore\n')
  const psql=['-X','-A','-t','-v','ON_ERROR_STOP=1']
  for (const [service,name] of [['kvartal_backup','kvartal_test'],['kvartal_restore_test','kvartal_restore']]) {
    const preflight=run('psql',[...psql,'service='+service,'-c','\\conninfo',
      '-c','SELECT current_database(),current_user,now(),pg_is_in_recovery()',
      '-c',"SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')"])
    assert.ok(preflight.includes(name+'|kvtest|'))
    if (service==='kvartal_restore_test') assert.equal(preflight.trim().split('\n').at(-1),'0')
  }
  const before=await snapshot(db)
  const start=performance.now()
  env.PGSERVICE='kvartal_backup'
  try { run('pg_dump',['-Fc','--file',archive]) }
  finally { delete env.PGSERVICE }
  const sha=hash(readFileSync(archive))
  writeFileSync(archive+'.sha256',sha+'  test.dump\n')
  assert.equal(hash(readFileSync(archive)),readFileSync(archive+'.sha256','utf8').split(' ')[0])
  assert.match(run('pg_restore',['--list',archive]),/TABLE DATA public kvartal_game_rooms/)
  const restoreStart=performance.now()
  run('pg_restore',['--dbname=service=kvartal_restore_test','--exit-on-error','--single-transaction','--no-owner','--no-acl',archive])
  const elapsed=Math.round(performance.now()-restoreStart)
  const after=await snapshot(restore)
  assert.deepEqual(after,before)
  const sequences="SELECT sequencename,last_value FROM pg_sequences WHERE schemaname='public' ORDER BY 1"
  assert.deepEqual((await restore.query(sequences)).rows,await rows(sequences))
  const verified=run('psql',[...psql,'service=kvartal_restore_test','-f',
    fileURLToPath(new URL('verify.sql',import.meta.url))]).trim().split(/\r?\n/)
  assert.ok(verified.includes('finished|1'))
  assert.deepEqual(verified.slice(-2),['0','0'])
  const recovered=await postgresStore(restore)
  assert.deepEqual(await recovered.get(code),await games.get(code))
  assert.deepEqual(await recovered.session(hash(seat.get(alice))),await games.session(hash(seat.get(alice))))
  assert.deepEqual(await recovered.solo(bob.accountId),{version:2,game:{balance:433}})
  const verifyMs=Math.round(performance.now()-restoreStart)
  await resumeDecisions(recovered)
  console.log('PASS pg_dump + pg_restore', {tables:Object.keys(after).length,
    rows:Object.values(after).reduce((n,t)=>n+t.count,0),bytes:readFileSync(archive).length,
    dumpAndVerifyMs:Math.round(restoreStart-start),restoreMs:elapsed,restoreAndReadbackMs:verifyMs})
}

let games
try {
  await initializeAuthDatabase(db)
  for (const who of [alice,bob]) {
    await db.query("INSERT INTO kvartal_auth_users(id,username,role,email_verified_at) VALUES($1,$2,'user',now())",[who.accountId,who.name])
    await db.query("INSERT INTO kvartal_auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[hash(cookie.get(who)),who.accountId])
  }
  const room=createRoom(code,alice,Date.now())
  room.players.push(bob)
  room.cardGames={[alice.id]:{balance:100},[bob.id]:{balance:100}}
  const {revision}=applyCupsAction(room,alice.id,{type:'start',bet:10},{coinCup:0}).round
  const legacy=createRoom('OLD22',player('Legacy',0),1)
  const oldId=legacy.host
  legacy.cardGames={[oldId]:{balance:70,poker:{status:'playing',bet:30}}}
  delete legacy.rules
  delete legacy.players[0].token
  log(legacy,'Імпорт','room',100)
  const file=join(dir,'source.sqlite')
  const local=openStore(file)
  local.transaction(()=>{
    local.save(room)
    local.save(pendingRoom(true))
    local.save(pendingRoom(false))
    local.save(legacy)
    for (const who of [alice,bob]) local.addSession(hash(seat.get(who)),code,who.id,who.name,who.accountId)
    local.saveSolo(bob.accountId,{version:2,game:{balance:433}})
  })
  local.close()
  const original=hash(readFileSync(file))
  // A late unique conflict must roll back all earlier inserts and the migration marker.
  const collision=await postgresStore(test.conflict)
  await collision.write(tx=>tx.save(legacy))
  const clean=await snapshot(test.conflict)
  await assert.rejects(postgresStore(test.conflict,file),{code:'23505'})
  assert.deepEqual(await snapshot(test.conflict),clean)
  games=await postgresStore(db,file)
  await postgresStore(db,file)
  assert.equal(hash(readFileSync(file)),original)
  assert.equal((await rows('SELECT * FROM kvartal_game_imports')).length,1)
  assert.deepEqual(await games.history(legacy.code,'log',1000,10),legacy.logs)
  await games.write(async tx=>{
    const state=await tx.get(legacy.code)
    assert.ok(state.players[0].token && state.rules.maxPlayers)
    assert.equal(state.cardGames[oldId].balance,100)
    await tx.save(state)
  })
  assert.equal((await games.get(legacy.code)).cardGames[oldId].balance,100)
  console.log('PASS import, retry, atomic collision, legacy refund')

  const initial=await snapshot(db)
  await assert.rejects(games.write(async tx=>{
    const state=await tx.get(code)
    log(state,'rollback','room',Date.now())
    await tx.save(state)
    await tx.removeSession(hash(seat.get(alice)))
    await tx.saveSolo(bob.accountId,{game:{balance:999}})
    throw new Error('rollback fixture')
  }),/rollback fixture/)
  assert.deepEqual(await snapshot(db),initial)
  console.log('PASS rollback of state, history, session and solo')

  const pick={code,player:alice.id,version:0,payload:{type:'pick',cup:0,revision}}
  for (const point of ['before','after']) {
    await start(point)
    const a=await connect(alice)
    const boundary=once(child,'message',{signal:AbortSignal.timeout(12000)})
    let acknowledged=false
    a.emit('cups',pick,()=>{acknowledged=true})
    const [msg]=await boundary
    assert.equal(msg.point,point)
    assert.ok(msg.pid>0)
    await interrupt()
    await until(async()=>!(await rows('SELECT 1 FROM pg_stat_activity WHERE pid=$1',[msg.pid])).length)
    assert.equal(acknowledged,false)
    if (point==='before') assert.deepEqual(await snapshot(db),initial)
    else {
      await outcome('cups')
      assert.deepEqual(await achievements(),['cups_sharp_eye','first_spark'])
      assert.equal((await games.get(code)).cardGames[alice.id].balance,120)
    }
    console.log('PASS kill '+point+' COMMIT without ACK')
  }
  await start()
  const a=await connect(alice), b=await connect(bob), tab=await connect(alice)
  const duplicate=await a.call('cups',pick)
  assert.equal(duplicate.ok,false)
  assert.match(duplicate.error,/Стан гри змінився/)
  await outcome('cups')
  const paid=await games.get(code)
  assert.equal(paid.cardGames[alice.id].balance,120)
  assert.equal(paid.cupsGame.history.length,1)
  assert.equal(paid.cupsGame.history[0].payout,30)
  const msg={code,player:alice.id,version:1,payload:'Alice'}
  const barrier=await db.connect()
  let queued
  try {
    await barrier.query('BEGIN')
    await barrier.query('SELECT code FROM kvartal_game_rooms WHERE code=$1 FOR UPDATE',[code])
    // The shared chat cooldown is 350 ms. Hold the row until both tabs
    // reach the database rather than accidentally testing the rate limiter.
    queued=Promise.all([a.call('chat',msg),wait(500).then(()=>tab.call('chat',msg)),
      b.call('chat',{code,player:bob.id,version:0,payload:'Bob'})])
    queued.catch(()=>{})
    await until(async()=> (await rows(`SELECT pid FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock'
      AND query LIKE 'SELECT state FROM kvartal_game_rooms%FOR UPDATE'`)).length===3)
  } finally {
    await barrier.query('ROLLBACK')
    barrier.release()
  }
  const replies=await queued
  assert.match(replies.find(r=>!r.ok)?.error ?? '',/Стан гри змінився/)
  assert.ok(replies[2].ok,replies[2].error)
  assert.equal(replies.filter(r=>r.ok).length,2)
  assert.deepEqual((await games.history(code,'chat',1e6,10)).map(r=>r.text).sort(),['Alice','Bob'])
  assert.equal((await games.get(code)).version,paid.version+2)
  console.log('PASS replay, competing tabs and concurrent players')

  for (const s of [a,b]) await s.command('action',{type:'ready',ready:true,revision:0})
  await a.command('action',{type:'start'})
  for(const s of [a,b]) await s.command('durak',{type:'sit',buy:10})
  await a.command('durak',{type:'deal'})
  const leave={code,player:bob.id,version:b.snap.commandVersion,payload:null}
  await b.command('leave',null)
  assert.equal((await b.call('leave',leave)).ok,false)
  const done=await games.get(code)
  assert.equal(done.status,'finished')
  assert.equal(done.winner,alice.id)
  assert.equal(done.deadline,null)
  assert.equal(await games.session(hash(seat.get(bob))),undefined)
  await outcome('board')
  assert.equal(done.cardGames[alice.id].balance,130)
  assert.equal(done.durak.hand.seats.find(p=>p.id===alice.id).payout,20)
  await outcome('durak')
  assert.ok((await achievements()).includes('durak_champion'))
  console.log('PASS departure settles board and Durak with statistics')
  await interrupt()

  // Restore a two-table fixture with Bob to act on both tables.
  const side=createRoom('SIDE2',structuredClone(bob),Date.now())
  side.players.push(structuredClone(alice))
  side.cardGames={[alice.id]:{balance:90},[bob.id]:{balance:90}}
  const online=new Set([alice.id,bob.id])
  for(const id of online) pokerAction(side,id,{type:'sit',buy:10},online,Date.now())
  pokerAction(side,bob.id,{type:'deal'},online,Date.now())
  assert.equal(side.poker.hand.seats[side.poker.hand.turn].id,bob.id)
  side.blackjack={waiting:[],hand:{...structuredClone(side.poker.hand),turn:0,price:10,board:[],
    seats:side.players.map((p,i)=>({id:p.id,name:p.name,stack:0,total:10,street:0,payout:0,
      folded:false,action:'',actedAt:i===1?0:null,hand:[{rank:10,suit:'♠'},{rank:i?10:7,suit:'♥'}]}))}}
  const other=token()
  const wheel=createRoom('WHEL2',structuredClone(alice),Date.now())
  wheel.cardGames={[alice.id]:{balance:100}}
  confirmRouletteBet(wheel,alice.id,{type:'confirm',bet:10,round:1,pick:{kind:'number',value:7}},1)
  await games.write(async tx=>{
    await tx.save(side)
    await tx.addSession(hash(other),side.code,bob.id,bob.name,bob.accountId)
    await tx.save(wheel)
  })
  await start()
  const back=await connect(alice)
  assert.equal(back.snap.room.winner,alice.id)
  assert.equal((await back.call('cups',pick)).ok,false)
  await outcome('cups')
  await outcome('board')
  await outcome('durak')
  const ranking=await fetch(base+'/api/auth/community/leaderboard?game=durak',
    {headers:{Cookie:'kvartal_auth='+cookie.get(alice)}})
  assert.equal(ranking.status,200)
  const {me}=await ranking.json()
  assert.equal(me.wins,1)
  assert.equal(me.played,1)
  assert.equal(Number(me.rank),1)
  const departing=await connect(bob,other)
  await departing.command('leave',null)
  await outcome('poker')
  await outcome('blackjack')
  const settled=await games.get(side.code)
  assert.equal(settled.blackjack.hand.seats[1].payout,20)
  assert.ok(settled.poker.hand.seats[1].won)
  for(const id of ['blackjack_winner','poker_shark']) assert.ok((await achievements()).includes(id))
  await until(async()=>await count('kvartal_auth_stat_events','roulette')===1)
  const spin=await games.get(wheel.code)
  const result=spin.rouletteGame.history[0].results[0]
  assert.equal(spin.cardGames[alice.id].balance,90+result.payout)
  assert.equal(spin.rouletteGame.pending,undefined)
  await outcome('roulette',result.payout>10)
  await interrupt()
  await start()
  await wait(750)
  await outcome('roulette',result.payout>10)
  assert.deepEqual(await games.get(wheel.code),spin)
  await interrupt()
  console.log('PASS poker, blackjack and offline roulette after restart')
  const committed=await snapshot(db)
  const restarted=await test.restart()
  db=restarted.db
  restore=restarted.restore
  assert.deepEqual(await snapshot(db),committed)
  games=await postgresStore(db)
  await outcome('cups')
  await outcome('durak')
  assert.equal((await games.get(code)).cardGames[alice.id].balance,130)
  console.log('PASS PostgreSQL immediate stop and WAL recovery')
  await backup()
} finally {
  try { await interrupt() } finally { await test.stop() }
}
