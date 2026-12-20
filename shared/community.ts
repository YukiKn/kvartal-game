export const avatars = ['tram','spade','dice','gem','crown','cat','rocket','star'] as const
export const tones = ['pine','ocean','brick','honey','slate','berry'] as const
export type Tone = typeof tones[number]
export type Tag = { name: string; tone: Tone }
export type Style = { avatar: typeof avatars[number]; tone: Tone; bio: string }
export type Badge = Pick<Style,'avatar'|'tone'> & { profileId?:string; photo?:string|null; tags:Tag[] }
export type CommunityEvent = 'profiles'|'chat'|'direct'|'direct-new'|'direct-read'|'presence'
export type Member = Style & Badge & {
  online?:boolean
  id: string; username: string; admin: boolean; owner: boolean
}
export type PlayerProfile = Member & {
  stats: { game: string; played: number; wins: number }[]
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
