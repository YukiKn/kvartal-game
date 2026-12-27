import { randomInt, randomUUID } from 'node:crypto'
import { assetQuote, completionOptions, mortgageFee, quoteValid, tradeBalances } from '../shared/trade.ts'
import { initialCapital, lapBonus, board, canMortgage, cardUtilityRate, houseCost, minimumBid, mortgageDurationTurns, properties, rentRate } from '../shared/board.ts'
import { formatUnits as money } from '../shared/money.ts'
import type { Property } from '../shared/board.ts'
import { rouletteChancePercent, rouletteColor, rouletteMaximum, rouletteNames, tokenIds } from '../shared/city.ts'
import type { TokenId } from '../shared/city.ts'
import { rulesSchema } from '../shared/validation.ts'
import { tradeRestriction } from '../shared/roomSettings.ts'
import { defaultArcadeRules, defaultRules, maxLobbySalary } from '../shared/protocol.ts'
import type { Action, BotDifficulty, BotProfile, Bundle, Deck, Debt, Entry, Player, RoomState, Trade } from '../shared/protocol.ts'
import { botDifficultyLabels, botNames, botProfileLabels, isBot, pickBotProfile } from '../shared/bots.ts'

type Random = (min: number, max: number) => number
type Card =
  | { title: string; cash: number }
  | { title: string; move: number }
  | { title: string; next: 'utility' | 'station' }
  | { title: string; back: number }
  | { title: string; repair: [number, number] }
  | { title: string; jail: true }
  | { title: string; pass: true }

const cards: [Card[], Card[]] = [
  [
    { title: 'Відкриття міського сезону', move: 0 },
    { title: 'Ділова зустріч', move: 24 },
    { title: 'Лекція в KSE', move: 39 },
    { title: 'Оновлення цифрових послуг', next: 'station' },
    { title: 'Запрошення до кіно', next: 'utility' },
    { title: 'Ремонт дороги', back: 3 },
    { title: 'Повернення інвестицій', cash: 150 },
    { title: 'Штраф за паркування', cash: -15 },
    { title: 'Обслуговування будівель', repair: [25, 100] },
    { title: 'Порушення дозволу', jail: true },
    { title: 'Перепустка на волю', pass: true },
    { title: 'Вечір у клубі «Нульовий»', move: 11 },
    { title: 'Послуга в Дії', move: 5 },
    { title: 'Приз за найкращий фасад', cash: 50 },
    { title: 'Звернення до цифрового сервісу', next: 'station' },
    { title: 'Підготовка інвестиційного звіту', cash: -50 },
  ],
  [
    { title: 'Грант на озеленення', cash: 100 },
    { title: 'Повернення страхового внеску', cash: 50 },
    { title: 'Витрати на лікування', cash: -50 },
    { title: 'Міська стипендія', cash: 25 },
    { title: 'Рахунок за навчання', cash: -100 },
    { title: 'Премія громади', cash: 200 },
    { title: 'Обов’язковий ремонт', repair: [40, 115] },
    { title: 'Повернення на старт', move: 0 },
    { title: 'Судова постанова', jail: true },
    { title: 'Перепустка на волю', pass: true },
    { title: 'Відсотки за міськими облігаціями', cash: 100 },
    { title: 'Міська консультація', cash: 10 },
    { title: 'Виручка з майстерні', cash: 45 },
    { title: 'Внесок у фонд бібліотек', cash: -50 },
    { title: 'Нагорода архітектора', cash: 20 },
    { title: 'Спадщина', cash: 100 },
  ],
]
const jailFee = 50
export class GameError extends Error {}
function requireGame(condition: unknown, text: string): asserts condition {
  if (!condition) throw new GameError(text)
}
export function playerFor(id: string, profile: { name: string; color: number; token?: TokenId }): Player {
  return { id, ...profile, token: profile.token ?? tokenIds[profile.color] ?? tokenIds[0], ready: false, position: 0, cash: 0, jailed: false,
    jailAttempts: 0, passes: [], bankrupt: false, estateFees: 0, lapsCompleted: 0 }
}
export function addBotToRoom(room: RoomState, difficulty: BotDifficulty, profile: BotProfile | undefined, now: number): Player {
  requireGame(room.status === 'lobby', 'Бота можна додати лише до початку партії.')
  const maxSeats = room.rules.maxPlayers ?? 6
  requireGame(room.players.length < maxSeats, 'Усі місця в кімнаті вже зайняті.')
  const usedColors = new Set(room.players.map(item => item.color))
  const color = [0, 1, 2, 3, 4, 5].find(index => !usedColors.has(index))
  requireGame(color !== undefined, 'Немає вільного кольору для бота.')
  const usedTokens = new Set(room.players.map(item => item.token))
  const token = tokenIds.find(item => !usedTokens.has(item)) ?? tokenIds[color]
  const usedNames = new Set(room.players.map(item => item.name.toLocaleLowerCase('uk-UA')))
  let name = botNames.find(item => !usedNames.has(item.toLocaleLowerCase('uk-UA')))
  if (!name) {
    let n = 1
    while (usedNames.has(`бот ${n}`)) n++
    name = `Бот ${n}`
  }
  const chosenProfile = pickBotProfile(room.players, profile)
  const bot = playerFor(randomUUID(), { name, color, token })
  bot.ready = true
  bot.bot = { difficulty, profile: chosenProfile }
  room.players.push(bot)
  log(room, `${bot.name} · ${botDifficultyLabels[difficulty]}, ${botProfileLabels[chosenProfile]}.`, 'room', now)
  return bot
}
export function log(room: RoomState, text: string, kind: Entry['kind'], now: number) {
  room.logs.push({ id: ++room.sequence, at: now, text, kind })
}
export function createRoom(code: string, host: Player, now: number): RoomState {
  const room: RoomState = {
    code, host: host.id, rules: { ...defaultRules }, status: 'lobby', players: [host],
    turn: 0, round: 1, turnNumber: 0, phase: 'roll', deadline: null, dice: null, roller: null, rollNumber: 0,
    doubles: 0, extra: false, assets: {}, auction: null, debt: null, rentCharge: null, builtThisTurn: false, trades: [],
    pot: 0, winner: null, logs: [], chat: [], sequence: 0, decks: [[], []], movement: null, estateAuction: [],
    pendingDeck: null, card: null, roulette: null, rouletteUsed: false,
  }
  log(room, `${host.name} створює кімнату.`, 'room', now)
  return room
}
const groupCells = (group: Property['group']) => properties.filter(cell => cell.group === group)
const active = (room: RoomState) => room.players.filter(player => !player.bankrupt)
const current = (room: RoomState) => room.players[room.turn]
const byId = (room: RoomState, id: string) => room.players.find(player => player.id === id)
const setPhase = (room: RoomState, phase: RoomState['phase'], now: number) => {
  room.phase = phase
  room.deadline = now + 1000 * (phase === 'auction' ? room.rules.auctionSeconds : room.rules.turnSeconds)
}
function shuffle<T>(items: T[], random: Random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random(0, i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
function start(room: RoomState, now: number, random: Random) {
  room.status = 'playing'
  room.players = shuffle(room.players, random)
  room.turnNumber = 1
  room.players.forEach((player, seat) => { player.cash = initialCapital(room.rules.startCash, room.players.length, seat) })
  if (room.players.length === 4) log(room, 'Старт за чергою · ' + room.players.map(p => p.name + ' ' + money(p.cash)).join(' · '), 'money', now)
  room.decks = [shuffle(cards[0].map((_, i) => i), random), shuffle(cards[1].map((_, i) => i), random)]
  setPhase(room, 'roll', now)
  log(room, `Партія почалась. Перший хід — ${current(room).name}.`, 'game', now)
}
function transfer(room: RoomState, payer: Player, to: string | null, amount: number, reason: string, now: number) {
  requireGame(payer.cash >= amount, 'Недостатньо коштів.')
  payer.cash -= amount
  const receiver = to ? byId(room, to) : undefined
  if (receiver) receiver.cash += amount
  if (reason === 'Податок' && room.rules.parkPot) room.pot += amount
  log(room, `${reason}. ${payer.name} сплачує ${money(amount)}${receiver ? ' · ' + receiver.name : ''}.`, 'money', now)
}
function charge(room: RoomState, payer: Player, debt: Debt, now: number) {
  if (payer.cash < debt.amount) {
    room.debt = debt
    setPhase(room, 'debt', now)
    log(room, `${payer.name} має сплатити ${money(debt.amount)}. Потрібні кошти.`, 'money', now)
    return false
  }
  transfer(room, payer, debt.to, debt.amount, debt.reason, now)
  return true
}
function sendToJail(room: RoomState, player: Player, now: number) {
  player.position = 10
  player.jailed = true
  player.jailAttempts = 0
  room.extra = false
  room.doubles = 0
  log(room, `${player.name} потрапляє до в’язниці.`, 'game', now)
  setPhase(room, 'manage', now)
}
function move(room: RoomState, player: Player, steps: number, now: number) {
  const direction = Math.sign(steps)
  const previous = room.movement?.player === player.id && room.movement.serial === room.rollNumber
    ? room.movement.path : []
  const path = [...previous]
  for (let i = 0; i < Math.abs(steps); i++) {
    player.position = (player.position + direction + 40) % 40
    path.push(player.position)
    if (player.position === 0 && direction > 0) {
      player.lapsCompleted = (player.lapsCompleted ?? 0) + 1
      const laps = player.lapsCompleted
      const salary = lapBonus(room.rules.salary, laps)
      if (salary > 0) {
        player.cash += salary
        log(room, `${player.name} отримує ${money(salary)} за коло ${laps}.`, 'money', now)
      } else {
        log(room, `${player.name} завершив ${laps}-те коло. Бонус за старт більше не нараховується.`, 'money', now)
      }
    }
  }
  room.movement = { player: player.id, serial: room.rollNumber, path }
}
function cardDetail(card: Card) {
  if ('cash' in card) return card.cash > 0 ? `Отримайте ${money(card.cash)}.` : `Сплатіть ${money(-card.cash)}.`
  if ('move' in card) return `Перейдіть на клітинку «${board[card.move].name}».`
  if ('next' in card) return card.next === 'station'
    ? 'Перейдіть до найближчого цифрового сервісу. Якщо є власник, сплатіть подвійну оренду.'
    : `Перейдіть до найближчого кінотеатру. Оренда складає ${money(cardUtilityRate)} за кожне очко нового кидка.`
  if ('back' in card) return `Поверніться на ${card.back} клітинки назад.`
  if ('repair' in card) return `Сплатіть ${money(card.repair[0])} за кожен будинок і ${money(card.repair[1])} за кожен готель.`
  if ('jail' in card) return 'Перейдіть до в’язниці.'
  return 'Збережіть перепустку, щоб вийти з в’язниці.'
}
function draw(room: RoomState, deck: Deck, player: Player, now: number, random: Random) {
  room.pendingDeck = null
  if (deck === 0 && room.rules.roulette && random(0, 100) < rouletteChancePercent) {
    room.card = {
      id: room.sequence + 1, roll: room.rollNumber, deck, title: 'Рулетка',
      detail: 'Зробіть одну ставку ігровими кронами на колір або пропустіть можливість.',
      player: player.id,
    }
    room.rouletteUsed = false
    room.roulette = null
    setPhase(room, 'roulette', now)
    log(room, `Шанс · Рулетка. ${player.name} може зробити ставку.`, 'game', now)
    return
  }
  setPhase(room, 'manage', now)
  const index = room.decks[deck].shift()
  if (index === undefined) return
  const card = cards[deck][index]
  if (!('pass' in card)) room.decks[deck].push(index)
  room.card = { id: room.sequence + 1, roll: room.rollNumber, deck, title: card.title, detail: cardDetail(card), player: player.id }
  log(room, `${deck === 0 ? 'Шанс' : 'Міський фонд'} · ${card.title}. ${room.card.detail}`, 'game', now)
  if ('pass' in card) player.passes.push(deck)
  else if ('jail' in card) sendToJail(room, player, now)
  else if ('move' in card || 'back' in card || 'next' in card) {
    let steps = 'move' in card ? (card.move - player.position + 40) % 40 || 40 : 'back' in card ? -card.back : 1
    if ('next' in card) {
      while (board[(player.position + steps) % 40].kind !== card.next) steps++
    }
    move(room, player, steps, now)
    land(room, player, now, random, 'next' in card)
  } else {
    const delta = 'cash' in card ? card.cash : -Object.values(room.assets).reduce((total, asset) => {
      if (asset.owner !== player.id) return total
      return total + (asset.level === 5 ? card.repair[1] : asset.level * card.repair[0])
    }, 0)
    if (delta > 0) {
      player.cash += delta
      log(room, `${player.name} отримує ${money(delta)}.`, 'money', now)
    } else if (delta < 0) charge(room, player, { amount: -delta, to: null, reason: card.title, after: 'manage' }, now)
  }
}
function land(room: RoomState, player: Player, now: number, random: Random, premium = false) {
  const cell = board[player.position]
  setPhase(room, 'manage', now)
  log(room, `${player.name} · ${cell.name}.`, 'game', now)
  if ('price' in cell) {
    const asset = room.assets[cell.id]
    if (!asset) setPhase(room, 'buy', now)
    else if (asset.owner !== player.id) {
      if (asset.mortgaged) {
        room.rentCharge = { cell: cell.id, payer: player.id, owner: asset.owner, amount: 0, paid: true }
        return
      }
      const rent = rentRate(cell, room.assets, premium)
      const steps = premium && rent.basis === 'dice'
        ? random(1, 7) + random(1, 7) : (room.dice?.[0] ?? 0) + (room.dice?.[1] ?? 0)
      const amount = rent.basis === 'dice' ? rent.rate * steps : rent.rate
      const reason = `Оренда · ${cell.name}`
      const paid = charge(room, player, { amount, to: asset.owner, reason, after: 'manage' }, now)
      room.rentCharge = { cell: cell.id, payer: player.id, owner: asset.owner, amount, paid }
    }
  } else if (cell.kind === 'tax') {
    charge(room, player, { amount: cell.amount!, to: null, reason: 'Податок', after: 'manage' }, now)
  } else if (cell.kind === 'arrest') sendToJail(room, player, now)
  else if (cell.kind === 'chance' || cell.kind === 'civic') {
    room.pendingDeck = cell.kind === 'chance' ? 0 : 1
    setPhase(room, 'draw', now)
  }
  else if (cell.kind === 'casino') {
    if (room.pot) {
      player.cash += room.pot
      log(room, `${player.name} забирає джекпот казино · ${money(room.pot)}.`, 'money', now)
      room.pot = 0
    }
    if (room.rules.roulette) {
      room.rouletteUsed = false
      room.roulette = null
      setPhase(room, 'roulette', now)
      log(room, `Казино · ${player.name} може зробити одну ставку.`, 'game', now)
    }
  }
}
function release(player: Player) {
  player.jailed = false
  player.jailAttempts = 0
}
function roll(room: RoomState, player: Player, now: number, random: Random) {
  room.rentCharge = null
  const dice: [number, number] = [random(1, 7), random(1, 7)]
  const steps = dice[0] + dice[1]
  const double = dice[0] === dice[1]
  room.dice = dice
  room.roller = player.id
  room.rollNumber++
  room.movement = null
  log(room, `${player.name} кидає кубики · ${dice[0]} + ${dice[1]} = ${steps}.`, 'roll', now)
  if (player.jailed) {
    room.extra = false
    if (!double && ++player.jailAttempts < 3) {
      log(room, `${player.name} залишається у в’язниці.`, 'game', now)
      setPhase(room, 'manage', now)
      return
    }
    if (!double && !charge(room, player, { amount: jailFee, to: null, reason: 'Вихід із в’язниці', after: 'move', steps }, now)) return
    release(player)
  } else {
    room.extra = double
    room.doubles = double ? room.doubles + 1 : 0
    if (room.doubles === 3) return sendToJail(room, player, now)
  }
  move(room, player, steps, now)
  land(room, player, now, random)
}
function cancelChangedOffers(room: RoomState, now: number) {
  if (!room.trades.length) return
  room.trades = room.trades.filter(t => {
    if (quoteValid(room.assets, t)) return true
    log(room, 'Умови власності змінилися. Пропозицію обміну скасовано.', 'game', now)
    return false
  })
}
function advance(room: RoomState, now: number) {
  room.rentCharge = null
  room.builtThisTurn = false
  room.rouletteUsed = false
  do {
    room.turn = (room.turn + 1) % room.players.length
    if (room.turn === 0) room.round++
  } while (current(room).bankrupt)
  room.turnNumber = (room.turnNumber ?? 0) + 1
  for (const cell of properties) {
    const asset = room.assets[cell.id]
    if (asset?.mortgaged && asset.mortgageReleaseTurn !== undefined && asset.mortgageReleaseTurn <= room.turnNumber) {
      delete room.assets[cell.id]
      log(room, `Банк повертає «${cell.name}» у вільний продаж після завершення строку застави.`, 'game', now)
    }
  }
  cancelChangedOffers(room, now)
  if (room.turnNumber === 60) {
    const cells = completionOptions(room.assets).map(option => option.cell)
    if (cells.length) room.tradeHint = { turn: room.turnNumber, cells }
  } else if (room.tradeHint && room.turnNumber >= room.tradeHint.turn + room.players.length) delete room.tradeHint
  room.doubles = 0
  room.extra = false
  setPhase(room, 'roll', now)
  const next = current(room)
  log(room, `Хід · ${next.name}.`, 'game', now)
  if (next.estateFees) {
    const amount = next.estateFees
    next.estateFees = 0
    charge(room, next, { amount, to: null, reason: 'Збір за успадковану заставу', after: 'land' }, now)
  }
}
function endTurn(room: RoomState, now: number) {
  if (room.extra) {
    room.extra = false
    setPhase(room, 'roll', now)
    log(room, `${current(room).name} кидає ще раз за дубль.`, 'game', now)
  } else advance(room, now)
}
function openAuction(room: RoomState, cell: number, now: number) {
  room.auction = { cell, price: 0, leader: null, passed: [] }
  setPhase(room, 'auction', now)
  log(room, `Аукціон · ${board[cell].name}.`, 'game', now)
}
function closeAuction(room: RoomState, now: number) {
  const auction = room.auction!
  const winner = auction.leader ? byId(room, auction.leader) : undefined
  if (winner) {
    transfer(room, winner, null, auction.price, `Аукціон · ${board[auction.cell].name}`, now)
    room.assets[auction.cell] = { owner: winner.id, level: 0, mortgaged: false }
  } else log(room, 'Аукціон завершився без ставок.', 'game', now)
  room.auction = null
  const next = room.estateAuction.shift()
  if (next !== undefined) openAuction(room, next, now)
  else if (current(room).bankrupt) advance(room, now)
  else setPhase(room, 'manage', now)
}
function auctionAction(room: RoomState, player: Player, action: Extract<Action, { type: 'bid' | 'pass' }>, now: number) {
  const auction = room.auction
  requireGame(auction && room.phase === 'auction', 'Аукціон завершився.')
  requireGame(!auction.passed.includes(player.id) && auction.leader !== player.id, 'Ставка зараз недоступна.')
  if (action.type === 'bid') {
    requireGame(action.amount >= minimumBid(board[auction.cell], auction.price) && action.amount <= player.cash,
      'Підвищте ставку в межах мінімальної ставки та свого балансу.')
    auction.price = action.amount
    auction.leader = player.id
    setPhase(room, 'auction', now)
    log(room, `${player.name} пропонує ${money(action.amount)}.`, 'money', now)
  } else {
    auction.passed.push(player.id)
    log(room, `${player.name} виходить з аукціону.`, 'game', now)
  }
  if (active(room).every(p => p.id === auction.leader || auction.passed.includes(p.id))) closeAuction(room, now)
}
function inventory(room: RoomState) {
  return Object.values(room.assets).reduce((stock, asset) => {
    if (asset.level === 5) stock.hotels--
    else stock.houses -= asset.level
    return stock
  }, { houses: 32, hotels: 12 })
}
function manageAsset(room: RoomState, player: Player, action: Extract<Action, { type: 'build' | 'sell' | 'sellGroup' | 'mortgage' | 'redeem' }>, now: number) {
  const cell = board[action.cell]
  const asset = room.assets[cell.id]
  requireGame('price' in cell && asset?.owner === player.id, 'Цей об’єкт вам не належить.')
  const neighbors = cell.group ? groupCells(cell.group).map(item => room.assets[item.id]) : [asset]
  const mortgage = Math.floor(cell.price / 2)
  if (action.type === 'mortgage') {
    requireGame(!asset.mortgaged, 'Ця компанія вже в заставі.')
    requireGame(canMortgage(cell, room.assets), 'Спочатку продайте всі будівлі цієї групи.')
    const duration = mortgageDurationTurns(active(room).length)
    asset.mortgaged = true
    asset.mortgagedAtTurn = room.turnNumber ?? 0
    asset.mortgageReleaseTurn = (room.turnNumber ?? 0) + duration + 1
    player.cash += mortgage
    log(room, `${player.name} заставляє «${cell.name}» на ${duration} ходів за ${money(mortgage)}.`, 'money', now)
  } else if (action.type === 'redeem') {
    requireGame(asset.mortgaged && room.phase !== 'debt', 'Викуп застави зараз недоступний.')
    transfer(room, player, null, mortgage + Math.ceil(mortgage / 10), `Викуп · ${cell.name}`, now)
    asset.mortgaged = false
    delete asset.mortgagedAtTurn
    delete asset.mortgageReleaseTurn
  } else {
    requireGame(cell.group, 'На цій клітинці не можна будувати.')
    const cost = houseCost(cell)
    const stock = inventory(room)
    if (action.type === 'build') {
      requireGame(!room.builtThisTurn, 'За один хід можна побудувати лише один рівень забудови.')
      requireGame(room.phase !== 'debt' && asset.level < 5 && neighbors.every(item => item?.owner === player.id && !item.mortgaged),
        'Для будівництва потрібна повна група без застав.')
      requireGame(!room.rules.evenBuilding || neighbors.every(item => item.level >= asset.level), 'Будуйте рівномірно в межах групи.')
      requireGame(asset.level === 4 ? stock.hotels > 0 : stock.houses > 0, 'Будівлі цього типу закінчилися в банку.')
      transfer(room, player, null, cost, `Будівництво · ${cell.name}`, now)
      asset.level++
      room.builtThisTurn = true
    } else if (action.type === 'sellGroup') {
      const levels = neighbors.reduce((total, item) => total + (item?.level ?? 0), 0)
      requireGame(neighbors.every(item => item?.owner === player.id) && levels > 0, 'У цій групі немає ваших будівель.')
      const payout = groupCells(cell.group).reduce((total, item) => total + (room.assets[item.id]?.level ?? 0) * Math.floor(houseCost(item) / 2), 0)
      for (const item of neighbors) item.level = 0
      player.cash += payout
      log(room, `${player.name} продає всю забудову групи · ${money(payout)}.`, 'money', now)
    } else {
      requireGame(asset.level > 0, 'На ділянці немає будівель.')
      requireGame(!room.rules.evenBuilding || neighbors.every(item => (item?.level ?? 0) <= asset.level), 'Продавайте будівлі рівномірно в межах групи.')
      requireGame(asset.level < 5 || stock.houses >= 4, 'У банку бракує чотирьох будинків для заміни готелю.')
      asset.level--
      player.cash += Math.floor(cost / 2)
      log(room, `${player.name} продає будівлю · ${cell.name} · ${money(Math.floor(cost / 2))}.`, 'money', now)
    }
  }
}
function inspectBundle(room: RoomState, player: Player, bundle: Bundle) {
  requireGame(bundle.cash <= player.cash && bundle.passes <= player.passes.length, 'Недостатньо грошей або перепусток для обміну.')
  requireGame(new Set(bundle.cells).size === bundle.cells.length, 'Ділянка повторюється в пропозиції.')
  let fee = 0
  for (const id of bundle.cells) {
    const cell = board[id]
    const asset = room.assets[id]
    requireGame('price' in cell && asset?.owner === player.id, 'Власник ділянки змінився.')
    requireGame(!cell.group || groupCells(cell.group).every(item => !room.assets[item.id]?.level), 'Продайте будівлі групи перед обміном.')
    if (asset.mortgaged) fee += mortgageFee(id)
  }
  return fee
}
function verifyTrade(room: RoomState, trade: Trade) {
  const from = byId(room, trade.from)
  const to = byId(room, trade.to)
  requireGame(from && to && from !== to && !from.bankrupt && !to.bankrupt, 'Гравець недоступний для обміну.')
  requireGame([trade.offer, trade.want].some(bundle => bundle.cash || bundle.passes || bundle.cells.length), 'Додайте щось до пропозиції.')
  const toFee = inspectBundle(room, from, trade.offer)
  const fromFee = inspectBundle(room, to, trade.want)
  requireGame(from.cash + trade.want.cash - trade.offer.cash >= fromFee
    && to.cash + trade.offer.cash - trade.want.cash >= toFee, 'Потрібні кошти для збору за заставлені ділянки.')
  requireGame(!tradeBalances(room, trade).some(side => side.blocked),
    'Під час боргу можна передати майно чи кошти лише за умови повного погашення боргу після зборів.')
  return { from, to, toFee, fromFee }
}
function acceptTrade(room: RoomState, trade: Trade, now: number) {
  requireGame(quoteValid(room.assets, trade), 'Умови власності змінилися. Створіть нову пропозицію.')
  const { from, to, toFee, fromFee } = verifyTrade(room, trade)
  const sent = from.passes.splice(0, trade.offer.passes)
  const received = to.passes.splice(0, trade.want.passes)
  from.passes.push(...received)
  to.passes.push(...sent)
  from.cash += trade.want.cash - trade.offer.cash - fromFee
  to.cash += trade.offer.cash - trade.want.cash - toFee
  for (const cell of trade.offer.cells) room.assets[cell].owner = to.id
  for (const cell of trade.want.cells) room.assets[cell].owner = from.id
  log(room, `${to.name} приймає обмін від ${from.name}.`, 'money', now)
  if (fromFee || toFee) log(room, `Банк отримує збір за заставу · ${money(fromFee + toFee)}.`, 'money', now)
}
function settleDebt(room: RoomState, now: number, random: Random) {
  const debt = room.debt
  const player = current(room)
  if (!debt || player.cash < debt.amount) return
  transfer(room, player, debt.to, debt.amount, debt.reason, now)
  if (room.rentCharge?.payer === player.id && !room.rentCharge.paid) room.rentCharge.paid = true
  room.debt = null
  if (debt.after === 'move') {
    release(player)
    move(room, player, debt.steps!, now)
    land(room, player, now, random)
  } else setPhase(room, debt.after === 'land' ? 'roll' : 'manage', now)
}
function bankrupt(room: RoomState, player: Player, now: number) {
  const onTurn = current(room) === player
  if (onTurn || room.rentCharge?.owner === player.id) room.rentCharge = null
  if (room.debt?.to === player.id) room.debt.to = null
  const creditor = onTurn && room.debt?.to ? byId(room, room.debt.to) : undefined
  const returned: number[] = []
  for (const cell of properties) {
    const asset = room.assets[cell.id]
    if (!asset || asset.owner !== player.id) continue
    if (asset.level && cell.group) player.cash += asset.level * Math.floor(houseCost(cell) / 2)
    if (creditor) {
      asset.owner = creditor.id
      asset.level = 0
      if (asset.mortgaged) creditor.estateFees += Math.ceil(Math.floor(cell.price / 2) / 10)
    } else {
      delete room.assets[cell.id]
      returned.push(cell.id)
    }
  }
  if (creditor) {
    creditor.cash += player.cash
    creditor.passes.push(...player.passes)
    const paid = Math.min(creditor.cash, creditor.estateFees)
    creditor.cash -= paid
    creditor.estateFees -= paid
    if (paid) log(room, `Збір за успадковану заставу · ${money(paid)}.`, 'money', now)
  } else {
    for (const deck of player.passes) room.decks[deck].push(cards[deck].findIndex(card => 'pass' in card))
  }
  player.bankrupt = true
  player.cash = 0
  player.passes = []
  player.estateFees = 0
  if (onTurn) {
    room.debt = null
    room.pendingDeck = null
    room.extra = false
  }
  room.trades = room.trades.filter(trade => trade.from !== player.id && trade.to !== player.id)
  if (!player.withdrawn) log(room, `${player.name} оголошує банкрутство.`, 'money', now)
  const survivors = active(room)
  if (survivors.length === 1) {
    room.status = 'finished'
    room.auction = null
    room.estateAuction = []
    room.debt = null
    room.pendingDeck = null
    room.trades = []
    room.winner = survivors[0].id
    room.deadline = null
    log(room, `${survivors[0].name} перемагає!`, 'game', now)
  } else if (room.auction) {
    const auction = room.auction
    if (auction.leader === player.id) openAuction(room, auction.cell, now)
    else if (survivors.every(p => p.id === auction.leader || auction.passed.includes(p.id))) closeAuction(room, now)
  } else if (!onTurn) return
  else if (!player.withdrawn && room.rules.auctions && returned.length) {
    room.estateAuction = returned.slice(1)
    openAuction(room, returned[0], now)
  } else advance(room, now)
}
export function withdrawPlayer(room: RoomState, id: string, online: Set<string>, now: number) {
  const player = byId(room, id)
  requireGame(player && !player.withdrawn, 'Гравець уже залишив кімнату.')
  player.withdrawn = true
  log(room, `${player.name} залишає кімнату.`, 'room', now)
  // Preserve seat indices, including the player whose auction is still in progress.
  if (room.status === 'lobby') room.players = room.players.filter(p => p !== player)
  else if (room.status === 'playing' && !player.bankrupt) bankrupt(room, player, now)
  if (room.host === id) {
    const members = room.players.filter(p => !p.withdrawn)
    room.host = (members.find(p => !isBot(p) && online.has(p.id) && !p.bankrupt)
      ?? members.find(p => !isBot(p) && online.has(p.id))
      ?? members.find(p => !isBot(p) && !p.bankrupt)
      ?? members.find(p => !isBot(p))
      ?? members.find(p => online.has(p.id) && !p.bankrupt)
      ?? members.find(p => online.has(p.id)) ?? members.find(p => !p.bankrupt) ?? members[0])?.id ?? ''
  }
}
function updateSettings(room: RoomState, player: Player, action: Extract<Action, { type: 'rules' }>, now: number) {
  requireGame(room.host === player.id, 'Правила налаштовує організатор.')
  const parsed = rulesSchema.safeParse(action.rules)
  requireGame(parsed.success, 'Перевірте суми, кількість місць і тривалість дій.')
  const next = parsed.data
  const arcade = action.arcadeRules ?? room.arcadeRules ?? defaultArcadeRules
  requireGame(next.maxPlayers >= room.players.length, 'Не можна прибрати вже зайняті місця. Відключені гравці теж зберігають місце.')
  const tables = [room.durak, room.poker, room.blackjack]
  const changingArcade = (Object.keys(arcade) as (keyof typeof arcade)[]).some(k => arcade[k] !== (room.arcadeRules ?? defaultArcadeRules)[k])
  if (changingArcade || !next.miniGames) {
    requireGame(!tables.some(table => table?.hand?.deadline || (table?.hand && table.hand.turn !== -1)),
      'Дочекайтеся завершення роздачі.')
    requireGame(arcade.durakDeck !== 24 || (room.durak?.waiting.length ?? 0) <= 4,
      'За столом понад чотири гравці. Оберіть колоду на 36 або 52 карти.')
  }
  if (!next.miniGames) {
    requireGame(!tables.some(table => table?.waiting.length) && !room.rouletteGame?.pending?.bets.length &&
      !Object.values(room.cardGames ?? {}).some(g => g.miner?.status === 'playing' || g.cups?.status === 'playing'),
      'Перед вимкненням мініігор завершіть ставки та звільніть місця за картковими столами.')
  }
  const access = action.access
  const changes: string[] = []
  const labels: Record<keyof typeof next, string> = {
    startCash: 'стартовий капітал', salary: 'виплата за коло', turnSeconds: 'час на дію',
    auctionSeconds: 'час на ставку', auctions: 'аукціони', trading: 'обміни', evenBuilding: 'забудова',
    parkPot: 'джекпот', roulette: 'рулетка на полі', miniGames: 'мініігри', maxPlayers: 'місця', allowSpectators: 'глядачі',
  }
  for (const key of Object.keys(labels) as (keyof typeof next)[]) {
    if (next[key] !== room.rules[key]) changes.push(labels[key])
  }
  if (changingArcade) changes.push('правила мініігор')
  if (access) {
    if (access.listed !== !!room.listed) changes.push('видимість')
    if (access.registeredOnly !== !!room.registeredOnly) changes.push('доступ за акаунтом')
    if (access.password !== undefined && (access.password !== null || room.passwordHash)) changes.push('пароль')
    room.listed = access.listed
    room.registeredOnly = access.registeredOnly
  }
  if (!changes.length) return
  room.rules = next
  room.arcadeRules = { ...arcade }
  if (!next.miniGames && room.rouletteGame) delete room.rouletteGame.pending
  for (const member of room.players) if (!isBot(member)) member.ready = false
  room.settingsRevision = (room.settingsRevision ?? 0) + 1
  room.settingsNotice = 'Організатор змінив налаштування (' + changes.join(', ') + '). Готовність скинуто.'
  log(room, room.settingsNotice, 'room', now)
}

function lobbyAction(room: RoomState, player: Player, action: Action, now: number, random: Random, online: Set<string>) {
  if ((action.type === 'ready' || action.type === 'rules') && action.revision !== undefined) {
    requireGame(action.revision === (room.settingsRevision ?? 0), 'Правила вже змінилися. Перевірте актуальні умови.')
  }
  switch (action.type) {
    case 'profile':
      requireGame(!room.players.some(item => item !== player && item.color === action.profile.color), 'Цей колір уже зайнятий.')
      Object.assign(player, action.profile, { ready: false })
      break
    case 'ready':
      player.ready = action.ready
      break
    case 'rules':
      updateSettings(room, player, action, now)
      break
    case 'removeOffline': {
      requireGame(room.host === player.id, 'Звільнити місце може організатор.')
      const member = byId(room, action.id)
      requireGame(member && member !== player && !isBot(member) && !online.has(member.id), 'Місце можна звільнити лише після відключення гравця.')
      room.players = room.players.filter(item => item.id !== member.id)
      log(room, `${player.name} звільняє місце гравця ${member.name}.`, 'room', now)
      break
    }
    case 'addBot': {
      requireGame(room.host === player.id, 'Бота додає організатор.')
      addBotToRoom(room, action.difficulty, action.profile, now)
      break
    }
    case 'removeBot': {
      requireGame(room.host === player.id, 'Бота видаляє організатор.')
      const member = byId(room, action.id)
      requireGame(member && isBot(member), 'Цей гравець не є ботом.')
      room.players = room.players.filter(item => item.id !== member.id)
      log(room, `${player.name} прибирає ${member.name}.`, 'room', now)
      break
    }
    case 'fillBots': {
      requireGame(room.host === player.id, 'Заповнити місця ботами може організатор.')
      const maxSeats = room.rules.maxPlayers ?? 6
      const free = maxSeats - room.players.length
      requireGame(free > 0, 'Усі місця в кімнаті вже зайняті.')
      const toAdd = Math.min(action.count ?? free, free)
      for (let i = 0; i < toAdd; i++) addBotToRoom(room, action.difficulty, action.profile, now)
      break
    }
    case 'start':
      requireGame(room.host === player.id, 'Партію запускає організатор.')
      requireGame(room.players.length >= 2, 'Потрібно щонайменше двоє гравців.')
      requireGame(room.rules.salary <= maxLobbySalary, 'Зменште виплату за коло в налаштуваннях кімнати.')
      requireGame(rulesSchema.safeParse(room.rules).success && room.players.length <= room.rules.maxPlayers,
        'Перевірте правила та кількість учасників перед стартом.')
      requireGame(room.players.every(item => item.ready && (isBot(item) || online.has(item.id))), 'Дочекайтеся готовності всіх гравців.')
      start(room, now, random)
      break
    default: throw new GameError('Спершу почніть партію.')
  }
}
function spinRoulette(room: RoomState, player: Player, action: Extract<Action, { type: 'roulette' }>,
  now: number, random: Random) {
  requireGame(room.rules.roulette && room.phase === 'roulette' && !room.rouletteUsed,
    'Ставка доступна в казино або після картки Шансу «Рулетка».')
  requireGame(Number.isInteger(action.stake) && action.stake >= 1 && action.stake <= rouletteMaximum
    && action.stake <= player.cash, 'Ставка має бути в межах доступного балансу.')
  const number = random(0, 37)
  const color = rouletteColor(number)
  const payout = color === action.color ? action.stake * (color === 'green' ? 36 : 2) : 0
  player.cash += payout - action.stake
  room.rouletteUsed = true
  room.roulette = { id: room.sequence + 1, player: player.id, number, color, bet: action.color, stake: action.stake, payout }
  log(room, `Рулетка · ${player.name}. Ставка ${money(action.stake)}. ${number} · ${rouletteNames[color]}. ${payout ? 'Виплата ' + money(payout) : 'Ставка програла'}.`,
    'money', now)
  setPhase(room, 'manage', now)
}

function skipRoulette(room: RoomState, player: Player, now: number) {
  log(room, `${player.name} пропускає рулетку.`, 'game', now)
  setPhase(room, 'manage', now)
}

function proposeTrade(room: RoomState, player: Player, action: Extract<Action, { type: 'trade' }>, now: number) {
  requireGame(room.phase !== 'auction', 'Дочекайтеся завершення аукціону.')
  const previous = room.trades.find(trade => (trade.from === player.id && trade.to === action.to)
    || (trade.to === player.id && trade.from === action.to))
  if (action.counter) {
    requireGame(previous?.id === action.counter && previous.to === player.id, 'Попередню пропозицію вже змінено.')
  } else requireGame(!previous, 'Між вами вже є активна пропозиція.')
  const trade: Trade = {
    id: randomUUID(), from: player.id, to: action.to, offer: action.offer, want: action.want,
    revision: previous ? (previous.revision ?? 1) + 1 : 1,
  }
  verifyTrade(room, trade)
  if (trade.offer.cells.length || trade.want.cells.length) trade.assetQuote = assetQuote(room.assets, trade)
  if (previous) room.trades = room.trades.filter(item => item.id !== previous.id)
  room.trades.push(trade)
  log(room, `${player.name} ${previous ? 'пропонує нові умови' : 'пропонує обмін'} · ${byId(room, trade.to)!.name}.`, 'game', now)
}

export function applyAction(room: RoomState, playerId: string, action: Action, now: number,
  online = new Set(room.players.map(player => player.id)), random: Random = randomInt) {
  const player = byId(room, playerId)
  if (action.type === 'rematch') {
    requireGame(player && !player.withdrawn, 'Дія доступна лише учасникам кімнати.')
    requireGame(room.status === 'finished', 'Повторний матч доступний після завершення партії.')
    requireGame(room.host === player.id, 'Повторний матч відкриває організатор.')
    room.status = 'lobby'
    room.players = room.players.filter(member => !member.withdrawn)
    for (const member of room.players) {
      member.position = 0
      member.cash = 0
      member.jailed = false
      member.jailAttempts = 0
      member.passes = []
      member.bankrupt = false
      member.estateFees = 0
      member.lapsCompleted = 0
      member.ready = isBot(member)
    }
    room.turn = 0
    room.round = 1
    room.turnNumber = 0
    room.phase = 'roll'
    room.deadline = null
    room.dice = null
    room.roller = null
    room.doubles = 0
    room.extra = false
    room.assets = {}
    room.auction = null
    room.debt = null
    room.rentCharge = null
    room.builtThisTurn = false
    room.trades = []
    room.pot = 0
    room.winner = null
    room.estateAuction = []
    room.pendingDeck = null
    room.card = null
    room.roulette = null
    room.rouletteUsed = false
    room.movement = null
    delete room.tradeHint
    log(room, `${player.name} відкриває повторний матч.`, 'room', now)
    return
  }
  requireGame(player && !player.bankrupt, 'Дія доступна лише активним гравцям.')
  if (room.status === 'lobby') return lobbyAction(room, player, action, now, random, online)
  requireGame(room.status === 'playing', 'Партію завершено.')
  requireGame(room.deadline === null || now < room.deadline, 'Час дії минув.')
  if (action.type === 'bid' || action.type === 'pass') return auctionAction(room, player, action, now)
  if (action.type === 'trade' || action.type === 'accept') {
    const restriction = tradeRestriction(room, player.id, action.type === 'trade' && !action.counter)
    if (restriction) throw new GameError(restriction)
  }
  if (action.type === 'trade') return proposeTrade(room, player, action, now)
  if (action.type === 'accept' || action.type === 'reject') {
    const trade = room.trades.find(offer => offer.id === action.id)
    requireGame(trade && (trade.to === player.id || (action.type === 'reject' && trade.from === player.id)), 'Пропозиція недоступна.')
    requireGame(room.phase !== 'auction', 'Дочекайтеся завершення аукціону.')
    if (action.type === 'accept') acceptTrade(room, trade, now)
    room.trades = room.trades.filter(offer => offer.id !== trade.id)
    cancelChangedOffers(room, now)
    settleDebt(room, now, random)
    return
  }
  requireGame(current(room) === player, 'Зараз хід іншого гравця.')
  switch (action.type) {
    case 'roll':
      requireGame(room.phase === 'roll', 'Кидок зараз недоступний.')
      roll(room, player, now, random)
      break
    case 'draw':
      requireGame(room.phase === 'draw' && room.pendingDeck === action.deck, 'Зараз потрібно вибрати іншу колоду.')
      draw(room, action.deck, player, now, random)
      break
    case 'roulette':
      spinRoulette(room, player, action, now, random)
      break
    case 'skipRoulette':
      requireGame(room.phase === 'roulette', 'Рулетка зараз недоступна.')
      skipRoulette(room, player, now)
      break
    case 'buy': {
      requireGame(room.phase === 'buy', 'Немає пропозиції купівлі.')
      const cell = board[player.position]
      requireGame('price' in cell && !room.assets[cell.id], 'Ділянка недоступна.')
      transfer(room, player, null, cell.price, `Купівля · ${cell.name}`, now)
      room.assets[cell.id] = { owner: player.id, level: 0, mortgaged: false }
      setPhase(room, 'manage', now)
      break
    }
    case 'decline':
      requireGame(room.phase === 'buy', 'Немає пропозиції купівлі.')
      if (room.rules.auctions) openAuction(room, player.position, now)
      else setPhase(room, 'manage', now)
      break
    case 'end':
      requireGame(room.phase === 'manage', 'Спершу завершіть поточну дію.')
      endTurn(room, now)
      break
    case 'jailPay':
    case 'jailCard':
      requireGame(room.phase === 'roll' && player.jailed, 'Ви можете вийти з в’язниці перед кидком.')
      if (action.type === 'jailPay') transfer(room, player, null, jailFee, 'Вихід із в’язниці', now)
      else {
        const deck = player.passes.shift()
        requireGame(deck !== undefined, 'У вас немає перепустки.')
        room.decks[deck].push(cards[deck].findIndex(card => 'pass' in card))
        log(room, `${player.name} використовує перепустку.`, 'game', now)
      }
      release(player)
      break
    case 'build': case 'sell': case 'sellGroup': case 'mortgage': case 'redeem':
      requireGame(room.phase !== 'auction', 'Дочекайтеся завершення аукціону.')
      manageAsset(room, player, action, now)
      cancelChangedOffers(room, now)
      settleDebt(room, now, random)
      break
    case 'bankrupt':
      requireGame(room.phase === 'debt' && room.debt, 'Банкрутство доступне за наявності боргу.')
      bankrupt(room, player, now)
      break
    default: throw new GameError('Дія недоступна під час партії.')
  }
}
export function tick(room: RoomState, now: number, random: Random = randomInt) {
  if (room.status !== 'playing' || room.deadline === null || room.deadline > now) return false
  const player = current(room)
  if (room.phase === 'auction') closeAuction(room, now)
  else {
    log(room, `Час вичерпано · ${player.name}.`, 'game', now)
    switch (room.phase) {
      case 'roll': roll(room, player, now, random); break
      case 'draw':
        if (room.pendingDeck !== null) draw(room, room.pendingDeck, player, now, random)
        break
      case 'roulette': skipRoulette(room, player, now); break
      case 'buy':
        if (room.rules.auctions) openAuction(room, player.position, now)
        else endTurn(room, now)
        break
      case 'debt': bankrupt(room, player, now); break
      case 'manage': endTurn(room, now); break
    }
  }
  return true
}

