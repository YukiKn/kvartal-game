export type HandTiming = { deadline: number | null; turn: number }
export type HandSeatOutcome = { id: string; payout: number; folded?: boolean; won?: boolean }

export function handFinished(beforeDeadline: number | null | undefined, after: HandTiming | undefined) {
  return beforeDeadline !== null && beforeDeadline !== undefined && after?.deadline === null && after.turn === -1
}

export function hasWonCardHand(seats: readonly HandSeatOutcome[], playerId: string, game: 'durak' | 'poker' | 'blackjack') {
  const seat = seats.find(item => item.id === playerId)
  if (!seat) return false
  if (seat.won !== undefined) return seat.won
  if (seat.payout > 0) return true
  return game === 'poker' && !seat.folded && seats.filter(item => !item.folded).length === 1
}
