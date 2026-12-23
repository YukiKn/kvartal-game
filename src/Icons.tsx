import {
  Banknote, Bike, Coffee, Crown, Dice5, Flag, Flame, Gift, Landmark, Rocket,
  ShieldAlert, Ticket, TramFront,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { createContext, useContext, type CSSProperties } from 'react'
import { destinations, landmarks, type BoardMap } from './boardMaps.ts'
import './boardMaps.css'
import type { Cell } from '../shared/board.ts'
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

export const MapContext = createContext<BoardMap>('local')

export function useCities() {
  return destinations[useContext(MapContext)]
}

export function CellIcon({ cell, size }: { cell: Cell; size?: number }) {
  const map = useContext(MapContext)
  if ('price' in cell) {
    const city = destinations[map][cell.id]
    if (city) {
      const [name, landmark] = city
      return <span className="company-mark city-print" data-map={map} role="img" aria-label={name}
        style={{ '--mark-size': (size ?? 28)+'px', '--letters': name.length } as CSSProperties}>
        <svg viewBox="0 0 80 44" preserveAspectRatio="xMidYMax meet">
          <circle cx={cell.id%2 ? 62 : 18} cy="14" r="11" fill="var(--sun)" />
          <path fill="var(--hills)" d={cell.id%3 ? 'M-120 32 -9 24 18 17 52 34 90 16 200 26V44H-120Z' : 'M-120 25 -19 17 30 32 61 15 98 33 200 22V44H-120Z'}/>
          <path d={landmarks[landmark]} fill="var(--silhouette)" fillRule="evenodd"/>
          <path d="M-120 40H200V44H-120Z" fill="var(--silhouette)"/>
        </svg>
        <span>{name}</span>
      </span>
    }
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
}
export const tokenNames: Record<TokenId, string> = {
  tram: 'Трамвай', bike: 'Велосипед', coffee: 'Кава', flame: 'Полум’я', rocket: 'Ракета', crown: 'Корона',
}
export function TokenIcon({ token, size }: { token: TokenId; size?: number }) {
  const Icon = pieces[token] ?? pieces.tram
  return <Icon size={size} strokeWidth={2.15} aria-hidden="true" />
}
