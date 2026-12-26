export const tokenIds = ['tram', 'bike', 'coffee', 'flame', 'rocket', 'crown',
  'car', 'plane', 'ship', 'anchor', 'gem', 'cat', 'dog', 'guitar'] as const
export type TokenId = typeof tokenIds[number]

export const wheelOrder = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26] as const
export const rouletteColors = ['red', 'black', 'green'] as const
export type RouletteColor = typeof rouletteColors[number]
export const rouletteNames: Record<RouletteColor, string> = { red: 'Червоний', black: 'Чорний', green: 'Зелений' }
const reds = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
export function rouletteColor(number: number): RouletteColor {
  return number === 0 ? 'green' : reds.has(number) ? 'red' : 'black'
}
export const rouletteMaximum = 500
export const rouletteChancePercent = 10
