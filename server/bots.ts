import { randomInt } from 'node:crypto'
import {
  board,
  canMortgage,
  groups,
  houseCost,
  minimumBid,
  mortgageTurnsRemaining,
  properties,
  rentRate,
  type Group,
  type Property,
} from '../shared/board.ts'
import { isBot, type BotDifficulty, type BotProfile } from '../shared/bots.ts'
import { rouletteMaximum } from '../shared/city.ts'
import { tradeRestriction } from '../shared/roomSettings.ts'
import type { Action, Asset, Bundle, Player, RoomState, Trade } from '../shared/protocol.ts'
import { applyAction } from './game.ts'

export type BotPlayerView = Omit<Player, 'passes' | 'accountId'> & { passes: number }

/**
 * Чесна проєкція стану кімнати для ботів: без колод (`decks`), паролів,
 * приватних карт інших ігор чи майбутніх випадкових результатів.
 */
export type BotView = {
  code: string
  host: string
  rules: RoomState['rules']
  status: RoomState['status']
  players: BotPlayerView[]
  turn: number
  round: number
  turnNumber: number
  phase: RoomState['phase']
  deadline: number | null
  dice: RoomState['dice']
  doubles: number
  extra: boolean
  assets: Record<number, Asset>
  auction: RoomState['auction']
  debt: RoomState['debt']
  rentCharge: RoomState['rentCharge']
  builtThisTurn: boolean
  trades: Trade[]
  pot: number
  winner: string | null
  pendingDeck: RoomState['pendingDeck']
  rouletteUsed: boolean
}

export type BotRoomMemory = {
  turnNumber: number
  manageActions: number
  lastTradeTurn: Record<string, number>
  rejectedTrades: Set<string>
  lastStepAt: Record<string, number>
}

export function createBotMemory(): BotRoomMemory {
  return {
    turnNumber: -1,
    manageActions: 0,
    lastTradeTurn: {},
    rejectedTrades: new Set(),
    lastStepAt: {},
  }
}

export function toBotView(room: RoomState): BotView {
  const assets: Record<number, Asset> = {}
  for (const [id, asset] of Object.entries(room.assets)) {
    assets[Number(id)] = { ...asset }
  }
  return {
    code: room.code,
    host: room.host,
    rules: { ...room.rules },
    status: room.status,
    players: room.players.map(({ passes, accountId: _accountId, ...player }) => ({
      ...player,
      passes: passes.length,
    })),
    turn: room.turn,
    round: room.round,
    turnNumber: room.turnNumber ?? 0,
    phase: room.phase,
    deadline: room.deadline,
    dice: room.dice ? [room.dice[0], room.dice[1]] : null,
    doubles: room.doubles,
    extra: room.extra,
    assets,
    auction: room.auction ? { ...room.auction, passed: [...room.auction.passed] } : null,
    debt: room.debt ? { ...room.debt } : null,
    rentCharge: room.rentCharge ? { ...room.rentCharge } : null,
    builtThisTurn: room.builtThisTurn,
    trades: room.trades.map(trade => ({
      ...trade,
      offer: { ...trade.offer, cells: [...trade.offer.cells] },
      want: { ...trade.want, cells: [...trade.want.cells] },
    })),
    pot: room.pot,
    winner: room.winner,
    pendingDeck: room.pendingDeck,
    rouletteUsed: room.rouletteUsed,
  }
}

type PropCell = Property & { id: number }

const PROP_BY_ID = new Map<number, PropCell>(properties.map(cell => [cell.id, cell]))
const GROUP_CELLS = new Map<Group, PropCell[]>()
for (const key of Object.keys(groups) as Group[]) {
  GROUP_CELLS.set(key, properties.filter(cell => cell.group === key))
}
const STATIONS = properties.filter(cell => cell.kind === 'station')
const UTILITIES = properties.filter(cell => cell.kind === 'utility')

const TWO_DICE_PROB: readonly number[] = (() => {
  const counts = new Array(13).fill(0)
  for (let d1 = 1; d1 <= 6; d1++) {
    for (let d2 = 1; d2 <= 6; d2++) counts[d1 + d2]++
  }
  return counts.map(c => c / 36)
})()

// Стаціонарний розподіл відвідуваності клітинок поля (обчислюється один раз при завантаженні модуля).
const LANDING_WEIGHT: readonly number[] = (() => {
  const N = 40
  const chanceCells = new Set([7, 22, 36])
  const civicCells = new Set([2, 17, 33])
  const matrix: number[][] = Array.from({ length: N }, () => new Array(N).fill(0))

  const nextOfKind = (pos: number, kind: 'station' | 'utility') => {
    let step = 1
    while (board[(pos + step) % N].kind !== kind) step++
    return (pos + step) % N
  }

  const addDest = (from: number, to: number, prob: number) => {
    if (to === 30) {
      matrix[from][10] += prob
      return
    }
    if (chanceCells.has(to)) {
      // 16 карток шансу: 10 переміщень, 6 лишають на місці.
      matrix[from][to] += prob * (6 / 16)
      matrix[from][0] += prob * (1 / 16)
      matrix[from][5] += prob * (1 / 16)
      matrix[from][10] += prob * (1 / 16)
      matrix[from][11] += prob * (1 / 16)
      matrix[from][24] += prob * (1 / 16)
      matrix[from][39] += prob * (1 / 16)
      matrix[from][nextOfKind(to, 'station')] += prob * (2 / 16)
      matrix[from][nextOfKind(to, 'utility')] += prob * (1 / 16)
      matrix[from][(to - 3 + N) % N] += prob * (1 / 16)
      return
    }
    if (civicCells.has(to)) {
      // 16 карток міського фонду: Старт, В’язниця.
      matrix[from][to] += prob * (14 / 16)
      matrix[from][0] += prob * (1 / 16)
      matrix[from][10] += prob * (1 / 16)
      return
    }
    matrix[from][to] += prob
  }

  for (let from = 0; from < N; from++) {
    for (let roll = 2; roll <= 12; roll++) {
      addDest(from, (from + roll) % N, TWO_DICE_PROB[roll])
    }
  }

  // Power iteration для стаціонарного розподілу.
  let v = new Array(N).fill(1 / N)
  for (let iter = 0; iter < 60; iter++) {
    const next = new Array(N).fill(0)
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) next[j] += v[i] * matrix[i][j]
    }
    v = next
  }
  const avg = 1 / N
  return v.map(p => p / avg)
})()

type ProfileWeights = {
  reserveMult: number
  buyMult: number
  auctionMult: number
  buildMult: number
  mortgageThreshold: number
  tradeFrequency: number
  tradeGenerosity: number
  rouletteChance: number
  jailStayLate: boolean
}

const PROFILE_WEIGHTS: Record<BotProfile, ProfileWeights> = {
  aggressive: {
    reserveMult: 0.62,
    buyMult: 1.24,
    auctionMult: 1.22,
    buildMult: 1.30,
    mortgageThreshold: 0.85,
    tradeFrequency: 0.55,
    tradeGenerosity: 1.02,
    rouletteChance: 0.25,
    jailStayLate: false,
  },
  cautious: {
    reserveMult: 1.55,
    buyMult: 0.90,
    auctionMult: 0.86,
    buildMult: 0.82,
    mortgageThreshold: 1.22,
    tradeFrequency: 0.35,
    tradeGenerosity: 0.90,
    rouletteChance: 0.0,
    jailStayLate: true,
  },
  trader: {
    reserveMult: 1.0,
    buyMult: 1.08,
    auctionMult: 1.06,
    buildMult: 1.04,
    mortgageThreshold: 1.0,
    tradeFrequency: 0.92,
    tradeGenerosity: 1.12,
    rouletteChance: 0.08,
    jailStayLate: true,
  },
  balanced: {
    reserveMult: 1.0,
    buyMult: 1.06,
    auctionMult: 1.02,
    buildMult: 1.08,
    mortgageThreshold: 1.0,
    tradeFrequency: 0.58,
    tradeGenerosity: 1.0,
    rouletteChance: 0.06,
    jailStayLate: true,
  },
}

const DIFFICULTY_NOISE: Record<BotDifficulty, number> = {
  easy: 0.18,
  medium: 0.06,
  hard: 0,
}

type Stage = 'early' | 'mid' | 'late'

type MatchContext = {
  stage: Stage
  activePlayers: BotPlayerView[]
  opponents: BotPlayerView[]
  unownedCount: number
  totalMonopolies: number
  playerNetWorth: Map<string, number>
  myNetWorth: number
  maxOpponentWorth: number
  isLeader: boolean
  isBehind: boolean
  expectedRentNextTurn: number
  maxDangerRent: number
  liquidatableCash: number
  safetyReserve: number
  bankruptcyRisk: number
  stock: { houses: number; hotels: number }
}

function stockInventory(assets: Record<number, Asset>) {
  return Object.values(assets).reduce((stock, asset) => {
    if (asset.level === 5) stock.hotels--
    else stock.houses -= asset.level
    return stock
  }, { houses: 32, hotels: 12 })
}

function groupOwnership(assets: Record<number, Asset>, group: Group) {
  const cells = GROUP_CELLS.get(group)!
  const owners = new Map<string, number>()
  let unowned = 0
  let mortgaged = 0
  let totalLevel = 0
  for (const cell of cells) {
    const asset = assets[cell.id]
    if (!asset) unowned++
    else {
      owners.set(asset.owner, (owners.get(asset.owner) ?? 0) + 1)
      if (asset.mortgaged) mortgaged++
      totalLevel += asset.level
    }
  }
  return { cells, size: cells.length, owners, unowned, mortgaged, totalLevel }
}

function ownsFullGroup(assets: Record<number, Asset>, ownerId: string, group: Group, requireUnmortgaged = false) {
  const cells = GROUP_CELLS.get(group)!
  return cells.every(cell => {
    const asset = assets[cell.id]
    return asset?.owner === ownerId && (!requireUnmortgaged || !asset.mortgaged)
  })
}

function groupHasBuildings(assets: Record<number, Asset>, cell: PropCell) {
  if (!cell.group) return false
  return GROUP_CELLS.get(cell.group)!.some(item => (assets[item.id]?.level ?? 0) > 0)
}

function playerAssetEquity(assets: Record<number, Asset>, playerId: string) {
  let equity = 0
  for (const cell of properties) {
    const asset = assets[cell.id]
    if (!asset || asset.owner !== playerId) continue
    equity += asset.mortgaged ? Math.floor(cell.price * 0.45) : cell.price
    if (asset.level && cell.group) equity += asset.level * houseCost(cell) * 0.75
  }
  return equity
}

function playerLiquidatable(view: BotView, playerId: string) {
  let total = 0
  for (const cell of properties) {
    const asset = view.assets[cell.id]
    if (!asset || asset.owner !== playerId) continue
    if (asset.level && cell.group) total += asset.level * Math.floor(houseCost(cell) / 2)
    if (!asset.mortgaged) total += Math.floor(cell.price / 2)
  }
  return total
}

function rentEstimateAt(cell: PropCell, assets: Record<number, Asset>, expectedDice = 7) {
  const rent = rentRate(cell, assets)
  return rent.basis === 'dice' ? rent.rate * expectedDice : rent.rate
}

function calculateDanger(view: BotView, player: BotPlayerView) {
  let expectedRentNextTurn = 0
  let maxLocal = 0
  let maxGlobal = 0
  const maxTurn = view.round >= 3 ? 2 : 1
  for (const cell of properties) {
    const asset = view.assets[cell.id]
    if (!asset || asset.owner === player.id || asset.mortgaged) continue
    const rent = rentEstimateAt(cell, view.assets, 7)
    if (rent > maxGlobal) maxGlobal = rent
    const dist = (cell.id - player.position + 40) % 40
    if (dist >= 2 && dist <= 12) {
      expectedRentNextTurn += TWO_DICE_PROB[dist] * rent
      if (rent > maxLocal) maxLocal = rent
    }
    if (maxTurn > 1 && dist >= 13 && dist <= 24) {
      expectedRentNextTurn += 0.04 * rent
    }
  }
  return {
    expectedRentNextTurn,
    maxDangerRent: Math.max(maxLocal, Math.round(maxGlobal * 0.6)),
  }
}

function buildContext(view: BotView, bot: BotPlayerView, profile: ProfileWeights, difficulty: BotDifficulty): MatchContext {
  const activePlayers = view.players.filter(p => !p.bankrupt)
  const opponents = activePlayers.filter(p => p.id !== bot.id)
  const unownedCount = properties.filter(cell => !view.assets[cell.id]).length
  let totalMonopolies = 0
  for (const group of Object.keys(groups) as Group[]) {
    const info = groupOwnership(view.assets, group)
    if (info.owners.size === 1 && info.unowned === 0) totalMonopolies++
  }
  const playerNetWorth = new Map<string, number>()
  for (const p of activePlayers) {
    playerNetWorth.set(p.id, p.cash + playerAssetEquity(view.assets, p.id))
  }
  const myNetWorth = playerNetWorth.get(bot.id) ?? bot.cash
  const maxOpponentWorth = opponents.reduce((max, p) => Math.max(max, playerNetWorth.get(p.id) ?? 0), 0)
  const isLeader = myNetWorth >= maxOpponentWorth * 1.15 && opponents.length > 0
  const isBehind = maxOpponentWorth > 0 && myNetWorth <= maxOpponentWorth * 0.72

  const maxLaps = activePlayers.reduce((m, p) => Math.max(m, p.lapsCompleted ?? 0), 0)
  const stage: Stage = unownedCount <= 5 || totalMonopolies >= 2 || view.round >= 14 || maxLaps >= 14
    ? 'late'
    : unownedCount <= 14 || totalMonopolies >= 1 || view.round >= 6
      ? 'mid'
      : 'early'

  const { expectedRentNextTurn, maxDangerRent } = calculateDanger(view, bot)
  const liquidatableCash = playerLiquidatable(view, bot.id)

  const baseReserve = stage === 'early'
    ? Math.max(120, Math.round(view.rules.startCash * 0.12))
    : stage === 'mid'
      ? Math.max(180, Math.round(maxDangerRent * 0.65), Math.round(expectedRentNextTurn * 1.8))
      : Math.max(220, Math.round(maxDangerRent * 0.85), Math.round(expectedRentNextTurn * 2.2))

  let safetyReserve = Math.round(baseReserve * profile.reserveMult)
  if (difficulty === 'easy') safetyReserve = Math.round(130 * profile.reserveMult)
  else if (stage === 'early' && !isBehind) safetyReserve = Math.min(safetyReserve, Math.round(bot.cash * 0.55 + 80))

  const survivalBuffer = bot.cash + liquidatableCash - maxDangerRent
  const bankruptcyRisk = maxDangerRent <= 0
    ? 0
    : Math.max(0, Math.min(1, 1 - survivalBuffer / Math.max(250, maxDangerRent * 1.4)))

  return {
    stage,
    activePlayers,
    opponents,
    unownedCount,
    totalMonopolies,
    playerNetWorth,
    myNetWorth,
    maxOpponentWorth,
    isLeader,
    isBehind,
    expectedRentNextTurn,
    maxDangerRent,
    liquidatableCash,
    safetyReserve,
    bankruptcyRisk,
    stock: stockInventory(view.assets),
  }
}

function noiseFactor(difficulty: BotDifficulty, rng: () => number) {
  const spread = DIFFICULTY_NOISE[difficulty]
  if (spread <= 0) return 1
  return 1 + (rng() * 2 - 1) * spread
}

/**
 * Оцінка стратегічної вигідності нерухомості для конкретного гравця.
 * Враховує ціну, відвідуваність, завершення монополії та блокування суперників.
 */
function evaluatePropertyFor(
  view: BotView,
  cell: PropCell,
  playerId: string,
  difficulty: BotDifficulty,
  ctx: MatchContext,
  rng: () => number,
  forAcquisition = true,
): number {
  const traffic = difficulty === 'easy' ? 1 : LANDING_WEIGHT[cell.id]
  let value = cell.price * (0.94 + 0.14 * (traffic - 1))

  // Перевірка існуючої застави
  const asset = view.assets[cell.id]
  if (asset?.mortgaged) {
    const redemption = Math.floor(cell.price / 2) + Math.ceil(Math.floor(cell.price / 2) / 10)
    value -= Math.round(redemption * 0.85)
  }

  if (cell.kind === 'station') {
    const myStations = STATIONS.filter(s => view.assets[s.id]?.owner === playerId && s.id !== cell.id).length
    const oppMaxStations = ctx.opponents.reduce(
      (max, opp) => Math.max(max, STATIONS.filter(s => view.assets[s.id]?.owner === opp.id).length),
      0,
    )
    const stationBonus = difficulty === 'easy' ? myStations * 30 : [15, 70, 145, 220][Math.min(3, myStations)]
    value += stationBonus
    if (difficulty !== 'easy' && oppMaxStations >= 2 && forAcquisition) value += 55 * (oppMaxStations - 1)
    if (ctx.stage === 'late' && myStations === 0) value *= 0.88
  } else if (cell.kind === 'utility') {
    const myUtils = UTILITIES.filter(u => view.assets[u.id]?.owner === playerId && u.id !== cell.id).length
    value += difficulty === 'easy' ? myUtils * 20 : myUtils >= 1 ? 80 : -18
    if (ctx.stage === 'late' && myUtils === 0) value *= 0.8
  } else if (cell.group) {
    const info = groupOwnership(view.assets, cell.group)
    const mine = info.owners.get(playerId) ?? 0
    const effectiveMine = asset?.owner === playerId ? mine - 1 : mine
    const otherOwners = [...info.owners.entries()].filter(([owner]) => owner !== playerId)
    const maxOther = otherOwners.reduce((m, [, count]) => Math.max(m, count), 0)

    if (difficulty === 'easy') {
      if (effectiveMine + 1 >= info.size) value *= 1.35
      else if (effectiveMine >= 1) value *= 1.1
    } else {
      // Синергія завершення власної монополії
      if (effectiveMine + 1 >= info.size && maxOther === 0) {
        const roiBoost = cell.price <= 160 ? 1.55 : cell.price <= 280 ? 1.72 : 1.52
        value *= roiBoost
        value += 160 + (ctx.stage === 'late' ? 90 : 0)
      } else if (effectiveMine >= 1 && maxOther === 0) {
        value *= 1.18 + 0.08 * effectiveMine
      } else if (maxOther > 0 && effectiveMine === 0) {
        // Цінність блокування суперника
        if (maxOther === info.size - 1) {
          value += Math.round(cell.price * (difficulty === 'hard' ? 0.72 : 0.48))
          if (ctx.stage !== 'early') value += 85
        } else if (maxOther >= 1 && info.unowned <= 2) {
          value += Math.round(cell.price * 0.22)
        }
      }
      // Перевага компактних груп (2-3 клітинки) у середині гри
      if (info.size === 2 && maxOther === 0) value += 45
    }
    // Популярність середніх груп (Sky, Rose, Amber, Red) на складному рівні
    if (difficulty === 'hard' && (cell.group === 'amber' || cell.group === 'red' || cell.group === 'rose')) {
      value *= 1.08
    }
  }

  return Math.max(1, Math.round(value * noiseFactor(difficulty, rng)))
}

function tradeKey(from: string, to: string, offer: Bundle, want: Bundle) {
  const sortNums = (arr: number[]) => [...arr].sort((a, b) => a - b).join(',')
  return `${from}->${to}|${sortNums(offer.cells)}:${Math.round(offer.cash / 20)}:${offer.passes}|${sortNums(want.cells)}:${Math.round(want.cash / 20)}:${want.passes}`
}

function bundleFee(view: BotView, bundle: Bundle) {
  let fee = 0
  for (const id of bundle.cells) {
    const cell = PROP_BY_ID.get(id)
    const asset = view.assets[id]
    if (cell && asset?.mortgaged) fee += Math.ceil(Math.floor(cell.price / 2) / 10)
  }
  return fee
}

function evaluateBundle(
  view: BotView,
  bundle: Bundle,
  receiverId: string,
  giverId: string,
  difficulty: BotDifficulty,
  ctx: MatchContext,
  rng: () => number,
) {
  let total = bundle.cash + bundle.passes * (ctx.stage === 'late' ? 65 : 42)
  const tempAssets: Record<number, Asset> = {}
  for (const [id, asset] of Object.entries(view.assets)) tempAssets[Number(id)] = { ...asset }
  // Симулюємо передачу ділянок, щоб коректно оцінити повну монополію
  for (const id of bundle.cells) {
    if (tempAssets[id]) tempAssets[id] = { ...tempAssets[id], owner: receiverId }
  }
  const tempView: BotView = { ...view, assets: tempAssets }

  for (const id of bundle.cells) {
    const cell = PROP_BY_ID.get(id)
    if (!cell) continue
    total += evaluatePropertyFor(tempView, cell, receiverId, difficulty, ctx, rng, true)
    if (view.assets[id]?.mortgaged) {
      total -= Math.ceil(Math.floor(cell.price / 2) / 10)
    }
  }
  // Враховуємо, яку монополію отримувач подарує/забере
  if (difficulty !== 'easy') {
    const groupsTouched = new Set(bundle.cells.map(id => PROP_BY_ID.get(id)?.group).filter(Boolean) as Group[])
    for (const group of groupsTouched) {
      const gainedMonopoly = ownsFullGroup(tempAssets, receiverId, group) && !ownsFullGroup(view.assets, receiverId, group)
      const lostMonopoly = ownsFullGroup(view.assets, giverId, group) && !ownsFullGroup(tempAssets, giverId, group)
      if (gainedMonopoly) {
        const avgPrice = GROUP_CELLS.get(group)!.reduce((s, c) => s + c.price, 0) / GROUP_CELLS.get(group)!.length
        total += Math.round(avgPrice * (difficulty === 'hard' ? 0.95 : 0.65))
      }
      if (lostMonopoly) total -= 120
    }
  }
  return total
}

function decideTradeResponse(
  view: BotView,
  bot: BotPlayerView,
  trade: Trade,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  memory: BotRoomMemory | undefined,
  rng: () => number,
): Action {
  const fromPlayer = view.players.find(p => p.id === trade.from)
  if (!fromPlayer || fromPlayer.bankrupt || view.phase === 'auction') return { type: 'reject', id: trade.id }

  // Перевіряємо збори за заставлені ділянки та наявність готівки
  const fromFee = bundleFee(view, trade.want)
  const toFee = bundleFee(view, trade.offer)
  if (fromPlayer.cash + trade.want.cash - trade.offer.cash < fromFee) return { type: 'reject', id: trade.id }
  if (bot.cash + trade.offer.cash - trade.want.cash < toFee) return { type: 'reject', id: trade.id }
  if (trade.want.cash > bot.cash || trade.want.passes > bot.passes) return { type: 'reject', id: trade.id }
  if (trade.offer.cash > fromPlayer.cash || trade.offer.passes > fromPlayer.passes) return { type: 'reject', id: trade.id }

  const gain = evaluateBundle(view, trade.offer, bot.id, trade.from, difficulty, ctx, rng)
  const give = evaluateBundle(view, trade.want, bot.id, trade.from, difficulty, ctx, rng)
  const oppGain = evaluateBundle(view, trade.want, trade.from, bot.id, difficulty, ctx, rng)
  const oppGive = evaluateBundle(view, trade.offer, trade.from, bot.id, difficulty, ctx, rng)

  // Чи отримає суперник повну монополію, а ми ні?
  const afterAssets: Record<number, Asset> = { ...view.assets }
  for (const id of trade.offer.cells) if (afterAssets[id]) afterAssets[id] = { ...afterAssets[id], owner: bot.id }
  for (const id of trade.want.cells) if (afterAssets[id]) afterAssets[id] = { ...afterAssets[id], owner: trade.from }

  let botGetsMonopoly = false
  let oppGetsMonopoly = false
  for (const group of Object.keys(groups) as Group[]) {
    if (!ownsFullGroup(view.assets, bot.id, group) && ownsFullGroup(afterAssets, bot.id, group)) botGetsMonopoly = true
    if (!ownsFullGroup(view.assets, trade.from, group) && ownsFullGroup(afterAssets, trade.from, group)) oppGetsMonopoly = true
  }

  // Перевіряємо резерв після обміну
  const cashAfter = bot.cash + trade.offer.cash - trade.want.cash - fromFee - toFee
  if (cashAfter < 0) return { type: 'reject', id: trade.id }
  if (difficulty !== 'easy' && cashAfter < ctx.safetyReserve * 0.4 && !botGetsMonopoly) {
    return { type: 'reject', id: trade.id }
  }

  const net = gain - give
  const oppNet = oppGain - oppGive
  let requiredEdge = difficulty === 'easy' ? -45 : difficulty === 'medium' ? 20 : 45
  if (oppGetsMonopoly && !botGetsMonopoly && difficulty !== 'easy') {
    requiredEdge += difficulty === 'hard' ? Math.max(220, oppNet * 0.85) : 140
  }
  if (botGetsMonopoly && !oppGetsMonopoly) requiredEdge -= 60
  if (ctx.isBehind && ctx.stage === 'late' && botGetsMonopoly) requiredEdge -= 90
  if (profile.tradeGenerosity > 1.05) requiredEdge -= 25

  if (net >= requiredEdge) {
    // На складному рівні відмовляємось від сумнівної угоди, якщо вона робить лідера значно сильнішим
    if (difficulty === 'hard' && oppGetsMonopoly && !botGetsMonopoly && net < 260) {
      return { type: 'reject', id: trade.id }
    }
    return { type: 'accept', id: trade.id }
  }

  // Зустрічна пропозиція для medium/hard (не більше 3 ревізій, щоб уникнути циклів)
  const revision = trade.revision ?? 1
  if (difficulty !== 'easy' && revision < 3 && (trade.offer.cells.length > 0 || trade.want.cells.length > 0)) {
    const gap = Math.round(requiredEdge - net)
    if (gap > 0 && gap <= 260 && (profile.tradeFrequency >= 0.5 || rng() < 0.45)) {
      const counterCashAdd = Math.ceil(gap / 10) * 10
      const newWant: Bundle = {
        ...trade.offer,
        cash: trade.offer.cash + counterCashAdd,
      }
      const newOffer: Bundle = { ...trade.want }
      const newToFee = bundleFee(view, newWant)
      const newFromFee = bundleFee(view, newOffer)
      if (newWant.cash <= fromPlayer.cash
        && fromPlayer.cash + newOffer.cash - newWant.cash >= newToFee
        && bot.cash + newWant.cash - newOffer.cash >= newFromFee) {
        return {
          type: 'trade',
          to: trade.from,
          offer: newOffer,
          want: newWant,
          counter: trade.id,
        }
      }
    }
  }

  memory?.rejectedTrades.add(tradeKey(trade.from, bot.id, trade.offer, trade.want))
  return { type: 'reject', id: trade.id }
}

function decideAuction(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  rng: () => number,
): Action {
  const auction = view.auction!
  const cell = PROP_BY_ID.get(auction.cell)
  if (!cell) return { type: 'pass' }
  const minBid = minimumBid(cell, auction.price)
  if (bot.cash < minBid) return { type: 'pass' }

  const rawValue = evaluatePropertyFor(view, cell, bot.id, difficulty, ctx, rng, true)
  const completesMyMonopoly = Boolean(cell.group && (() => {
    const info = groupOwnership(view.assets, cell.group)
    return (info.owners.get(bot.id) ?? 0) === info.size - 1 && info.owners.size === 1
  })())
  const blocksOppMonopoly = Boolean(cell.group && ctx.opponents.some(opp => {
    const info = groupOwnership(view.assets, cell.group!)
    return (info.owners.get(opp.id) ?? 0) === info.size - 1
  }))

  let maxBid = Math.round(rawValue * profile.auctionMult)
  if (completesMyMonopoly) maxBid = Math.round(Math.max(maxBid, cell.price * 1.45))
  else if (blocksOppMonopoly && difficulty !== 'easy') maxBid = Math.round(Math.max(maxBid, cell.price * (difficulty === 'hard' ? 1.28 : 1.12)))
  else if (difficulty === 'easy') maxBid = Math.round(Math.min(maxBid, cell.price * 1.08))

  // Ліміт готівки з урахуванням резерву
  const reserveKeep = completesMyMonopoly ? Math.round(ctx.safetyReserve * 0.25)
    : blocksOppMonopoly ? Math.round(ctx.safetyReserve * 0.5)
      : ctx.safetyReserve
  const cashCap = Math.max(0, bot.cash - (ctx.stage === 'early' ? Math.round(reserveKeep * 0.45) : reserveKeep))
  const effectiveCap = Math.min(maxBid, completesMyMonopoly ? bot.cash - 30 : cashCap, bot.cash)

  if (minBid > effectiveCap) return { type: 'pass' }

  // Помірний крок підвищення, щоб не переплачувати
  const headroom = effectiveCap - minBid
  const step = headroom <= 0 ? 0
    : difficulty === 'hard'
      ? Math.min(headroom, Math.max(1, Math.min(15, Math.round(headroom * 0.12))))
      : difficulty === 'medium'
        ? Math.min(headroom, Math.max(5, Math.min(25, Math.round(headroom * 0.2))))
        : Math.min(headroom, Math.max(10, Math.round(headroom * 0.3)))

  const bid = Math.min(bot.cash, Math.max(minBid, minBid + step))
  return { type: 'bid', amount: bid }
}

function liquidationScore(view: BotView, cell: PropCell, ownerId: string, difficulty: BotDifficulty) {
  let score = cell.price
  if (cell.kind === 'station') {
    const owned = STATIONS.filter(s => view.assets[s.id]?.owner === ownerId && !view.assets[s.id]?.mortgaged).length
    score += owned * 90
  } else if (cell.kind === 'utility') {
    const owned = UTILITIES.filter(u => view.assets[u.id]?.owner === ownerId && !view.assets[u.id]?.mortgaged).length
    score += owned * 45 - 30
  } else if (cell.group) {
    const info = groupOwnership(view.assets, cell.group)
    const mine = info.owners.get(ownerId) ?? 0
    if (mine === info.size) score += 900
    else if (info.owners.size >= 2 && info.unowned === 0) score -= 90 // уже розбита група, заставляти безпечніше
    else if (mine >= 2) score += 160
  }
  if (difficulty !== 'easy') score *= 0.88 + 0.18 * LANDING_WEIGHT[cell.id]
  return score
}

function decideDebt(view: BotView, bot: BotPlayerView, difficulty: BotDifficulty): Action {
  const myCells = properties.filter(cell => view.assets[cell.id]?.owner === bot.id)

  // 1. Заставляємо незабудовані одиночні / найменш цінні об'єкти
  const mortgageable = myCells
    .filter(cell => canMortgage(cell, view.assets))
    .sort((a, b) => liquidationScore(view, a, bot.id, difficulty) - liquidationScore(view, b, bot.id, difficulty))
  if (mortgageable.length > 0) {
    return { type: 'mortgage', cell: mortgageable[0].id }
  }

  // 2. Продаємо будівлі з найменшим ROI (дотримуючись evenBuilding і ліміту будинків для готелю)
  const stock = stockInventory(view.assets)
  const sellable = myCells.filter(cell => {
    const asset = view.assets[cell.id]
    if (!cell.group || !asset || asset.level <= 0) return false
    if (view.rules.evenBuilding) {
      const neighbors = GROUP_CELLS.get(cell.group)!
      if (neighbors.some(item => (view.assets[item.id]?.level ?? 0) > asset.level)) return false
    }
    return asset.level < 5 || stock.houses >= 4
  })
  if (sellable.length > 0) {
    sellable.sort((a, b) => {
      const la = view.assets[a.id].level
      const lb = view.assets[b.id].level
      const gainA = (a.rents![la] - a.rents![la - 1]) / Math.max(1, houseCost(a))
      const gainB = (b.rents![lb] - b.rents![lb - 1]) / Math.max(1, houseCost(b))
      return gainA - gainB
    })
    return { type: 'sell', cell: sellable[0].id }
  }

  // 3. Якщо готель не можна розібрати через нестачу будинків у банку — продаємо всю забудову групи
  const groupWithBuildings = myCells.find(cell => cell.group && ownsFullGroup(view.assets, bot.id, cell.group) && groupHasBuildings(view.assets, cell))
  if (groupWithBuildings) {
    return { type: 'sellGroup', cell: groupWithBuildings.id }
  }

  // 4. Немає активів для ліквідації
  return { type: 'bankrupt' }
}

function decideRoll(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
): Action {
  if (bot.jailed) {
    const dangerHigh = ctx.maxDangerRent >= 240 && ctx.bankruptcyRisk > 0.35
    const wantStay = (ctx.stage === 'late' && (profile.jailStayLate || dangerHigh))
      || (ctx.stage === 'mid' && ctx.unownedCount <= 4 && dangerHigh)

    if (!wantStay || difficulty === 'easy') {
      if (bot.passes > 0 && (difficulty !== 'easy' || ctx.unownedCount > 8)) {
        return { type: 'jailCard' }
      }
      if (bot.cash >= 50 + (difficulty === 'easy' ? 40 : ctx.safetyReserve * 0.45) && ctx.unownedCount >= 5) {
        return { type: 'jailPay' }
      }
    }
  }
  return { type: 'roll' }
}

function decideBuy(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  rng: () => number,
): Action {
  const cell = PROP_BY_ID.get(bot.position)
  if (!cell || view.assets[cell.id]) return { type: 'decline' }

  const value = evaluatePropertyFor(view, cell, bot.id, difficulty, ctx, rng, true)
  const completesMyMonopoly = Boolean(cell.group && (() => {
    const info = groupOwnership(view.assets, cell.group)
    return (info.owners.get(bot.id) ?? 0) === info.size - 1 && info.owners.size === 1
  })())
  const blocksOppMonopoly = Boolean(cell.group && ctx.opponents.some(opp => {
    const info = groupOwnership(view.assets, cell.group!)
    return (info.owners.get(opp.id) ?? 0) === info.size - 1
  }))

  const shortfall = Math.max(0, cell.price - bot.cash)
  if (shortfall > 0) {
    // Заставляємо слабший актив лише заради критично важливої покупки
    const important = completesMyMonopoly || (blocksOppMonopoly && difficulty !== 'easy')
    if (important) {
      const candidates = properties
        .filter(item => item.id !== cell.id && view.assets[item.id]?.owner === bot.id && canMortgage(item, view.assets))
        .filter(item => !(cell.group && item.group === cell.group))
        .sort((a, b) => liquidationScore(view, a, bot.id, difficulty) - liquidationScore(view, b, bot.id, difficulty))
      const maxMortgageable = candidates.reduce((sum, item) => sum + Math.floor(item.price / 2), 0)
      if (maxMortgageable >= shortfall && candidates.length > 0) {
        return { type: 'mortgage', cell: candidates[0].id }
      }
    }
    return { type: 'decline' }
  }

  const cashAfter = bot.cash - cell.price
  if (completesMyMonopoly) return { type: 'buy' }
  if (blocksOppMonopoly && difficulty !== 'easy' && cashAfter >= Math.round(ctx.safetyReserve * 0.25)) {
    return { type: 'buy' }
  }

  // На ранній стадії купуємо майже все, якщо вистачає грошей і ціна вигідна
  if (ctx.stage === 'early') {
    const threshold = cell.price / (profile.buyMult * (difficulty === 'easy' ? 1.15 : 1.32))
    if (value >= threshold && (cashAfter >= Math.round(ctx.safetyReserve * 0.25) || bot.cash >= cell.price)) {
      return { type: 'buy' }
    }
  }

  const minReserve = difficulty === 'easy' ? 60 : Math.round(ctx.safetyReserve * (cell.price <= 200 ? 0.45 : 0.72))
  if (value * profile.buyMult >= cell.price * 0.96 && cashAfter >= minReserve) {
    return { type: 'buy' }
  }

  return { type: 'decline' }
}

function decideRoulette(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  rng: () => number,
): Action {
  if (!view.rules.roulette || view.rouletteUsed || bot.cash < 50) return { type: 'skipRoulette' }
  if (difficulty === 'hard' && profile.rouletteChance < 0.15) return { type: 'skipRoulette' }
  if (rng() >= profile.rouletteChance) return { type: 'skipRoulette' }
  const reserveKeep = Math.max(ctx.safetyReserve, 220)
  const excess = bot.cash - reserveKeep
  if (excess < 25) return { type: 'skipRoulette' }
  const stake = Math.max(1, Math.min(rouletteMaximum, Math.floor(excess * 0.12), Math.floor(bot.cash * 0.08)))
  const color = rng() < 0.5 ? 'red' : 'black'
  return { type: 'roulette', color, stake }
}

function findBestRedeem(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  ctx: MatchContext,
): Action | null {
  const mortgaged = properties.filter(cell => {
    const asset = view.assets[cell.id]
    return asset?.owner === bot.id && asset.mortgaged
  })
  if (mortgaged.length === 0) return null

  const ranked = mortgaged.map(cell => {
    const asset = view.assets[cell.id]
    const cost = Math.floor(cell.price / 2) + Math.ceil(Math.floor(cell.price / 2) / 10)
    const turnsLeft = mortgageTurnsRemaining(asset, view.turnNumber)
    let priority = 0
    if (turnsLeft <= 2) priority += 500
    if (cell.group && ownsFullGroup(view.assets, bot.id, cell.group)) priority += 400
    if (cell.kind === 'station') priority += STATIONS.filter(s => view.assets[s.id]?.owner === bot.id).length * 45
    priority += (difficulty === 'easy' ? 0 : LANDING_WEIGHT[cell.id] * 25)
    return { cell, cost, turnsLeft, priority }
  }).sort((a, b) => b.priority - a.priority)

  for (const item of ranked) {
    const keepReserve = item.turnsLeft <= 1 ? Math.round(ctx.safetyReserve * 0.35) : ctx.safetyReserve
    if (bot.cash - item.cost >= keepReserve) {
      return { type: 'redeem', cell: item.cell.id }
    }
  }
  return null
}

function findBestBuild(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
): Action | null {
  if (view.builtThisTurn) return null
  const candidates: Array<{ cell: PropCell; cost: number; roi: number }> = []
  for (const cell of properties) {
    if (!cell.group) continue
    const asset = view.assets[cell.id]
    if (!asset || asset.owner !== bot.id || asset.mortgaged || asset.level >= 5) continue
    if (!ownsFullGroup(view.assets, bot.id, cell.group, true)) continue
    const neighbors = GROUP_CELLS.get(cell.group)!
    if (view.rules.evenBuilding && neighbors.some(item => view.assets[item.id].level < asset.level)) continue
    if (asset.level === 4 ? ctx.stock.hotels <= 0 : ctx.stock.houses <= 0) continue
    const cost = houseCost(cell)
    const keepReserve = Math.round(ctx.safetyReserve * (asset.level < 3 ? 0.65 : 0.92))
    if (bot.cash - cost < keepReserve) continue

    const rentJump = cell.rents![asset.level + 1] - cell.rents![asset.level]
    const traffic = difficulty === 'easy' ? 1 : LANDING_WEIGHT[cell.id]
    const sweetSpotBonus = asset.level === 2 ? 1.28 : asset.level === 1 ? 1.15 : 1
    const roi = (rentJump / Math.max(1, cost)) * traffic * sweetSpotBonus * profile.buildMult
    candidates.push({ cell, cost, roi })
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => b.roi - a.roi)
  return { type: 'build', cell: candidates[0].cell.id }
}

function findBestTrade(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  memory: BotRoomMemory | undefined,
  rng: () => number,
): Action | null {
  if (view.phase === 'auction' || ctx.opponents.length === 0) return null
  if (tradeRestriction(view, bot.id, true)) return null
  if (view.round < (difficulty === 'easy' ? 5 : 2)) return null
  const lastTurn = memory?.lastTradeTurn[bot.id] ?? -10
  const cooldown = profile.tradeFrequency >= 0.8 ? 2 : difficulty === 'hard' ? 3 : 4
  if (view.turnNumber - lastTurn < cooldown) return null
  if (rng() > profile.tradeFrequency) return null

  // Не дублюємо активні пропозиції з тим самим гравцем
  const busyPairs = new Set<string>()
  for (const trade of view.trades) {
    if (trade.from === bot.id) busyPairs.add(trade.to)
    if (trade.to === bot.id) busyPairs.add(trade.from)
  }

  const myTradable = properties.filter(cell => {
    const asset = view.assets[cell.id]
    return asset?.owner === bot.id && !groupHasBuildings(view.assets, cell)
      && !(cell.group && ownsFullGroup(view.assets, bot.id, cell.group))
  })

  // Шукаємо групу, де нам бракує рівно 1 ділянки до монополії
  const targetGroups = (Object.keys(groups) as Group[]).filter(group => {
    const info = groupOwnership(view.assets, group)
    const mine = info.owners.get(bot.id) ?? 0
    return mine === info.size - 1 && info.unowned === 0
  })

  for (const group of targetGroups) {
    const info = groupOwnership(view.assets, group)
    const missingCell = info.cells.find(cell => view.assets[cell.id]?.owner !== bot.id)
    if (!missingCell) continue
    const missingAsset = view.assets[missingCell.id]
    if (!missingAsset || groupHasBuildings(view.assets, missingCell)) continue
    const oppId = missingAsset.owner
    if (busyPairs.has(oppId)) continue
    const opp = ctx.opponents.find(p => p.id === oppId)
    if (!opp) continue

    const targetValue = evaluatePropertyFor(view, missingCell, bot.id, difficulty, ctx, rng, true)
    // Пробуємо запропонувати 1 об'єкт, який допомагає супернику або не критичний для нас + доплату
    const giveCandidates = myTradable
      .filter(cell => cell.group !== group)
      .sort((a, b) => {
        const aHelpsOpp = a.group && (groupOwnership(view.assets, a.group).owners.get(oppId) ?? 0) > 0 ? 1 : 0
        const bHelpsOpp = b.group && (groupOwnership(view.assets, b.group).owners.get(oppId) ?? 0) > 0 ? 1 : 0
        return bHelpsOpp - aHelpsOpp || Math.abs(a.price - missingCell.price) - Math.abs(b.price - missingCell.price)
      })

    const offerCell = giveCandidates[0]
    const offerCells = offerCell ? [offerCell.id] : []
    const offerCellVal = offerCell ? evaluatePropertyFor(view, offerCell, oppId, difficulty, ctx, rng, true) : 0
    const fairCash = Math.round(((targetValue * 0.92 * profile.tradeGenerosity) - offerCellVal) / 10) * 10
    const cashOffer = Math.max(0, Math.min(fairCash, Math.max(0, bot.cash - Math.round(ctx.safetyReserve * 0.5))))
    const offer: Bundle = { cash: cashOffer, cells: offerCells, passes: 0 }
    const want: Bundle = { cash: 0, cells: [missingCell.id], passes: 0 }
    const fromFee = bundleFee(view, want)
    const toFee = bundleFee(view, offer)
    if (cashOffer <= 0 && offerCells.length === 0) continue
    if (bot.cash - cashOffer < fromFee || opp.cash + cashOffer < toFee) continue
    if (offerCells.length === 0 && cashOffer < Math.round(missingCell.price * 1.1)) continue
    if (difficulty === 'easy' && offerCells.length > 0) {
      // Легкий бот не робить складні комбінації, але може запропонувати простий обмін
      offer.cash = 0
    }
    const key = tradeKey(bot.id, oppId, offer, want)
    if (memory?.rejectedTrades.has(key)) continue
    return { type: 'trade', to: oppId, offer, want }
  }

  return null
}

function decideManage(
  view: BotView,
  bot: BotPlayerView,
  difficulty: BotDifficulty,
  profile: ProfileWeights,
  ctx: MatchContext,
  memory: BotRoomMemory | undefined,
  rng: () => number,
): Action {
  if (memory) {
    if (memory.turnNumber !== view.turnNumber) {
      memory.turnNumber = view.turnNumber
      memory.manageActions = 0
    }
    if (memory.manageActions >= 6) return { type: 'end' }
  }

  // 1. Викуп застави (особливо якщо скоро мине 6 ходів)
  const redeem = findBestRedeem(view, bot, difficulty, ctx)
  if (redeem) {
    if (memory) memory.manageActions++
    return redeem
  }

  // 2. Будівництво
  const build = findBestBuild(view, bot, difficulty, profile, ctx)
  if (build) {
    if (memory) memory.manageActions++
    return build
  }

  // 3. Формування торгової пропозиції
  const trade = findBestTrade(view, bot, difficulty, profile, ctx, memory, rng)
  if (trade) {
    if (memory) {
      memory.manageActions++
      memory.lastTradeTurn[bot.id] = view.turnNumber
    }
    return trade
  }

  return { type: 'end' }
}

/**
 * Обирає одну легальну дію для конкретного бота на основі чесного знімка `BotView`.
 */
export function chooseBotAction(
  view: BotView,
  botId: string,
  now: number,
  memory?: BotRoomMemory,
  rng: () => number = Math.random,
): Action | null {
  if (view.status !== 'playing') return null
  if (view.deadline !== null && now >= view.deadline) return null
  const bot = view.players.find(player => player.id === botId)
  if (!bot || bot.bankrupt || !bot.bot) return null

  const { difficulty, profile: profileId } = bot.bot
  const profile = PROFILE_WEIGHTS[profileId]
  const ctx = buildContext(view, bot, profile, difficulty)

  // 1. Відповідь на вхідну торгову пропозицію (з урахуванням правил кімнати)
  if (view.phase !== 'auction') {
    const incoming = view.trades.find(trade => trade.to === botId)
    if (incoming && !tradeRestriction(view, botId, false)) {
      const response = decideTradeResponse(view, bot, incoming, difficulty, profile, ctx, memory, rng)
      if (response.type === 'trade' && tradeRestriction(view, botId, false)) {
        return { type: 'reject', id: incoming.id }
      }
      return response
    }
  }

  // 2. Участь в аукціоні
  if (view.phase === 'auction' && view.auction) {
    if (view.auction.leader === botId || view.auction.passed.includes(botId)) return null
    return decideAuction(view, bot, difficulty, profile, ctx, rng)
  }

  // 3. Решта дій — лише у свій хід
  if (view.players[view.turn]?.id !== botId) return null

  switch (view.phase) {
    case 'debt':
      return decideDebt(view, bot, difficulty)
    case 'roll':
      return decideRoll(view, bot, difficulty, profile, ctx)
    case 'draw':
      return view.pendingDeck !== null ? { type: 'draw', deck: view.pendingDeck } : null
    case 'roulette':
      return decideRoulette(view, bot, difficulty, profile, ctx, rng)
    case 'buy':
      return decideBuy(view, bot, difficulty, profile, ctx, rng)
    case 'manage':
      return decideManage(view, bot, difficulty, profile, ctx, memory, rng)
    default:
      return null
  }
}

/**
 * Знаходить наступного бота, який повинен виконати дію, та обрану дію.
 */
export function findNextBotAction(
  room: RoomState,
  now: number,
  memory?: BotRoomMemory,
  rng: () => number = Math.random,
): { botId: string; action: Action } | null {
  if (room.status !== 'playing') return null
  if (room.deadline !== null && now >= room.deadline) return null
  if (!room.players.some(player => isBot(player) && !player.bankrupt)) return null

  const view = toBotView(room)

  // Пріоритет: аукціон (перевіряємо всіх активних ботів)
  if (view.phase === 'auction' && view.auction) {
    for (const player of view.players) {
      if (!player.bot || player.bankrupt) continue
      const action = chooseBotAction(view, player.id, now, memory, rng)
      if (action) return { botId: player.id, action }
    }
    return null
  }

  // Вхідні обміни для ботів
  for (const trade of view.trades) {
    const target = view.players.find(p => p.id === trade.to)
    if (!target?.bot || target.bankrupt) continue
    const action = chooseBotAction(view, target.id, now, memory, rng)
    if (action) return { botId: target.id, action }
  }

  // Поточний активний гравець
  const activePlayer = view.players[view.turn]
  if (activePlayer?.bot && !activePlayer.bankrupt) {
    const action = chooseBotAction(view, activePlayer.id, now, memory, rng)
    if (action) return { botId: activePlayer.id, action }
  }

  return null
}

function safeFallback(room: RoomState, botId: string): Action | null {
  if (room.phase === 'auction' && room.auction) {
    if (room.auction.leader === botId || room.auction.passed.includes(botId)) return null
    return { type: 'pass' }
  }
  const incoming = room.trades.find(trade => trade.to === botId)
  if (incoming) return { type: 'reject', id: incoming.id }
  if (room.players[room.turn]?.id !== botId) return null
  switch (room.phase) {
    case 'roll': return { type: 'roll' }
    case 'draw': return room.pendingDeck !== null ? { type: 'draw', deck: room.pendingDeck } : null
    case 'roulette': return { type: 'skipRoulette' }
    case 'buy': return { type: 'decline' }
    case 'manage': return { type: 'end' }
    case 'debt': return { type: 'bankrupt' }
    default: return null
  }
}

/**
 * Виконує один крок бота через стандартний `applyAction`.
 * У разі несподіваної відмови правила виконує безпечний fallback, щоб гра не зависла.
 */
export function stepBot(
  room: RoomState,
  now: number,
  online?: Set<string>,
  memory?: BotRoomMemory,
  random: (min: number, max: number) => number = randomInt,
  decisionRng: () => number = Math.random,
): { botId: string; action: Action } | null {
  const pick = findNextBotAction(room, now, memory, decisionRng)
  if (!pick) return null
  const participants = online ?? new Set(room.players.map(player => player.id))
  try {
    applyAction(room, pick.botId, pick.action, now, participants, random)
    return pick
  } catch {
    const fallback = safeFallback(room, pick.botId)
    if (!fallback) return null
    applyAction(room, pick.botId, fallback, now, participants, random)
    return { botId: pick.botId, action: fallback }
  }
}
