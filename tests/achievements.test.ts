import assert from 'node:assert/strict'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { initializeAuthDatabase, type AuthDatabase } from '../server/auth.ts'
import {
  cardHandAchievements,
  cupsRoundAchievements,
  listUserAchievements,
  minerRoundAchievements,
  roulettePaymentAchievements,
  statsAchievements,
  syncUserAchievements,
} from '../server/achievements.ts'
import { createRoom, playerFor } from '../server/game.ts'
import { ACHIEVEMENTS } from '../shared/achievements.ts'

test('каталог досягнень містить 14 унікальних записів українською', () => {
  assert.equal(ACHIEVEMENTS.length, 14)
  assert.equal(new Set(ACHIEVEMENTS.map(item => item.id)).size, 14)
})

test('умови відкриття досягнень у міні-іграх', () => {
  assert.deepEqual(minerRoundAchievements(undefined), [])
  assert.deepEqual(minerRoundAchievements({ bet: 10, mines: [0, 1, 2], safe: [3, 4], status: 'lost', payout: 0, revision: 'r1' }), [])
  assert.deepEqual(minerRoundAchievements({ bet: 10, mines: [0, 1, 2], safe: [3, 4], status: 'won', payout: 15, revision: 'r1' }), [
    'first_spark',
    'miner_first_gem',
  ])
  assert.deepEqual(minerRoundAchievements({ bet: 10, mines: [0, 1, 2], safe: [3, 4, 5, 6, 7, 8], status: 'won', payout: 30, revision: 'r2' }), [
    'first_spark',
    'miner_first_gem',
    'miner_deep_vein',
  ])
  assert.deepEqual(minerRoundAchievements({ bet: 10, mines: [0, 1, 2, 3, 4], safe: [5, 6, 7, 8], status: 'won', payout: 25, revision: 'r3' }), [
    'first_spark',
    'miner_first_gem',
    'miner_sapper',
  ])

  assert.deepEqual(cupsRoundAchievements(false), [])
  assert.deepEqual(cupsRoundAchievements(true), ['first_spark', 'cups_sharp_eye'])

  assert.deepEqual(roulettePaymentAchievements({ kind: 'color', value: 'red', stake: 10, payout: 0 }), [])
  assert.deepEqual(roulettePaymentAchievements({ kind: 'color', value: 'red', stake: 10, payout: 20 }), ['first_spark', 'roulette_croupier'])
  assert.deepEqual(roulettePaymentAchievements({ kind: 'number', value: '17', stake: 10, payout: 360 }), ['first_spark', 'roulette_croupier', 'roulette_sniper'])
  assert.deepEqual(roulettePaymentAchievements({ kind: 'color', value: 'green', stake: 10, payout: 360 }), ['first_spark', 'roulette_croupier', 'roulette_sniper'])

  const p1 = playerFor('p1', { name: 'Олена', color: 0 })
  const p2 = playerFor('p2', { name: 'Богдан', color: 1 })
  const room = createRoom('ACHV1', p1, 0)
  room.players.push(p2)

  // Poker: straight vs pair
  room.poker = {
    waiting: [],
    hand: {
      button: 0,
      turn: 0,
      price: 0,
      minRaise: 2,
      revealed: 5,
      deadline: null,
      revision: 'p-1',
      message: '',
      showdown: true,
      board: [
        { rank: 5, suit: '♠' },
        { rank: 6, suit: '♥' },
        { rank: 7, suit: '♦' },
        { rank: 8, suit: '♣' },
        { rank: 2, suit: '♠' },
      ],
      seats: [
        { id: 'p1', name: 'Олена', hand: [{ rank: 9, suit: '♥' }, { rank: 13, suit: '♦' }], stack: 0, total: 10, folded: false, actedAt: null, street: 0, payout: 20, action: '', won: true },
        { id: 'p2', name: 'Богдан', hand: [{ rank: 5, suit: '♥' }, { rank: 10, suit: '♣' }], stack: 0, total: 10, folded: false, actedAt: null, street: 0, payout: 0, action: '' },
      ],
    },
  }
  assert.deepEqual(cardHandAchievements(room, 'poker', 'p1'), ['first_spark', 'poker_shark', 'poker_high_combo'])
  assert.deepEqual(cardHandAchievements(room, 'poker', 'p2'), [])

  // Poker: pair only
  room.poker.hand!.seats[0].hand = [{ rank: 5, suit: '♣' }, { rank: 13, suit: '♦' }]
  assert.deepEqual(cardHandAchievements(room, 'poker', 'p1'), ['first_spark', 'poker_shark'])

  // Blackjack: 21 vs <21
  room.blackjack = {
    waiting: [],
    hand: {
      button: 0,
      turn: 0,
      price: 0,
      minRaise: 0,
      revealed: 0,
      deadline: null,
      revision: 'b-1',
      message: '',
      showdown: true,
      board: [],
      seats: [
        { id: 'p1', name: 'Олена', hand: [{ rank: 14, suit: '♠' }, { rank: 13, suit: '♥' }], stack: 0, total: 10, folded: false, actedAt: null, street: 0, payout: 20, action: '', won: true },
        { id: 'p2', name: 'Богдан', hand: [{ rank: 10, suit: '♠' }, { rank: 9, suit: '♥' }], stack: 0, total: 10, folded: false, actedAt: null, street: 0, payout: 0, action: '' },
      ],
    },
  }
  assert.deepEqual(cardHandAchievements(room, 'blackjack', 'p1'), ['first_spark', 'blackjack_winner', 'blackjack_natural'])
  room.blackjack.hand!.seats[0].hand = [{ rank: 10, suit: '♠' }, { rank: 10, suit: '♥' }]
  assert.deepEqual(cardHandAchievements(room, 'blackjack', 'p1'), ['first_spark', 'blackjack_winner'])

  // Durak win
  room.durak = {
    waiting: [],
    hand: {
      seats: [
        { id: 'p1', name: 'Олена', hand: [], payout: 20, won: true },
        { id: 'p2', name: 'Богдан', hand: [{ rank: 6, suit: '♠' }], payout: 0 },
      ],
      deck: [],
      trump: '♠',
      piles: [],
      discard: [],
      attacker: 0,
      defender: 1,
      turn: 0,
      limit: 6,
      taking: false,
      passed: [],
      revision: 'd-1',
      deadline: null,
      message: '',
      bet: 10,
    },
  }
  assert.deepEqual(cardHandAchievements(room, 'durak', 'p1'), ['first_spark', 'durak_champion'])
  assert.deepEqual(cardHandAchievements(room, 'durak', 'p2'), [])

  // Stats milestones
  assert.ok(statsAchievements([{ game: 'cups', wins: 5 }]).includes('cups_hat_trick'))
  assert.ok(!statsAchievements([{ game: 'cups', wins: 4 }]).includes('cups_hat_trick'))
  const allSix = ['miner', 'cups', 'roulette', 'poker', 'blackjack', 'durak'].map(game => ({ game, wins: 1 }))
  assert.ok(statsAchievements(allSix).includes('arcade_all_rounder'))
})

test('синхронізація досягнень у PostgreSQL (PGlite) є ідемпотентною', async t => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const db: AuthDatabase = { query: async (sql, args) => args ? pg.query(sql, args) : (await pg.exec(sql)).at(-1)! }
  await initializeAuthDatabase(db)
  await db.query(`INSERT INTO kvartal_auth_users (id, email, username, role, email_verified_at) VALUES ('u1', 'u1@example.org', 'Tester', 'user', NOW())`)
  for (const [game, wins] of [['miner', 1], ['cups', 5], ['roulette', 1], ['poker', 1], ['blackjack', 1], ['durak', 1]] as const) {
    await db.query('INSERT INTO kvartal_auth_game_stats (user_id, game, played, wins) VALUES ($1, $2, $3, $3)', ['u1', game, wins])
  }
  const first = await syncUserAchievements(db, 'u1', ['roulette_sniper'])
  assert.ok(first.includes('cups_hat_trick'))
  assert.ok(first.includes('arcade_all_rounder'))
  assert.ok(first.includes('roulette_sniper'))
  const second = await syncUserAchievements(db, 'u1', ['roulette_sniper'])
  assert.deepEqual(second, [])
  const listed = await listUserAchievements(db, 'u1')
  assert.equal(listed.length, first.length)
  assert.ok(listed.every(item => typeof item.unlockedAt === 'string' && item.unlockedAt.length > 0))
})
