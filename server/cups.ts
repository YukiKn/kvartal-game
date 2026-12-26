import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { CUPS_COUNT, CUPS_HISTORY_LIMIT, CUPS_MAX_BALANCE, CUPS_MULTIPLIER, cupIndexSchema, cupsActionSchema, type CupIndex, type CupSwap, type CupsRoundView, type CupsTurn } from '../shared/cups.ts'
import type { RoomState } from '../shared/protocol.ts'
import { GameError } from './game.ts'

export const cupsSchema = cupsActionSchema
export type CupsAction = z.infer<typeof cupsSchema>

function requireGame(ok: unknown, message: string): asserts ok {
  if (!ok) throw new GameError(message)
}

export function cupsPayout(coinCup: CupIndex, pickedCup: CupIndex, stake: number): number {
  return pickedCup === coinCup ? stake * CUPS_MULTIPLIER : 0
}

export function generateCupSwaps(steps = 7, pickRandom = randomInt): CupSwap[] {
  const pairs: CupSwap[] = [[0, 1], [0, 2], [1, 2]]
  const result: CupSwap[] = []
  for (let i = 0; i < steps; i++) {
    const choices = result.length
      ? pairs.filter(([a, b]) => !(a === result.at(-1)![0] && b === result.at(-1)![1]))
      : pairs
    result.push([...choices[pickRandom(choices.length)]] as CupSwap)
  }
  return result
}

export function cupsRoundView(round?: import('../shared/cups.ts').CupsRoundState): CupsRoundView | undefined {
  if (!round) return undefined
  if (round.status === 'playing') {
    const { coinCup: _coinCup, ...view } = round
    return view
  }
  return { ...round }
}

export function applyCupsAction(room: Pick<RoomState, 'players' | 'cardGames' | 'cupsGame'>, playerId: string, action: CupsAction, options?: { coinCup?: CupIndex; swaps?: CupSwap[]; now?: number }) {
  const player = room.players.find(item => item.id === playerId && !item.withdrawn)
  requireGame(player, 'Гравець недоступний.')
  room.cardGames ??= {}
  const game = room.cardGames[playerId] ??= { balance: 0 }
  if (action.type === 'start') {
    requireGame(game.cups?.status !== 'playing', 'Спершу завершіть раунд.')
    requireGame(game.balance >= action.bet, 'Недостатньо ігрової валюти. Попросіть організатора поповнити баланс.')
    requireGame(game.balance - action.bet + action.bet * CUPS_MULTIPLIER <= CUPS_MAX_BALANCE, 'Перевищено ліміт балансу.')
    const coinCup = options?.coinCup ?? randomInt(CUPS_COUNT) as CupIndex
    requireGame(cupIndexSchema.safeParse(coinCup).success, 'Некоректна позиція монети.')
    const swaps = options?.swaps ?? generateCupSwaps()
    requireGame(Array.isArray(swaps) && swaps.every(pair => Array.isArray(pair) && pair.length === 2
      && cupIndexSchema.safeParse(pair[0]).success && cupIndexSchema.safeParse(pair[1]).success && pair[0] !== pair[1]), 'Некоректна перестановка стаканчиків.')
    game.balance -= action.bet
    game.cups = { bet: action.bet, coinCup, swaps, status: 'playing', payout: 0, revision: randomUUID() }
    return { type: 'start' as const, round: game.cups }
  }
  const current = game.cups
  requireGame(current?.status === 'playing' && current.revision === action.revision, 'Раунд уже змінився.')
  const won = action.cup === current.coinCup
  const payout = cupsPayout(current.coinCup, action.cup, current.bet)
  requireGame(game.balance + payout <= CUPS_MAX_BALANCE, 'Перевищено ліміт балансу.')
  game.balance += payout
  current.status = won ? 'won' : 'lost'
  current.pickedCup = action.cup
  current.payout = payout
  current.revision = randomUUID()
  const cupsGame = room.cupsGame ??= { serial: 0, history: [] }
  cupsGame.serial += 1
  const turn: CupsTurn = { id: cupsGame.serial, player: playerId, pickedCup: action.cup, coinCup: current.coinCup, stake: current.bet, payout, at: options?.now ?? Date.now() }
  cupsGame.history = [turn, ...cupsGame.history].slice(0, CUPS_HISTORY_LIMIT)
  return { type: 'pick' as const, won, result: won ? 'won' as const : 'lost' as const, round: current }
}
