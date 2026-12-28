import type { RoomState, RouletteWager } from '../shared/protocol.ts'
import { cashOut } from '../shared/cards.ts'
import { CUPS_MAX_BALANCE, CUPS_MULTIPLIER } from '../shared/cups.ts'
import { GameError } from './game.ts'

type WalletRoom = Pick<RoomState, 'cardGames' | 'poker' | 'blackjack' | 'durak' | 'rouletteGame'>

export function maximumRoulettePayout(pick: RouletteWager['pick'], stake: number) {
  if (pick.kind === 'number' || (pick.kind === 'color' && pick.value === 'green')) return stake * 36
  return stake * (pick.kind === 'dozen' ? 3 : 2)
}

// Reservations are computed from the current snapshot, so a restart cannot
// lose them. Only check new commitments, never truncate an accepted payout.
export function checkCredit(room: WalletRoom, id: string, additional: number) {
  const wallet = room.cardGames?.[id]
  let total = (wallet?.balance ?? 0) + additional
  const bet = room.rouletteGame?.pending?.bets.find(b => b.player === id)
  if (bet) total += maximumRoulettePayout(bet.pick, bet.stake)
  if (wallet?.cups?.status === 'playing') total += wallet.cups.bet * CUPS_MULTIPLIER
  const miner = wallet?.miner
  if (miner?.status === 'playing') total += cashOut(miner.bet, miner.mines.length, 25 - miner.mines.length)
  const durak = room.durak?.hand
  if (durak?.deadline && durak.seats.some(p => p.id === id)) total += durak.bet * durak.seats.length
  for (const hand of [room.blackjack?.hand, room.poker?.hand]) {
    if (hand?.deadline && hand.seats.some(p => p.id === id))
      total += hand.seats.reduce((sum, p) => sum + p.total + p.stack, 0)
  }
  if (total > CUPS_MAX_BALANCE) throw new GameError('Перевищено ліміт балансу.')
}

export function checkTableCredit(room: WalletRoom, seats: { id: string; buy: number }[]) {
  const bank = seats.reduce((sum, seat) => sum + seat.buy, 0)
  for (const seat of seats) checkCredit(room, seat.id, bank - seat.buy)
}
