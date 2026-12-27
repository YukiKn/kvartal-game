import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { BETTING_MS, SPIN_CYCLE_MS, confirmRouletteBet, ensureRouletteRound, roulettePayout, rouletteSchema, settleRoulette } from '../server/roulette.ts'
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

test('roulette confirms one bet per player per round and auto-settles after deadline', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const player = playerFor(randomUUID(), { name: 'Гравець', color: 1 })
  const room = createRoom('ABCDE', host, 0)
  room.players.push(player)
  room.cardGames = { [host.id]: { balance: 100 }, [player.id]: { balance: 100 } }

  const confirmP1 = rouletteSchema.parse({ type: 'confirm', round: 1, bet: 10, pick: { kind: 'number', value: 12 } })
  const confirmHost = rouletteSchema.parse({ type: 'confirm', round: 1, bet: 20, pick: { kind: 'color', value: 'black' } })
  confirmRouletteBet(room, player.id, confirmP1, 1000)
  assert.equal(room.cardGames[player.id].balance, 90)
  assert.equal(room.rouletteGame?.pending?.deadline, 1000 + BETTING_MS)
  assert.throws(() => confirmRouletteBet(room, player.id, confirmP1, 1500))
  assert.throws(() => confirmRouletteBet(room, host.id, rouletteSchema.parse({ type: 'confirm', round: 2, bet: 5, pick: { kind: 'color', value: 'red' } }), 2000))
  confirmRouletteBet(room, host.id, confirmHost, 2000)
  assert.equal(room.cardGames[host.id].balance, 80)

  // Before deadline it must not settle.
  assert.equal(settleRoulette(room, 1000 + BETTING_MS - 1, () => 12), undefined)

  // Reject late bet after deadline.
  const latePlayer = playerFor(randomUUID(), { name: 'Пізній', color: 2 })
  room.players.push(latePlayer)
  room.cardGames[latePlayer.id] = { balance: 50 }
  assert.throws(() => confirmRouletteBet(room, latePlayer.id, rouletteSchema.parse({ type: 'confirm', round: 1, bet: 5, pick: { kind: 'color', value: 'red' } }), 1000 + BETTING_MS))

  const spin = settleRoulette(room, 1000 + BETTING_MS, () => 12)
  assert.ok(spin)
  assert.equal(room.rouletteGame?.pending, undefined)
  assert.equal(room.cardGames[player.id].balance, 90 + 360)
  assert.equal(room.cardGames[host.id].balance, 80)
  assert.deepEqual(spin, {
    id: 1,
    number: 12,
    color: 'red',
    at: 1000 + BETTING_MS,
    results: [
      { player: player.id, kind: 'number', value: '12', stake: 10, payout: 360 },
      { player: host.id, kind: 'color', value: 'black', stake: 20, payout: 0 },
    ],
  })

  // Bounded 16-spin history
  for (let i = 0; i < 18; i++) {
    const round = (room.rouletteGame?.serial ?? 0) + 1
    confirmRouletteBet(room, player.id, rouletteSchema.parse({ type: 'confirm', round, bet: 1, pick: { kind: 'color', value: 'black' } }), 20_000 + i * 20_000)
    settleRoulette(room, 20_000 + i * 20_000 + BETTING_MS, () => 0)
  }
  assert.equal(room.rouletteGame?.history.length, 16)
  assert.equal(room.rouletteGame?.history[0].id, 19)

  // Green zero payout & loss
  const greenRound = (room.rouletteGame?.serial ?? 0) + 1
  const greenAction = rouletteSchema.parse({ type: 'confirm', round: greenRound, bet: 10, pick: { kind: 'color', value: 'green' } })
  const balanceBeforeGreen = room.cardGames[player.id].balance
  confirmRouletteBet(room, player.id, greenAction, 500_000)
  const greenWin = settleRoulette(room, 500_000 + BETTING_MS, () => 0)
  assert.equal(greenWin?.results[0].payout, 360)
  assert.equal(room.cardGames[player.id].balance, balanceBeforeGreen - 10 + 360)

  confirmRouletteBet(room, player.id, { ...greenAction, round: greenRound + 1 }, 520_000)
  const greenLoss = settleRoulette(room, 520_000 + BETTING_MS, () => 7)
  assert.equal(greenLoss?.results[0].payout, 0)
  assert.equal(room.cardGames[player.id].balance, balanceBeforeGreen + 350 - 10)

  // Balance cap and schema validation
  assert.throws(() => rouletteSchema.parse({ type: 'confirm', round: 1, bet: 10, pick: { kind: 'number', value: 37 } }))
  assert.throws(() => rouletteSchema.parse({ type: 'confirm', round: 1, bet: 100_001, pick: { kind: 'color', value: 'red' } }))
  room.cardGames[host.id].balance = 999_999_990
  assert.throws(() => confirmRouletteBet(room, host.id, rouletteSchema.parse({ type: 'confirm', round: greenRound + 2, bet: 100, pick: { kind: 'number', value: 0 } }), 540_000))
})

test('roulette does not accept spectators or stakes above a player balance', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const room = createRoom('ABCDE', host, 0)
  room.cardGames = { [host.id]: { balance: 9 } }
  const action = rouletteSchema.parse({ type: 'confirm', round: 1, bet: 10, pick: { kind: 'color', value: 'red' } })
  assert.throws(() => confirmRouletteBet(room, host.id, action, 0))
  assert.throws(() => confirmRouletteBet(room, randomUUID(), action, 0))
})

test('roulette auto-timer starts without bets, spins empty rounds when active, and clears when idle', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const room = createRoom('AUTO1', host, 0)
  assert.equal(ensureRouletteRound(room, 5000), true)
  assert.deepEqual(room.rouletteGame?.pending, { opensAt: 5000, deadline: 5000 + BETTING_MS, bets: [] })
  assert.equal(ensureRouletteRound(room, 9000), false)

  // With viewers watching (keepSpinning = true), an empty round still spins and schedules the next timer.
  const autoSpin = settleRoulette(room, 5000 + BETTING_MS, () => 26, true)
  assert.deepEqual(autoSpin, {
    id: 1,
    number: 26,
    color: 'black',
    at: 5000 + BETTING_MS,
    results: [],
  })
  assert.equal(room.rouletteGame?.history.length, 1)
  assert.deepEqual(room.rouletteGame?.pending, {
    opensAt: 5000 + BETTING_MS + SPIN_CYCLE_MS,
    deadline: 5000 + BETTING_MS + SPIN_CYCLE_MS + BETTING_MS,
    bets: [],
  })

  // With nobody watching (keepSpinning = false) and zero bets, pending timer is cleared cleanly.
  const opensAt = room.rouletteGame!.pending!.opensAt!
  room.cardGames = {[host.id]:{balance:100}}
  const bet = rouletteSchema.parse({type:'confirm',round:2,bet:1,pick:{kind:'color',value:'red'}})
  const before = structuredClone(room)
  assert.throws(() => confirmRouletteBet(room,host.id,bet,opensAt - 1))
  assert.deepEqual(room,before)
  const openRoom = structuredClone(room)
  confirmRouletteBet(openRoom,host.id,bet,opensAt)
  assert.equal(openRoom.cardGames![host.id].balance,99)
  openRoom.cardGames![host.id].balance = 1_000_000_000
  const result = settleRoulette(openRoom,openRoom.rouletteGame!.pending!.deadline,()=>1)!
  assert.equal(openRoom.cardGames![host.id].balance,1_000_000_000 + result.results[0].payout)
  assert.equal(result.results[0].payout,2)
  const nextDeadline = room.rouletteGame!.pending!.deadline
  assert.equal(settleRoulette(room, nextDeadline, () => 7, false), undefined)
  assert.equal(room.rouletteGame?.pending, undefined)
  assert.equal(room.rouletteGame?.history.length, 1)
})

test('ensureRouletteRound refreshes a stale empty pending window and allows late joiners into active rounds', () => {
  const host = playerFor(randomUUID(), { name: 'Організатор', color: 0 })
  const late = playerFor(randomUUID(), { name: 'Новий гравець', color: 1 })
  const room = createRoom('AUTO2', host, 0)
  room.cardGames = { [host.id]: { balance: 100 } }

  // Stale empty pending round gets refreshed to a fresh betting window.
  room.rouletteGame = { serial: 2, history: [], pending: { opensAt: 1000, deadline: 1000 + BETTING_MS, bets: [] } }
  assert.equal(ensureRouletteRound(room, 60_000), true)
  assert.deepEqual(room.rouletteGame.pending, { opensAt: 60_000, deadline: 60_000 + BETTING_MS, bets: [] })

  // Host places a bet, then a new player joins mid-round and can also bet before deadline.
  confirmRouletteBet(room, host.id, rouletteSchema.parse({ type: 'confirm', round: 3, bet: 10, pick: { kind: 'color', value: 'red' } }), 61_000)
  room.players.push(late)
  room.cardGames[late.id] = { balance: 50 }
  assert.equal(ensureRouletteRound(room, 62_000), false)
  confirmRouletteBet(room, late.id, rouletteSchema.parse({ type: 'confirm', round: 3, bet: 20, pick: { kind: 'color', value: 'black' } }), 62_000)
  const spin = settleRoulette(room, 60_000 + BETTING_MS, () => 2, true)
  assert.equal(spin?.results.length, 2)
  assert.equal(room.cardGames[late.id].balance, 70)
})
