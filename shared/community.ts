export const iconAvatars = ['tram','spade','dice','gem','crown','cat','rocket','star'] as const
export const portraitAvatars = [
  'portrait-fox', 'portrait-lion', 'portrait-joker', 'portrait-queen',
  'portrait-cybercat', 'portrait-magnate', 'portrait-owl', 'portrait-dragon',
  'portrait-astronaut', 'portrait-samurai', 'portrait-detective', 'portrait-phantom',
] as const
export const avatars = [...iconAvatars, ...portraitAvatars] as const
export type AvatarId = typeof avatars[number]
export type PortraitAvatarId = typeof portraitAvatars[number]
export function isPortraitAvatar(value: string): value is PortraitAvatarId {
  return (portraitAvatars as readonly string[]).includes(value)
}
export const tones = ['pine','ocean','brick','honey','slate','berry','indigo','emerald','violet','crimson'] as const
export type Tone = typeof tones[number]
export type Tag = { name: string; tone: Tone }
export type Style = { avatar: AvatarId; tone: Tone; bio: string }
export type Badge = Pick<Style,'avatar'|'tone'> & { profileId?:string; photo?:string|null; tags:Tag[] }
export type CommunityEvent = 'profiles'|'chat'|'direct'|'direct-new'|'direct-read'|'presence'
export type PresenceState = 'offline' | 'online' | 'in-game'
export type PresenceInfo = { state: PresenceState; game?: string }
export type MatchHistoryEntry = { id: string; game: string; won: boolean; opponents: number; playedAt: string }
export type Member = Style & Badge & {
  online?:boolean
  activity?: PresenceInfo
  id: string; username: string; admin: boolean; owner: boolean
}
export type LeaderboardEntry = Member & {
  played: number; wins: number; winRate: number; rank: number
}
export type PlayerProfile = Member & {
  stats: { game: string; played: number; wins: number }[]
  achievements?: import('./achievements.ts').UnlockedAchievement[]
  recentMatches?: MatchHistoryEntry[]
  winStreak?: { current: number; best: number }
  blocked?: boolean
  muted?: boolean
  blockedByPeer?: boolean
  canModerate: boolean
  mutedUntil?: string | null
  relationship: 'pending' | 'incoming' | 'accepted' | null
}
export const stickerIds = ['tram', 'dice', 'clover', 'fire', 'crown', 'cat', 'ace', 'trophy'] as const
export type StickerId = typeof stickerIds[number]
export const stickerLabels: Record<StickerId,string> = {
  tram:'Привіт!', dice:'Зіграємо?', clover:'Удачі!', fire:'Вогонь!',
  crown:'Топ!', cat:'Ой!', ace:'Мій хід!', trophy:'Браво!'
}
export const stickerCaption = (id:StickerId) => 'Наліпка · '+stickerLabels[id]
export type ChatMessage = { id: string; author: Member; body: string; sticker: StickerId | null; created: string }
export type Letter = { id:string; body:string; sticker:StickerId|null; created:string; mine:boolean }
export type Conversation = { peer:Member; latest:Letter; unread:number }
export type Thread = { peer:Member; messages:Letter[] }
export type Feed = { messages: ChatMessage[]; admin: boolean; mutedUntil: string | null }
