import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CUPS_MAX_BALANCE, cupsActionSchema } from '../shared/cups.ts'
import { applyCupsAction, cupsPayout, cupsSchema, generateCupSwaps } from '../server/cups.ts'
import { cardView } from '../server/cardGames.ts'
import { createRoom, playerFor } from '../server/game.ts'

test('cups payouts include the three times stake only for the selected coin cup', () => {
  assert.equal(cupsPayout(1, 1, 25), 75)
  assert.equal(cupsPayout(1, 0, 25), 0)
})

test('cup swaps have valid distinct cups and no repeated unordered pair in a row', () => {
  const swaps = generateCupSwaps(12, max => max - 1)
  assert.equal(swaps.length, 12)
  for (let i = 0; i < swaps.length; i++) {
    const [a, b] = swaps[i]
    assert.ok([0, 1, 2].includes(a))
    assert.ok([0, 1, 2].includes(b))
    assert.notEqual(a, b)
    if (i) assert.notDeepEqual([...swaps[i - 1]].sort(), [...swaps[i]].sort())
  }
})

function setup(balance = 100) {
  const player = playerFor(randomUUID(), { name: 'Гравець', color: 1 })
  const room = createRoom('ABCDE', player, 0)
  room.cardGames = { [player.id]: { balance } }
  return { room, player }
}
const start = { type: 'start' as const, bet: 10 }

test('start hides the coin; winning and losing picks reveal results and settle balance', () => {
  const { room, player } = setup()
  const begun = applyCupsAction(room, player.id, start, { coinCup: 2, swaps: [[0, 1]], now: 10 })
  assert.equal(begun.type, 'start')
  assert.equal(room.cardGames![player.id].balance, 90)
  const view = cardView(room.cardGames![player.id])!
  assert.equal('coinCup' in view.cups!, false)
  const won = applyCupsAction(room, player.id, { type: 'pick', cup: 2, revision: begun.round.revision }, { now: 11 })
  assert.equal(won.type, 'pick')
  assert.equal(won.won, true)
  assert.equal(room.cardGames![player.id].balance, 120)
  assert.equal(cardView(room.cardGames![player.id])!.cups?.coinCup, 2)
  assert.equal(cardView(room.cardGames![player.id])!.cups?.pickedCup, 2)
  const next = applyCupsAction(room, player.id, start, { coinCup: 1, swaps: [] })
  const lost = applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: next.round.revision })
  assert.equal(lost.type, 'pick')
  assert.equal(lost.won, false)
  assert.equal(room.cardGames![player.id].balance, 110)
  assert.equal(cardView(room.cardGames![player.id])!.cups?.coinCup, 1)
  assert.equal(cardView(room.cardGames![player.id])!.cups?.pickedCup, 0)
})

test('cups rejects invalid round actions, stakes, balances and unavailable players', () => {
  const { room, player } = setup(9)
  assert.throws(() => applyCupsAction(room, player.id, start, { coinCup: 0 }))
  room.cardGames![player.id].balance = 100
  const begun = applyCupsAction(room, player.id, start, { coinCup: 0 })
  assert.throws(() => applyCupsAction(room, player.id, start, { coinCup: 0 }))
  assert.throws(() => applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: randomUUID() }))
  assert.throws(() => applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: begun.round.revision + 'x' }))
  applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: begun.round.revision })
  assert.throws(() => applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: begun.round.revision }))
  assert.throws(() => applyCupsAction(room, player.id, { type: 'start', bet: 101_000 }))
  room.cardGames![player.id].balance = CUPS_MAX_BALANCE - 10
  assert.throws(() => applyCupsAction(room, player.id, start, { coinCup: 0 }))
  room.cardGames![player.id].balance = 20
  const overflowRound = applyCupsAction(room, player.id, start, { coinCup: 0 })
  room.cardGames![player.id].balance = CUPS_MAX_BALANCE
  applyCupsAction(room, player.id, { type: 'pick', cup: 0, revision: overflowRound.round.revision })
  assert.equal(room.cardGames![player.id].balance, CUPS_MAX_BALANCE + start.bet * 3)
  assert.throws(() => applyCupsAction(room, randomUUID(), start))
  player.withdrawn = true
  assert.throws(() => applyCupsAction(room, player.id, start))
})

test('cups history keeps the newest sixteen turns and increasing ids', () => {
  const { room, player } = setup(300)
  for (let i = 0; i < 19; i++) {
    const round = applyCupsAction(room, player.id, start, { coinCup: 0, swaps: [], now: i })
    applyCupsAction(room, player.id, { type: 'pick', cup: 1, revision: round.round.revision }, { now: i })
  }
  assert.equal(room.cupsGame?.serial, 19)
  assert.equal(room.cupsGame?.history.length, 16)
  assert.deepEqual(room.cupsGame?.history.map(turn => turn.id), Array.from({ length: 16 }, (_, i) => 19 - i))
})

test('cups action schema rejects malformed or out of range inputs', () => {
  assert.equal(cupsSchema, cupsActionSchema)
  assert.throws(() => cupsSchema.parse({ type: 'start', bet: 0 }))
  assert.throws(() => cupsSchema.parse({ type: 'pick', cup: 3, revision: randomUUID() }))
  assert.throws(() => cupsSchema.parse({ type: 'pick', cup: 1, revision: 'bad' }))
})
