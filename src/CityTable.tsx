import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Gift, Layers3, Target, Ticket } from 'lucide-react'
import { money } from '../shared/board.ts'
import { crownStep, fromCrowns, toCrowns } from '../shared/money.ts'
import { rouletteColor, rouletteColors, rouletteMaximum, rouletteNames, wheelOrder } from '../shared/city.ts'
import type { RouletteColor } from '../shared/city.ts'
import type { PublicRoom } from '../shared/protocol.ts'
import type { Act } from './Panels.tsx'

export const deckNames = ['Шанс', 'Міський фонд'] as const

export function DeckShelf({ room, you, act, inactive, inspect }: {
  room: PublicRoom; you: string | null; act: Act; inactive: boolean; inspect: () => void
}) {
  const yourTurn = room.status === 'playing' && room.players[room.turn]?.id === you
  return <div className="deck-zone">
    <div className="deck-shelf">
      {([0, 1] as const).map(deck => {
        const active = room.phase === 'draw' && room.pendingDeck === deck
        const playable = yourTurn && active
        const Icon = deck ? Gift : Ticket
        return <button type="button" key={deck} className={`deck-button deck-${deck}${active ? ' deck-active' : ''}`}
          disabled={!playable || inactive} aria-label={`Витягнути картку «${deckNames[deck]}»`}
          onClick={() => void act({ type: 'draw', deck })}>
          <span className="deck-art"><Icon size={21} /></span>
          <span className="deck-copy"><strong>{deckNames[deck]}</strong>
            <small>{playable ? 'Витягнути картку' : active ? 'Очікуємо на картку' : `Карток: ${room.status === 'lobby' ? '—' : room.deckCounts[deck]}`}</small></span>
          <Layers3 size={16} className="deck-layers" aria-hidden="true" />
        </button>
      })}
    </div>
    {room.card && <button className={`last-card deck-${room.card.deck}`} key={room.card.id} type="button"
      onClick={inspect} aria-label={`Показати картку «${room.card.title}»`}>
      {room.card.deck ? <Gift size={16} /> : <Ticket size={16} />}
      <span><b>{room.card.title}</b><small>{room.card.detail}</small></span>
    </button>}
  </div>
}

export function CardDetail({ room }: { room: PublicRoom }) {
  const card = room.card
  if (!card) return null
  const player = room.players.find(member => member.id === card.player)
  return <div className={`revealed-card deck-${card.deck}`}>
    <div className="revealed-heading">{card.deck ? <Gift size={30} /> : <Ticket size={30} />}
      <div><small>{deckNames[card.deck]}</small><h3>{card.title}</h3></div>
    </div>
    <p>{card.detail}</p>
    {player && <small>Картку отримав гравець {player.name}.</small>}
  </div>
}

const segment = 360 / wheelOrder.length
const wheelBackground = `conic-gradient(from ${-segment / 2}deg, ${wheelOrder.map((number, index) =>
  `var(--roulette-${rouletteColor(number)}) ${index * segment}deg ${(index + 1) * segment}deg`).join(', ')})`

export function Roulette({ room, you, act, inactive }: { room: PublicRoom; you: string | null; act: Act; inactive: boolean }) {
  const self = room.players.find(member => member.id === you)
  const result = room.roulette
  const [selected, setSelected] = useState<RouletteColor>('red')
  const available = Math.min(rouletteMaximum, self?.cash ?? 0)
  const [stake, setStake] = useState(() => available ? String(toCrowns(Math.min(25, available))) : '')
  const [spinning, setSpinning] = useState(false)
  const lastResult = useRef(result?.id)
  useEffect(() => {
    if (result?.id === lastResult.current) return
    lastResult.current = result?.id
    if (!result || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSpinning(false)
      return
    }
    setSpinning(true)
    const timer = setTimeout(() => setSpinning(false), 2100)
    return () => clearTimeout(timer)
  }, [result?.id])
  const yourTurn = room.players[room.turn]?.id === you
  const canSpin = room.rules.roulette && room.status === 'playing' && self && !self.bankrupt && yourTurn
    && !room.rouletteUsed && room.phase === 'roulette' && available > 0
  const target = result ? -wheelOrder.indexOf(result.number as (typeof wheelOrder)[number]) * segment : 0
  const delayResult = result && spinning
  return <section className="roulette-game">
    <div className="roulette-layout">
      <div className="roulette-display">
        <div className="roulette-pointer" aria-hidden="true" />
        <div key={result?.id ?? 'ready'} className={`roulette-wheel${spinning ? ' spinning' : ''}`} style={{
          '--result-angle': target + 'deg', '--wheel': wheelBackground,
        } as CSSProperties} aria-hidden="true">
          {wheelOrder.map((number, index) => <span key={number} className="roulette-number"
            style={{ '--position': index * segment + 'deg' } as CSSProperties}>{number}</span>)}
        </div>
        <div className="roulette-hub">
          {result && !delayResult ? <b className={`result-${result.color}`}>{result.number}</b> : <Target size={26} />}
        </div>
      </div>
      <form className="roulette-form" onSubmit={event => {
        event.preventDefault()
        if (canSpin) void act({ type: 'roulette', color: selected, stake: fromCrowns(Number(stake)) })
      }}>
        <div className="field roulette-choices">На що ставите?
          <div>{rouletteColors.map(color => <button type="button" key={color}
            className={`roulette-pick pick-${color}`} aria-pressed={color === selected}
            onClick={() => setSelected(color)} disabled={inactive || spinning}>
            <i />{rouletteNames[color]}<small>{color === 'green' ? '×36' : '×2'}</small>
          </button>)}</div>
        </div>
        <label className="field">Ставка в кронах<input type="number" inputMode="numeric" min={crownStep} max={toCrowns(available)}
          step={crownStep} placeholder={`${toCrowns(1)}–${toCrowns(rouletteMaximum)}`} required
          disabled={!canSpin || inactive || spinning} value={stake} onChange={event => setStake(event.target.value)} /></label>
        <button className="button primary" disabled={!canSpin || inactive || spinning}><Target size={18} /> Крутити рулетку</button>
      </form>
    </div>
    <div className="roulette-summary" aria-live="polite">
      {delayResult ? 'Колесо обертається…' : result
        ? <><b>{room.players.find(player => player.id === result.player)?.name} · {result.number} · {rouletteNames[result.color]}</b>
          <span>{result.payout > 0 ? `Виплата ${money(result.payout)}` : `Програно ${money(result.stake)}`}</span></>
        : '37 секторів, зокрема один зелений нуль.'}
    </div>
    <p>{canSpin ? `Доступна ставка до ${money(available)}. Одна ставка за карткою.` :
      yourTurn && room.rouletteUsed ? 'Ви вже використали цю картку.' : 'Зробити ставку можна після зупинки в казино або за карткою Шансу «Рулетка».'}</p>
  </section>
}
