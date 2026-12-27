import { z } from 'zod'
import { maxLobbySalary } from './protocol.ts'
import { botDifficulties, botProfiles } from './bots.ts'
import { rouletteColors, rouletteMaximum, tokenIds } from './city.ts'

export const botDifficultySchema = z.enum(botDifficulties)
export const botProfileSchema = z.enum(botProfiles)
export const botSpecSchema = z.object({
  difficulty: botDifficultySchema.default('medium'),
  profile: botProfileSchema.optional(),
}).strict()

export const rulesSchema = z.object({
  startCash: z.number().int().min(500).max(5000),
  salary: z.number().int().min(0).max(maxLobbySalary),
  turnSeconds: z.number().int().min(30).max(240),
  auctionSeconds: z.number().int().min(10).max(90),
  auctions: z.boolean(),
  parkPot: z.boolean(),
  evenBuilding: z.boolean(),
  roulette: z.boolean().default(true),
  maxPlayers: z.number().int().min(2).max(6).default(6),
  trading: z.enum(['open', 'turn', 'noDebt']).default('open'),
  miniGames: z.boolean().default(true),
  allowSpectators: z.boolean().default(true),
}).strict()
export const arcadeRulesSchema = z.object({
  durakDeck: z.union([z.literal(24), z.literal(36), z.literal(52)]),
  durakMode: z.enum(['throw-in', 'transfer']),
  durakCheaters: z.boolean(),
  pokerBlind: z.union([z.literal(1), z.literal(2), z.literal(5)]),
  blackjackDecks: z.union([z.literal(1), z.literal(4), z.literal(6)]),
  minerDefaultMines: z.union([z.literal(1), z.literal(3), z.literal(5)]),
}).strict()
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(24).regex(/^[^\p{C}]+$/u),
  color: z.number().int().min(0).max(5),
  token: z.enum(tokenIds).default(tokenIds[0]),
}).strict()
export const codeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5}$/)
const cell = z.number().int().min(0).max(39)
const amount = z.number().int().min(0).max(1_000_000)
const id = z.uuid()
const type = <T extends string>(value: T) => z.object({ type: z.literal(value) }).strict()
const propertyAction = <T extends string>(value: T) => type(value).extend({ cell })
const bundle = z.object({ cash: amount, cells: z.array(cell).max(28), passes: z.number().int().min(0).max(2) }).strict()
export const actionSchema = z.discriminatedUnion('type', [
  type('profile').extend({ profile: profileSchema }),
  type('ready').extend({ ready: z.boolean(), revision: z.number().int().nonnegative().optional() }),
  type('rules').extend({
    rules: rulesSchema, revision: z.number().int().nonnegative().optional(),
    arcadeRules: arcadeRulesSchema.optional(),
    access: z.object({
      listed: z.boolean(), registeredOnly: z.boolean(),
      // Missing preserves the existing hash. Null explicitly removes it.
      password: z.string().trim().min(4).max(72).nullable().optional(),
    }).strict().optional(),
  }),
  type('removeOffline').extend({ id }),
  type('addBot').extend({ difficulty: botDifficultySchema.default('medium'), profile: botProfileSchema.optional() }),
  type('removeBot').extend({ id }),
  type('fillBots').extend({ difficulty: botDifficultySchema.default('medium'), profile: botProfileSchema.optional(), count: z.number().int().min(1).max(5).optional() }),
  type('start'), type('rematch'), type('roll'), type('buy'), type('decline'), type('end'),
  type('draw').extend({ deck: z.union([z.literal(0), z.literal(1)]) }),
  type('roulette').extend({ color: z.enum(rouletteColors), stake: z.number().int().min(1).max(rouletteMaximum) }),
  type('skipRoulette'),
  type('jailPay'), type('jailCard'), type('bankrupt'),
  propertyAction('build'), propertyAction('sell'), propertyAction('sellGroup'), propertyAction('mortgage'), propertyAction('redeem'),
  type('bid').extend({ amount }), type('pass'),
  type('trade').extend({ to: id, offer: bundle, want: bundle, counter: id.optional() }),
  type('accept').extend({ id }), type('reject').extend({ id }),
])
