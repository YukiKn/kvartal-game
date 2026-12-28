import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { promisify } from 'node:util'
import { hashRoomPassword, verifyRoomPassword, passwordQueue, PasswordBusy } from '../server/passwords.ts'
import { roomStorage, readSetting, writeSetting } from '../src/savedRooms.ts'
import { createRoom, playerFor } from '../server/game.ts'
import { applyCardAction } from '../server/cardGames.ts'
import { applyCupsAction } from '../server/cups.ts'
import { confirmRouletteBet, settleRoulette } from '../server/roulette.ts'
import { durakAction } from '../server/durak.ts'
import { blackjackAction, pokerAction } from '../server/poker.ts'

test('Паролі кімнат читають старий формат scrypt і відхиляють пошкоджений запис', async () => {
  // Fixed output of the pre-migration room password implementation.
  const legacy = 'scrypt$00112233445566778899aabbccddeeff$1c30a6ac36ba7ac2976844ad02ce15342d0f7bc069052ef3a1dc9b5a215c0f4c'
  const password = 'fixture-2026'
  assert.ok(await verifyRoomPassword(password, legacy))
  assert.equal(await verifyRoomPassword('different', legacy), false)
  for (const hash of ['', legacy.slice(0,-2), legacy+'$extra', legacy.replace('0011','nope')])
    assert.equal(await verifyRoomPassword(password, hash), false)
  const hash = await hashRoomPassword(password)
  assert.notEqual(hash, await hashRoomPassword(password))
  assert.ok(await verifyRoomPassword(password, hash))
})

test('Черга паролів обмежує роботу і очікування, звільняє місце після помилки', async () => {
  const run = passwordQueue(2, 2)
  const order: number[] = []
  let finish!: () => void
  const gate = new Promise<void>(resolve => { finish = resolve })
  const work = [1,2,3,4].map(i => run(async () => {
    order.push(i)
    await gate
    if (i === 1) throw new Error('fixture')
  }))
  await assert.rejects(run(async () => {}), PasswordBusy)
  assert.deepEqual(order, [1,2])
  finish()
  const results = await Promise.allSettled(work)
  assert.deepEqual(results.map(r => r.status), ['rejected','fulfilled','fulfilled','fulfilled'])
  assert.deepEqual(order, [1,2,3,4])
  assert.equal(await run(async () => true), true)
})

test('Збережені місця ізольовані за акаунтом, недоступне сховище не зупиняє меню', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const data = new Map<string,string>()
  const a = roomStorage('a'), b = roomStorage('b'), guest = roomStorage(null)
  const session = { token:'x'.repeat(43), code:'AB234', playerId: randomUUID() }
  try {
    Object.defineProperty(globalThis,'localStorage',{ configurable:true, value:{
      getItem:(key:string) => data.get(key) ?? null,
      setItem:(key:string, value:string) => data.set(key,value),
      removeItem:(key:string) => data.delete(key),
    } })
    for (const raw of ['null','{','{"a":null}','[]']) {
      data.set('kvartal-sessions:user:a',raw)
      assert.deepEqual(a.list(),[])
    }
    data.set('kvartal-sessions',JSON.stringify({AB234:session}))
    assert.deepEqual(a.list(),[])
    b.rejectLegacy(session.token)
    assert.equal(b.find(session.code,false),undefined)
    assert.deepEqual(a.find(session.code,false),session)
    assert.ok(a.begin(session.token))
    assert.ok(a.remember(session))
    for (const other of [b,guest]) {
      assert.deepEqual(other.list(),[])
      assert.equal(other.pendingToken(),undefined)
      assert.equal(other.find(session.code,false),undefined)
    }
    assert.deepEqual(roomStorage('a').list(),[session])
    a.clearPending(session.token)
    assert.equal(a.pendingToken(),undefined)
    Object.defineProperty(globalThis,'localStorage',{get(){throw new Error('disabled')}})
    assert.equal(readSetting('theme'),null)
    assert.equal(writeSetting('theme','dark'),false)
    assert.equal(a.begin(session.token),false)
    assert.deepEqual(a.list(),[])
  } finally {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous)
    else Reflect.deleteProperty(globalThis,'localStorage')
  }
})

function fixture(balance:number) {
  const id=randomUUID()
  const room=createRoom('AB234',playerFor(id,{name:'Alice',color:0}),1)
  room.cardGames = {[id]:{balance}}
  const wheel=()=>confirmRouletteBet(room,id,{type:'confirm',round:1,bet:10,pick:{kind:'number',value:7}},1000)
  const cups=()=>applyCupsAction(room,id,{type:'start',bet:10},{coinCup:0})
  const grant=()=>applyCardAction(room,id,{type:'grant',revision:0,to:id,amount:1})
  return {room,id,wheel,cups,grant,wallet:room.cardGames[id]}
}

test('D06 · Старти і виплати рулетки та стаканчиків у будь-якому порядку враховують спільну межу', () => {
  for (const reverse of [true,false]) {
    const f=fixture(999_999_650)
    if (reverse) f.cups()
    else f.wheel()
    assert.throws(reverse ? f.wheel : f.cups,/ліміт балансу/)
    assert.equal(f.wallet.balance,999_999_640)
    const {room,id,wheel,cups,grant,wallet}=fixture(999_999_630)
    wheel()
    const revision=cups().round.revision
    assert.throws(grant,/ліміт балансу/)
    const settle=()=>settleRoulette(room,16000,()=>7)
    if (reverse) settle()
    applyCupsAction(room,id,{type:'pick',cup:0,revision})
    if (!reverse) settle()
    assert.equal(wallet.balance,1_000_000_000)
  }
})

test('D06 · Міни та карткові столи резервують можливий виграш до видачі фішок', () => {
  const f=fixture(999_999_760)
  applyCardAction(f.room,f.id,{type:'minerStart',bet:10,count:1})
  assert.throws(f.grant,/ліміт балансу/)
  for (const act of [pokerAction,blackjackAction,durakAction]) {
    for (const balance of [999_999_990,999_999_995]) {
      const {room,id,grant,wallet}=fixture(balance)
      const second=randomUUID()
      room.players.push(playerFor(second,{name:'Bob',color:1}))
      room.cardGames![second]={balance:100}
      const online=new Set([id,second])
      for (const player of online) act(room,player,{type:'sit',buy:10},online,100)
      const deal=()=>act(room,id,{type:'deal'},online,200)
      if (balance === 999_999_990) {
        deal()
        if (room.blackjack?.hand?.showdown) {
          // Both players can receive a natural and settle immediately.
          assert.equal(wallet.balance,balance)
          grant()
          assert.equal(wallet.balance,balance+1)
        } else assert.throws(grant,/ліміт балансу/)
      } else {
        assert.throws(deal,/ліміт балансу/)
        assert.equal(wallet.balance,balance)
      }
    }
  }
})

test('PostgreSQL · Ротація власника, доступ глядачів, повтор команд, logout та помилки пулу', async () => {
  const {stdout,stderr}=await promisify(execFile)(process.execPath,['tests/fixtures/security.mjs'],{timeout:60_000})
  assert.doesNotMatch(stdout+stderr,/PRIVATE_FIXTURE/)
  assert.match(stdout,/security checks passed/)
})
