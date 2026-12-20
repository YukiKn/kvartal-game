import { Cat, Crown, Dice5, Gem, Rocket, Spade, Star, TramFront } from 'lucide-react'
import type { Badge } from '../shared/community.ts'

export const icons = {tram:TramFront,spade:Spade,dice:Dice5,gem:Gem,crown:Crown,cat:Cat,rocket:Rocket,star:Star}
export function Avatar({profile,preview,onClick,label}:{profile:Pick<Badge,'avatar'|'tone'|'photo'>;preview?:string;onClick?:()=>void;label?:string}){
  const Icon=icons[profile.avatar]??TramFront
  const src=preview || (profile.photo?'/api/avatars/'+profile.photo:'')
  const content=src?<img alt="" src={src}/>:<Icon aria-hidden="true"/>
  return onClick?<button type="button" className="member-icon member-icon-button" data-tone={profile.tone} aria-label={label??'Відкрити профіль'} title={label??'Відкрити профіль'} onClick={onClick}>{content}</button>
    :<span className="member-icon" data-tone={profile.tone}>{content}</span>
}
export function Tags({badge}:{badge?:Badge}){
  return badge?.tags.length?<span className="game-tags">{badge.tags.map(t=>
    <span key={t.name} title={t.name} data-tone={t.tone} className="member-tag">{t.name}</span>)}</span>:null
}
export function SeatBadge({badge,name,onProfile}:{badge?:Badge;name:string;onProfile?:(id:string)=>void}){
  return badge?<span className="seat-badge"><Avatar profile={badge} onClick={badge.profileId&&onProfile?()=>onProfile(badge.profileId!):undefined} label={'Відкрити профіль '+name}/><Tags badge={badge}/></span>:null
}
