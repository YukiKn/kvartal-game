import { Cat, Crown, Dice5, Gem, Rocket, Spade, Star, TramFront } from 'lucide-react'
import { isPortraitAvatar, type Badge } from '../shared/community.ts'
import { AvatarPortrait } from './AvatarPortraits.tsx'

export const icons = { tram: TramFront, spade: Spade, dice: Dice5, gem: Gem, crown: Crown, cat: Cat, rocket: Rocket, star: Star }

export function Avatar({ profile, preview, onClick, label }: {
  profile: Pick<Badge, 'avatar' | 'tone' | 'photo'>
  preview?: string
  onClick?: () => void
  label?: string
}) {
  const hasPhoto = Boolean(preview || profile.photo)
  const isPortrait = !hasPhoto && isPortraitAvatar(profile.avatar)
  const src = preview || (profile.photo ? '/api/avatars/' + profile.photo : '')
  const Icon = (icons as Record<string, typeof TramFront>)[profile.avatar] ?? TramFront
  const content = hasPhoto
    ? <img alt="" src={src} />
    : isPortraitAvatar(profile.avatar)
      ? <AvatarPortrait id={profile.avatar} />
      : <Icon aria-hidden="true" />
  const className = 'member-icon' + (isPortrait ? ' is-portrait' : '') + (onClick ? ' member-icon-button' : '')
  return onClick
    ? <button type="button" className={className} data-tone={profile.tone} aria-label={label ?? 'Відкрити профіль'} title={label ?? 'Відкрити профіль'} onClick={onClick}>{content}</button>
    : <span className={className} data-tone={profile.tone}>{content}</span>
}

export function Tags({ badge }: { badge?: Badge }) {
  return badge?.tags.length
    ? <span className="game-tags">{badge.tags.map(t =>
        <span key={t.name} title={t.name} data-tone={t.tone} className="member-tag">{t.name}</span>)}</span>
    : null
}

export function SeatBadge({ badge, name, onProfile }: { badge?: Badge; name: string; onProfile?: (id: string) => void }) {
  return badge
    ? <span className="seat-badge"><Avatar profile={badge} onClick={badge.profileId && onProfile ? () => onProfile(badge.profileId!) : undefined} label={'Відкрити профіль ' + name} /><Tags badge={badge} /></span>
    : null
}
