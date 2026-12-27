import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { applyAction, createRoom, playerFor, tick } from '../server/game.ts'
import { decodeRoom, encodeRoom } from '../server/store.ts'
import { defaultArcadeRules, defaultRules, type Action } from '../shared/protocol.ts'
import { applyPreset, detectPreset } from '../shared/roomSettings.ts'
import { actionSchema, rulesSchema } from '../shared/validation.ts'
import { isWatchOnly } from '../shared/lobby.ts'

function fixture(n = 2) {
  const players = Array.from({ length: n }, (_, color) => playerFor(randomUUID(), { name:'Seat' + color, color }))
  const room = createRoom('TEST0', players[0], 0)
  room.players = players
  function act(seat: number, action: Action) {
    applyAction(room, players[seat].id, actionSchema.parse(action), 100, undefined, (_,max) => max - 1)
  }
  function start() {
    players.forEach((_,i) => act(i,{ type:'ready', ready:true, revision:room.settingsRevision ?? 0 }))
    act(0,{type:'start'})
  }
  return { room, players, act, start }
}

const { simulate } = await import(new URL('../economy/match.mjs', import.meta.url).href)
for (const preset of ['classic','quick','strategy','custom'] as const) {
  test('Room preset reaches a real finish and expires pending decisions · ' + preset, () => {
    const draft = { ...defaultRules, startCash:1650, allowSpectators:false, miniGames:false, maxPlayers:3, auctions:false }
    const rules = applyPreset(preset, draft)
    assert.equal(detectPreset(rules),preset)
    assert.deepEqual([rules.maxPlayers,rules.allowSpectators,rules.miniGames],[3,false,false])
    const { room, act, start } = fixture()
    act(0,{type:'rules',rules})
    start()
    assert.equal(room.deadline,100+rules.turnSeconds*1000)
    assert.equal(tick(room,room.deadline!-1),false)
    assert.equal(tick(room,room.deadline!,()=>3),true)
    assert.equal(room.phase,'buy')
    tick(room,room.deadline!)
    if (rules.auctions) {
      assert.ok(room.auction)
      const expires = room.deadline!
      assert.equal(expires,100+1000*(rules.turnSeconds*2+rules.auctionSeconds))
      tick(room,expires)
      assert.equal(room.auction,null)
    }
    assert.throws(()=>act(0,{type:'rules',rules:defaultRules}))
    const replay=simulate({n:3,seed:100005,rules,check:true})
    assert.ok(replay.winner>=0)
    assert.equal(replay.bankrupt,2)
  })
}

test('Room settings validate bounds, including hidden inputs and legacy saves',()=>{
  for (const [key,value] of Object.entries({maxPlayers:1,turnSeconds:0,auctionSeconds:0,salary:-1,startCash:1,
    miniGames:'false',allowSpectators:0,trading:'any',unknown:true})) {
    assert.equal(rulesSchema.safeParse({...defaultRules,auctions:false,[key]:value}).success,false)
  }
  for(const n of [2.5,7,Infinity,NaN]) assert.equal(rulesSchema.safeParse({...defaultRules,maxPlayers:n}).success,false)
  const {room}=fixture()
  const saved=JSON.parse(encodeRoom(room).state)
  for(const key of ['maxPlayers','miniGames','trading','allowSpectators']) delete saved.rules[key]
  assert.deepEqual(decodeRoom(JSON.stringify(saved)).rules,defaultRules)
  assert.equal(isWatchOnly({code:room.code,host:'A',seats:2,modes:['board'],playing:false,rules:{...defaultRules,maxPlayers:2}}),true)
})

test('High lap payments are rejected for new starts and edits, saved matches keep their terms',()=>{
  const {room,act,start}=fixture()
  const old = {...defaultRules,salary:201}
  assert.equal(rulesSchema.safeParse(old).success,false)
  assert.throws(()=>act(0,{type:'rules',rules:old}))
  room.rules=old
  assert.throws(start,/виплату/)
  act(0,{type:'rules',rules:defaultRules})
  start()
  room.rules=old
  const resumed=decodeRoom(encodeRoom(room).state)
  assert.equal(resumed.rules.salary,201)
  assert.equal(resumed.status,'playing')
})

test('Only host can edit, stale readiness is rejected, unchanged settings are idempotent',()=>{
  const {room,act}=fixture(3)
  const rules=applyPreset('strategy', defaultRules)
  act(1,{type:'ready',ready:true})
  assert.throws(()=>act(1,{type:'rules',rules}),/організатор/)
  assert.throws(()=>act(0,{type:'rules',rules:{...rules,maxPlayers:2}}),/зайняті/)
  assert.equal(room.players[1].ready,true)
  act(0,{type:'rules',rules,revision:0})
  assert.equal(room.settingsRevision,1)
  assert.ok(room.players.every(p=>!p.ready))
  assert.throws(()=>act(1,{type:'ready',ready:true,revision:0}),/змінилися/)
  assert.throws(()=>act(0,{type:'rules',rules:defaultRules,revision:0}),/змінилися/)
  act(1,{type:'ready',ready:true,revision:1})
  act(0,{type:'rules',rules,revision:1})
  assert.equal(room.players[1].ready,true)
  assert.equal(decodeRoom(encodeRoom(room).state).settingsRevision,1)
  assert.equal(room.logs.at(-1)?.text,room.settingsNotice)
})

test('No arcade shutdown while seats or bets are committed, no incompatible deck switch',()=>{
  const {room,players,act}=fixture(5)
  const disable=()=>act(0,{type:'rules',rules:{...defaultRules,miniGames:false}})
  room.durak={waiting:players.map(p=>({id:p.id,buy:5}))}
  assert.throws(disable,/звільніть/)
  assert.throws(()=>act(0,{type:'rules',rules:defaultRules,arcadeRules:{...defaultArcadeRules,durakDeck:24}}),/колоду/)
  delete room.durak
  room.rouletteGame={serial:1,history:[],pending:{deadline:8000,bets:[{player:players[0].id,stake:5,pick:{kind:'number',value:5}}]}}
  assert.throws(disable,/ставки/)
  assert.ok(room.rules.miniGames)
  room.rouletteGame.pending!.bets=[]
  disable()
  assert.equal(room.rouletteGame.pending,undefined)
})

test('Turn trading allows replies, debt pause blocks acceptance but permits cancellation',()=>{
  const cash=(amount:number)=>({cash:amount,cells:[],passes:0})
  for(const trading of ['turn','noDebt','open'] as const){
    const {room,players,act,start}=fixture()
    act(0,{type:'rules',rules:{...defaultRules,trading}})
    start()
    const back={type:'trade' as const,to:players[0].id,offer:cash(5),want:cash(0)}
    if(trading==='turn') assert.throws(()=>act(1,back),/свій хід/)
    act(0,{type:'trade',to:players[1].id,offer:cash(0),want:cash(5)})
    act(1,{...back,counter:room.trades[0].id})
    const id=room.trades[0].id
    room.players[0].cash=0
    room.phase='debt'
    room.debt={to:null,amount:5,reason:'Tax',after:'manage'}
    if(trading==='noDebt'){
      assert.throws(()=>act(0,{type:'accept',id}),/призупинено/)
      act(0,{type:'reject',id})
    }else{
      act(0,{type:'accept',id})
      assert.equal(room.debt,null)
    }
    assert.equal(room.trades.length,0)
  }
})
