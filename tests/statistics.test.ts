import assert from 'node:assert/strict'
import test from 'node:test'
import { handFinished, hasWonCardHand } from '../server/stats.ts'

test('статистика завершує роздачу лише після фактичного фінального ходу', () => {
  assert.equal(handFinished(1234,{deadline:null,turn:-1}),true)
  assert.equal(handFinished(null,{deadline:null,turn:-1}),false)
  assert.equal(handFinished(1234,{deadline:5678,turn:1}),false)
  assert.equal(handFinished(1234,undefined),false)
})

test('перемоги у карткових режимах враховують виплату і перемогу в покері без шоудауну', () => {
  const seats=[
    {id:'fold-winner',payout:0,folded:false},
    {id:'folded',payout:0,folded:true},
  ]
  assert.equal(hasWonCardHand(seats,'fold-winner','poker'),true)
  assert.equal(hasWonCardHand(seats,'folded','poker'),false)
  assert.equal(hasWonCardHand([{id:'winner',payout:18},{id:'loser',payout:0}],'winner','durak'),true)
  assert.equal(hasWonCardHand([{id:'winner',payout:18},{id:'loser',payout:0}],'loser','blackjack'),false)
  assert.equal(hasWonCardHand([],'missing','poker'),false)
})
