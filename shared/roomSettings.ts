import { defaultRules, type Rules, type RoomState } from './protocol.ts'

export const presetNames = {
  classic: 'Класична гра', quick: 'Швидка гра', strategy: 'Довга стратегічна гра', custom: 'Користувацький режим',
} as const
export type Preset = keyof typeof presetNames
export const tradeLabels = {
  open: 'Вільні пропозиції', turn: 'Нові пропозиції у свій хід', noDebt: 'Без обмінів під час боргу',
} as const

// The server always receives the concrete rules. Seats and access survive a preset change.
export function applyPreset(id: Preset, previous: Rules): Rules {
  if (id === 'custom') return { ...previous }
  const { maxPlayers, allowSpectators, miniGames } = previous
  const base = { ...defaultRules, maxPlayers, allowSpectators, miniGames }
  if (id === 'quick') return { ...base, turnSeconds: 40, auctionSeconds: 12, trading: 'turn', roulette: false }
  if (id === 'strategy') return { ...base, turnSeconds: 150, auctionSeconds: 45 }
  return base
}
export function detectPreset(rules: Rules): Preset {
  for (const id of ['classic', 'quick', 'strategy'] as const) {
    const preset = applyPreset(id, rules)
    if ((Object.keys(defaultRules) as (keyof Rules)[]).every(key => preset[key] === rules[key])) return id
  }
  return 'custom'
}
export function tradeRestriction(room: Pick<RoomState, 'rules' | 'phase' | 'turn'> & { players: {id: string}[] },
  actor: string, newOffer: boolean) {
  if (room.phase === 'auction') return 'Дочекайтеся завершення аукціону.'
  if (room.rules.trading === 'noDebt' && room.phase === 'debt') return 'Обміни призупинено до погашення боргу.'
  if (room.rules.trading === 'turn' && newOffer && room.players[room.turn]?.id !== actor)
    return 'Запропонувати новий обмін можна у свій хід. Відповідати можна одразу.'
}
