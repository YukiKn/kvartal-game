import type { PlayingCard } from './protocol.ts'

export const pokerNames = ['Старша карта', 'Пара', 'Дві пари', 'Трійка', 'Стріт', 'Флеш', 'Фул-хаус', 'Каре', 'Стріт-флеш', 'Роял-флеш']

export function blackjackValue(cards: PlayingCard[]) {
  const base = cards.reduce((sum, card) => sum + (card.rank === 14 ? 1 : Math.min(card.rank, 10)), 0)
  return base <= 11 && cards.some(card => card.rank === 14) ? base + 10 : base
}

export function beats(card: PlayingCard, target: PlayingCard, trump: PlayingCard['suit']) {
  return card.suit === target.suit ? card.rank > target.rank : card.suit === trump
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
