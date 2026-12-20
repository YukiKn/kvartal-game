export const avatars = ['tram','spade','dice','gem','crown','cat','rocket','star'] as const
export const tones = ['pine','ocean','brick','honey','slate','berry'] as const
export type Tone = typeof tones[number]
export type Tag = { name: string; tone: Tone }
export type Style = { avatar: typeof avatars[number]; tone: Tone; bio: string }
export type Member = Style & {
  id: string; username: string; admin: boolean; owner: boolean; tags: Tag[]
}
export type PlayerProfile = Member & {
  stats: { game: string; played: number; wins: number }[]
  canModerate: boolean
  mutedUntil?: string | null
  relationship: 'pending' | 'incoming' | 'accepted' | null
}
export type ChatMessage = { id: string; author: Member; body: string; created: string }
export type Feed = { messages: ChatMessage[]; admin: boolean; mutedUntil: string | null }
