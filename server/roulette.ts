import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { rouletteColor, rouletteColors } from '../shared/city.ts'
import type { RouletteSpin, RoomState } from '../shared/protocol.ts'
import { GameError } from './game.ts'

const amount = z.number().int().min(1).max(100_000)
export const BETTING_MS = 14_000
export const SPIN_CYCLE_MS = 6_800
export const roulettePickSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), value: z.number().int().min(0).max(36) }).strict(),
  z.object({ kind: z.literal('color'), value: z.enum(rouletteColors) }).strict(),
  z.object({ kind: z.literal('parity'), value: z.enum(['even', 'odd']) }).strict(),
  z.object({ kind: z.literal('dozen'), value: z.union([z.literal(1), z.literal(2), z.literal(3)]) }).strict(),
])
export const rouletteSchema = z.object({
  type: z.literal('confirm'),
  round: z.number().int().positive(),
  bet: amount,
  pick: roulettePickSchema,
}).strict()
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

export function ensureRouletteRound(room: RoomState, now = Date.now()): boolean {
  const wheel = room.rouletteGame ??= { serial: 0, history: [] }
  if (wheel.pending) {
    if (wheel.pending.bets.length === 0 && now >= wheel.pending.deadline) {
      wheel.pending = { opensAt: now, deadline: now + BETTING_MS, bets: [] }
      return true
    }
    return false
  }
  wheel.pending = { opensAt: now, deadline: now + BETTING_MS, bets: [] }
  return true
}

export function maximumRoulettePayout(pick: RoulettePick, stake: number) {
  if (pick.kind === 'number' || (pick.kind === 'color' && pick.value === 'green')) return stake * 36
  return stake * (pick.kind === 'dozen' ? 3 : 2)
}

export function confirmRouletteBet(room: RoomState, playerId: string, action: RouletteAction, now = Date.now()) {
  requireGame(room.players.some(item => item.id === playerId && !item.withdrawn), 'Гравець недоступний.')
  const wheel = room.rouletteGame ??= { serial: 0, history: [] }
  requireGame(now >= (wheel.pending?.opensAt ?? 0), 'Прийом ставок ще не розпочався.')
  requireGame(action.round === wheel.serial + 1 && (!wheel.pending || now < wheel.pending.deadline), 'Прийом ставок завершено.')
  requireGame(!wheel.pending?.bets.some(bet => bet.player === playerId), 'Ви вже підтвердили ставку.')
  const game = room.cardGames?.[playerId]
  requireGame(game && game.balance >= action.bet, 'Недостатньо фішок для ставки. Попросіть організатора поповнити баланс.')
  const maxPayout = maximumRoulettePayout(action.pick, action.bet)
  requireGame(game.balance - action.bet + maxPayout <= 1_000_000_000, 'Перевищено ліміт балансу.')
  game.balance -= action.bet
  const pending = wheel.pending ??= { opensAt: now, deadline: now + BETTING_MS, bets: [] }
  pending.bets.push({ player: playerId, stake: action.bet, pick: action.pick })
}

export function settleRoulette(
  room: RoomState,
  now: number,
  draw = () => randomInt(37),
  keepSpinning = false,
): RouletteSpin | undefined {
  const wheel = room.rouletteGame
  if (!wheel?.pending || now < wheel.pending.deadline) return undefined
  if (!keepSpinning && wheel.pending.bets.length === 0) {
    delete wheel.pending
    return undefined
  }
  const number = draw()
  requireGame(Number.isInteger(number) && number >= 0 && number <= 36, 'Некоректний результат рулетки.')
  const results = wheel.pending.bets.map(({ player, stake, pick }) => {
    const payout = roulettePayout(number, pick, stake)
    const wallet = room.cardGames?.[player]
    requireGame(wallet, 'Не знайдено гаманець учасника.')
    wallet.balance += payout
    return { player, stake, kind: pick.kind, value: String(pick.value), payout }
  })
  const spin: RouletteSpin = { id: ++wheel.serial, number, color: rouletteColor(number), at: now, results }
  wheel.history = [spin, ...wheel.history].slice(0, 16)
  if (keepSpinning) {
    wheel.pending = { opensAt: now + SPIN_CYCLE_MS, deadline: now + SPIN_CYCLE_MS + BETTING_MS, bets: [] }
  } else {
    delete wheel.pending
  }
  return spin
}
