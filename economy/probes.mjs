// Server regression cases for the economy study.
import { decodeRoom, encodeRoom } from '../server/store.ts'
import { board, mortgageTurnsRemaining, rentRate } from '../shared/board.ts'
import { completionOptions, rentChanges, tradeBalances } from '../shared/trade.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createRoom, playerFor, applyAction } from '../server/game.ts'
import { actionSchema } from '../shared/validation.ts'
import { defaultRules } from '../shared/protocol.ts'
const bundle=(cash=0,cells=[])=>({cash,cells,passes:0})
function fixture(rules={},count=3) {
  const players=Array.from({length:count},(_,i)=>i).map(i=>playerFor('00000000-0000-4000-8000-00000000000'+i,{name:'P'+i,color:i}))
  const r=createRoom('PROBE',players[0],0)
  r.players=players
  const act=(seat,type,params={},dice=[])=>applyAction(r,players[seat].id,actionSchema.parse({type,...params}),
    1,undefined,(_,max)=>dice.shift()??max-1)
  act(0,'rules',{rules:{...defaultRules,...rules}})
  for(const i of players.keys())act(i,'ready',{ready:true})
  act(0,'start')
  function own(i,c,level=0){r.assets[c]={owner:players[i].id,level,mortgaged:false}}
  return {r,act,own,players}
}
test('Debt blocks gifts and old offers, including a third party claiming assets',()=>{
  const {r,act,own,players:[debtor,creditor,third]}=fixture()
  for(const c of [6,8,9])own(1,c,5)
  own(0,39)
  debtor.cash=5
  const gift={to:third.id,offer:bundle(5,[39]),want:bundle()}
  act(0,'trade',gift)
  const {id}=r.trades[0]
  act(0,'roll',{},[4,5])
  assert.equal(r.debt.amount,235)
  assert.throws(()=>act(2,'accept',{id}),/погашення/)
  act(0,'reject',{id})
  assert.throws(()=>act(0,'trade',gift),/погашення/)
  assert.throws(()=>act(2,'trade',{to:debtor.id,offer:bundle(229),want:bundle(0,[39])}),/погашення/)
  assert.equal(debtor.cash,5)
  act(0,'bankrupt')
  assert.equal(r.assets[39].owner,creditor.id)
  assert.equal(creditor.cash,1505)
})
test('A mortgage or redemption cancels stale offers even after a round trip',()=>{
  const {r,act,own,players:[seller,buyer]}=fixture()
  own(0,39)
  const quote={to:buyer.id,offer:bundle(0,[39]),want:bundle(400)}
  act(0,'trade',quote)
  const {id}=r.trades[0]
  act(0,'mortgage',{cell:39})
  assert.equal(r.trades.length,0)
  act(0,'trade',quote)
  const second=r.trades[0]
  assert.deepEqual(decodeRoom(encodeRoom(r).state).trades,[second])
  r.assets[39].mortgageReleaseTurn++
  assert.throws(()=>act(1,'accept',{id:second.id}),/змінилися/)
  r.assets[39].mortgageReleaseTurn--
  act(0,'redeem',{cell:39})
  assert.equal(r.trades.length,0)
  for(const key of [id,second.id])assert.throws(()=>act(1,'accept',{id:key}),/недоступна/)
  assert.equal(r.assets[39].owner,seller.id)
  assert.equal(buyer.cash,1500)
})
test('Uncontested auction at the mortgage value refunds the whole bid but suspends rent',()=>{
  const {r,act,players:[p,a,b]}=fixture()
  a.cash=b.cash=29
  act(0,'roll',{},[1,2])
  act(0,'decline')
  act(0,'bid',{amount:30})
  act(1,'pass')
  act(2,'pass')
  assert.equal(p.cash,1470)
  act(0,'mortgage',{cell:3})
  assert.equal(p.cash,1500)
  assert.equal(r.assets[3].mortgageReleaseTurn,8)
  act(0,'redeem',{cell:3})
  assert.equal(p.cash,1467)
})
test('Low nonzero salary never increases on lap 15, zero remains zero',()=>{
  for(const [salary,lap,payout] of [[50,14,50],[50,15,50],[0,15,0],[200,29,100],[200,30,0]]){
    const {players:[p],act}=fixture({salary})
    p.lapsCompleted=lap-1
    p.position=37
    act(0,'roll',{},[1,2])
    assert.equal(p.cash,1500+payout)
  }
})
test('Capital depends on shuffled seat only in fours and conserves the total',()=>{
  for(const n of [2,3,4,5,6]){
    const {players}=fixture({startCash:1250},n)
    assert.deepEqual(players.map(p=>p.cash),n===4?[1235,1245,1255,1265]:Array(n).fill(1250))
  }
})
test('Deadlines use active players at origination and survive a restore and elimination',()=>{
  for(const n of [2,3,4,5,6]){
    const {r,act,own}=fixture({},n)
    own(0,3)
    act(0,'mortgage',{cell:3})
    const duration=Math.max(6,n*2)
    assert.equal(mortgageTurnsRemaining(r.assets[3],1),duration)
    if(n>3)r.players[n-1].bankrupt=true
    const saved=decodeRoom(encodeRoom(r).state)
    assert.equal(saved.assets[3].mortgageReleaseTurn,2+duration)
    delete saved.assets[3].mortgageReleaseTurn
    assert.equal(decodeRoom(encodeRoom(saved).state).assets[3].mortgageReleaseTurn,8)
    for(let i=0;i<=duration;i++){
      r.phase='manage'
      act(r.turn,'end')
      assert.equal(!!r.assets[3],i<duration)
    }
  }
})
test('Only a funded sale can clear debt, including mortgage fees on assets received',()=>{
  const {r,act,own,players:[a,b,c]}=fixture()
  own(0,3)
  own(1,39)
  own(2,5)
  r.assets[5].mortgaged=true
  a.position=36
  a.cash=0
  act(0,'roll',{},[1,2])
  assert.equal(r.debt.amount,70)
  const terms={to:a.id,want:bundle(0,[3]),offer:bundle(79,[5])}
  assert.throws(()=>act(2,'trade',terms),/погашення/)
  act(2,'trade',{...terms,offer:bundle(80,[5])})
  const preview=tradeBalances(r,r.trades[0])
  assert.equal(preview[1].fee,10)
  act(0,'accept',{id:r.trades[0].id})
  assert.equal(r.debt,null)
  assert.equal(b.cash,1570)
  assert.equal(c.cash,1420)
  assert.equal(a.cash,0)
  assert.equal(r.assets[3].owner,c.id)
})
test('Four services and first development use updated rates, including card premium',()=>{
  const {r,act,own}=fixture()
  for(const c of [5,15,25,35])own(0,c)
  assert.equal(rentRate(board[5],r.assets).rate,100)
  assert.equal(rentRate(board[5],r.assets,true).rate,200)
  act(0,'mortgage',{cell:15})
  assert.equal(rentRate(board[5],r.assets).rate,80)
  for(const c of [6,8,9])own(0,c)
  assert.equal(rentRate(board[9],r.assets).rate,30)
  act(0,'build',{cell:9})
  assert.equal(rentRate(board[9],r.assets).rate,40)
})
test('Turn 60 hint and preview are non-mutating and disappear on completion',()=>{
  const {r,act,own,players:[a,b]}=fixture()
  own(0,1);own(1,3)
  r.turnNumber=59
  r.phase='manage'
  act(0,'end')
  assert.deepEqual(r.tradeHint,{turn:60,cells:[1,3]})
  const options=completionOptions(r.assets)
  assert.equal(options[0].price,90)
  const before=structuredClone(r.assets)
  act(0,'trade',{to:b.id,offer:bundle(90),want:bundle(0,[3])})
  const changes=rentChanges(r.assets,r.trades[0])
  assert.deepEqual(changes.map(x=>x.after.rate),[12,16])
  assert.deepEqual(r.assets,before)
  act(1,'accept',{id:r.trades[0].id})
  assert.equal(r.assets[3].owner,a.id)
  assert.deepEqual(completionOptions(r.assets),[])
  for(let i=0;i<3;i++){r.phase='manage';act(r.turn,'end')}
  assert.equal(r.tradeHint,undefined)
})
