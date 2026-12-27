import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Dice5, LocateFixed, LockKeyhole, Star, X, ZoomIn, ZoomOut } from 'lucide-react'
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
  const [landedId, setLandedId] = useState<string | null>(null)
  const [assetFx, setAssetFx] = useState<Record<number, 'bought' | 'built' | 'sold' | 'mortgaged'>>({})
  const [zoomLevel, setZoomLevel] = useState<1 | 1.5 | 2>(1)
  const zoomed = zoomLevel > 1
  const viewportRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: number; startX: number; startY: number; scrollLeft: number; scrollTop: number; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)
  const zoomFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(zoomFrame.current), [])
  const previous = useRef<typeof room>(undefined)
  const previousAssets = useRef<{ code?: string; assets?: PublicRoom['assets'] }>({})

  // Diff property ownership/building/mortgage changes for non-blocking visual confirmation.
  useEffect(() => {
    const prev = previousAssets.current
    previousAssets.current = { code: room?.code, assets: room?.assets }
    if (!room?.assets || !prev.assets || prev.code !== room.code) {
      setAssetFx({})
      return
    }
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const nextFx: Record<number, 'bought' | 'built' | 'sold' | 'mortgaged'> = {}
    const keys = new Set([...Object.keys(prev.assets), ...Object.keys(room.assets)])
    for (const key of keys) {
      const id = Number(key)
      const before = prev.assets[id]
      const after = room.assets[id]
      if (!before && after?.owner) nextFx[id] = 'bought'
      else if (before?.owner && !after?.owner) nextFx[id] = 'sold'
      else if (before && after && before.owner !== after.owner) nextFx[id] = 'bought'
      else if (before && after && !before.mortgaged && after.mortgaged) nextFx[id] = 'mortgaged'
      else if (before && after && before.mortgaged && !after.mortgaged) nextFx[id] = 'bought'
      else if (before && after && after.level > before.level) nextFx[id] = 'built'
      else if (before && after && after.level < before.level) nextFx[id] = 'sold'
    }
    if (!Object.keys(nextFx).length) return
    setAssetFx(nextFx)
  }, [room?.code, room?.assets])

  // An unrelated chat or presence snapshot must not cancel the reset.
  useEffect(() => {
    if (!Object.keys(assetFx).length) return
    const timer = window.setTimeout(() => setAssetFx({}), 600)
    return () => window.clearTimeout(timer)
  }, [assetFx])

  // Timestamp-driven token stepping: frame-rate independent and resilient to background tabs.
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = room
    const alreadyPlayed = last?.movement?.serial === movement?.serial ? last?.movement?.path.length ?? 0 : 0
    const path = movement?.path.slice(alreadyPlayed) ?? []
    const priorPosition = last?.players.find(player => player.id === movement?.player)?.position
    if (!movement || !path.length || priorPosition === undefined || last?.code !== room?.code
      || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAnimated(undefined)
      return
    }

    const totalSteps = path.length
    const leadIn = last?.rollNumber !== room?.rollNumber ? 560 : 0
    const stepDurations = path.map((_, idx) => {
      const remaining = totalSteps - 1 - idx
      const base = Math.min(120, Math.floor(1500 / totalSteps))
      return remaining === 0 ? Math.min(165, base + 42) : remaining === 1 ? Math.min(140, base + 18) : base
    })
    const stepOffsets: number[] = []
    let acc = 0
    for (const d of stepDurations) {
      acc += d
      stepOffsets.push(acc)
    }
    const totalDuration = leadIn + acc

    setAnimated({ id: movement.player, position: priorPosition, serial: movement.serial })
    setLandedId(null)

    let rafId = 0
    let landTimer = 0
    let startTime: number | null = null
    let lastStepShown = -1
    let cancelled = false

    const settleInstant = () => {
      if (cancelled) return
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      setAnimated(undefined)
    }

    const onVisibility = () => {
      if (document.hidden) settleInstant()
    }
    document.addEventListener('visibilitychange', onVisibility)

    const tick = (now: number) => {
      if (cancelled) return
      if (startTime === null) startTime = now
      const elapsed = now - startTime
      if (elapsed >= totalDuration) {
        setAnimated(undefined)
        setLandedId(movement.player)
        landTimer = window.setTimeout(() => setLandedId(null), 360)
        cancelled = true
        return
      }
      if (elapsed >= leadIn) {
        const moveElapsed = elapsed - leadIn
        let idx = 0
        while (idx < totalSteps - 1 && moveElapsed >= stepOffsets[idx]) idx++
        if (idx !== lastStepShown) {
          lastStepShown = idx
          setAnimated({ id: movement.player, position: path[idx], serial: movement.serial })
        }
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (rafId) cancelAnimationFrame(rafId)
      if (landTimer) window.clearTimeout(landTimer)
    }
  }, [room?.code, room?.rollNumber, movement?.serial, movement?.path.length])

  const shown = players?.filter(player => !player.bankrupt) ?? []
  const held = room?.status === 'playing' ? room.players[room.turn] : undefined
  const self = shown.find(player => player.id === you)
  const focusedOwner = shown.find(player => player.id === ownerFocus)
  const focusedCount = room && focusedOwner ? Object.values(room.assets).filter(asset => asset.owner === focusedOwner.id).length : 0
  const position = (player: (typeof shown)[number]) => animated?.id === player.id ? animated.position : player.position
  const landedRent = held && room?.rentCharge?.payer === held.id && position(held) === room.rentCharge.cell
    ? room.rentCharge : null

  const centerOnPawn = (nextZoom: number = zoomLevel) => {
    const vp = viewportRef.current
    if (!vp || nextZoom <= 1) return
    const focusPlayer = held ?? self ?? shown[0]
    const pos = focusPlayer ? position(focusPlayer) : 0
    const [cx, cy] = boardCoordinates(pos)
    const fx = center(cx) / 100
    const fy = center(cy) / 100
    const boardWidth = vp.clientWidth * nextZoom
    const left = Math.max(0, boardWidth * fx - vp.clientWidth / 2)
    const top = Math.max(0, boardWidth * fy - vp.clientHeight / 2)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    vp.scrollTo({ left, top, behavior: reduced ? 'auto' : 'smooth' })
  }

  const changeZoom = (next: 1 | 1.5 | 2) => {
    setZoomLevel(next)
    cancelAnimationFrame(zoomFrame.current)
    if (next > 1) {
      zoomFrame.current = requestAnimationFrame(() => centerOnPawn(next))
    }
  }

  const onViewportPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (zoomLevel <= 1 || event.pointerType === 'touch') return
    const vp = viewportRef.current
    if (!vp) return
    dragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
      moved: false,
    }
    suppressClickRef.current = false
  }
  const onViewportPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const vp = viewportRef.current
    if (!drag || !vp || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) > 8) {
      drag.moved = true
      suppressClickRef.current = true
      vp.classList.add('is-panning')
    }
    if (drag.moved) {
      vp.scrollLeft = drag.scrollLeft - dx
      vp.scrollTop = drag.scrollTop - dy
    }
  }
  const endViewportPan = () => {
    const vp = viewportRef.current
    if (vp) vp.classList.remove('is-panning')
    dragRef.current = null
    if (suppressClickRef.current) {
      window.setTimeout(() => { suppressClickRef.current = false }, 50)
    }
  }
  return <>
    {focusedOwner && <div className="ownership-focus" role="status"
      style={{ '--owner-color': colors[focusedOwner.color] } as CSSProperties}>
      <span className="owner-monogram" aria-hidden="true">{ownerInitials(focusedOwner.name)}</span>
      <span><b>{focusedOwner.name}</b><small>Виділено компаній · {focusedCount}</small></span>
      <button type="button" onClick={clearOwnerFocus} aria-label="Показати власність усіх гравців" title="Показати всіх"><X size={17} /></button>
    </div>}
    <div style={{ '--board-corner': cornerPercent + '%', '--board-zoom': String(zoomLevel) } as CSSProperties}
      className={`board-shell${children ? ' board-play' : ''}${room?.status === 'lobby' ? ' board-lobby' : ''}${zoomed ? ' board-zoom' : ''}`}>
    <div className="board-viewport" ref={viewportRef}
      onPointerDown={onViewportPointerDown} onPointerMove={onViewportPointerMove}
      onPointerUp={endViewportPan} onPointerCancel={endViewportPan} onPointerLeave={endViewportPan}
      onClickCapture={event => { if (suppressClickRef.current) { event.stopPropagation(); event.preventDefault(); suppressClickRef.current = false } }}><div className="board" aria-label="Ігрове поле, 40 клітинок">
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
      return <button key={cell.id} className={`tile ${side} tile-${cell.kind}${isProperty ? ' tile-property' : ''}${occupied ? ' owned' : ''}${asset?.mortgaged ? ' mortgaged' : ''}${assetFx[cell.id] ? ' tile-fx-' + assetFx[cell.id] : ''}${active ? ' tile-active' : ''}${yours ? ' tile-you' : ''}${focusedOwner && isProperty ? asset?.owner === focusedOwner.id ? ' ownership-match' : ' ownership-muted' : ''}`}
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
        className={`token${isCurrent ? ' token-current' : ''}${player.id === you ? ' token-you' : ''}${animated?.id === player.id ? ' token-moving' : ''}${landedId === player.id ? ' token-landed' : ''}${here.length >= 3 ? ' token-group' : ''}`}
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
    <div className="board-zoom-controls" role="group" aria-label="Масштаб ігрового поля">
      <button type="button" className="board-zoom-btn" disabled={zoomLevel === 1} aria-label="Зменшити поле"
        onClick={() => changeZoom(zoomLevel === 2 ? 1.5 : 1)}><ZoomOut size={17} /></button>
      <span className="board-zoom-readout" aria-live="polite">{zoomLevel === 1 ? '1×' : zoomLevel === 1.5 ? '1.5×' : '2×'}</span>
      <button type="button" className="board-zoom-btn" disabled={zoomLevel === 2} aria-label="Збільшити поле"
        onClick={() => changeZoom(zoomLevel === 1 ? 1.5 : 2)}><ZoomIn size={17} /></button>
      {zoomed && <button type="button" className="board-zoom-btn board-zoom-center" aria-label="Центрувати на активній фішці"
        onClick={() => centerOnPawn()}><LocateFixed size={16} /><span>Центр</span></button>}
      {zoomed && <button type="button" className="board-zoom-btn board-zoom-reset" aria-label="Показати все поле"
        onClick={() => changeZoom(1)}><span>Усе поле</span></button>}
    </div>
    {children && <div className="board-console" aria-label="Центр поля">{children}</div>}
  </div></>
}

