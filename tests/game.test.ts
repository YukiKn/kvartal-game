import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { board, boardCoordinates, houseCost, money, properties, rentLabel, rentRate } from '../shared/board.ts'
import { displayMoneyInText, fromCrowns } from '../shared/money.ts'
import { actionSchema } from '../shared/validation.ts'
import type { Action, RoomState } from '../shared/protocol.ts'
import { applyAction, createRoom, playerFor, tick, withdrawPlayer } from '../server/game.ts'
import { openStore } from '../server/store.ts'

const identity = (min: number, max: number) => max - 1
const dice = (...values: number[]) => () => values.shift() ?? 1
const bundle = (cash = 0, cells: number[] = [], passes = 0) => ({ cash, cells, passes })
const now = 10000
function fixture(count = 2) {
  const players = Array.from({ length: count }, (_, color) => playerFor(randomUUID(), { name: 'Гравець ' + (color + 1), color }))
  const room = createRoom('ABCD2', players[0], now)
  room.players = players
  const [alice, bob] = players
  const online = new Set(players.map(player => player.id))
  const play = (action: Action, player = room.players[room.turn], random = identity) =>
    applyAction(room, player.id, action, now, online, random)
  for (const player of players) play({ type: 'ready', ready: true }, player)
  play({ type: 'start' }, alice)
  return { room, alice, bob, players, play }
}
const own = (room: RoomState, id: number, owner: string, level = 0, mortgaged = false) => {
  room.assets[id] = { owner, level, mortgaged }
}

test('серверний контракт приймає намір ходу без клієнтського результату чи повноважень', () => {
  const {room,alice,bob,play}=fixture()
  const before=structuredClone(room)
  for(const payload of [
    {type:'roll',dice:[1,1]}, {type:'end',player:alice.id}, {type:'buy',owner:bob.id},
    {type:'rules',rules:{...room.rules,host:bob.id}}, {type:'achievement',won:true}
  ]) assert.equal(actionSchema.safeParse(payload).success,false)
  const other=room.players.find(p=>p.id!==room.players[room.turn].id)!
  assert.throws(()=>play({type:'roll'},other))
  assert.deepEqual(room,before)
})

test('поле має 40 унікальних позицій і 28 об’єктів', () => {
  assert.equal(new Set(board.map(cell => boardCoordinates(cell.id).join(','))).size, 40)
  assert.deepEqual(boardCoordinates(0), [0, 0])
  assert.deepEqual(boardCoordinates(1), [1, 0])
  assert.equal(properties.length, 28)
  assert.deepEqual(properties.map(cell => cell.price), [
    60, 60, 200, 100, 100, 120, 140, 150, 140, 160, 200, 180, 180, 200,
    220, 220, 240, 200, 260, 260, 150, 280, 300, 320, 300, 200, 350, 400,
  ])
})
test('Водафон і lifecell помінялись місцями, а вартість будинку зростає на 100 ₡ у межах групи', () => {
  assert.equal(board[32].name,'Vodafone')
  assert.equal(board[34].name,'lifecell')
  const cost = (name: string) => money(houseCost(properties.find(cell => cell.name === name)!)).replace(/\s/g,'')
  assert.deepEqual(['Вареники ТУТ','Галя Балувана','100 r.a.d.s. bar','Бра Кабанос','Добрий друг']
    .map(cost), ['500₡','600₡','500₡','600₡','700₡'])
  assert.deepEqual(['Клуб Нульовий','Atlas Weekend','!FEST'].map(cost), ['1000₡','1100₡','1200₡'])
  assert.deepEqual(['Bolt','Uklon','Таксі 838'].map(cost), ['1500₡','1600₡','1700₡'])
})
test('гравець отримує стандартний бонус до 14-го проходження, 1 000 ₡ з 15-го і без бонусу з 30-го кола', () => {
  const { room, alice, play } = fixture()
  room.rules.salary = 200
  room.rules.auctions = false
  for (let lap = 1; lap <= 31; lap++) {
    alice.position = 39
    room.phase = 'roll'
    room.doubles = 0
    room.extra = false
    const before = alice.cash
    play({ type: 'roll' }, alice, dice(1,1))
    const expected = lap < 15 ? 200 : lap < 30 ? 100 : 0
    assert.equal(alice.cash - before, expected, `коло ${lap}`)
    assert.equal(alice.lapsCompleted,lap)
  }
  assert.ok(room.logs.some(entry => entry.text.includes('Бонус за старт більше не нараховується')))
})
test('гра показує 15 000 ₡ на старті, ціну бару 1 000 ₡ та оренду 60 ₡', () => {
  const { room, alice, bob, play } = fixture()
  alice.position = bob.position = 3
  play({ type: 'roll' }, alice, dice(1, 2))
  play({ type: 'buy' })
  assert.equal(alice.cash, 1400)
  const cell = properties.find(property => property.id === 6)!
  assert.equal(cell.price, 100)
  assert.equal(money(room.rules.startCash).replace(/\s/g, ''), '15000₡')
  assert.equal(money(cell.price).replace(/\s/g, ''), '1000₡')
  assert.deepEqual(rentRate(cell, room.assets), { basis: 'fixed', rate: 6 })
  assert.equal(rentLabel(rentRate(cell, room.assets)), '60 ₡')
  assert.equal(fromCrowns(60), 6)
  play({ type: 'end' })
  play({ type: 'roll' }, bob, dice(1, 2))
  assert.equal(bob.cash, 1494)
  assert.equal(alice.cash, 1406)
  assert.equal(room.rentCharge?.amount, 6)
  assert.match(displayMoneyInText(room.logs.at(-1)!.text), /сплачує 60 ₡/)
})
test('сервер перевіряє фази й чергу та відхиляє підробку кубиків і балансу', () => {
  const { room, alice, bob, play } = fixture()
  assert.equal(actionSchema.safeParse({ type: 'roll', dice: [6, 6] }).success, false)
  assert.equal(actionSchema.safeParse({ type: 'buy', cash: 50 }).success, false)
  assert.equal(actionSchema.safeParse({ type: 'balance', cash: 2000 }).success, false)
  assert.throws(() => play({ type: 'roll' }, bob), /хід іншого/)
  assert.throws(() => play({ type: 'buy' }), /Немає/)
  assert.deepEqual(room.dice, null)
  assert.equal(alice.cash, 1500)
})
test('купівля, оренда, повна група, будівлі та їх продаж', () => {
  const { room, alice, bob, play } = fixture()
  alice.position = 1
  play({ type: 'roll' }, alice, dice(1, 1))
  play({ type: 'buy' })
  assert.equal(room.assets[3].owner, alice.id)
  assert.equal(alice.cash, 1440)
  own(room, 1, alice.id)
  play({ type: 'build', cell: 1 })
  assert.equal(alice.cash,1390)
  assert.throws(() => play({ type: 'build', cell: 3 }), /один хід/)
  assert.throws(() => play({ type: 'mortgage', cell: 3 }), /продайте/)
  play({ type: 'end' })
  assert.equal(room.builtThisTurn, true)
  assert.throws(() => play({ type: 'build', cell: 3 }), /один хід/)
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.throws(() => play({ type: 'build', cell: 3 }), /один хід/)
  room.rules.auctions = false
  play({ type: 'decline' })
  play({ type: 'end' })
  play({ type: 'roll' }, bob, dice(2, 1))
  assert.equal(bob.cash, 1484)
  assert.equal(alice.cash, 1406)
  assert.deepEqual(room.rentCharge, { payer: bob.id, owner: alice.id, cell: 3, amount: 16, paid: true })
  play({ type: 'end' })
  assert.equal(room.rentCharge, null)
  assert.throws(() => play({ type: 'build', cell: 1 }), /рівномірно/)
  play({ type: 'build', cell: 3 })
  assert.equal(alice.cash,1346)
  play({ type: 'sellGroup', cell: 1 })
  assert.equal(room.assets[3].level, 0)
  assert.throws(() => play({ type: 'build', cell: 1 }), /один хід/)
  assert.equal(alice.cash, 1401)
  play({ type: 'mortgage', cell: 3 })
  assert.equal(alice.cash, 1431)
  assert.deepEqual(rentRate(properties.find(cell => cell.id === 1)!, room.assets), { basis: 'fixed', rate: 6 })
  play({ type: 'redeem', cell: 3 })
  assert.equal(alice.cash, 1398)
})
test('проходження старту, податок, джекпот казино і міська карта', () => {
  const { room, alice, play } = fixture()
  room.rules.parkPot = true
  alice.position = 39
  play({ type: 'roll' }, alice, dice(2, 3))
  assert.equal(alice.position, 4)
  assert.equal(alice.cash, 1500)
  assert.equal(room.pot, 200)
  room.phase = 'roll'
  alice.position = 15
  play({ type: 'roll' }, alice, dice(2, 3))
  assert.equal(alice.cash, 1700)
  assert.equal(room.pot, 0)
  room.phase = 'roll'
  alice.position = 39
  room.decks[1] = [0]
  play({ type: 'roll' }, alice, dice(2, 1))
  assert.equal(room.phase, 'draw')
  assert.equal(alice.cash, 1900)
  play({ type: 'draw', deck: 1 })
  assert.equal(alice.cash, 2000)
  assert.deepEqual(room.movement?.path, [0, 1, 2])
  assert.deepEqual(room.decks[1], [0])
})
test('найвища ставка виграє аукціон після пасу або завершення часу', () => {
  const { room, alice, bob, play } = fixture(3)
  play({ type: 'roll' }, alice, dice(1, 2))
  play({ type: 'decline' })
  assert.throws(() => play({ type: 'bid', amount: 1501 }, bob), /балансу/)
  assert.throws(() => play({ type: 'bid', amount: 29 }, bob), /мінімальної/)
  play({ type: 'bid', amount: 60 }, bob)
  assert.throws(() => play({ type: 'bid', amount: 60 }, alice), /Підвищте/)
  play({ type: 'pass' }, alice)
  assert.throws(() => play({ type: 'bid', amount: 61 }, alice), /недоступна/)
  assert.equal(tick(room, room.deadline!), true)
  assert.equal(room.assets[3].owner, bob.id)
  assert.equal(bob.cash, 1440)
  assert.equal(room.phase, 'manage')
})
test('три дублі поспіль, вихід дублем і третя невдала спроба', () => {
  const { room, alice, bob, play } = fixture()
  room.decks[1] = [0]
  for (let i = 0; i < 3; i++) {
    play({ type: 'roll' }, alice, dice(1, 1))
    if (room.pendingDeck !== null) play({ type: 'draw', deck: room.pendingDeck })
    if (room.phase === 'buy') {
      room.rules.auctions = false
      play({ type: 'decline' })
    }
    if (i < 2) play({ type: 'end' })
  }
  assert.equal(alice.jailed, true)
  assert.equal(alice.position, 10)
  assert.equal(room.extra, false)
  play({ type: 'end' })
  play({ type: 'roll' }, bob, dice(1, 2))
  play({ type: 'buy' })
  play({ type: 'end' })
  play({ type: 'roll' }, alice, dice(1, 1))
  assert.equal(alice.jailed, false)
  assert.equal(room.extra, false)
  alice.jailed = true
  alice.jailAttempts = 2
  alice.position = 10
  room.phase = 'roll'
  const balance = alice.cash
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(alice.cash, balance - 50)
  assert.equal(alice.position, 13)
})
test('оренда станцій, мереж і перепустка в’язниці', () => {
  const { room, alice, bob, play } = fixture()
  for (const id of [5, 15, 12, 28]) own(room, id, bob.id)
  play({ type: 'roll' }, alice, dice(2, 3))
  assert.equal(alice.cash, 1450)
  room.phase = 'roll'
  play({ type: 'roll' }, alice, dice(3, 4))
  assert.equal(alice.cash, 1394)
  assert.equal(room.rentCharge?.amount, 56)
  room.phase = 'roll'
  own(room, 15, bob.id, 0, true)
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(alice.cash, 1394)
  assert.deepEqual(room.rentCharge, { payer: alice.id, owner: bob.id, cell: 15, amount: 0, paid: true })
  assert.deepEqual(rentRate(properties.find(cell => cell.id === 5)!, room.assets), { basis: 'fixed', rate: 25 })
  room.phase = 'roll'
  alice.jailed = true
  alice.passes = [0]
  room.decks[0] = [0]
  play({ type: 'jailCard' })
  assert.equal(alice.jailed, false)
  assert.deepEqual(alice.passes, [])
  assert.deepEqual(room.decks[0], [0, 10])
})
test('обмін майном, готівкою, перепусткою і збір за заставу', () => {
  const { room, alice, bob, play } = fixture()
  own(room, 1, alice.id, 0, true)
  own(room, 6, bob.id)
  alice.passes.push(1)
  play({ type: 'trade', to: bob.id, offer: bundle(25, [1], 1), want: bundle(75, [6]) })
  const id = room.trades[0].id
  assert.throws(() => play({ type: 'accept', id }, alice), /недоступна/)
  play({ type: 'accept', id }, bob)
  assert.equal(room.assets[1].owner, bob.id)
  assert.equal(room.assets[6].owner, alice.id)
  assert.equal(alice.cash, 1550)
  assert.equal(bob.cash, 1447)
  assert.deepEqual(bob.passes, [1])
  assert.deepEqual(room.trades, [])
})
test('борг погашається заставою; непогашений борг визначає переможця', () => {
  const { room, alice, bob, play } = fixture()
  alice.cash = 0
  own(room, 9, alice.id)
  own(room, 3, bob.id, 2)
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(room.phase, 'debt')
  assert.deepEqual(room.rentCharge, { payer: alice.id, owner: bob.id, cell: 3, amount: 48, paid: false })
  play({ type: 'mortgage', cell: 9 })
  assert.equal(room.phase, 'manage')
  assert.equal(room.rentCharge?.paid, true)
  assert.equal(alice.cash, 12)
  assert.equal(bob.cash, 1548)
  room.phase = 'roll'
  alice.position = 0
  play({ type: 'roll' }, alice, dice(1, 2))
  play({ type: 'bankrupt' })
  assert.equal(room.assets[9].owner, bob.id)
  assert.equal(room.winner, bob.id)
  assert.equal(room.deadline, null)
})
test('після банкрутства перед банком нерухомість іде з аукціону', () => {
  const { room, alice, bob, play } = fixture(3)
  alice.cash = 10
  own(room, 1, alice.id, 0, true)
  own(room, 6, alice.id)
  play({ type: 'roll' }, alice, dice(1, 3))
  assert.equal(room.phase, 'debt')
  play({ type: 'bankrupt' })
  assert.equal(room.auction?.cell, 1)
  play({ type: 'bid', amount: 30 }, bob)
  tick(room, room.deadline!)
  assert.equal(room.assets[1].owner, bob.id)
  assert.equal(room.assets[1].mortgaged, false)
  assert.equal(room.auction?.cell, 6)
  tick(room, room.deadline!)
  assert.equal(room.phase, 'roll')
  assert.equal(room.players[room.turn].id, bob.id)
})
test('SQLite відкочує фінансовий стан і журнал як одну транзакцію', () => {
  const { room, alice, play } = fixture()
  const store = openStore(':memory:')
  try {
    store.transaction(() => store.save(room))
    const savedLogs = store.history(room.code, 'log', 1e6, 100)
    room.logs = []
    play({ type: 'roll' }, alice, dice(1, 2))
    play({ type: 'buy' })
    assert.throws(() => store.transaction(() => { store.save(room); throw new Error('Перервано') }), /Перервано/)
    assert.equal(store.get(room.code)?.players[0].cash, 1500)
    assert.equal(store.get(room.code)?.assets[3], undefined)
    assert.deepEqual(store.history(room.code, 'log', 1e6, 100), savedLogs)
    store.transaction(() => store.save(room))
    assert.equal(store.get(room.code)?.players[0].cash, 1440)
    assert.equal(store.get(room.code)?.assets[3].owner, alice.id)
  } finally { store.close() }
})


test('обидві колоди доступні за ходом, а таймер відкриває картку', () => {
  const { room, alice, bob, play } = fixture()
  alice.position = 0
  room.decks[0] = [5]
  room.decks[1] = [0]
  play({ type: 'roll' }, alice, dice(3, 4))
  assert.equal(room.phase, 'draw')
  assert.equal(room.pendingDeck, 0)
  assert.deepEqual(room.decks[0], [5])
  assert.throws(() => play({ type: 'draw', deck: 1 }), /іншу колоду/)
  assert.throws(() => play({ type: 'draw', deck: 0 }, bob), /хід іншого/)
  play({ type: 'draw', deck: 0 })
  assert.equal(alice.position, 4)
  assert.equal(alice.cash, 1300)
  assert.equal(room.card?.title, 'Ремонт дороги')
  room.phase = 'roll'
  alice.position = 39
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(room.pendingDeck, 1)
  assert.equal(tick(room, room.deadline!), true)
  assert.equal(room.pendingDeck, null)
  assert.equal(room.phase, 'manage')
  assert.equal(room.card?.deck, 1)
  assert.equal(alice.cash, 1600)
})

test('рулетка випадає тільки з Шансу у 10 зі 100 результатів генератора', () => {
  let count = 0
  for (let value = 0; value < 100; value++) {
    const { room, alice, play } = fixture()
    room.decks[0] = [6]
    play({ type: 'roll' }, alice, dice(3, 4))
    play({ type: 'draw', deck: 0 }, alice, dice(value))
    if (room.phase === 'roulette') {
      assert.equal(room.card?.title, 'Рулетка')
      count++
    } else assert.equal(room.card?.title, 'Повернення інвестицій')
  }
  assert.equal(count, 10)
  const { room, alice, play } = fixture()
  room.rules.roulette = false
  room.decks[0] = [6]
  play({ type: 'roll' }, alice, dice(3, 4))
  play({ type: 'draw', deck: 0 }, alice, dice(0))
  assert.equal(room.phase, 'manage')
  assert.equal(room.card?.title, 'Повернення інвестицій')
})

test('рулетка дозволяє одну ставку за карткою і виплачує кожен колір', () => {
  const { room, alice, bob, play } = fixture()
  const unlock = (player = room.players[room.turn]) => {
    room.phase = 'draw'
    room.pendingDeck = 0
    play({ type: 'draw', deck: 0 }, player, dice(0))
    assert.equal(room.phase, 'roulette')
  }
  assert.throws(() => play({ type: 'roulette', color: 'green', stake: 10 }, bob), /хід іншого/)
  assert.throws(() => play({ type: 'roulette', color: 'red', stake: 10 }), /в казино або після картки/)
  assert.equal(actionSchema.safeParse({ type: 'roulette', color: 'red', stake: 550 }).success, false)
  assert.equal(actionSchema.safeParse({ type: 'roulette', color: 'red', stake: 25, number: 1 }).success, false)
  unlock()
  assert.throws(() => play({ type: 'roulette', color: 'red', stake: 0 }), /межах/)
  play({ type: 'roulette', color: 'red', stake: 25 }, alice, dice(1))
  assert.equal(alice.cash, 1525)
  assert.equal(room.roulette?.payout, 50)
  assert.equal(room.phase, 'manage')
  assert.throws(() => play({ type: 'roulette', color: 'green', stake: 5 }), /в казино або після картки/)
  play({ type: 'end' })
  unlock(bob)
  const resultBeforeSpin = room.roulette
  assert.equal(resultBeforeSpin, null)
  play({ type: 'roulette', color: 'black', stake: 20 }, bob, dice(2))
  assert.equal(bob.cash, 1520)
  play({ type: 'end' })
  unlock()
  play({ type: 'roulette', color: 'green', stake: 10 }, alice, dice(0))
  assert.equal(alice.cash, 1875)
  assert.equal(room.roulette?.payout, 360)
  assert.equal(room.roulette?.number, 0)
  play({ type: 'end' })
  unlock(bob)
  play({ type: 'roulette', color: 'black', stake: 20 }, bob, dice(0))
  assert.equal(bob.cash, 1500)
  assert.equal(room.roulette?.payout, 0)
  unlock(bob)
  play({ type: 'skipRoulette' }, bob)
  assert.equal(room.phase, 'manage')
  unlock(bob)
  assert.equal(tick(room, room.deadline!), true)
  assert.equal(room.phase, 'manage')
  assert.equal(bob.cash, 1500)
})

test('нестача коштів залишає пропозицію купівлі та дозволяє заставу', () => {
  const { room, alice, bob, play } = fixture()
  room.assets[39] = { owner: alice.id, level: 0, mortgaged: false }
  alice.cash = 10
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(room.phase, 'buy')
  assert.equal(room.auction, null)
  assert.throws(() => play({ type: 'buy' }), /Недостатньо/)
  assert.throws(() => play({ type: 'mortgage', cell: 39 }, bob), /хід іншого/)
  play({ type: 'mortgage', cell: 39 })
  assert.equal(alice.cash, 210)
  assert.equal(room.assets[39].mortgaged, true)
  assert.equal(room.phase, 'buy')
  play({ type: 'buy' })
  assert.equal(alice.cash, 150)
  assert.equal(room.assets[3].owner, alice.id)
})

test('заставлена компанія повертається у вільний продаж після шести повних ходів', () => {
  const { room, alice, play } = fixture()
  own(room, 3, alice.id)
  play({ type: 'mortgage', cell: 3 })
  assert.equal(room.assets[3].mortgageReleaseTurn, room.turnNumber! + 7)

  for (let turn = 0; turn < 6; turn++) {
    room.phase = 'manage'
    play({ type: 'end' })
    assert.ok(room.assets[3], 'майно лишається заставленим протягом шести ходів')
  }

  room.phase = 'manage'
  play({ type: 'end' })
  assert.equal(room.assets[3], undefined)
})

test('вихід під час ходу повертає власність, передає хід і визначає переможця', () => {
  const { room, alice, bob, players } = fixture(3)
  own(room, 1, alice.id)
  room.pendingDeck = 1
  room.phase = 'draw'
  withdrawPlayer(room, alice.id, new Set([players[2].id]), now)
  assert.equal(room.host, players[2].id)
  assert.equal(room.assets[1], undefined)
  assert.equal(room.pendingDeck, null)
  assert.equal(room.phase, 'roll')
  assert.equal(room.players[room.turn].id, bob.id)
  withdrawPlayer(room, bob.id, new Set(), now)
  assert.equal(room.status, 'finished')
  assert.equal(room.winner, players[2].id)
  assert.equal(room.deadline, null)
})

test('вихід кредитора поза чергою зберігає хід і борг перед банком', () => {
  const { room, alice, bob, play } = fixture(3)
  own(room, 3, bob.id)
  alice.cash = 0
  play({ type: 'roll' }, alice, dice(1, 2))
  assert.equal(room.debt?.to, bob.id)
  const deadline = room.deadline
  withdrawPlayer(room, bob.id, new Set(), now)
  assert.equal(room.debt?.to, null)
  assert.equal(room.phase, 'debt')
  assert.equal(room.deadline, deadline)
  assert.equal(room.players[room.turn].id, alice.id)
  assert.equal(room.assets[3], undefined)
})

test('після виходу лідера аукціон приймає нові ставки', () => {
  const { room, alice, bob, players, play } = fixture(3)
  room.phase = 'auction'
  room.auction = { cell: 3, passed: [alice.id], price: 30, leader: bob.id }
  withdrawPlayer(room, bob.id, new Set(), now)
  assert.deepEqual(room.auction, {cell: 3, passed: [], price: 0, leader: null})
  play({ type: 'bid', amount: 60 }, players[2])
  play({ type: 'pass' }, alice)
  assert.equal(room.assets[3].owner, players[2].id)
})

test('казино зберігає рулетку', () => {
  const { room, alice, play } = fixture()
  assert.equal(board[20].kind, 'casino')
  alice.position = 13
  play({ type: 'roll' }, alice, dice(3, 4))
  assert.equal(room.phase, 'roulette')
  assert.equal(Boolean(room.card), false)
  play({ type: 'roulette', color: 'red', stake: 20 }, alice, dice(32))
  assert.equal(alice.cash, 1520)
  assert.equal(room.phase, 'manage')
})

test('на клітинках 17 та 22 гравець бере картку відповідної колоди', () => {
  for (const [id, kind, deck] of [[17, 'civic', 1], [22, 'chance', 0]] as const) {
    const { room, alice, play } = fixture()
    assert.equal(board[id].kind, kind)
    alice.position = id - 3
    play({ type: 'roll' }, alice, dice(1, 2))
    assert.equal(room.phase, 'draw')
    assert.equal(room.pendingDeck, deck)
    play({ type: 'draw', deck })
    assert.equal(room.card?.deck, deck)
  }
})

test('зустрічна пропозиція замінює стару і зберігається після завершення ходу', () => {
  const { room, alice, bob, play } = fixture()
  room.assets[1] = { owner: alice.id, level: 0, mortgaged: false }
  room.assets[3] = { owner: bob.id, level: 0, mortgaged: false }
  play({ type: 'trade', to: alice.id, offer: { cash: 20, cells: [3], passes: 0 }, want: { cash: 0, cells: [1], passes: 0 } }, bob)
  const original = room.trades[0]
  assert.throws(() => play({ type: 'trade', to: alice.id, offer: original.offer, want: original.want }, bob), /вже є/)
  assert.throws(() => play({ type: 'trade', to: alice.id, offer: original.offer, want: original.want, counter: original.id }, bob), /вже змінено/)
  play({ type: 'trade', to: bob.id, offer: { cash: 0, cells: [1], passes: 0 }, want: { cash: 35, cells: [3], passes: 0 }, counter: original.id }, alice)
  assert.equal(room.trades.length, 1)
  const counter = room.trades[0]
  assert.equal(counter.revision, 2)
  assert.throws(() => play({ type: 'accept', id: original.id }, alice), /недоступна/)
  room.phase = 'manage'
  play({ type: 'end' }, alice)
  assert.equal(room.trades[0].id, counter.id)
  play({ type: 'accept', id: counter.id }, bob)
  assert.equal(alice.cash, 1535)
  assert.equal(bob.cash, 1465)
  assert.equal(room.assets[3].owner, alice.id)
  assert.equal(room.assets[1].owner, bob.id)
  assert.equal(room.trades.length, 0)
})

test('повторний матч доступний лише організатору після фіналу та повністю скидає партію в лобі', () => {
  const { room, alice, bob, play } = fixture(2)
  assert.throws(() => play({ type: 'rematch' }, alice), /після завершення/)
  room.assets[1] = { owner: alice.id, level: 2, mortgaged: false }
  alice.position = 12
  alice.cash = 300
  room.status = 'finished'
  room.winner = alice.id
  room.host = alice.id
  bob.bankrupt = true
  bob.cash = 0

  assert.throws(() => play({ type: 'rematch' }, bob), /організатор/)
  play({ type: 'rematch' }, alice)
  assert.equal(room.status, 'lobby')
  assert.equal(room.winner, null)
  assert.deepEqual(room.assets, {})
  assert.equal(room.round, 1)
  assert.equal(room.turnNumber, 0)
  assert.equal(alice.position, 0)
  assert.equal(alice.cash, 0)
  assert.equal(bob.bankrupt, false)
  assert.equal(alice.ready, false)
  assert.equal(bob.ready, false)
})
