import { Cat, Crown, Dice5, Gem, Rocket, Spade, Star, TramFront } from 'lucide-react'
import type { Badge } from '../shared/community.ts'

export const icons = {tram:TramFront,spade:Spade,dice:Dice5,gem:Gem,crown:Crown,cat:Cat,rocket:Rocket,star:Star}
export function Avatar({profile,preview}:{profile:Pick<Badge,'avatar'|'tone'|'photo'>;preview?:string}){
  const Icon=icons[profile.avatar]??TramFront
  const src=preview || (profile.photo?'/api/avatars/'+profile.photo:'')
  return <span className="member-icon" data-tone={profile.tone}>
    {src?<img alt="" src={src}/>:<Icon aria-hidden="true"/>}
  </span>
}
export function Tags({badge}:{badge?:Badge}){
  return badge?.tags.length?<span className="game-tags">{badge.tags.map(t=>
    <span key={t.name} title={t.name} data-tone={t.tone} className="member-tag">{t.name}</span>)}</span>:null
}
export function SeatBadge({badge}:{badge?:Badge}){
  return badge?<span className="seat-badge"><Avatar profile={badge}/><Tags badge={badge}/></span>:null
}
