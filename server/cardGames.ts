import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CardGameState, CardGameView, PlayingCard, RoomState } from '../shared/protocol.ts'
import { cashOut, multiplier } from '../shared/cards.ts'
export { blackjackValue } from '../shared/cards.ts'
import { GameError } from './game.ts'
import { maximumRoulettePayout } from './roulette.ts'
import { CUPS_MAX_BALANCE, CUPS_MULTIPLIER } from '../shared/cups.ts'
import { cupsRoundView } from './cups.ts'

const bet = z.number().int().min(1).max(100_000)
export const cardActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('grant'), revision:z.number().int().nonnegative(), to: z.uuid(), amount: z.number().int().min(1).max(100_000) }).strict(),
  z.object({type:z.literal('minerStart'),bet,count:z.number().int().min(1).max(5)}).strict(),
  z.object({type:z.literal('minerPick'),index:z.number().int().min(0).max(24),revision:z.uuid()}).strict(),
  z.object({type:z.literal('minerCash'),revision:z.uuid()}).strict(),
])
export type CardAction = z.infer<typeof cardActionSchema>
const suits = ['♠', '♥', '♦', '♣'] as const
export function deck(min = 2): PlayingCard[] {
  const cards = suits.flatMap(suit => Array.from({ length: 15 - min }, (_, i) => ({ rank: min + i, suit })))
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards
}
function requireGame(ok: unknown, message: string): asserts ok {
  if (!ok) throw new GameError(message)
}
function takeBet(game: CardGameState, amount: number) {
  requireGame(game.balance >= amount, 'Недостатньо ігрової валюти. Попросіть організатора поповнити баланс.')
  game.balance -= amount
}
export {bestPoker, compareScores} from '../shared/poker.ts'
export function applyCardAction(room: Pick<RoomState, 'players' | 'cardGames' | 'host' | 'grantRevision' | 'rouletteGame'>, playerId: string, action: CardAction) {
  const player = room.players.find(item => item.id === playerId)
  requireGame(player, 'Гравець недоступний.')
  room.cardGames ??= {}
  if (action.type === 'grant') {
    requireGame(room.host === playerId, 'Тільки організатор може видавати валюту.')
    requireGame(room.players.some(item => item.id === action.to && !item.withdrawn), 'Гравця не знайдено.')
    requireGame(action.revision === (room.grantRevision ?? 0), 'Баланс уже оновлено. Перевірте останню видачу.')
    const recipient = room.cardGames[action.to] ??= { balance: 0 }
    const bet = room.rouletteGame?.pending?.bets.find(item => item.player === action.to)
    const rouletteCredit = bet ? maximumRoulettePayout(bet.pick, bet.stake) : 0
    const cupsCredit = recipient.cups?.status === 'playing' ? recipient.cups.bet * CUPS_MULTIPLIER : 0
    const minerCredit = recipient.miner?.status === 'playing'
      ? cashOut(recipient.miner.bet, recipient.miner.mines.length, 25 - recipient.miner.mines.length)
      : 0
    requireGame(recipient.balance + action.amount + rouletteCredit + cupsCredit + minerCredit <= CUPS_MAX_BALANCE, 'Перевищено ліміт балансу.')
    recipient.balance += action.amount
    room.grantRevision = action.revision + 1
    return
  }
  const game = room.cardGames[playerId] ??= { balance: 0 }
  const pushMinerHistory = (m: NonNullable<CardGameState['miner']>, status: 'won' | 'lost') => {
    const history = game.minerHistory ?? []
    const nextId = (history[0]?.id ?? 0) + 1
    const opened = m.safe.length
    game.minerHistory = [{
      id: nextId,
      bet: m.bet,
      mines: m.mines.length,
      opened,
      multiplier: status === 'won' && opened > 0 ? multiplier(m.mines.length, opened) : 0,
      payout: status === 'won' ? m.payout : 0,
      status,
      at: Date.now(),
    }, ...history].slice(0, 16)
  }
  if (action.type === 'minerStart') {
    requireGame(game.miner?.status !== 'playing','Спершу завершіть раунд.')
    const maxPossible = cashOut(action.bet, action.count, 25 - action.count)
    requireGame(game.balance - action.bet + maxPossible <= CUPS_MAX_BALANCE, 'Ставка може перевищити ліміт балансу.')
    takeBet(game,action.bet)
    const tiles = Array.from({length:25},(_,i)=>i)
    const mines = Array.from({length:action.count},()=>tiles.splice(randomInt(tiles.length),1)[0])
    game.miner = {bet:action.bet,mines,safe:[],status:'playing',revision:randomUUID(),payout:0}
  } else if (action.type === 'minerCash' || action.type === 'minerPick') {
    const m = game.miner
    requireGame(m?.status==='playing' && m.revision===action.revision,'Раунд уже змінився.')
    if (action.type==='minerPick') {
      requireGame(!m.safe.includes(action.index),'Клітинка вже відкрита.')
      m.revision = randomUUID()
      if (m.mines.includes(action.index)) {
        m.hit = action.index
        m.status = 'lost'
        m.payout = 0
        pushMinerHistory(m, 'lost')
        return
      }
      m.safe.push(action.index)
      if (m.safe.length < 25-m.mines.length) return
    }
    requireGame(m.safe.length,'Відкрийте хоча б одну клітинку.')
    m.status = 'won'
    m.payout = Math.min(CUPS_MAX_BALANCE - game.balance, cashOut(m.bet,m.mines.length,m.safe.length))
    game.balance += m.payout
    pushMinerHistory(m, 'won')
  }
}
export function cardView(game?: CardGameState): CardGameView | undefined {
  if (!game) return undefined
  const { balance, miner, minerHistory, cups } = game
  return { balance,
    miner: miner && {...miner, count:miner.mines.length, mines:miner.status==='playing'?undefined:miner.mines},
    minerHistory,
    cups: cupsRoundView(cups),
  }
}
