import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { rouletteColor, rouletteColors } from '../shared/city.ts'
import type { RouletteSpin, RoomState } from '../shared/protocol.ts'
import { GameError } from './game.ts'

const amount = z.number().int().min(1).max(100_000)
export const roulettePickSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), value: z.number().int().min(0).max(36) }).strict(),
  z.object({ kind: z.literal('color'), value: z.enum(rouletteColors) }).strict(),
  z.object({ kind: z.literal('parity'), value: z.enum(['even', 'odd']) }).strict(),
  z.object({ kind: z.literal('dozen'), value: z.union([z.literal(1), z.literal(2), z.literal(3)]) }).strict(),
])
export const rouletteSchema = z.object({ type: z.literal('spin'), bet: amount, pick: roulettePickSchema }).strict()
export type RouletteAction = z.infer<typeof rouletteSchema>
export type RoulettePick = z.infer<typeof roulettePickSchema>
function requireGame(ok: unknown, message: string): asserts ok {
  if (!ok) throw new GameError(message)
}

export function roulettePayout(number: number, pick: RoulettePick, stake: number) {
  if (pick.kind === 'number') return number === pick.value ? stake * 36 : 0
  if (pick.kind === 'color' && pick.value === 'green') return number === 0 ? stake * 36 : 0
  if (number === 0) return 0
  if (pick.kind === 'color') return rouletteColor(number) === pick.value ? stake * 2 : 0
  if (pick.kind === 'parity') return (number % 2 === 0 ? 'even' : 'odd') === pick.value ? stake * 2 : 0
  return Math.ceil(number / 12) === pick.value ? stake * 3 : 0
}

export function applyRouletteAction(room: RoomState, playerId: string, action: RouletteAction, resultNumber = randomInt(37), now = Date.now()) {
  const player = room.players.find(item => item.id === playerId && !item.withdrawn)
  requireGame(player, 'Гравець недоступний.')
  requireGame(Number.isInteger(resultNumber) && resultNumber >= 0 && resultNumber <= 36, 'Некоректний результат рулетки.')
  const game = room.cardGames?.[playerId] ?? { balance: 0 }
  requireGame(game.balance >= action.bet, 'Недостатньо ігрової валюти. Попросіть організатора поповнити баланс.')
  const payout = roulettePayout(resultNumber, action.pick, action.bet)
  const nextBalance=game.balance-action.bet+payout
  requireGame(nextBalance <= 1_000_000_000, 'Перевищено ліміт балансу.')
  room.cardGames ??= {}
  room.cardGames[playerId]={...game,balance:nextBalance}
  const roulette = room.rouletteGame ??= { serial: 0, history: [] }
  roulette.serial += 1
  const result: RouletteSpin = {
    id: roulette.serial, player: playerId, number: resultNumber, color: rouletteColor(resultNumber),
    kind: action.pick.kind, value: String(action.pick.value), stake: action.bet, payout, at: now,
  }
  roulette.history = [result, ...roulette.history].slice(0, 16)
  return result
}
