import { durakSchema, durakAction, durakTick, durakView } from '../server/durak.ts'
import { possibleRanks, madeCards } from '../shared/poker.ts'
import { beats, orderDurakHand } from '../shared/cards.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { applyCardAction, bestPoker, blackjackValue, cardView } from '../server/cardGames.ts'
import { pokerAction, pokerTick, pokerView, blackjackAction, blackjackView, blackjackTick } from '../server/poker.ts'
import { createRoom, playerFor } from '../server/game.ts'
import type { PlayingCard } from '../shared/protocol.ts'
import { defaultArcadeRules } from '../shared/protocol.ts'

const c = (rank: number, suit: PlayingCard['suit']): PlayingCard => ({ rank, suit })
test('організатор видає валюту, а гравець не може видати її собі чи поставити понад баланс', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const guest = playerFor(randomUUID(), { name: 'Гравець', color: 1 })
  const room = createRoom('ABCDE', host, 0)
  room.players.push(guest)
  assert.throws(() => applyCardAction(room, guest.id, { type: 'grant', revision:0, to: guest.id, amount: 100 }))
  applyCardAction(room, host.id, { type: 'grant', revision:0, to: guest.id, amount: 100 })
  assert.equal(cardView(room.cardGames?.[guest.id])?.balance, 100)
  const pendingRoom = structuredClone(room)
  pendingRoom.cardGames![guest.id].balance = 999_999_970
  pendingRoom.rouletteGame = {serial:0,history:[],pending:{deadline:1000,bets:[{player:guest.id,stake:10,pick:{kind:'color',value:'red'}}]}}
  assert.throws(() => applyCardAction(pendingRoom,host.id,{type:'grant',revision:1,to:guest.id,amount:11}))
  assert.equal(pendingRoom.grantRevision,1)
  assert.equal(pendingRoom.cardGames![guest.id].balance,999_999_970)
  assert.throws(()=>pokerAction(room,guest.id,{type:'sit',buy:101},new Set([guest.id]),0))
})
test('холдем обирає найсильнішу комбінацію з семи карт', () => {
  assert.equal(bestPoker([c(14,'♠'),c(13,'♠'),c(12,'♠'),c(11,'♠'),c(10,'♠'),c(2,'♥'),c(2,'♣')]).rank, 9)
  assert.equal(bestPoker([c(14,'♠'),c(2,'♥'),c(3,'♦'),c(4,'♣'),c(5,'♠'),c(9,'♥'),c(10,'♣')]).rank, 4)
  assert.equal(bestPoker([c(8,'♠'),c(8,'♥'),c(8,'♦'),c(2,'♣'),c(2,'♠'),c(14,'♥'),c(14,'♣')]).rank, 6)
})

test('блекджек рахує тузи як 1 або 11 і приховує закриту карту', () => {
  assert.equal(blackjackValue([c(14,'♠'),c(13,'♣')]),21)
  assert.equal(blackjackValue([c(14,'♠'),c(14,'♥'),c(9,'♣')]),21)
  assert.equal(blackjackValue([c(14,'♠'),c(14,'♥'),c(9,'♣'),c(12,'♣')]),21)
  const {room,online,ids} = setup(2)
  for (const id of ids) blackjackAction(room,id,{type:'sit',buy:10},online,0)
  blackjackAction(room,ids[0],{type:'deal'},online,0)
  const h = room.blackjack!.hand!
  // Set a deterministic turn even when the shuffle produced two naturals.
  h.turn=0;h.deadline=60000;h.showdown=false
  for(const p of h.seats){p.actedAt=null;p.payout=0;room.cardGames![p.id].balance=90}
  h.seats[0].hand=[c(14,'♠'),c(8,'♥')]
  h.seats[1].hand=[c(14,'♣'),c(7,'♣')]
  for(const viewer of [...ids,null]){
    const view=blackjackView(room,viewer)!.hand!
    for(const seat of view.seats){
      const cards=h.seats.find(s=>s.id===seat.id)!.hand
      assert.deepEqual(seat.hand,seat.id===viewer?cards:cards.slice(1))
    }
  }
  assert.equal(blackjackView(room,null)?.hand?.board.length,0)
  assert.throws(()=>blackjackAction(room,ids[1],{type:'hit',revision:h.revision},online,1))
  blackjackAction(room,ids[0],{type:'stop',revision:h.revision},online,2)
  assert.equal(blackjackTick(room,60003),true)
  for(const viewer of [...ids,null]){
    const view=blackjackView(room,viewer)!.hand!
    assert.equal(view.showdown,true)
    assert.deepEqual(view.seats.map(p=>p.hand),h.seats.map(p=>p.hand))
  }
  assert.equal(room.cardGames![ids[0]].balance,110)
  assert.equal(room.cardGames![ids[1]].balance,90)
})

function setup(n:number) {
  const players = Array.from({length:n},(_,i)=>playerFor(randomUUID(),{name:'Гравець '+i,color:i}))
  const room = createRoom('ABCDE',players[0],0)
  room.players=players
  const ids = players.map(p=>p.id)
  for (const id of ids) applyCardAction(room,ids[0],{type:'grant',revision:room.grantRevision ?? 0,to:id,amount:100})
  return {room,ids,online:new Set(ids)}
}

test('холдем удвох, черга, рейз, кол, чотири кола торгів і спільний роял-флеш',()=>{
  const {room,ids,online}=setup(2)
  for(const id of ids) pokerAction(room,id,{type:'sit',buy:80},online,0)
  pokerAction(room,ids[0],{type:'deal'},online,0)
  const h=room.poker!.hand!
  h.seats[0].hand=[c(6,'♣'),c(4,'♣')]
  h.seats[1].hand=[c(8,'♣'),c(9,'♣')]
  h.board=[10,11,12,13,14].map(r=>c(r,'♦'))
  const raise={type:'raise' as const,to:12,revision:h.revision}
  assert.throws(()=>pokerAction(room,ids[1],raise,online,1))
  assert.throws(()=>pokerAction(room,ids[0],{...raise,to:3},online,1))
  pokerAction(room,ids[0],raise,online,1)
  assert.throws(()=>pokerAction(room,ids[1],raise,online,1))
  pokerAction(room,ids[1],{type:'move',move:'call',revision:h.revision},online,2)
  for(const n of [3,4,5]){
    const view=pokerView(room,ids[0])!.hand!
    assert.equal(view.board.length,n)
    assert.equal(view.seats[1].hand.length,0)
    assert.equal(h.turn,1)
    for(const i of [1,0]) pokerAction(room,ids[i],{type:'move',move:'check',revision:h.revision},online,3)
  }
  assert.equal(h.showdown,true)
  for(const viewer of [...ids,null]){
    for(const seat of pokerView(room,viewer)!.hand!.seats){
      assert.equal(seat.hand.length,seat.id===viewer?2:0)
      assert.equal(seat.rank,seat.id===viewer?9:undefined)
    }
  }
  assert.deepEqual(h.seats.map(p=>p.payout),[12,12])
  assert.deepEqual(ids.map(id=>room.cardGames![id].balance),[100,100])
})

test('три ол-іни, побічний банк та повернення непокритої ставки',()=>{
  const {room,ids,online}=setup(3)
  ids.forEach((id,i)=>pokerAction(room,id,{type:'sit',buy:[20,50,100][i]},online,0))
  pokerAction(room,ids[0],{type:'deal'},online,0)
  const h=room.poker!.hand!
  h.board=[c(2,'♠'),c(4,'♣'),c(7,'♥'),c(8,'♦'),c(10,'♣')]
  h.seats.forEach((p,i)=>{p.hand=[c(14-i,'♦'),c(14-i,'♠')]})
  for (const id of ids.slice(0,2)) pokerAction(room,id,{type:'move',move:'allIn',revision:h.revision},online,1)
  pokerAction(room,ids[2],{type:'move',move:'call',revision:h.revision},online,2)
  assert.deepEqual(ids.map(id=>room.cardGames![id].balance),[140,110,50])
})

test('таймер не розкриває карти після пасу, залишок повертається',()=>{
  const {room,ids,online}=setup(2)
  ids.forEach(id=>pokerAction(room,id,{type:'sit',buy:100},online,0))
  pokerAction(room,ids[0],{type:'deal'},online,0)
  pokerTick(room,60001)
  assert.deepEqual(ids.map(id=>room.cardGames![id].balance),[99,101])
  assert.equal(pokerView(room,null)!.hand!.seats.flatMap(p=>p.hand).length,0)
})

test('мінер приховує міни, виплачує множник один раз і списує програш',()=>{
  const {room,ids:[id]}=setup(1)
  const play=()=>applyCardAction(room,id,{type:'minerStart',bet:20,count:5})
  play()
  const wallet = room.cardGames![id]
  const m=wallet.miner!
  assert.equal(cardView(wallet)?.miner?.mines,undefined)
  const safe = Array.from({length:25},(_,i)=>i).find(i=>!m.mines.includes(i))!
  const pick={type:'minerPick' as const,index:safe,revision:m.revision}
  applyCardAction(room,id,pick)
  assert.throws(()=>applyCardAction(room,id,pick))
  const cash={type:'minerCash' as const,revision:m.revision}
  applyCardAction(room,id,cash)
  assert.equal(wallet.balance,105)
  assert.throws(()=>applyCardAction(room,id,cash))
  play()
  applyCardAction(room,id,{type:'minerPick',index:wallet.miner!.mines[0],revision:wallet.miner!.revision})
  assert.equal(wallet.balance,85)
  assert.equal(cardView(wallet)?.miner?.mines?.length,5)
  // Перевіряємо історію результатів Мінера (найсвіжіший запис — програш, попередній — виграш)
  const viewHistory = cardView(wallet)?.minerHistory ?? []
  assert.equal(viewHistory.length, 2)
  assert.equal(viewHistory[0].status, 'lost')
  assert.equal(viewHistory[0].payout, 0)
  assert.equal(viewHistory[1].status, 'won')
  assert.equal(viewHistory[1].payout, 25)

  // Історія обмежена 16 останніми раундами
  wallet.balance = 1000
  for (let i = 0; i < 18; i++) {
    applyCardAction(room, id, { type: 'minerStart', bet: 1, count: 1 })
    applyCardAction(room, id, { type: 'minerPick', index: wallet.miner!.mines[0], revision: wallet.miner!.revision })
  }
  assert.equal(cardView(wallet)?.minerHistory?.length, 16)
})

test('покер враховує блайнди 5/10 для minRaise на постфлопі та не допускає замалого стеку',()=>{
  const {room,ids,online}=setup(2)
  room.arcadeRules={...defaultArcadeRules,pokerBlind:5}
  assert.throws(()=>pokerAction(room,ids[0],{type:'sit',buy:9},online,0))
  ids.forEach(id=>pokerAction(room,id,{type:'sit',buy:50},online,0))
  pokerAction(room,ids[0],{type:'deal'},online,0)
  const h=room.poker!.hand!
  assert.equal(h.minRaise,10)
  pokerAction(room,ids[0],{type:'move',move:'call',revision:h.revision},online,1)
  pokerAction(room,ids[1],{type:'move',move:'check',revision:h.revision},online,2)
  assert.equal(h.revealed,3)
  assert.equal(h.minRaise,10)
  assert.throws(()=>pokerAction(room,ids[1],{type:'raise',to:4,revision:h.revision},online,3))
  pokerAction(room,ids[1],{type:'raise',to:10,revision:h.revision},online,3)
  assert.equal(h.price,10)
})

test('блекджек коректно працює з кількома колодами й порожньою колодою',()=>{
  const {room,ids,online}=setup(2)
  room.arcadeRules={...defaultArcadeRules,blackjackDecks:4}
  ids.forEach(id=>blackjackAction(room,id,{type:'sit',buy:10},online,0))
  blackjackAction(room,ids[0],{type:'deal'},online,0)
  const h=room.blackjack!.hand!
  assert.equal(h.board.length, 4*52-4)
  h.turn=0;h.deadline=60000;h.board=[]
  h.seats[0].actedAt=null
  assert.throws(()=>blackjackAction(room,ids[0],{type:'hit',revision:h.revision},online,1))
})

test('підказки враховують лише власні карти та відкритий стіл',()=>{
  const board=[c(10,'♥'),c(11,'♥'),c(12,'♥')]
  const mine=[...board,c(13,'♥'),c(8,'♠')]
  assert.ok(possibleRanks(mine).has(9))
  assert.equal(madeCards([...mine,c(14,'♥')]).size,5)
  assert.deepEqual([...madeCards([...mine,c(10,'♠')])].map(card=>card.rank),[10,10])
  assert.ok(!possibleRanks([...board,c(13,'♠'),c(8,'♦')]).has(9))
  assert.equal(possibleRanks([...mine,c(4,'♣'),c(7,'♦')]).size,0)
})

function startDurak(n:number, arcadeRules:Partial<typeof defaultArcadeRules>={}) {
  const {room,ids,online}=setup(n)
  room.arcadeRules={...defaultArcadeRules,...arcadeRules}
  durakAction(room,ids[0],{type:'sit',buy:10},online,0)
  assert.throws(()=>durakAction(room,ids[0],{type:'deal'},online,0))
  assert.throws(()=>durakAction(room,ids[1],{type:'sit',buy:15},online,0))
  for (const id of ids.slice(1)) durakAction(room,id,{type:'sit',buy:10},online,0)
  durakAction(room,ids[0],{type:'deal'},online,0)
  const h=room.durak!.hand!
  const act=(type:'play'|'take'|'pass',index=0)=>durakAction(room,ids[h.turn],type==='play'?
    {type,revision:h.revision,index}:{type,revision:h.revision},online,1)
  return {room,ids,online,h,act}
}
test('дурень · вибір колоди, перевідний режим і викриття шулера',()=>{
  const {room,h,ids,online}=startDurak(3,{durakDeck:24,durakMode:'transfer',durakCheaters:true})
  assert.equal(h.deckSize,24)
  assert.equal(h.deck.length,6)
  h.attacker=0;h.defender=1;h.turn=1;h.limit=6
  h.piles=[[c(7,'♠')]]
  h.seats[0].hand=[c(10,'♣')]
  h.seats[1].hand=[c(7,'♥'),c(12,'♣')]
  h.seats[2].hand=[c(8,'♦'),c(9,'♦'),c(10,'♦')]
  durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1)
  assert.equal(h.attacker,1)
  assert.equal(h.defender,2)
  assert.equal(h.turn,2)
  assert.equal(h.piles.length,2)

  h.turn=0;h.attacker=0;h.defender=1;h.piles=[[c(6,'♠')]];h.limit=6
  h.seats[0].hand=[c(14,'♥'),c(13,'♣')]
  const invalid=h.seats[0].hand[0]
  durakAction(room,ids[0],{type:'cheat',revision:h.revision,index:0},online,2)
  assert.equal(h.pendingCheat?.by,ids[0])
  assert.equal('pendingCheat' in durakView(room,ids[2])!.hand!,false)
  const before = structuredClone(h)
  assert.throws(() => durakAction(room,ids[2],{type:'challenge',revision:h.revision,card:{...h.pendingCheat!.card,rank: h.pendingCheat!.card.rank===2 ? 3 : 2}},online,3))
  assert.deepEqual(h,before)
  durakAction(room,ids[2],{type:'challenge',revision:h.revision,card:h.pendingCheat!.card},online,3)
  assert.ok(h.cheatBlocked?.includes(ids[0]))
  assert.ok(h.seats[0].hand.includes(invalid))
  assert.throws(()=>durakAction(room,ids[0],{type:'cheat',revision:h.revision,index:0},online,4),/викрили/)
})
test('дурень · сортування руки лишає козирі останніми й переведення враховує лише непобиті атаки',()=>{
  const hand=[c(12,'♠'),c(9,'♥'),c(6,'♣'),c(8,'♥'),c(7,'♠'),c(10,'♦')]
  assert.deepEqual(orderDurakHand(hand,'♠').map(item=>item.card),[c(8,'♥'),c(9,'♥'),c(10,'♦'),c(6,'♣'),c(7,'♠'),c(12,'♠')])
  assert.deepEqual(orderDurakHand(hand,'♠','rank').map(item=>item.card),[c(6,'♣'),c(8,'♥'),c(9,'♥'),c(10,'♦'),c(7,'♠'),c(12,'♠')])
  assert.deepEqual(orderDurakHand(hand,'♠','dealt').map(item=>item.index),[0,1,2,3,4,5])

  const {room,h,ids,online}=startDurak(3,{durakMode:'transfer'})
  h.attacker=0;h.defender=1;h.turn=1;h.limit=6
  h.piles=[[c(7,'♠')],[c(10,'♦')]]
  h.seats[0].hand=[c(6,'♣'),c(9,'♣'),c(11,'♣')]
  h.seats[1].hand=[c(10,'♥'),c(13,'♣')]
  h.seats[2].hand=[c(4,'♣'),c(5,'♦'),c(6,'♥')]
  durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1)
  assert.equal(h.defender,2)
  assert.equal(h.seats[2].hand.length,3)
  assert.equal(h.piles.length,3)

  const two=startDurak(2,{durakMode:'transfer'})
  two.h.attacker=0;two.h.defender=1;two.h.turn=1;two.h.limit=6;two.h.piles=[[c(9,'♠')]]
  two.h.seats[0].hand=[c(9,'♦'),c(11,'♣')]
  two.h.seats[1].hand=[c(9,'♥'),c(12,'♣')]
  durakAction(two.room,two.ids[1],{type:'transfer',revision:two.h.revision,index:0},two.online,2)
  assert.equal(two.h.defender,0)
})
test('дурень · обидві атаки після переведення треба відбити, у довільному порядку',()=>{
  for (const index of [0,1]) {
    const {room,h,ids,online,act}=startDurak(2,{durakMode:'transfer'})
    h.attacker=0;h.defender=1;h.turn=1;h.trump='♣'
    h.piles=[[c(8,'♠')]]
    h.seats[0].hand=[c(9,'♠'),c(9,'♥')]
    h.seats[1].hand=[c(8,'♥'),c(7,'♠')]
    durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1)
    act('play',index)
    assert.equal(h.turn,0)
    assert.equal(h.piles[index].length,2)
    assert.equal(h.discard.length,0)
    act('play')
    assert.equal(h.discard.length,4)
    assert.equal(h.piles.length,0)
  }
})
test('дурень · забороняє переведення після першого відбиття',()=>{
  const {room,h,ids,online}=startDurak(3,{durakMode:'transfer'})
  h.attacker=0;h.defender=1;h.turn=1;h.trump='♣'
  h.piles=[[c(8,'♠'),c(9,'♠')],[c(8,'♥')]]
  h.seats[0].hand=[c(8,'♦')]
  h.seats[1].hand=[c(8,'♦'),c(12,'♥')]
  h.seats[2].hand=[c(8,'♣'),c(13,'♦')]
  const before=structuredClone(h)
  assert.throws(()=>durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1),/першого відбиття/)
  assert.deepEqual(h,before)
})
test('дурень · замало карт для переведення, хід і рука не змінюються',()=>{
  const {room,h,ids,online}=startDurak(2,{durakMode:'transfer'})
  h.attacker=0;h.defender=1;h.turn=1
  h.piles=[[c(8,'♠')]]
  h.seats[0].hand=[c(9,'♠')]
  h.seats[1].hand=[c(8,'♥'),c(7,'♠')]
  const before=structuredClone(h)
  assert.throws(()=>durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1),/щонайменше 2/)
  assert.deepEqual(h,before)
})
test('дурень · викриття повертає шулерську карту з правильної пари після переведення',()=>{
  const {room,h,ids,online,act}=startDurak(2,{durakMode:'transfer',durakCheaters:true})
  h.attacker=0;h.defender=1;h.turn=1;h.trump='♣'
  h.piles=[[c(8,'♠')]]
  h.seats[0].hand=[c(6,'♦'),c(9,'♥')]
  h.seats[1].hand=[c(8,'♥'),c(7,'♠')]
  durakAction(room,ids[1],{type:'transfer',revision:h.revision,index:0},online,1)
  durakAction(room,ids[0],{type:'cheat',revision:h.revision,index:0},online,2)
  durakAction(room,ids[1],{type:'challenge',revision:h.revision,card:h.pendingCheat!.card},online,3)
  assert.deepEqual(h.piles,[[c(8,'♠')],[c(8,'♥')]])
  assert.deepEqual(h.seats[0].hand,[c(9,'♥'),c(6,'♦')])
  act('play')
  assert.equal(h.turn,0)
  assert.ok(durakTick(room,h.deadline!))
  assert.equal(h.discard.length,0)
  assert.equal(h.seats[0].hand.some(card=>card.rank===8 && card.suit==='♠'),true)
})
test('дурень · 24 карти на чотирьох і доступ до кінця великої руки',()=>{
  const {room,ids,online}=setup(5)
  room.arcadeRules={...defaultArcadeRules,durakDeck:24}
  for(const id of ids.slice(0,4)) durakAction(room,id,{type:'sit',buy:10},online,0)
  assert.throws(()=>durakAction(room,ids[4],{type:'sit',buy:10},online,0),/колоді/)
  durakAction(room,ids[0],{type:'deal'},online,0)
  assert.ok(room.durak!.hand!.seats.every(p=>p.hand.length===6))
  assert.ok(durakSchema.safeParse({type:'play',revision:randomUUID(),index:40}).success)
})
test('дурень утрьох · підкидання, приватні руки, відбій і таймер',()=>{
  const {room,ids,h,online,act}=startDurak(3)
  const a=h.attacker, d=h.defender, third=(d+1)%3
  const revision=h.revision
  assert.throws(()=>durakAction(room,ids[d],{type:'play',index:0,revision},online,1))
  assert.throws(()=>act('pass'))
  h.seats[a].hand=[c(6,'♣'),c(13,'♣')]
  h.seats[d].hand=[c(7,'♣'),c(8,'♦')]
  h.seats[third].hand=[c(7,'♦'),c(10,'♠')]
  act('play')
  act('play')
  assert.throws(()=>durakAction(room,ids[a],{type:'pass',revision},online,1))
  assert.throws(()=>act('play'))
  act('pass')
  assert.equal(h.turn,third)
  act('play')
  act('play')
  act('pass')
  act('pass')
  assert.equal(h.turn,d)
  const view=durakView(room,ids[a])!.hand!
  assert.equal(view.discardCount,4)
  assert.ok(!('discard' in view) && !('deck' in view))
  assert.equal(view.seats[d].hand.length,0)
  assert.equal(view.seats[a].hand.length,6)
  assert.equal(durakTick(room,1),false)
  assert.equal(durakTick(room,h.deadline!),true)
  assert.equal(h.turn,third)
  durakTick(room,h.deadline!)
  assert.equal(h.taking,true)
})
test('дурень · нічия на останній парі, повернення ставок',()=>{
  const {room,h,ids,act}=startDurak(2)
  h.deck=[]
  h.seats[h.attacker].hand=[c(6,'♦')]
  h.seats[h.defender].hand=[c(7,'♦')]
  act('play')
  act('play')
  assert.equal(h.deadline,null)
  assert.deepEqual(ids.map(id=>room.cardGames![id].balance),[100,100])
})
for (const n of [2,3,6]) test('дурень · повна гра на '+n+' учасників без втрати карт і фішок',()=>{
  const {room,h,ids,act}=startDurak(n)
  assert.equal(durakView(room,null)!.hand!.seats.flatMap(p=>p.hand).length,0)
  for (let i=0;h.deadline && i<3000;i++){
    const cards=[...h.deck,...h.discard,...h.piles.flat(),...h.seats.flatMap(p=>p.hand)]
    assert.equal(cards.length,36)
    assert.equal(new Set(cards.map(c=>c.rank+c.suit)).size,36)
    if (h.turn===h.defender) {
      const index=h.seats[h.turn].hand.findIndex(c=>beats(c,h.piles.at(-1)![0],h.trump))
      if (index<0) act('take')
      else act('play',index)
    } else if (h.piles.length) act('pass')
    else act('play')
  }
  assert.equal(h.deadline,null)
  assert.equal(h.seats.reduce((s,p)=>s+p.payout,0),10*n)
  assert.equal(ids.reduce((s,id)=>s+room.cardGames![id].balance,0),100*n)
})

test('дурень · повторення без відбою повертає ставки, історія рук закрита',()=>{
  const {room,h,ids,act}=startDurak(3)
  h.deck=[]
  for (let i=0;i<3;i++) h.seats[i].hand=[c(6+i,'♦'),c(9+i,'♥')]
  for (let i=0;h.deadline && i<200;i++) {
    if (h.turn===h.defender) act('take')
    else if (h.piles.length) act('pass')
    else act('play')
    assert.ok(!('positions' in durakView(room,null)!.hand!))
  }
  assert.equal(h.deadline,null)
  assert.match(h.message,/Нічия/)
  assert.deepEqual(ids.map(id=>room.cardGames![id].balance),[100,100,100])
})
