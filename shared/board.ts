import type { Asset, RentCharge } from './protocol.ts'
import { money, toCrowns } from './money.ts'
export { money } from './money.ts'

export const groups = {
  brick: ['Смаки України', '#c7634e', 50],
  sky: ['Заклади Львова', '#317d96', 50],
  rose: ['Музика і сцена', '#985a73', 100],
  amber: ['Крамниці', '#c18e2f', 100],
  red: ['Таксі', '#b94e43', 150],
  gold: ['Банки', '#947b38', 150],
  teal: ['Мобільний зв’язок', '#36816f', 200],
  blue: ['Освіта', '#3f6691', 200],
} as const
export type Group = keyof typeof groups
export type Property = {
  kind: 'street' | 'station' | 'utility'
  name: string
  label?: string
  price: number
  group?: Group
  rents?: [number, number, number, number, number, number]
}
export type Special = {
  kind: 'start' | 'chance' | 'civic' | 'tax' | 'jail' | 'casino' | 'arrest'
  name: string
  amount?: number
}
export type Cell = (Property | Special) & { id: number }
const street = (name: string, group: Group, price: number, rents: NonNullable<Property['rents']>, label?: string): Property =>
  ({ kind: 'street', name, label, group, price, rents })
const station = (name: string, label?: string): Property => ({ kind: 'station', name, label, price: 200 })
const utility = (name: string, label?: string): Property => ({ kind: 'utility', name, label, price: 150 })
const chance = { kind: 'chance', name: 'Шанс' } as const
const civic = { kind: 'civic', name: 'Міський фонд' } as const

const cells: (Property | Special)[] = [
  { kind: 'start', name: 'Старт' },
  street('Вареники ТУТ', 'brick', 60, [6, 20, 40, 70, 105, 150]),
  civic,
  street('Галя Балувана', 'brick', 60, [8, 24, 48, 80, 120, 170]),
  { kind: 'tax', name: 'Міський збір', amount: 200 },
  station('Дія'),
  street('100 r.a.d.s. bar', 'sky', 100, [6, 30, 60, 100, 150, 210]),
  chance,
  street('Бра Кабанос', 'sky', 100, [12, 30, 60, 100, 150, 210]),
  street('Добрий друг', 'sky', 120, [15, 40, 70, 115, 170, 235]),
  { kind: 'jail', name: 'В’язниця' },
  street('Клуб Нульовий', 'rose', 140, [18, 45, 85, 140, 205, 285]),
  utility('Планета Кіно'),
  street('Atlas Weekend', 'rose', 140, [18, 45, 85, 140, 205, 285]),
  street('!FEST', 'rose', 160, [21, 52, 98, 155, 225, 310]),
  station('Резерв+'),
  street('Сільпо', 'amber', 180, [24, 58, 110, 175, 250, 340]),
  civic,
  street('АТБ', 'amber', 180, [24, 58, 110, 175, 250, 340]),
  street('NOVUS', 'amber', 200, [28, 66, 120, 190, 275, 370]),
  { kind: 'casino', name: 'Казино' },
  street('Bolt', 'red', 220, [32, 75, 135, 210, 300, 400]),
  chance,
  street('Uklon', 'red', 220, [32, 75, 135, 210, 300, 400]),
  street('Таксі 838', 'red', 240, [36, 82, 150, 230, 325, 435]),
  station('Helsi'),
  street('monobank', 'gold', 260, [40, 90, 165, 250, 350, 470]),
  street('ПриватБанк', 'gold', 260, [40, 90, 165, 250, 350, 470], 'Приват Банк'),
  utility('Мультиплекс'),
  street('Ощадбанк', 'gold', 280, [44, 100, 180, 270, 380, 510]),
  { kind: 'arrest', name: 'До в’язниці' },
  street('Київстар', 'teal', 300, [48, 110, 195, 295, 410, 550]),
  street('Vodafone', 'teal', 320, [54, 122, 215, 320, 445, 590]),
  civic,
  street('lifecell', 'teal', 300, [48, 110, 195, 295, 410, 550]),
  station('ЄОселя'),
  chance,
  street('Український католицький університет', 'blue', 350, [60, 135, 235, 350, 485, 640], 'УКУ'),
  { kind: 'tax', name: 'Збір з розкоші', amount: 100 },
  street('KSE', 'blue', 400, [70, 155, 260, 390, 540, 720]),
]
export const board: Cell[] = cells.map((cell, id) => ({ ...cell, id }))
export const properties = board.filter((cell): cell is Property & { id: number } => 'price' in cell)
export const colors = ['#d5a32f', '#3f865e', '#4c779e', '#bc5a4a', '#816a8b', '#2f8a82'] as const

export function houseCost(cell: Property & { id: number }) {
  if (cell.kind !== 'street' || !cell.group) return 0
  const withinGroup = properties.filter(item => item.group === cell.group).findIndex(item => item.id === cell.id)
  return groups[cell.group][2] + Math.max(0, withinGroup) * 10
}

export function initialCapital(base: number, count: number, seat: number) {
  return count === 4 ? base + (2 * seat - 3) * 5 : base
}

export function lapBonus(salary: number, lap: number) {
  return lap >= 30 ? 0 : lap >= 15 ? Math.min(100, salary) : salary
}

export function mortgageDurationTurns(activePlayers: number) {
  return Math.max(6, 2 * activePlayers)
}

export function mortgageTurnsRemaining(asset: Asset, turnNumber = 0) {
  if (!asset.mortgaged) return 0
  if (asset.mortgageReleaseTurn === undefined) return 6 // Legacy saves without a release turn
  const releaseTurn = asset.mortgageReleaseTurn
  const stillInMortgageTurn = asset.mortgagedAtTurn === turnNumber
  return Math.max(0, releaseTurn - turnNumber - Number(stillInMortgageTurn))
}

export function turnCountLabel(turns: number) {
  const lastTwo = turns % 100
  const last = turns % 10
  const word = lastTwo >= 11 && lastTwo <= 14 ? 'ходів'
    : last === 1 ? 'хід' : last >= 2 && last <= 4 ? 'ходи' : 'ходів'
  return `${turns} ${word}`
}

export const stationRents = [25, 50, 80, 100] as const
export const utilityRates = [4, 8] as const
export const groupRentMultiplier = 2
export const cardUtilityRate = 10
export const developmentLevels = ['Без забудови', '1 будинок', '2 будинки', '3 будинки', '4 будинки', 'Готель'] as const

export function rentRate(cell: Property & { id: number }, assets: Record<number, Asset>, premium = false) {
  const asset = assets[cell.id]
  if (!asset || asset.mortgaged) return { basis: 'fixed', rate: 0 } as const
  const operating = (id: number) => assets[id]?.owner === asset.owner && !assets[id].mortgaged

  if (cell.kind === 'street') {
    const fullGroup = properties.every(item => item.group !== cell.group || operating(item.id))
    const groupBoost = asset.level === 0 && fullGroup ? groupRentMultiplier : 1
    return { basis: 'fixed', rate: cell.rents![asset.level] * groupBoost } as const
  }
  const count = properties.filter(item => item.kind === cell.kind && operating(item.id)).length
  if (cell.kind === 'station') {
    return { basis: 'fixed', rate: stationRents[count - 1] * (premium ? 2 : 1) } as const
  }
  return { basis: 'dice', rate: (premium ? cardUtilityRate : utilityRates[count - 1]) } as const
}

export function rentLabel(rent: ReturnType<typeof rentRate>) {
  return rent.basis === 'dice' ? `${toCrowns(rent.rate * 2)}–${money(rent.rate * 12)}` : money(rent.rate)
}

export function rentChargeLabel(charge: RentCharge) {
  if (!charge.amount) return 'Оренда не стягується'
  return charge.paid ? 'Оренду сплачено' : 'Оренда до сплати'
}

export function minimumBid(cell: Cell, currentBid: number) {
  const reserve = 'price' in cell ? Math.floor(cell.price / 2) : 1
  return Math.max(reserve, currentBid + 1)
}

export function boardCoordinates(index: number): [number, number] {
  if (index <= 10) return [index, 0]
  if (index <= 20) return [10, index - 10]
  if (index <= 30) return [30 - index, 10]
  return [0, 40 - index]
}

export function canMortgage(cell: Property & { id: number }, assets: Record<number, Asset>) {
  const asset = assets[cell.id]
  return Boolean(asset && !asset.mortgaged && !asset.level && (!cell.group ||
    !properties.some(item => item.group === cell.group && assets[item.id]?.level)))
}
