import { z } from 'zod'
import { CUPS_MAX_BET } from './cupsLimits.ts'

export const CUPS_COUNT = 3
export const CUPS_MULTIPLIER = 3
export { CUPS_MAX_BET }
export const CUPS_MAX_BALANCE = 1_000_000_000
export const CUPS_HISTORY_LIMIT = 16

export const cupIndexSchema = z.union([z.literal(0), z.literal(1), z.literal(2)])
export type CupIndex = z.infer<typeof cupIndexSchema>
export type CupSwap = [CupIndex, CupIndex]

const betSchema = z.number().int().min(1).max(CUPS_MAX_BET)

export const cupsActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), bet: betSchema }).strict(),
  z.object({ type: z.literal('pick'), cup: cupIndexSchema, revision: z.uuid() }).strict(),
])
export type CupsAction = z.infer<typeof cupsActionSchema>

export type CupsRoundState = {
  bet: number
  coinCup: CupIndex
  swaps: CupSwap[]
  status: 'playing' | 'won' | 'lost'
  pickedCup?: CupIndex
  payout: number
  revision: string
}

export type CupsRoundView = Omit<CupsRoundState, 'coinCup'> & {
  coinCup?: CupIndex
}

export type CupsTurn = {
  id: number
  player: string
  pickedCup: CupIndex
  coinCup: CupIndex
  stake: number
  payout: number
  at: number
}

export type CupsGameState = {
  serial: number
  history: CupsTurn[]
}
