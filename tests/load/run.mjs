import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { cluster, freePort } from '../postgres/cluster.mjs'
import { initializeAuthDatabase } from '../../server/auth.ts'
import { roomCommands } from '../../shared/protocol.ts'
import { historyLimit, restoreHistory } from '../../shared/history.ts'

const [size='all',seconds='0',rounds='3']=process.argv.slice(2)
const levels=[10,25,50,100]
assert.ok(size==='all'||levels.includes(+size))
assert.ok(Number.isInteger(+seconds)&&+seconds>=0&&+seconds<=7200)
assert.ok(Number.isInteger(+rounds)&&+rounds>=1&&+rounds<=10)
function latency(values) {
  const a=values.slice().sort((a,b)=>a-b)
  const q=p=>+(a[Math.ceil(p*a.length)-1]??0).toFixed(2)
  return {n:a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
}

async function run(n) {
  const test=await cluster()
  const users=[], commands=[], times={}, sockets=new Set()
  let child, errors=0, gaps=0, drops=0, snapshots=0, completed=0, cycles=0, connected=0
  try {
    const port=await freePort()
    await initializeAuthDatabase(test.db)
    for(let i=0;i<n;i++){
      const id=randomUUID(), name='Tester'+i, token=randomBytes(32).toString('base64url')
      await test.db.query("INSERT INTO kvartal_auth_users(id,username,role,email_verified_at) VALUES($1,$2,'user',now())",[id,name])
      await test.db.query("INSERT INTO kvartal_auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '4 hours')",
        [createHash('sha256').update(token).digest('hex'),id])
      users.push({name,token})
    }
    child=fork(new URL('./server.mjs',import.meta.url),[],{
      env:{...test.env,PORT:String(port),RENDER:'false',NODE_ENV:'production',AUTH_DATABASE_URL:test.url,
        KVARTAL_GAME_STORAGE:'postgres',KVARTAL_DB:join(test.dir,'unused.sqlite'),
        FIREBASE_API_KEY:'fixture',FIREBASE_PROJECT_ID:'local-fixture'},
      execArgv:[],silent:true,windowsHide:true,
    })
    child.stderr.pipe(process.stderr)
    child.stdout.resume()
    async function metrics(action) {
      const next=once(child,'message',{signal:AbortSignal.timeout(20000)})
      if(action) child.send(action)
      return (await next)[0]
    }
    assert.equal(await metrics(),'started')
    const url='http://127.0.0.1:'+port
    assert.equal((await fetch(url+'/health/ready')).status,200)

    async function connect(u){
      u.snap=undefined
      const s=u.s=io(url,{autoConnect:false,reconnection:false,forceNew:true,transports:['websocket'],
        auth:{historyV1:true},extraHeaders:{Cookie:'kvartal_auth='+u.token}})
      sockets.add(s)
      s.on('disconnect',reason=>{if(reason!=='io client disconnect') drops++})
      s.on('room',update=>{
        const snap=restoreHistory(u.snap,update)
        if(!snap) gaps++
        else u.snap=snap
        snapshots++
      })
      const start=performance.now()
      const ready=once(s,'lobbies',{signal:AbortSignal.timeout(15000)})
      s.connect()
      await ready
      ;(times.connect??=[]).push(performance.now()-start)
    }
    async function delivered(check,label){
      const deadline=performance.now()+5000
      while(!check()){
        if(performance.now()>deadline) throw new Error('Snapshot timeout: '+label)
        await sleep(5)
      }
    }
    async function send(u,event,payload){
      const key=event==='action'||event==='cups'?event+'.'+payload.type:event
      const body=roomCommands.has(event)
        ? {code:u.snap.room.code,player:u.snap.you,version:u.snap.commandVersion,payload}:payload
      const start=performance.now()
      try {
        const reply=await u.s.timeout(10000).emitWithAck(event,body)
        const elapsed=performance.now()-start
        assert.ok(reply.ok,key+' '+reply.error)
        commands.push(elapsed)
        ;(times[key]??=[]).push(elapsed)
        if(roomCommands.has(event)&&event!=='leave')
          await delivered(()=>u.snap.commandVersion>body.version,key)
        return reply.data
      } catch(e){errors++; throw e}
    }
    async function match(group,cycle){
      const players=group.slice(0,-1), watcher=group.at(-1), host=players[0], guest=players[1]
      const act=(u,type,extra={})=>send(u,'action',{type,...extra})
      const pause=()=>sleep(+seconds?500:100)
      const {code}=await send(host,'create',{name:host.name,color:0,listed:true})
      for(const [i,u] of group.entries()){
        if(!i) continue
        const member=await send(u,'join',{code,profile:{name:u.name,color:i%6},spectator:u===watcher})
        u.seat=member.token
      }
      assert.equal(watcher.snap.you,null)
      await pause()
      await Promise.all(players.map(u=>act(u,'ready',{ready:true,revision:0})))
      await pause()
      await act(host,'start')
      await pause()
      const current=()=>players.find(u=>u.snap.you===host.snap.room.players[host.snap.room.turn].id)
      const actor=current()
      await act(actor,'roll')
      await pause()
      await act(actor,'decline')
      await act(actor,'bid',{amount:100})
      for(const u of players) if(u!==actor) await act(u,'pass')
      await delivered(()=>actor.snap.room.assets[3]?.owner===actor.snap.you,'auction owner')
      await act(actor,'end')
      await delivered(()=>host.snap.room.players[host.snap.room.turn].id!==actor.snap.you,'next turn')
      await pause()
      await act(current(),'roll')
      await send(host,'cardAction',{type:'grant',revision:0,to:guest.snap.you,amount:100})
      await send(guest,'mode','cups')
      await send(guest,'cups',{type:'start',bet:10})
      await pause()
      await send(guest,'cups',{type:'pick',cup:0,revision:guest.snap.cardGame.cups.revision})
      await send(guest,'mode','board')
      for(let j=0;j<(+seconds?12:2);j++){
        await sleep(+seconds?1100:460)
        await Promise.all(group.map(u=>send(u,'chat','Хід '+cycle+' / '+j+' від '+u.name)))
        if(j===0){
          const id=guest.snap.you
          guest.s.close()
          sockets.delete(guest.s)
          await connect(guest)
          await send(guest,'resume',guest.seat)
          assert.equal(guest.snap.you,id)
        }
      }
      const expected=Math.min(historyLimit,group.length*(+seconds?12:2))
      await delivered(()=>watcher.snap.room.chat.length===expected,'spectator chat')
      for(const u of players.slice(1)) await send(u,'leave',null)
      await pause()
      await delivered(()=>host.snap.room.status==='finished','finished match')
      assert.equal(host.snap.room.winner,host.snap.you)
      completed++
      await send(watcher,'detach',null)
      await send(host,'detach',null)
    }

    const groups=[]
    for(let i=0;i<n;){
      const count=n===10?[3,5][groups.length]:2+groups.length%5
      groups.push(users.slice(i,i+count+1))
      i+=count+1
    }
    await metrics('reset')
    const start=performance.now()
    await Promise.all(users.map(connect))
    connected=users.filter(u=>u.s.connected).length
    assert.equal(connected,n)
    let last=0
    do {
      if(cycles) await sleep(650)
      await Promise.all(groups.map(group=>match(group,cycles)))
      cycles++
      if(+seconds) {
        const data=await metrics('sample')
        console.log(JSON.stringify({window:true,n,cycles,commands:latency(commands.slice(last)),...data}))
        last=commands.length
      }
    } while(+seconds?(performance.now()-start)<+seconds*1000:cycles<+rounds)
    const result=await metrics('sample')
    const records=await test.db.query("SELECT count(*)::int AS n FROM kvartal_game_rooms WHERE state::json->>'status'='finished'")
    assert.equal(records.rows[0].n,completed)
    const counts=await test.db.query(`SELECT
      (SELECT count(*)::int FROM kvartal_game_history WHERE channel='chat') AS chat,
      (SELECT count(*)::int FROM kvartal_auth_stat_events WHERE game='board' AND won) AS wins,
      (SELECT count(*)::int FROM kvartal_auth_stat_events WHERE game='cups') AS cups`)
    assert.deepEqual(counts.rows[0],{chat:times.chat.length,wins:completed,cups:completed})
    console.log(JSON.stringify({n,connected,cycles,completed,errors,drops,gaps,snapshots,commands:latency(commands),
      rps:commands.length/result.seconds,byEvent:Object.fromEntries(Object.entries(times).map(([k,v])=>[k,latency(v)])),...result}))
    assert.equal(errors+drops+gaps+result.failures,0)
  } catch(e){
    console.error({n,cycles,completed,errors,drops,gaps,commands:commands.length})
    throw e
  } finally {
    for(const s of sockets) s.close()
    if(child && child.exitCode===null&&!child.signalCode){
      const exited=once(child,'exit')
      child.kill('SIGKILL')
      await exited
    }
    await test.stop()
  }
}
for(const n of size==='all'?levels:[+size]) await run(n)
