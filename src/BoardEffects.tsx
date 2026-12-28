import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ArrowUpRight, Gift, Medal, Ticket, Trophy } from 'lucide-react'
import { colors, money } from '../shared/board.ts'
import type { PublicRoom } from '../shared/protocol.ts'
import { TokenIcon } from './Icons.tsx'
import { Dice } from './Panels.tsx'

export const rollMotionDuration = 960

export function VictorySummary({ room }: { room: PublicRoom }) {
  const winner = room.players.find(player => player.id === room.winner)
  if (!winner) return null
  return <div className="victory-content" style={{ '--winner': colors[winner.color] } as CSSProperties}>
    <div className="victory-medal"><Trophy size={42} /><TokenIcon token={winner.token} size={27} /></div>
    <p className="victory-caption">Перемога</p>
    <h2>{winner.name}</h2>
    <dl className="victory-stats">
      <div><dt>Баланс</dt><dd>{money(winner.cash)}</dd></div>
      <div><dt>Компанії</dt><dd>{Object.values(room.assets).filter(asset => asset.owner === winner.id).length}</dd></div>
      <div><dt>Раунди</dt><dd>{room.round}</dd></div>
    </dl>
  </div>
}

export function BoardEffects({ room, account }: { room: PublicRoom; account: boolean }) {
  const [rollShown, showRoll] = useState(0)
  const [cardShown, showCard] = useState<number | null>(null)
  const observed = useRef(room.rollNumber)
  const observedCard = useRef(room.card?.id)
  const rollStartedAt = useRef(0)
  const [dismissed, dismiss] = useState(false)
  const review = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (room.status !== 'finished') {
      dismiss(false)
      return
    }
    if (document.querySelector('dialog[open]')) return
    if (!dismissed) review.current?.focus({preventScroll:true})
    else document.querySelector<HTMLButtonElement>('.control-actions button')?.focus({preventScroll:true})
  }, [room.status, dismissed])
  useEffect(() => {
    if (observed.current === room.rollNumber) return
    observed.current = room.rollNumber
    rollStartedAt.current = performance.now()
    if (!room.dice || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    showRoll(room.rollNumber)
    const timeout = window.setTimeout(() => showRoll(0), rollMotionDuration)
    const onVisibility = () => { if (document.hidden) showRoll(0) }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { window.clearTimeout(timeout); document.removeEventListener('visibilitychange', onVisibility) }
  }, [room.rollNumber])
  useEffect(() => {
    const id = room.card?.id
    if (observedCard.current === id) return
    observedCard.current = id
    if (id === undefined || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const delay = Math.max(0, rollMotionDuration - (performance.now() - rollStartedAt.current))
    const appear = window.setTimeout(() => { if (!document.hidden) showCard(id) }, delay)
    const disappear = window.setTimeout(() => showCard(null), delay + 2100)
    const onVisibility = () => { if (document.hidden) { window.clearTimeout(appear); showCard(null) } }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { window.clearTimeout(appear); window.clearTimeout(disappear); document.removeEventListener('visibilitychange', onVisibility) }
  }, [room.card?.id])
  const roller = room.players.find(player => player.id === room.roller)
  if (room.status === 'finished' && room.winner && !dismissed) {
    return <section className="board-effect victory-overlay" aria-label="Перемога">
      <div className="victory-confetti" aria-hidden="true">
        {Array.from({ length: 20 }, (_, index) => <span key={index} style={{
          '--x': (index * 23 % 100) + '%', '--t': (index % 7 * 0.1) + 's', '--skew': (index % 2 ? -24 : 28) + 'px',
          '--confetti': colors[index % colors.length],
        } as CSSProperties} />)}
      </div>
      <VictorySummary room={room} />
      <button ref={review} type="button" className="button primary" onClick={() => dismiss(true)}
        onKeyDown={event=>{if(event.key==='Escape') dismiss(true)}}>
        <Medal size={17} /> Переглянути поле <ArrowUpRight size={15} />
      </button>
    </section>
  }
  if (room.status !== 'playing') return null
  if (room.dice && rollShown && rollShown === room.rollNumber) return <section className="board-effect roll-overlay" aria-hidden="true">
    <div className="roll-light" />
    <span className="roll-player" style={{ '--roller': roller ? colors[roller.color] : '#f1bd72' } as CSSProperties}>
      {roller && <TokenIcon token={roller.token} size={23} />}{account ? 'Ваш кидок' : roller?.name ?? 'Кидок'}
    </span>
    <Dice result={room.dice} n={room.rollNumber} />
    <strong className="roll-total">{room.dice[0]} + {room.dice[1]} <span>=</span> {room.dice[0] + room.dice[1]}</strong>
  </section>
  if (room.card && cardShown === room.card.id) return <section className={`board-effect card-overlay deck-${room.card.deck}`}
    role="status" aria-label={`Картка: ${room.card.title}`}>
    <div className="event-card">
      <div className="event-card-top"><span>{room.card.deck === 0 ? 'Шанс' : 'Міський фонд'}</span>
        {room.card.deck === 0 ? <Ticket /> : <Gift />}</div>
      <div className="event-card-emblem">{room.card.deck === 0 ? <Ticket /> : <Gift />}</div>
      <h2>{room.card.title}</h2><p>{room.card.detail}</p>
      <small>{room.players.find(player => player.id === room.card?.player)?.name}</small>
    </div>
  </section>
  return null
}
