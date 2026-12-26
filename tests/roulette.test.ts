import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { roulettePayout, applyRouletteAction, rouletteSchema } from '../server/roulette.ts'
import { createRoom, playerFor } from '../server/game.ts'
import type { RoulettePick } from '../server/roulette.ts'

test('roulette standard payouts include stake and zero loses outside straight number', () => {
  const red: RoulettePick = { kind: 'color', value: 'red' }
  const black: RoulettePick = { kind: 'color', value: 'black' }
  assert.equal(roulettePayout(7, red, 50), 100)
  assert.equal(roulettePayout(8, black, 50), 100)
  assert.equal(roulettePayout(0, red, 50), 0)
  assert.equal(roulettePayout(0, { kind: 'color', value: 'green' }, 50), 1800)
  assert.equal(roulettePayout(7, { kind: 'color', value: 'green' }, 50), 0)
  assert.equal(roulettePayout(0, { kind: 'number', value: 0 }, 50), 1800)
  assert.equal(roulettePayout(24, { kind: 'dozen', value: 2 }, 50), 150)
  assert.equal(roulettePayout(33, { kind: 'parity', value: 'odd' }, 50), 100)
  assert.equal(roulettePayout(19, { kind: 'parity', value: 'even' }, 50), 0)
})

test('roulette spin validates bets, updates balance and publishes a bounded shared history', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const player = playerFor(randomUUID(), { name: 'Гравець', color: 1 })
  const room = createRoom('ABCDE', host, 0)
  room.players.push(player)
  room.cardGames = { [player.id]: { balance: 100 } }
  const action = rouletteSchema.parse({ type: 'spin', bet: 10, pick: { kind: 'number', value: 12 } })
  const result = applyRouletteAction(room, player.id, action, 12, 123)
  assert.equal(result.payout, 360)
  assert.equal(room.cardGames[player.id].balance, 450)
  assert.deepEqual(room.rouletteGame?.history[0], { id: 1, player: player.id, number: 12, color: 'red', kind: 'number', value: '12', stake: 10, payout: 360, at: 123 })
  for (let spin = 0; spin < 18; spin++) applyRouletteAction(room, player.id, rouletteSchema.parse({ type: 'spin', bet: 1, pick: { kind: 'color', value: 'black' } }), 0, 124 + spin)
  assert.equal(room.rouletteGame?.history.length, 16)
  assert.equal(room.rouletteGame?.history[0].id, 19)
  const greenWinAction = rouletteSchema.parse({ type: 'spin', bet: 10, pick: { kind: 'color', value: 'green' } })
  const balanceBeforeGreen = room.cardGames[player.id].balance
  const greenWin = applyRouletteAction(room, player.id, greenWinAction, 0, 200)
  assert.equal(greenWin.payout, 360)
  assert.equal(room.cardGames[player.id].balance, balanceBeforeGreen - 10 + 360)
  const greenLoss = applyRouletteAction(room, player.id, greenWinAction, 7, 201)
  assert.equal(greenLoss.payout, 0)
  assert.equal(room.cardGames[player.id].balance, balanceBeforeGreen + 350 - 10)
  assert.throws(() => rouletteSchema.parse({ type: 'spin', bet: 10, pick: { kind: 'number', value: 37 } }))
  assert.throws(() => applyRouletteAction(room, player.id, rouletteSchema.parse({ type: 'spin', bet: 100_001, pick: { kind: 'color', value: 'red' } }), 2))
})

test('roulette does not accept spectators or stakes above a player balance', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const room = createRoom('ABCDE', host, 0)
  room.cardGames = { [host.id]: { balance: 9 } }
  const action = rouletteSchema.parse({ type: 'spin', bet: 10, pick: { kind: 'color', value: 'red' } })
  assert.throws(() => applyRouletteAction(room, host.id, action, 2))
  assert.throws(() => applyRouletteAction(room, randomUUID(), action, 2))
})
