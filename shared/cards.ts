import type { PlayingCard } from './protocol.ts'

export type DurakHandOrder = 'suit' | 'rank' | 'dealt'

export function orderDurakHand(cards: readonly PlayingCard[], trump: PlayingCard['suit'], order: DurakHandOrder = 'suit') {
  const suits: PlayingCard['suit'][] = ['♠', '♥', '♦', '♣']
  return cards.map((card, index) => ({ card, index })).sort((a, b) => {
    if (order === 'dealt') return a.index - b.index
    const aTrump = a.card.suit === trump
    const bTrump = b.card.suit === trump
    if (aTrump !== bTrump) return Number(aTrump) - Number(bTrump)
    if (order === 'rank') return a.card.rank - b.card.rank || suits.indexOf(a.card.suit) - suits.indexOf(b.card.suit)
    return suits.indexOf(a.card.suit) - suits.indexOf(b.card.suit) || a.card.rank - b.card.rank
  })
}

export const pokerNames = ['Старша карта', 'Пара', 'Дві пари', 'Трійка', 'Стріт', 'Флеш', 'Фул-хаус', 'Каре', 'Стріт-флеш', 'Роял-флеш']

export function blackjackValue(cards: PlayingCard[]) {
  const base = cards.reduce((sum, card) => sum + (card.rank === 14 ? 1 : Math.min(card.rank, 10)), 0)
  return base <= 11 && cards.some(card => card.rank === 14) ? base + 10 : base
}

export function beats(card: PlayingCard, target: PlayingCard, trump: PlayingCard['suit']) {
  return card.suit === target.suit ? card.rank > target.rank : card.suit === trump
}

// Prefer a same-suit defence when one card can cover several attacks.
export function defencePair(card: PlayingCard, piles: PlayingCard[][], trump: PlayingCard['suit']) {
  const open = piles.filter(pair => pair.length === 1 && beats(card, pair[0], trump))
  return open.find(pair => pair[0].suit === card.suit) ?? open[0]
}

export function matches(card: PlayingCard, pairs: PlayingCard[][]) {
  return pairs.some(pair => pair.some(item => item.rank === card.rank))
}

// Probability of surviving k distinct choices, inverted. Round down to cents.
export function multiplier(count:number,k:number) {
  let factor = 1
  for (let i=0;i<k;i++) factor *= (25-i)/(25-count-i)
  return Math.floor(factor*100+1e-6)/100
}
export function cashOut(bet:number,count:number,k:number) {
  return Math.floor(bet*multiplier(count,k)+1e-5)
}
