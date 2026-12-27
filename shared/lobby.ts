import { tradeLabels } from './roomSettings.ts'
import type { Badge } from './community.ts'
import type { BotMeta } from './bots.ts'
import type { TokenId } from './city.ts'
import { money } from './money.ts'
import { defaultArcadeRules, defaultRules, modeLabels, type GameMode, type LobbyInfo } from './protocol.ts'

export const homeModeOrder = [
  'board',
  'durak',
  'poker',
  'blackjack',
  'miner',
  'roulette',
  'cups',
] as const satisfies readonly GameMode[]

export function isSoloMode(mode: GameMode): mode is 'miner' | 'cups' {
  return mode === 'miner' || mode === 'cups'
}

export const modeSubtitles: Record<GameMode, { subtitle: string; playersLabel: string }> = {
  board: { subtitle: 'Міське поле, компанії та аукціони', playersLabel: '2–6 гравців' },
  durak: { subtitle: 'Підкидний, перевідний і шулери', playersLabel: '2–6 гравців' },
  poker: { subtitle: 'Техаський холдем на фішки', playersLabel: '2–6 гравців' },
  blackjack: { subtitle: 'Зберіть до 21 очка проти столу', playersLabel: '2–6 гравців' },
  miner: { subtitle: 'Поле 5×5 і зростаючий множник', playersLabel: 'Соло' },
  roulette: { subtitle: 'Європейське колесо й зелений 0', playersLabel: '1–6 гравців' },
  cups: { subtitle: 'Три стаканчики й золота монетка', playersLabel: 'Соло' },
}

export type LobbyPlayerInfo = {
  name: string
  color: number
  token: TokenId
  online: boolean
  host?: boolean
  ready?: boolean
  modes: GameMode[]
  badge?: Badge
  bot?: BotMeta
}

export function primaryLobbyMode(room: Pick<LobbyInfo, 'modes'>): GameMode {
  return room.modes[0] ?? 'board'
}

export function formatLobbyRules(room: Pick<LobbyInfo, 'rules' | 'arcadeRules'>, mode: GameMode): string[] {
  const rules = room.rules ?? defaultRules
  const arcade = room.arcadeRules ?? defaultArcadeRules

  switch (mode) {
    case 'durak':
      return [
        arcade.durakMode === 'transfer' ? 'Перевідний' : 'Підкидний',
        `${arcade.durakDeck} ${arcade.durakDeck === 36 ? 'карт' : 'карти'}`,
        arcade.durakCheaters ? 'З шулерами' : 'Без шулерів',
      ]
    case 'poker':
      return [
        `Блайнди ${arcade.pokerBlind}/${arcade.pokerBlind * 2} фішок`,
        'Хід 60 с',
      ]
    case 'blackjack':
      return [
        `${arcade.blackjackDecks} ${arcade.blackjackDecks === 1 ? 'колода' : arcade.blackjackDecks === 4 ? 'колоди' : 'колод'}`,
        'До 21 очка',
      ]
    case 'miner':
      return [
        `${arcade.minerDefaultMines} ${arcade.minerDefaultMines === 1 ? 'міна' : arcade.minerDefaultMines === 3 ? 'міни' : 'мін'}`,
        'Поле 5×5',
      ]
    case 'roulette':
      return ['37 секторів · зелений 0', 'Виплата до ×36']
    case 'cups':
      return ['3 стаканчики', 'Виплата ×3']
    case 'board':
      return [
        `Старт ${money(rules.startCash)}`,
        `Хід ${rules.turnSeconds} с`,
        rules.auctions ? `Аукціон ${rules.auctionSeconds} с` : 'Без аукціонів',
        ...(rules.parkPot ? ['Казино-банк'] : []),
        ...(!rules.evenBuilding ? ['Вільна забудова'] : []),
        ...(!rules.roulette ? ['Без рулетки'] : []),
        ...(rules.trading && rules.trading !== 'open' ? [tradeLabels[rules.trading]] : []),
        ...(rules.miniGames === false ? ['Без мініігор'] : []),
      ]
  }
}

export type LobbyModeGroup = {
  mode: GameMode
  rooms: LobbyInfo[]
  seats: number
}

function normalizeQuery(value: string) {
  return value.trim().toLocaleLowerCase('uk-UA').replace(/\s+/g, '')
}

function matchesLobby(room: LobbyInfo, mode: GameMode, needle: string) {
  if (!needle) return true
  const playerNames = room.players?.map(player => player.name).join('') ?? ''
  const modeNames = (room.modes.length ? room.modes : [mode]).map(item => modeLabels[item]).join('')
  const ruleText = formatLobbyRules(room, mode).join('')
  const haystack = `${room.host}${room.code}${playerNames}${modeNames}${ruleText}`
  return normalizeQuery(haystack).includes(needle)
}

export function isWatchOnly(room: LobbyInfo) {
  return room.playing || room.seats >= (room.rules?.maxPlayers ?? 6)
}

export function groupLobbiesByMode(
  rooms: readonly LobbyInfo[],
  options?: { preferredMode?: GameMode; filterMode?: GameMode | 'all'; query?: string },
): LobbyModeGroup[] {
  const needle = normalizeQuery(options?.query ?? '')
  const filterMode = options?.filterMode ?? 'all'
  const preferredMode = options?.preferredMode
  const buckets = new Map<GameMode, LobbyInfo[]>()

  const push = (mode: GameMode, room: LobbyInfo) => {
    const list = buckets.get(mode)
    if (list) list.push(room)
    else buckets.set(mode, [room])
  }

  for (const room of rooms) {
    if (filterMode !== 'all') {
      const roomModes = room.modes.length ? room.modes : ['board']
      if (!roomModes.includes(filterMode)) continue
      if (!matchesLobby(room, filterMode, needle)) continue
      push(filterMode, room)
      continue
    }
    const mode = primaryLobbyMode(room)
    if (!matchesLobby(room, mode, needle)) continue
    push(mode, room)
  }

  const orderedModes = preferredMode
    ? [preferredMode, ...homeModeOrder.filter(mode => mode !== preferredMode)]
    : [...homeModeOrder]

  const groups: LobbyModeGroup[] = []
  for (const mode of orderedModes) {
    const list = buckets.get(mode)
    if (!list?.length) continue
    list.sort((a, b) =>
      Number(isWatchOnly(a)) - Number(isWatchOnly(b))
      || b.seats - a.seats
      || a.code.localeCompare(b.code),
    )
    groups.push({
      mode,
      rooms: list,
      seats: list.reduce((sum, room) => sum + room.seats, 0),
    })
  }
  return groups
}

export function countModeActivity(
  rooms: readonly LobbyInfo[] | undefined,
): Record<GameMode, { lobbies: number; players: number }> {
  const counts = Object.fromEntries(
    homeModeOrder.map(mode => [mode, { lobbies: 0, players: 0 }]),
  ) as Record<GameMode, { lobbies: number; players: number }>

  for (const room of rooms ?? []) {
    const mode = primaryLobbyMode(room)
    counts[mode].lobbies += 1
    counts[mode].players += room.seats
  }
  return counts
}

export type EntryView = 'home' | 'mode'

export function isGameMode(value: string | null | undefined): value is GameMode {
  return typeof value === 'string' && (homeModeOrder as readonly string[]).includes(value)
}

function entryParams(search: string) {
  const queryIndex = search.indexOf('?')
  const query = queryIndex >= 0 ? search.slice(queryIndex + 1) : search.replace(/^\?/, '')
  return new URLSearchParams(query)
}

export function parseEntryRoute(search: string): { view: EntryView; gameMode: GameMode; hasRoomCode: boolean } {
  const params = entryParams(search)
  const roomCode = params.get('room')?.trim().toUpperCase() ?? ''
  const hasRoomCode = roomCode.length > 0
  const rawGame = params.get('game')?.trim()
  const validGame = isGameMode(rawGame) ? rawGame : undefined
  if (hasRoomCode) return { view: 'mode', gameMode: validGame ?? 'board', hasRoomCode: true }
  if (validGame) return { view: 'mode', gameMode: validGame, hasRoomCode: false }
  return { view: 'home', gameMode: 'board', hasRoomCode: false }
}

export function buildEntrySearch(search: string, state: { view: EntryView; gameMode: GameMode }): string {
  const params = entryParams(search)
  if (state.view === 'home') {
    params.delete('game')
    params.delete('room')
    params.delete('watch')
  } else {
    params.set('game', state.gameMode)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}
