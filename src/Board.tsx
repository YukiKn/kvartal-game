import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Dice5, LockKeyhole, Star, X, ZoomIn, ZoomOut } from 'lucide-react'
import { toCrowns } from '../shared/money.ts'
import { boardCoordinates, colors, developmentLevels, groups, money, mortgageTurnsRemaining, rentChargeLabel,
  rentLabel, rentRate, turnCountLabel } from '../shared/board.ts'
import type { Cell } from '../shared/board.ts'
import type { PublicRoom } from '../shared/protocol.ts'
import { CellIcon, TokenIcon, useBoard } from './Icons.tsx'
import { BoardEffects } from './BoardEffects.tsx'
import { ownerInitials } from './ownership.ts'

// Shared by the CSS tracks, the console inset and animated pawn positions.
const cornerPercent = 16
const trackPercent = (100 - 2 * cornerPercent) / 9
const center = (track: number) => track === 0 ? cornerPercent / 2
  : track === 10 ? 100 - cornerPercent / 2 : cornerPercent + (track - .5) * trackPercent
const wideMarks = new Set(['cocacola', 'visa', 'uber', 'ford', 'chevrolet', 'jeep', 'stripe', 'hbo',
  'tesco', 'zara', 'dior', 'zalando', 'revolut', 'wise', 'fujifilm', 'paytm', 'alipay', 'bilibili'])

export function GameBoard({ room, you, select, ownerFocus, clearOwnerFocus, children }: {
  room?: PublicRoom; you?: string | null; select: (cell: Cell) => void
  ownerFocus?: string; clearOwnerFocus: () => void; children?: ReactNode
}) {
  const board = useBoard()
  const players = room?.players
  const movement = room?.movement
  const [animated, setAnimated] = useState<{ id: string; position: number; serial: number }>()
  const [zoomed, setZoomed] = useState(false)
  const previous = useRef<typeof room>(undefined)
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = room
    const alreadyPlayed = last?.movement?.serial === movement?.serial ? last?.movement?.path.length ?? 0 : 0
    const path = movement?.path.slice(alreadyPlayed) ?? []
    const priorPosition = last?.players.find(player => player.id === movement?.player)?.position
    if (!movement || !path.length || priorPosition === undefined || last?.code !== room?.code
      || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAnimated(undefined)
      return
    }
    setAnimated({ id: movement.player, position: priorPosition, serial: movement.serial })
    let step = 0
    const wait = Math.min(145, Math.floor(2200 / path.length))
    const delay = last?.rollNumber !== room?.rollNumber ? 820 : 0
    let interval: ReturnType<typeof setInterval> | undefined
    const start = setTimeout(() => {
      interval = setInterval(() => {
        setAnimated({ id: movement.player, position: path[step++], serial: movement.serial })
        if (step >= path.length) clearInterval(interval)
      }, wait)
    }, delay)
    const clear = setTimeout(() => setAnimated(undefined), delay + wait * (path.length + 1))
    return () => { clearTimeout(start); clearInterval(interval); clearTimeout(clear) }
  }, [room?.code, room?.rollNumber, movement?.serial, movement?.path.length])

  const shown = players?.filter(player => !player.bankrupt) ?? []
  const held = room?.status === 'playing' ? room.players[room.turn] : undefined
  const self = shown.find(player => player.id === you)
  const focusedOwner = shown.find(player => player.id === ownerFocus)
  const focusedCount = room && focusedOwner ? Object.values(room.assets).filter(asset => asset.owner === focusedOwner.id).length : 0
  const position = (player: (typeof shown)[number]) => animated?.id === player.id ? animated.position : player.position
  const landedRent = held && room?.rentCharge?.payer === held.id && position(held) === room.rentCharge.cell
    ? room.rentCharge : null
  return <>
    {focusedOwner && <div className="ownership-focus" role="status"
      style={{ '--owner-color': colors[focusedOwner.color] } as CSSProperties}>
      <span className="owner-monogram" aria-hidden="true">{ownerInitials(focusedOwner.name)}</span>
      <span><b>{focusedOwner.name}</b><small>Виділено компаній · {focusedCount}</small></span>
      <button type="button" onClick={clearOwnerFocus} aria-label="Показати власність усіх гравців" title="Показати всіх"><X size={17} /></button>
    </div>}
    <div style={{ '--board-corner': cornerPercent + '%' } as CSSProperties}
      className={`board-shell${children ? ' board-play' : ''}${room?.status === 'lobby' ? ' board-lobby' : ''}${zoomed ? ' board-zoom' : ''}`}>
    <div className="board-viewport"><div className="board" aria-label="Ігрове поле, 40 клітинок">
    <div className="city-art">
      <div className="city-heading">
        <div className="city-title">КВАРТАЛ</div>
        <div className="city-caption">Міська стратегія</div>
      </div>
    </div>
    {board.map(cell => {
      const [x, y] = boardCoordinates(cell.id)
      const isProperty = 'price' in cell
      const asset = room?.assets[cell.id]
      const owner = room?.players.find(player => player.id === asset?.owner)
      const accent = isProperty && cell.group ? groups[cell.group][1] : undefined
      const side = cell.id % 10 === 0 ? 'corner' : y === 0 ? 'north' : x === 10 ? 'east' : y === 10 ? 'south' : 'west'
      const occupied = owner && asset
      const active = held && position(held) === cell.id
      const yours = self && position(self) === cell.id
      const remainingMortgageTurns = asset?.mortgaged && room ? mortgageTurnsRemaining(asset, room.turnNumber ?? 0) : 0
      const rent = isProperty && occupied && room ? rentRate(cell, room.assets) : null
      const propertyValue = isProperty
        ? asset?.mortgaged ? turnCountLabel(remainingMortgageTurns)
          : rent ? rentLabel(rent) : money(cell.price)
        : cell.kind === 'tax' ? money(cell.amount!) : null
      const valueDescription = propertyValue
        ? asset?.mortgaged ? `Повернення у вільний продаж через ${propertyValue}`
          : `${occupied ? 'Оренда' : isProperty ? 'Ціна' : 'Збір'}: ${propertyValue}`
        : ''
      const development = asset && developmentLevels[asset.level]
      const description = [cell.name, valueDescription, owner && 'Власник: ' + owner.name,
        asset?.mortgaged ? 'У заставі' : development, active && 'Тут гравець ' + held.name,
        yours && 'Тут ваша фішка'].filter(Boolean).join(' · ')
      return <button key={cell.id} className={`tile ${side} tile-${cell.kind}${isProperty ? ' tile-property' : ''}${occupied ? ' owned' : ''}${asset?.mortgaged ? ' mortgaged' : ''}${active ? ' tile-active' : ''}${yours ? ' tile-you' : ''}${focusedOwner && isProperty ? asset?.owner === focusedOwner.id ? ' ownership-match' : ' ownership-muted' : ''}`}
        type="button" aria-label={description} title={description} onClick={() => select(cell)}
        style={{ '--accent': accent, '--owner-color': owner ? colors[owner.color] : undefined,
          '--focus-color': active ? colors[held.color] : yours ? colors[self.color] : undefined,
          gridColumn: x + 1, gridRow: y + 1 } as CSSProperties}>
        {owner && <span className="tile-ownership" aria-hidden="true">
          {asset?.mortgaged && <LockKeyhole />}<span>{ownerInitials(owner.name)}</span>
        </span>}
        {isProperty && <span className={`tile-stars${asset?.level ? ' tile-stars-visible' : ''}`} aria-hidden="true">
          {asset?.level ? Array.from({ length: asset.level }, (_, index) => <Star key={index} />) : null}
        </span>}
        <span className={isProperty ? cell.logo && wideMarks.has(cell.logo) ? 'tile-logo wide-mark' : 'tile-logo' : 'tile-icon'}>
          <CellIcon cell={cell} />
        </span>
        {!isProperty && <span className="tile-name">{cell.name}</span>}
        {propertyValue && <span className={`tile-value${occupied ? ' tile-rent' : ''}${asset?.mortgaged ? ' tile-mortgage-value' : ''}`}>
          {rent?.basis === 'dice' ? <><Dice5 aria-hidden="true" />×{toCrowns(rent.rate)}</>
            : isProperty && propertyValue.endsWith(' ₡')
              ? <span className="card-amount">{propertyValue.slice(0, -2)}<span> ₡</span></span>
              : propertyValue}
        </span>}
      </button>
    })}
    {shown.map(player => {
      const pos = position(player)
      const [x, y] = boardCoordinates(pos)
      const here = shown.filter(p => position(p) === pos)
      const share = here.filter(p => p.color < player.color).length
      const isCurrent = room?.status === 'playing' && held?.id === player.id
      const row = Math.floor(share / 3)
      const count = Math.min(3, here.length - row * 3)
      const spread = (share % 3 - (count - 1) / 2) * (count === 3 ? 2.4 : 3.4)
      const horizontal = y === 0 || y === 10
      const edge = (pos % 10 === 0 ? 5.6 : 3.1) - row * 2.65
      const px = center(x) + (horizontal ? spread : x === 0 ? -edge : edge)
      const py = center(y) + (horizontal ? (y === 10 ? edge : -edge) : spread)
      return <div key={player.id} title={player.name} aria-label={`${player.name} · ${board[pos].name}`}
        className={`token${isCurrent ? ' token-current' : ''}${player.id === you ? ' token-you' : ''}${here.length >= 3 ? ' token-group' : ''}`}
        style={{ '--pawn-x': px + 'cqw', '--pawn-y': py + 'cqw', '--token': colors[player.color] } as CSSProperties}>
        <TokenIcon token={player.token} size={20} />
      </div>
    })}
  </div>
    {landedRent && <div className={`mobile-rent rent-charge${landedRent.paid ? '' : ' rent-debt'}`} aria-hidden="true">
      <div><strong>{rentChargeLabel(landedRent)}</strong>
        <small>{board[landedRent.cell].name}</small></div>
      <b>{money(landedRent.amount)}</b>
    </div>}
    {room && <BoardEffects key={room.code} room={room} account={Boolean(you && room.roller === you)} />}</div>
    <button type="button" className="board-zoom-toggle" aria-pressed={zoomed}
      onClick={() => setZoomed(value => !value)}>{zoomed ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
      {zoomed ? 'Показати все поле' : 'Збільшити поле'}</button>
    {children && <div className="board-console" aria-label="Центр поля">{children}</div>}
  </div></>
}

