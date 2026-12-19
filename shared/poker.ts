import type { PlayingCard } from './protocol.ts'

export function pokerScore(cards: PlayingCard[]): { rank: number; tiebreak: number[] } {
  const groups = [...new Set(cards.map(card => card.rank))].map(rank => ({ rank, count: cards.filter(card => card.rank === rank).length }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank)
  const sorted = cards.map(card => card.rank).sort((a, b) => b - a)
  const unique = [...new Set(sorted)]
  const straight = unique.length === 5 && (unique[0] - unique[4] === 4 || unique.join(',') === '14,5,4,3,2')
  const high = unique.join(',') === '14,5,4,3,2' ? 5 : unique[0]
  const flush = cards.every(card => card.suit === cards[0].suit)
  if (straight && flush) return { rank: high === 14 ? 9 : 8, tiebreak: [high] }
  if (groups[0].count === 4) return { rank: 7, tiebreak: groups.map(group => group.rank) }
  if (groups[0].count === 3 && groups[1]?.count === 2) return { rank: 6, tiebreak: groups.map(group => group.rank) }
  if (flush && cards.length === 5) return { rank: 5, tiebreak: sorted }
  if (straight) return { rank: 4, tiebreak: [high] }
  if (groups[0].count === 3) return { rank: 3, tiebreak: groups.map(group => group.rank) }
  if (groups[0].count === 2 && groups[1]?.count === 2) {
    const pairs = groups.filter(group => group.count === 2).map(group => group.rank).sort((a, b) => b - a)
    return { rank: 2, tiebreak: [...pairs, groups.find(group => group.count === 1)!.rank] }
  }
  if (groups[0].count === 2) return { rank: 1, tiebreak: groups.map(group => group.rank) }
  return { rank: 0, tiebreak: sorted }
}
function bestFive(cards: PlayingCard[]) {
  if (cards.length <= 5) return {cards,score:pokerScore(cards)}
  let best: {cards:PlayingCard[];score:ReturnType<typeof pokerScore>} | undefined
  for (let a = 0; a < cards.length - 4; a++) for (let b = a + 1; b < cards.length - 3; b++)
    for (let c = b + 1; c < cards.length - 2; c++) for (let d = c + 1; d < cards.length - 1; d++)
      for (let e = d + 1; e < cards.length; e++) {
        const hand = [cards[a], cards[b], cards[c], cards[d], cards[e]]
        const score = pokerScore(hand)
        if (!best || compareScores(score, best.score) > 0) best = {cards:hand,score}
      }
  return best!
}
export function bestPoker(cards:PlayingCard[]) {
  return bestFive(cards).score
}
export function madeCards(cards:PlayingCard[]) {
  const best=bestFive(cards)
  const rank=best.score.rank
  if (rank===0) return new Set<PlayingCard>()
  if ([1,2,3,7].includes(rank)) return new Set(best.cards.filter(c=>best.cards.some(other=>other!==c && c.rank===other.rank)))
  return new Set(best.cards)
}
export function compareScores(left: ReturnType<typeof pokerScore>, right: ReturnType<typeof pokerScore>) {
  if (left.rank !== right.rank) return Math.sign(left.rank - right.rank)
  for (let i = 0; i < left.tiebreak.length; i++) if (left.tiebreak[i] !== right.tiebreak[i]) return Math.sign(left.tiebreak[i] - right.tiebreak[i])
  return 0
}

// Calculate only from the player's own cards and the face-up community cards.
export function possibleRanks(cards:PlayingCard[]) {
  const ranks = new Set<number>()
  if (cards.length!==5 && cards.length!==6) return ranks
  const current = bestPoker(cards).rank
  for (const suit of ['♣','♦','♥','♠'] as const) {
    for (let rank=2;rank<=14;rank++) {
      if (cards.some(c=>c.rank===rank && c.suit===suit)) continue
      const next = bestPoker([...cards,{rank,suit}]).rank
      if (next>current) ranks.add(next)
    }
  }
  return ranks
}
