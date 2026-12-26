import assert from 'node:assert/strict'
import test from 'node:test'
import { buildEntrySearch, countModeActivity, formatLobbyRules, groupLobbiesByMode, homeModeOrder, isGameMode, parseEntryRoute, primaryLobbyMode } from '../shared/lobby.ts'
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

test('isGameMode accepts exactly the seven case-sensitive mode IDs', () => {
  for (const mode of ['board', 'durak', 'poker', 'blackjack', 'miner', 'roulette', 'cups']) {
    assert.equal(isGameMode(mode), true)
  }
  for (const value of ['Board', 'DURAK', 'poker ', ' board', 'foo', '', null, undefined]) {
    assert.equal(isGameMode(value), false)
  }
})

test('parseEntryRoute resolves home, mode and room routes from normalized query values', () => {
  const home = { view: 'home', gameMode: 'board', hasRoomCode: false } as const
  assert.deepEqual(parseEntryRoute(''), home)
  assert.deepEqual(parseEntryRoute('?'), home)
  assert.deepEqual(parseEntryRoute('verified=1&reset=1'), home)
  assert.deepEqual(parseEntryRoute('?game=foo'), home)
  assert.deepEqual(parseEntryRoute('?game=%20durak%20'), { view: 'mode', gameMode: 'durak', hasRoomCode: false })
  assert.deepEqual(parseEntryRoute('game=cups'), { view: 'mode', gameMode: 'cups', hasRoomCode: false })
  assert.deepEqual(parseEntryRoute('/?room=K7M4Q'), { view: 'mode', gameMode: 'board', hasRoomCode: true })
  assert.deepEqual(parseEntryRoute('?room=k7m4q&watch=1'), { view: 'mode', gameMode: 'board', hasRoomCode: true })
  assert.deepEqual(parseEntryRoute('?room=K7M4Q&game=durak'), { view: 'mode', gameMode: 'durak', hasRoomCode: true })
  assert.deepEqual(parseEntryRoute('?room=%20k7m4q%20&game=invalid'), { view: 'mode', gameMode: 'board', hasRoomCode: true })
  assert.deepEqual(parseEntryRoute('?room=%20%20'), home)
})

test('buildEntrySearch preserves auth parameters and applies entry view parameters', () => {
  assert.equal(buildEntrySearch('?verified=1&reset=1&room=K7M4Q&watch=1&game=durak', { view: 'home', gameMode: 'board' }), '?verified=1&reset=1')
  assert.equal(buildEntrySearch('?verified=1&reset=1', { view: 'mode', gameMode: 'board' }), '?verified=1&reset=1&game=board')
  assert.equal(buildEntrySearch('?room=K7M4Q&watch=1&game=durak', { view: 'mode', gameMode: 'cups' }), '?room=K7M4Q&watch=1&game=cups')
})

test('groupLobbiesByMode uses canonical home order without a preferred mode and scopes filters to every active mode', () => {
  const board = lobby({ code: 'BOAR', modes: ['board'] })
  const fallback = lobby({ code: 'FALL', modes: [] })
  const durak = lobby({ code: 'DURA', modes: ['durak'] })
  const multi = lobby({ code: 'MULT', modes: ['poker', 'durak'] })
  const roulette = lobby({ code: 'ROUL', modes: ['roulette'] })
  const rooms = [roulette, multi, durak, fallback, board]

  assert.deepEqual(groupLobbiesByMode(rooms).map(group => group.mode), ['board', 'durak', 'poker', 'roulette'])
  assert.deepEqual(groupLobbiesByMode(rooms).map(group => group.mode), homeModeOrder.filter(mode => rooms.some(room => (room.modes[0] ?? 'board') === mode)))
  assert.deepEqual(groupLobbiesByMode(rooms, { filterMode: 'durak' }).flatMap(group => group.rooms.map(room => room.code)), ['DURA', 'MULT'])
  assert.deepEqual(groupLobbiesByMode(rooms, { filterMode: 'poker' }).flatMap(group => group.rooms.map(room => room.code)), ['MULT'])
  assert.deepEqual(groupLobbiesByMode(rooms, { filterMode: 'board' }).flatMap(group => group.rooms.map(room => room.code)).sort(), ['BOAR', 'FALL'])
})
