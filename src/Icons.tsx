import {
  Anchor, Banknote, Bike, Car, Cat, Coffee, Crown, Dice5, Dog, Flag, Flame, Gem, Gift, Guitar, Landmark, Plane, Rocket,
  ShieldAlert, Ship, Ticket, TramFront,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { createContext, useContext, type CSSProperties } from 'react'
import { mapBoard, type MapCell } from './boardMaps.ts'
import brandSheet from './map-brands.svg'
import './boardMaps.css'
import type { TokenId } from '../shared/city.ts'

const cellSymbols = {
  start: Flag,
  civic: Gift, chance: Ticket, tax: Banknote, jail: Landmark, casino: Dice5, arrest: ShieldAlert,
}
const officialMarks: Record<number, string> = {
  3: '3-brand.svg', 5: '5-brand.png', 8: '8-brand.png', 9: '9-brand.png', 15: '15-brand.png',
  19: '19-brand.svg', 21: '21-brand.svg', 23: '23-brand.png', 24: '24-brand.png', 25: '25-brand.svg',
  28: '28-brand.svg', 29: '29-brand.png', 32: '32-brand.svg', 34: '34-brand.svg', 35: '35-brand.png', 39: '39-brand.png',
}
const movedCompanyImages: Record<number, number> = { 11: 8, 12: 21, 31: 29 }

export const MapContext = createContext(mapBoard('local'))
export const useBoard = () => useContext(MapContext)

export function CellIcon({ cell, size }: { cell: MapCell; size?: number }) {
  if ('price' in cell) {
    if (cell.logo) return <span className="company-mark map-logo"
      style={size ? { '--mark-size': size + 'px' } as CSSProperties : undefined}>
      <svg role="img" aria-label={cell.name}><use href={brandSheet+'#'+cell.logo}/></svg>
    </span>
    const official = officialMarks[cell.id]
    const imageId = movedCompanyImages[cell.id] ?? cell.id
    const photographic = !official && (imageId === 6 || imageId === 8)
    const markClass = official ? `mark-brand-${cell.id}` : `mark-${imageId}`
    return <span className={`company-mark ${markClass}${photographic ? ' mark-photo' : ''}`}
      style={size ? { '--mark-size': size + 'px' } as CSSProperties : undefined}>
      <img src={`/brands/${official ?? imageId + '.webp'}`} alt="" draggable={false} />
    </span>
  }
  const Icon = cellSymbols[cell.kind]
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />
}
export function LogoFilters() {
  return <svg className="logo-filters" width="0" height="0" aria-hidden="true">
    <defs>
      <filter id="logo-white-transparency" colorInterpolationFilters="sRGB">
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  -.333 -.333 -.334 1 0" />
        <feComponentTransfer><feFuncA type="linear" slope="7" /></feComponentTransfer>
      </filter>
    </defs>
  </svg>
}

const pieces: Record<TokenId, LucideIcon> = {
  tram: TramFront, bike: Bike, coffee: Coffee, flame: Flame, rocket: Rocket, crown: Crown,
  car: Car, plane: Plane, ship: Ship, anchor: Anchor, gem: Gem, cat: Cat, dog: Dog, guitar: Guitar,
}
export const tokenNames: Record<TokenId, string> = {
  tram: 'Трамвай', bike: 'Велосипед', coffee: 'Кава', flame: 'Полум’я', rocket: 'Ракета', crown: 'Корона',
  car: 'Авто', plane: 'Літак', ship: 'Корабель', anchor: 'Якір', gem: 'Діамант', cat: 'Кіт', dog: 'Пес', guitar: 'Гітара',
}
export function TokenIcon({ token, size }: { token: TokenId; size?: number }) {
  const Icon = pieces[token] ?? pieces.tram
  return <Icon size={size} strokeWidth={2.15} aria-hidden="true" />
}
