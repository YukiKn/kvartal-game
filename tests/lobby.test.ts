import assert from 'node:assert/strict'
import test from 'node:test'
import { countModeActivity, formatLobbyRules, groupLobbiesByMode, primaryLobbyMode } from '../shared/lobby.ts'
import { money } from '../shared/money.ts'
import { defaultArcadeRules, defaultRules, type LobbyInfo } from '../shared/protocol.ts'

function lobby(overrides: Partial<LobbyInfo> = {}): LobbyInfo {
  return {
    code: 'ABCD', host: 'Олена', modes: ['board'], seats: 2, playing: false,
    players: [
      { name: 'Олена', color: 0, token: 'car', online: true, host: true, ready: false, modes: ['board'] },
      { name: 'Тарас', color: 1, token: 'dog', online: true, host: false, ready: true, modes: ['board'] },
    ],
    rules: { ...defaultRules }, arcadeRules: { ...defaultArcadeRules },
    ...overrides,
  }
}

test('formatLobbyRules renders all seven mode summaries and Ukrainian plurals', () => {
  assert.deepEqual(formatLobbyRules(lobby(), 'board'), [
    `Старт ${money(1500)}`, 'Хід 90 с', 'Аукціон 25 с',
  ])
  assert.deepEqual(formatLobbyRules(lobby({ rules: { ...defaultRules, startCash: 15000, auctions: false, parkPot: true, evenBuilding: false, roulette: false } }), 'board'), [
    `Старт ${money(15000)}`, 'Хід 90 с', 'Без аукціонів', 'Казино-банк', 'Вільна забудова', 'Без рулетки',
  ])

  for (const [deck, label] of [[24, '24 карти'], [36, '36 карт'], [52, '52 карти']] as const) {
    assert.deepEqual(formatLobbyRules(lobby({ arcadeRules: { ...defaultArcadeRules, durakDeck: deck } }), 'durak'), ['Підкидний', label, 'Без шулерів'])
  }
  assert.deepEqual(formatLobbyRules(lobby({ arcadeRules: { ...defaultArcadeRules, durakDeck: 24, durakMode: 'transfer', durakCheaters: true } }), 'durak'), ['Перевідний', '24 карти', 'З шулерами'])
  assert.deepEqual(formatLobbyRules(lobby({ arcadeRules: { ...defaultArcadeRules, pokerBlind: 5 } }), 'poker'), ['Блайнди 5/10 фішок', 'Хід 60 с'])

  for (const [decks, label] of [[1, '1 колода'], [4, '4 колоди'], [6, '6 колод']] as const) {
    assert.deepEqual(formatLobbyRules(lobby({ arcadeRules: { ...defaultArcadeRules, blackjackDecks: decks } }), 'blackjack'), [label, 'До 21 очка'])
  }
  for (const [mines, label] of [[1, '1 міна'], [3, '3 міни'], [5, '5 мін']] as const) {
    assert.deepEqual(formatLobbyRules(lobby({ arcadeRules: { ...defaultArcadeRules, minerDefaultMines: mines } }), 'miner'), [label, 'Поле 5×5'])
  }
  assert.deepEqual(formatLobbyRules(lobby(), 'roulette'), ['37 секторів · зелений 0', 'Виплата до ×36'])
  assert.deepEqual(formatLobbyRules(lobby(), 'cups'), ['3 стаканчики', 'Виплата ×3'])
})

test('groupLobbiesByMode groups, orders, filters and searches lobby summaries', () => {
  const board = lobby({ code: 'ZZZZ', host: 'Олена', seats: 2 })
  const boardFull = lobby({ code: 'BBBB', host: 'Марко', seats: 4 })
  const boardWatching = lobby({ code: 'AAAA', host: 'Ірина', seats: 6, playing: true })
  const durak = lobby({ code: 'DURA', host: 'Богдан', modes: ['durak'], seats: 3,
    players: [], arcadeRules: { ...defaultArcadeRules, durakMode: 'transfer' } })
  const multi = lobby({ code: 'MULT', host: 'Соломія', modes: ['poker', 'durak'], seats: 2, players: [] })

  const grouped = groupLobbiesByMode([board, durak, multi, boardWatching, boardFull])
  assert.deepEqual(grouped.map(group => group.mode), ['board', 'durak', 'poker'])
  assert.deepEqual(grouped[0].rooms.map(room => room.code), ['BBBB', 'ZZZZ', 'AAAA'])
  assert.equal(grouped[0].seats, 12)
  assert.deepEqual(groupLobbiesByMode([board, durak, multi], { preferredMode: 'durak' }).map(group => group.mode), ['durak', 'board', 'poker'])
  assert.deepEqual(groupLobbiesByMode([board, durak, multi], { filterMode: 'durak' }).map(group => [group.mode, ...group.rooms.map(room => room.code)]), [['durak', 'DURA', 'MULT']])
  assert.deepEqual(groupLobbiesByMode([board], { filterMode: 'roulette' }), [])

  for (const [query, expected] of [
    ['бОгдан', 'DURA'], ['DURA', 'DURA'], ['ТАРАС', 'ZZZZ'], ['покер', 'MULT'], ['перевідний', 'DURA'],
  ] as const) {
    assert.deepEqual(groupLobbiesByMode([board, durak, multi], { query }).flatMap(group => group.rooms.map(room => room.code)), [expected])
  }
  assert.deepEqual(groupLobbiesByMode([board, durak, multi], { filterMode: 'durak', query: 'покер' }).flatMap(group => group.rooms.map(room => room.code)), ['MULT'])
})

test('countModeActivity counts primary modes and seats, including empty input', () => {
  const rooms = [
    lobby({ modes: ['board'], seats: 3 }),
    lobby({ modes: ['durak', 'board'], seats: 4 }),
    lobby({ modes: ['durak'], seats: 2 }),
  ]
  const counts = countModeActivity(rooms)
  assert.deepEqual(counts.board, { lobbies: 1, players: 3 })
  assert.deepEqual(counts.durak, { lobbies: 2, players: 6 })
  assert.deepEqual(countModeActivity(undefined).board, { lobbies: 0, players: 0 })
})

test('primaryLobbyMode uses the first mode and falls back to board', () => {
  assert.equal(primaryLobbyMode(lobby({ modes: ['cups', 'durak'] })), 'cups')
  assert.equal(primaryLobbyMode(lobby({ modes: [] })), 'board')
})
