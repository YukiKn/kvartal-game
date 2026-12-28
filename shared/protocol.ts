import type { StickerId } from './community.ts'
import type { RouletteColor, TokenId } from './city.ts'
import type { z } from 'zod'
import type { rulesSchema, actionSchema } from './validation.ts'
import type { CupsGameState, CupsRoundState, CupsRoundView } from './cups.ts'
import type { BotMeta } from './bots.ts'
export type { CupIndex, CupSwap, CupsAction, CupsGameState, CupsRoundState, CupsRoundView, CupsTurn } from './cups.ts'
export type { LobbyPlayerInfo } from './lobby.ts'
export type { BotDifficulty, BotMeta, BotProfile, BotSpec } from './bots.ts'

export type Rules = z.infer<typeof rulesSchema>
export type Action = z.infer<typeof actionSchema>
// Keep the initial lap payment at or below the classic rate in newly configured rooms.
export const maxLobbySalary = 200
export const defaultRules: Rules = {
  startCash: 1500, salary: maxLobbySalary, turnSeconds: 90, auctionSeconds: 25,
  auctions: true, parkPot: false, evenBuilding: true, roulette: true,
  maxPlayers: 6, trading: 'open', miniGames: true, allowSpectators: true,
}
export type ArcadeRules = {
  durakDeck: 24 | 36 | 52
  durakMode: 'throw-in' | 'transfer'
  durakCheaters: boolean
  pokerBlind: 1 | 2 | 5
  blackjackDecks: 1 | 4 | 6
  minerDefaultMines: 1 | 3 | 5
}
export const defaultArcadeRules: ArcadeRules = {
  durakDeck: 36, durakMode: 'throw-in', durakCheaters: false,
  pokerBlind: 1, blackjackDecks: 1, minerDefaultMines: 3,
}

export type Player = {
  id: string; name: string; color: number; token: TokenId; ready: boolean; position: number
  cash: number; jailed: boolean; jailAttempts: number; passes: number[]; bankrupt: boolean; estateFees: number; lapsCompleted?: number; withdrawn?: boolean
  accountId?: string | null
  bot?: BotMeta
}
export type Phase = 'roll' | 'draw' | 'roulette' | 'buy' | 'manage' | 'auction' | 'debt'
export type Deck = 0 | 1
export type RevealedCard = { id: number; roll: number; deck: Deck; title: string; detail: string; player: string }
export type RouletteResult = {
  id: number; player: string; number: number; color: RouletteColor; bet: RouletteColor; stake: number; payout: number
}
export type Asset = { owner: string; level: number; mortgaged: boolean; mortgagedAtTurn?: number; mortgageReleaseTurn?: number }
export type Auction = { cell: number; price: number; leader: string | null; passed: string[] }
export type Debt = { amount: number; to: string | null; reason: string; after: 'land' | 'move' | 'manage'; steps?: number }
export type RentCharge = { cell: number; payer: string; owner: string; amount: number; paid: boolean }
export type Bundle = { cash: number; cells: number[]; passes: number }
export type Trade = { id: string; from: string; to: string; offer: Bundle; want: Bundle; revision?: number; assetQuote?: string }
export type Entry = { id: number; at: number; text: string; kind: 'game' | 'money' | 'roll' | 'room' }
export type Message = { sticker?: StickerId; id: number; at: number; name: string; color: number | null; text: string }
export type RoomState = {
  version?: number
  commandVersions?: Record<string, number>
  settingsRevision?: number
  settingsNotice?: string
  grantRevision?: number
  code: string; host: string; rules: Rules; status: 'lobby' | 'playing' | 'finished'
  listed?: boolean; registeredOnly?: boolean; passwordHash?: string; arcadeRules?: ArcadeRules
  players: Player[]; turn: number; round: number; turnNumber?: number; phase: Phase; deadline: number | null
  dice: [number, number] | null; roller: string | null; rollNumber: number; doubles: number; extra: boolean
  assets: Record<number, Asset>; auction: Auction | null; debt: Debt | null
  rentCharge: RentCharge | null; builtThisTurn: boolean
  tradeHint?: { turn: number; cells: number[] }
  trades: Trade[]; pot: number; winner: string | null; estateAuction: number[]
  logs: Entry[]; chat: Message[]; sequence: number
  pendingDeck: Deck | null; card: RevealedCard | null
  roulette: RouletteResult | null; rouletteUsed: boolean
  decks: [number[], number[]]; movement: { serial: number; player: string; path: number[] } | null
  blackjack?: PokerTable
  poker?: PokerTable
  durak?: DurakTable
  cardGames?: Record<string, CardGameState>
  rouletteGame?: RouletteGameState
  cupsGame?: CupsGameState
}
export type PlayingCard = { rank: number; suit: '♠' | '♥' | '♦' | '♣' }
export const modeLabels = {board:'Квартал',durak:'Дурень',poker:'Покер',blackjack:'Блекджек',miner:'Мінер',roulette:'Рулетка',cups:'Стаканчики'} as const
export type GameMode = keyof typeof modeLabels
export type LobbyInfo = {
  badge?:import('./community.ts').Badge
  code: string
  host: string
  modes: GameMode[]
  seats: number
  playing: boolean
  passwordProtected?: boolean
  registeredOnly?: boolean
  players?: import('./lobby.ts').LobbyPlayerInfo[]
  rules?: Rules
  arcadeRules?: ArcadeRules
}
export type DurakSeat = {id:string; name:string; hand:PlayingCard[]; payout:number; won?:boolean}
export type DurakHand = {
  seats:DurakSeat[]; deck:PlayingCard[]; trump:PlayingCard['suit']; piles:PlayingCard[][]
  discard:PlayingCard[]; attacker:number; defender:number; turn:number; limit:number
  taking:boolean; passed:number[]; positions?:string[]; revision:string; deadline:number|null; message:string; bet:number
  mode?: 'throw-in' | 'transfer'; deckSize?: 24 | 36 | 52; cheaters?: boolean
  cheatUses?: Record<string, number>; cheatBlocked?: string[]; pendingCheat?: {by:string; until:number; card:PlayingCard; defending:boolean}
}
export type DurakTable = {waiting:PokerTable['waiting'];hand?:DurakHand}
export type DurakView = {
  waiting:PokerTable['waiting']
  hand?: Omit<DurakHand,'seats'|'deck'|'discard'|'passed'|'positions'|'pendingCheat'> & {
    checking:boolean
    seats:(DurakSeat & {count:number})[]; deckCount:number; bottom?:PlayingCard; discardCount:number
  }
}
export type PokerSeat = {
  id: string; name: string; hand: PlayingCard[]; stack: number; total: number; street: number
  folded: boolean; actedAt: number | null; payout: number; action: string; won?:boolean
}
export type PokerHand = {
  seats: PokerSeat[]; button: number; board: PlayingCard[]; revealed: number; price: number; minRaise: number
  turn: number; deadline: number | null; revision: string; message: string; showdown: boolean
}
export type PokerTable = { waiting: { id: string; buy: number }[]; hand?: PokerHand }
export type PokerView = {
  waiting: PokerTable['waiting']
  hand?: Omit<PokerHand, 'seats'> & { seats: (PokerSeat & {rank?: number})[]; canRaise: boolean }
}
export type MinerTurn = {
  id: number; bet: number; mines: number; opened: number; multiplier: number; payout: number
  status: 'won' | 'lost'; at: number
}
export type CardGameState = {
  balance: number
  miner?: { bet:number; mines:number[]; safe:number[]; status:'playing'|'won'|'lost'; payout:number; revision:string; hit?:number }
  minerHistory?: MinerTurn[]
  cups?: CupsRoundState
}
export type SoloView = {
  commandVersion?: number
  game: CardGameView
  cupsGame?: CupsGameState
  unlockedAchievements?: string[]
}
export type RouletteWager = { player: string; stake: number; pick: import('../server/roulette.ts').RoulettePick }
export type RoulettePayment = {
  player: string; kind: 'number'|'color'|'parity'|'dozen'
  value: string; stake: number; payout: number
}
export type RouletteSpin = { id: number; number: number; color: RouletteColor; at: number; results: RoulettePayment[] }
export type RouletteGameState = {
  serial: number; history: RouletteSpin[]
  pending?: { opensAt?: number; deadline: number; bets: RouletteWager[] }
}
export type CardGameView = Omit<CardGameState, 'miner' | 'cups'> & {
  miner?: Omit<NonNullable<CardGameState['miner']>,'mines'> & {count:number; mines?:number[]}
  cups?: CupsRoundView
}
export type PublicRoom = Omit<RoomState, 'commandVersions' | 'decks' | 'sequence' | 'players' | 'cardGames' | 'poker' | 'blackjack' | 'durak' | 'passwordHash' | 'rouletteGame'> & {
  rouletteGame?: Omit<RouletteGameState, 'pending'> & {
    pending?: { opensAt?: number; deadline: number; bets: (RouletteWager | { player: string })[] }
  }
  players: (Omit<Player, 'passes'|'accountId'> & { badge?:import('./community.ts').Badge; passes: number; online: boolean; modes: GameMode[] })[]
  deckCounts: [number, number]
  spectators: number; viewers:{name:string; mode:GameMode}[]
  passwordProtected: boolean
}
export const roomCommands = new Set(['action','listing','arcadeRules','cardAction','poker','blackjack','durak','roulette','cups','chat','leave'])
export type Session = { code: string; token: string; playerId: string | null }
export type Snapshot = { commandVersion?: number; durak?:DurakView; blackjack?: PokerView; poker?: PokerView; room: PublicRoom; you: string | null; serverTime: number; cardGame?: CardGameView; balances?: Record<string, number> }
export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

