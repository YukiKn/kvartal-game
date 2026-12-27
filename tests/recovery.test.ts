import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { applyAction, createRoom, log, playerFor } from '../server/game.ts'
import { openStore } from '../server/store.ts'
import { postgresStore } from '../server/postgresStore.ts'
import { confirmRouletteBet, settleRoulette } from '../server/roulette.ts'

test('міграція SQLite, відкат і повторний старт із PostgreSQL на чистому диску', {timeout:60000}, async t => {
  const dir = await mkdtemp(join(tmpdir(),'kvartal-migration-'))
  const source = join(dir,'local.sqlite')
  const pg = new PGlite()
  t.after(async () => {
    await pg.close()
    await rm(dir,{recursive:true,force:true})
  })
  const query = async (sql:string, args?:unknown[]) => args
    ? pg.query<Record<string,unknown>>(sql,args)
    : (await pg.exec(sql)).at(-1)!
  const pool = {query, connect:async () => ({query,release(){}}),end:async () => {}}
  const alice = playerFor(randomUUID(),{name:'Олена',color:0})
  const bob = playerFor(randomUUID(),{name:'Ігор',color:1})
  const room = createRoom('A2BCD',alice,1000)
  room.players.push(bob)
  const online = new Set([alice.id,bob.id])
  for (const player of room.players) applyAction(room,player.id,{type:'ready',ready:true},1000,online)
  applyAction(room,alice.id,{type:'start'},1000,online,(_min,max)=>max-1)
  const dice = [1,2]
  applyAction(room,alice.id,{type:'roll'},1100,online,()=>dice.shift()!)
  applyAction(room,alice.id,{type:'buy'},1200,online)
  applyAction(room,alice.id,{type:'trade',to:bob.id,offer:{cash:0,passes:0,cells:[3]},want:{cash:40,passes:0,cells:[]}},1300,online)
  room.cardGames = {[alice.id]:{balance:100}}
  confirmRouletteBet(room,alice.id,{type:'confirm',bet:10,round:1,pick:{kind:'number',value:7}},1400)
  const deadline = room.rouletteGame!.pending!.deadline
  const local = openStore(source)
  local.transaction(()=>{
    local.save(room)
    local.addSession('hash',room.code,alice.id,alice.name,'account-a')
    local.saveSolo('account-b',{game:{balance:433},version:2})
  })
  local.close()
  const empty = await postgresStore(pool)
  await empty.write(tx => tx.save(room))
  await assert.rejects(postgresStore(pool,source), /duplicate key/)
  assert.equal((await query('SELECT * FROM kvartal_game_imports')).rows.length,0)
  assert.equal(await empty.session('hash'),undefined)
  // Remove the synthetic collision in this disposable in-memory test database.
  await query('TRUNCATE kvartal_game_history,kvartal_game_sessions,kvartal_game_rooms')
  const games = await postgresStore(pool,source)
  assert.equal((await games.session('hash'))?.accountId,'account-a')
  assert.equal((await games.get(room.code))?.assets[3].owner,alice.id)
  assert.equal((await games.get(room.code))?.players[0].cash,1440)
  assert.deepEqual(games.due(deadline,()=>false),[room.code])
  const accept = async (abort:boolean) => games.write(async tx => {
    const state = (await tx.get(room.code))!
    applyAction(state,bob.id,{type:'accept',id:room.trades[0].id},1500,online)
    await tx.save(state)
    if (abort) throw new Error('interrupted')
  })
  await assert.rejects(accept(true), /interrupted/)
  assert.deepEqual((await games.get(room.code))?.trades,room.trades)
  assert.deepEqual(await games.history(room.code,'log',1e6,80),room.logs)
  await accept(false)
  await assert.rejects(accept(false), /недоступна/)
  const second = await postgresStore(pool,source)
  assert.equal((await second.get(room.code))?.assets[3].owner,bob.id)
  await second.write(async tx => {
    const state = (await tx.get(room.code))!
    assert.equal(settleRoulette(state,deadline,()=>7)?.results[0].payout,360)
    log(state,'Розрахунок завершено','game',deadline)
    await tx.save(state)
    await tx.saveSolo('account-b',{game:{balance:420},version:3})
  })
  const fresh = await postgresStore(pool)
  const restored = (await fresh.get(room.code))!
  assert.equal(restored.turn,room.turn)
  assert.equal(restored.deadline,room.deadline)
  assert.equal(restored.players[0].cash,1480)
  assert.equal(restored.players[1].cash,1460)
  assert.equal(restored.assets[3].owner,bob.id)
  assert.deepEqual(restored.trades,[])
  assert.equal(settleRoulette(restored,deadline+1),undefined)
  assert.equal(restored.cardGames![alice.id].balance,450)
  assert.equal((await fresh.solo('account-b')).game.balance,420)
  assert.equal((await fresh.session('hash'))?.player,alice.id)
  assert.deepEqual(fresh.due(room.deadline!,()=>false),[])
  assert.deepEqual(fresh.due(room.deadline!,()=>true),[room.code])
  const unchanged = openStore(source)
  assert.equal(unchanged.get(room.code)?.assets[3].owner,alice.id)
  unchanged.close()
})
