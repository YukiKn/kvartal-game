import { usePageVisible } from './useMotion.ts'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { CircleDot, HandCoins, Sparkles, Wallet } from 'lucide-react'
import { rouletteColor, rouletteNames, wheelOrder, type RouletteColor } from '../shared/city.ts'
import type { PublicRoom, RoulettePayment } from '../shared/protocol.ts'
import type { RouletteAction, RoulettePick } from '../server/roulette.ts'

const MAX_BET = 100_000
const SEGMENT_DEG = 360 / wheelOrder.length
const WHEEL_SIZE = 360
const CENTER = WHEEL_SIZE / 2
const POCKET_OUTER_R = 146
const POCKET_INNER_R = 101
const NUMBER_R = 125.5
const BALL_START_R = 154
const BALL_REST_R = 109
const SPIN_MS = 4600
const SPIN_CYCLE_MS = 6_800
const DEFAULT_BETTING_MS = 14_000
const QUICK_CHIPS = [10, 25, 50, 100] as const

const fmt = (n: number) => n.toLocaleString('uk-UA') + ' ◎'

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

function wedgePath(innerR: number, outerR: number, startDeg: number, endDeg: number) {
  const p1 = polar(CENTER, CENTER, outerR, startDeg)
  const p2 = polar(CENTER, CENTER, outerR, endDeg)
  const p3 = polar(CENTER, CENTER, innerR, endDeg)
  const p4 = polar(CENTER, CENTER, innerR, startDeg)
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${outerR} ${outerR} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} A ${innerR} ${innerR} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`
}

const wheelPockets = wheelOrder.map((number, index) => {
  const start = (index - 0.5) * SEGMENT_DEG
  const end = (index + 0.5) * SEGMENT_DEG
  const angle = index * SEGMENT_DEG
  const color = rouletteColor(number)
  const dividerStart = polar(CENTER, CENTER, POCKET_INNER_R, start)
  const dividerEnd = polar(CENTER, CENTER, POCKET_OUTER_R, start)
  const labelPos = polar(CENTER, CENTER, NUMBER_R, angle)
  return {
    number,
    index,
    angle,
    color,
    path: wedgePath(POCKET_INNER_R, POCKET_OUTER_R, start, end),
    divider: { x1: dividerStart.x, y1: dividerStart.y, x2: dividerEnd.x, y2: dividerEnd.y },
    labelPos,
  }
})

const deflectors = Array.from({ length: 8 }, (_, index) => index * 45 + 22.5)
const spokes = [0, 90, 180, 270]

function payoutMultiplier(pick: RoulettePick) {
  if (pick.kind === 'number') return 36
  if (pick.kind === 'color' && pick.value === 'green') return 36
  if (pick.kind === 'dozen') return 3
  return 2
}

function isSamePick(a: RoulettePick, b: RoulettePick) {
  return a.kind === b.kind && a.value === b.value
}

function coversNumber(pick: RoulettePick, num: number) {
  if (pick.kind === 'number') return pick.value === num
  if (pick.kind === 'color') return rouletteColor(num) === pick.value
  if (num === 0) return false
  if (pick.kind === 'parity') return (num % 2 === 0 ? 'even' : 'odd') === pick.value
  return Math.ceil(num / 12) === pick.value
}

function pickSummary(pick: RoulettePick) {
  if (pick.kind === 'number') return pick.value === 0 ? 'Зелений 0' : `Число ${pick.value}`
  if (pick.kind === 'color') return pick.value === 'green' ? 'Зелений 0' : rouletteNames[pick.value]
  if (pick.kind === 'parity') return pick.value === 'even' ? 'Парне (2–36)' : 'Непарне (1–35)'
  return pick.value === 1 ? '1-а дюжина (1–12)' : pick.value === 2 ? '2-а дюжина (13–24)' : '3-я дюжина (25–36)'
}

function spinPickLabel(spin: RoulettePayment) {
  if (spin.kind === 'number') return spin.value === '0' ? 'зелений 0' : `число ${spin.value}`
  if (spin.kind === 'dozen') return `${spin.value}-а дюжина`
  if (spin.kind === 'color') {
    const color = spin.value as RouletteColor
    return color === 'green' ? 'зелений 0' : rouletteNames[color].toLocaleLowerCase('uk-UA')
  }
  return spin.value === 'even' ? 'парне' : 'непарне'
}

export const RouletteWheel = memo(function RouletteWheel({
  serial,
  number,
  spinning = false,
  onSpinState,
  onSpinPhase,
}: {
  serial?: number
  number?: number
  spinning?: boolean
  onSpinState?: (active: boolean) => void
  onSpinPhase?: (phase: 'idle' | 'fast' | 'rolling') => void
}) {
  const uid = useId()
  const rotorRef = useRef<SVGGElement>(null)
  const ballRef = useRef<SVGGElement>(null)
  // Returning to the room must put the previous winning pocket under the pointer.
  const rotationRef = useRef(-SEGMENT_DEG * (number === undefined ? 0 : wheelOrder.indexOf(number as typeof wheelOrder[number])))
  const ballAngleModRef = useRef(number !== undefined ? 0 : 38)
  const prevSerialRef = useRef(serial)
  const onSpinStateRef = useRef(onSpinState)
  onSpinStateRef.current = onSpinState
  const onSpinPhaseRef = useRef(onSpinPhase)
  onSpinPhaseRef.current = onSpinPhase

  useLayoutEffect(() => {
    if (serial === undefined || number === undefined) return
    if (serial === prevSerialRef.current) {
      if (rotorRef.current) rotorRef.current.style.transform = `rotate(${rotationRef.current}deg)`
      return
    }
    prevSerialRef.current = serial

    const pocketIndex = wheelOrder.indexOf(number as typeof wheelOrder[number])
    if (pocketIndex < 0) return

    const startDeg = rotationRef.current
    const desiredMod = ((-pocketIndex * SEGMENT_DEG) % 360 + 360) % 360
    const currentMod = ((startDeg % 360) + 360) % 360
    const forward = (desiredMod - currentMod + 360) % 360
    const totalWheelDelta = 360 * 5 + forward
    const targetDeg = startDeg + totalWheelDelta
    rotationRef.current = targetDeg

    const ballStartMod = ballAngleModRef.current
    ballAngleModRef.current = 0

    const rotor = rotorRef.current
    const ball = ballRef.current
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')

    if (!rotor || document.hidden || motion.matches) {
      if (rotor) rotor.style.transform = `rotate(${targetDeg}deg)`
      if (ball) ball.style.transform = `rotate(0deg) translateY(-${BALL_REST_R}px)`
      onSpinPhaseRef.current?.('idle')
      onSpinStateRef.current?.(false)
      return
    }

    onSpinPhaseRef.current?.('fast')
    onSpinStateRef.current?.(true)

    const rel0 = ballStartMod + 1440 + totalWheelDelta
    let rafId = 0
    let startTime: number | null = null
    let cancelled = false
    let rolledPhaseSent = false

    const settleInstant = () => {
      if (cancelled) return
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      motion.removeEventListener('change', finishOnReduce)
      document.removeEventListener('visibilitychange', finishOnHide)
      rotor.style.transform = `rotate(${targetDeg}deg)`
      if (ball) ball.style.transform = `rotate(0deg) translateY(-${BALL_REST_R}px)`
      onSpinPhaseRef.current?.('idle')
      onSpinStateRef.current?.(false)
    }

    const finishOnReduce = () => {
      if (motion.matches) settleInstant()
    }
    const finishOnHide = () => {
      if (document.hidden) settleInstant()
    }
    motion.addEventListener('change', finishOnReduce)
    document.addEventListener('visibilitychange', finishOnHide)

    const tick = (now: number) => {
      if (cancelled) return
      if (startTime === null) startTime = now
      const u = Math.min(1, (now - startTime) / SPIN_MS)
      const rem = 1 - u

      if (!rolledPhaseSent && u >= 0.48) {
        rolledPhaseSent = true
        onSpinPhaseRef.current?.('rolling')
      }

      // Smooth physical deceleration for the wheel rotor (5 full turns + pocket offset)
      const wheelEase = 1 - Math.pow(rem, 2.75)
      const rotorDeg = startDeg + totalWheelDelta * wheelEase

      // Continuous C¹ ball trajectory with damped harmonic pocket settle
      const winPocket = -totalWheelDelta * Math.pow(rem, 2.75)
      let hop = 0
      if (u > 0.68 && u < 0.97) {
        const w = (u - 0.68) / 0.29
        const env = Math.sin(Math.PI * w) * Math.pow(1 - w, 1.55)
        hop = env * 4.1 * Math.sin(w * Math.PI * 6)
      }
      const ballDeg = -1440 + winPocket + rel0 * Math.pow(rem, 3.85) + hop

      // Ball radius: outer track -> deflector micro-taps -> pocket settle
      let ballR = BALL_START_R
      if (u > 0.48 && u < 0.76) {
        const s = (u - 0.48) / 0.28
        const drop = 1 - Math.pow(1 - s, 2.3)
        const bounce = 7.8 * Math.pow(1 - s, 1.9) * Math.abs(Math.sin(s * Math.PI * 4))
        ballR = BALL_START_R + (BALL_REST_R - BALL_START_R) * drop + bounce
      } else if (u >= 0.76 && u < 0.96) {
        const s = (u - 0.76) / 0.2
        const settle = 2.1 * Math.pow(1 - s, 1.6) * Math.sin(s * Math.PI * 2.5)
        ballR = BALL_REST_R + settle
      } else if (u >= 0.96) {
        ballR = BALL_REST_R
      }

      rotor.style.transform = `rotate(${rotorDeg.toFixed(3)}deg)`
      if (ball) ball.style.transform = `rotate(${ballDeg.toFixed(3)}deg) translateY(-${ballR.toFixed(2)}px)`

      if (u >= 1) {
        settleInstant()
        return
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)

    return () => {
      motion.removeEventListener('change', finishOnReduce)
      document.removeEventListener('visibilitychange', finishOnHide)
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [serial, number])

  const landedColor = number !== undefined ? rouletteColor(number) : null

  return (
    <div className="roulette-wheel-wrap" aria-hidden="true">
      <span className="casino-wheel-pointer" />
      <svg className="casino-wheel-svg" viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}>
        <defs>
          <radialGradient id={`${uid}-wood`} cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#6a4228" />
            <stop offset="58%" stopColor="#3c2215" />
            <stop offset="100%" stopColor="#21120c" />
          </radialGradient>
          <linearGradient id={`${uid}-brass`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f5db93" />
            <stop offset="30%" stopColor="#c99640" />
            <stop offset="55%" stopColor="#fff0be" />
            <stop offset="82%" stopColor="#a67427" />
            <stop offset="100%" stopColor="#f0cf7d" />
          </linearGradient>
          <radialGradient id={`${uid}-track`} cx="50%" cy="50%" r="50%">
            <stop offset="80%" stopColor="#162d26" />
            <stop offset="93%" stopColor="#284339" />
            <stop offset="100%" stopColor="#0b1a16" />
          </radialGradient>
          <linearGradient id={`${uid}-red`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ce3f3d" />
            <stop offset="100%" stopColor="#8d2020" />
          </linearGradient>
          <linearGradient id={`${uid}-black`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#202e32" />
            <stop offset="100%" stopColor="#0e1619" />
          </linearGradient>
          <linearGradient id={`${uid}-green`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#249f66" />
            <stop offset="100%" stopColor="#10623d" />
          </linearGradient>
          <radialGradient id={`${uid}-cone`} cx="40%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#2a5748" />
            <stop offset="68%" stopColor="#102c25" />
            <stop offset="100%" stopColor="#081814" />
          </radialGradient>
          <radialGradient id={`${uid}-ball`} cx="34%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#ece9dc" />
            <stop offset="100%" stopColor="#9aa097" />
          </radialGradient>
        </defs>

        {/* Outer mahogany bowl & brass rim */}
        <circle cx={CENTER} cy={CENTER} r="175" fill={`url(#${uid}-wood)`} stroke={`url(#${uid}-brass)`} strokeWidth="5" />
        <circle cx={CENTER} cy={CENTER} r="165" fill={`url(#${uid}-track)`} stroke="#f3d48555" strokeWidth="1.2" />

        {/* Brass diamond deflectors on the ball track */}
        {deflectors.map(angle => (
          <g key={angle} transform={`rotate(${angle} ${CENTER} ${CENTER})`}>
            <polygon
              points={`${CENTER},14 ${CENTER + 4.5},21 ${CENTER},28 ${CENTER - 4.5},21`}
              fill={`url(#${uid}-brass)`}
              stroke="#3b260b"
              strokeWidth="0.7"
            />
          </g>
        ))}

        {/* Rotating wheel rotor with 37 exact pockets & radial numbers */}
        <g ref={rotorRef} className="casino-wheel-rotor">
          <circle cx={CENTER} cy={CENTER} r={POCKET_OUTER_R + 2.5} fill="#0b1714" stroke={`url(#${uid}-brass)`} strokeWidth="2.5" />

          {wheelPockets.map(pocket => {
            const isLanded = !spinning && number === pocket.number
            return (
              <g key={pocket.number}>
                <path
                  d={pocket.path}
                  fill={`url(#${uid}-${pocket.color})`}
                  stroke={isLanded ? '#ffe082' : 'none'}
                  strokeWidth={isLanded ? '2' : '0'}
                />
                {isLanded && (
                  <path
                    d={pocket.path}
                    fill="#ffe59b"
                    fillOpacity="0.22"
                  />
                )}
              </g>
            )
          })}

          {/* Crisp brass fret dividers between pockets */}
          {wheelPockets.map(pocket => (
            <line
              key={`d-${pocket.number}`}
              x1={pocket.divider.x1}
              y1={pocket.divider.y1}
              x2={pocket.divider.x2}
              y2={pocket.divider.y2}
              stroke="#e5c477"
              strokeOpacity="0.62"
              strokeWidth="1.15"
            />
          ))}

          {/* High-contrast radial pocket numbers */}
          {wheelPockets.map(pocket => (
            <text
              key={`n-${pocket.number}`}
              x={pocket.labelPos.x}
              y={pocket.labelPos.y}
              className={'wheel-num' + (pocket.number === 0 ? ' is-zero' : '')}
              textAnchor="middle"
              dominantBaseline="central"
              transform={`rotate(${pocket.angle} ${pocket.labelPos.x} ${pocket.labelPos.y})`}
            >
              {pocket.number}
            </text>
          ))}

          {/* Inner fret ring & decorative cone */}
          <circle cx={CENTER} cy={CENTER} r={POCKET_INNER_R} fill={`url(#${uid}-cone)`} stroke={`url(#${uid}-brass)`} strokeWidth="3" />
          <circle cx={CENTER} cy={CENTER} r="88" fill="none" stroke="#e4c3774a" strokeWidth="1" strokeDasharray="3 4" />

          {/* Four brass spinner spokes */}
          {spokes.map(angle => (
            <g key={angle} transform={`rotate(${angle} ${CENTER} ${CENTER})`}>
              <line x1={CENTER} y1="108" x2={CENTER} y2="146" stroke={`url(#${uid}-brass)`} strokeWidth="7" strokeLinecap="round" />
              <circle cx={CENTER} cy="109" r="5" fill={`url(#${uid}-brass)`} stroke="#4e3310" strokeWidth="1" />
            </g>
          ))}
        </g>

        {/* Stationary center medallion showing last settled number */}
        <circle cx={CENTER} cy={CENTER} r="44" fill="#0d221e" stroke={`url(#${uid}-brass)`} strokeWidth="3.5" />
        <circle
          cx={CENTER}
          cy={CENTER}
          r="35"
          fill={
            spinning || landedColor === null
              ? '#184237'
              : landedColor === 'green'
                ? '#1b8554'
                : landedColor === 'red'
                  ? '#b53130'
                  : '#141f22'
          }
          stroke="#f0d38a66"
          strokeWidth="1.2"
        />
        {!spinning && number !== undefined ? (
          <text
            x={CENTER}
            y={CENTER}
            className="wheel-hub-number"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {number}
          </text>
        ) : (
          <g className="wheel-hub-emblem">
            <circle cx={CENTER} cy={CENTER} r="14" fill="none" stroke="#f0d284" strokeWidth="2" strokeDasharray="4 3" />
            <circle cx={CENTER} cy={CENTER} r="4.5" fill="#f5d88e" />
          </g>
        )}

        {/* Rolling ivory ball (positioned inside the winning pocket when idle/settled) */}
        <g
          ref={ballRef}
          className="casino-wheel-ball-group"
          style={{
            transform: number !== undefined ? `rotate(0deg) translateY(-${BALL_REST_R}px)` : `rotate(38deg) translateY(-${BALL_START_R}px)`,
          }}
        >
          <circle cx={CENTER} cy={CENTER + 1.5} r="6.8" fill="#000000" opacity="0.45" />
          <circle cx={CENTER} cy={CENTER} r="6.4" fill={`url(#${uid}-ball)`} stroke="#d0cdbd" strokeWidth="0.8" />
        </g>
      </svg>
    </div>
  )
})

export function RouletteTable({
  room,
  balance,
  you,
  host,
  grant,
  pending,
  error,
  offset = 0,
  send,
}: {
  room: PublicRoom
  balance: number
  you: string | null
  host: boolean
  grant: () => void
  pending: boolean
  error: string
  offset?: number
  send: (action: RouletteAction) => Promise<boolean>
}) {
  const [pick, setPick] = useState<RoulettePick>({ kind: 'color', value: 'red' })
  const [bet, setBet] = useState(() => String(Math.min(balance || 25, 25)))
  const stage = useRef<HTMLDivElement>(null)
  const history = room.rouletteGame?.history ?? []
  const pendingRound = room.rouletteGame?.pending
  const latest = history[0]
  const [revealedSerial, setRevealedSerial] = useState(latest?.id)
  const [spinPhase, setSpinPhase] = useState<'idle' | 'fast' | 'rolling'>('idle')
  const submittingRef = useRef(false)
  const visible = usePageVisible()
  const onSpinState = useCallback((active: boolean) => {
    if (!active) setRevealedSerial(latest?.id)
  }, [latest?.id])
  const [now, setNow] = useState(Date.now)
  const isLatestStale = latest !== undefined && (now + offset - latest.at >= SPIN_CYCLE_MS)
  useEffect(() => {
    if (latest !== undefined && latest.id !== revealedSerial && isLatestStale) {
      setRevealedSerial(latest.id)
    }
  }, [latest?.id, revealedSerial, isLatestStale])
  // Hide the new result on the very first render, before starting the wheel (skip stale spins on reconnect).
  const spinning = latest !== undefined && latest.id !== revealedSerial && !isLatestStale
  const shownHistory = spinning ? history.slice(1) : history
  useEffect(() => {
    if (!visible || (!pendingRound && !spinning)) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(timer)
  }, [pendingRound?.deadline, pendingRound?.opensAt, spinning, visible])
  const serverNow = now + offset
  const opensAt = pendingRound?.opensAt ?? 0
  const beforeOpening = Boolean(pendingRound && opensAt > serverNow)
  const opensInMs = beforeOpening ? Math.max(0, opensAt - serverNow) : 0
  const opensIn = Math.max(1, Math.ceil(opensInMs / 1000))
  const windowMs = pendingRound?.opensAt ? Math.max(1000, pendingRound.deadline - pendingRound.opensAt) : DEFAULT_BETTING_MS
  const rawRemainingMs = pendingRound ? Math.max(0, pendingRound.deadline - serverNow) : 0
  const remainingMs = Math.min(windowMs, rawRemainingMs)
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000))
  const settling = Boolean(!spinning && pendingRound && !beforeOpening && remainingMs <= 0)
  const intermission = Boolean(!spinning && pendingRound && beforeOpening)
  const progressPct = spinning
    ? 100
    : intermission
      ? Math.max(0, Math.min(100, (opensInMs / Math.max(1000, SPIN_CYCLE_MS)) * 100))
      : settling
        ? 0
        : pendingRound
          ? Math.max(0, Math.min(100, (remainingMs / windowMs) * 100))
          : 0
  const isClosingSoon = !spinning && !intermission && !settling && Boolean(pendingRound) && seconds > 0 && seconds <= 4
  const myPendingBet = pendingRound?.bets.find(item => item.player === you)
  const roundSerial = (room.rouletteGame?.serial ?? 0) + 1

  const shownLatest = shownHistory[0]
  const latestResults = shownLatest?.results ?? []
  const myLatest = you ? latestResults.find(item => item.player === you) : undefined
  const bestLatest = myLatest ?? [...latestResults].sort((a, b) => b.payout - a.payout)[0]
  const totalPayout = latestResults.reduce((sum, item) => sum + item.payout, 0)
  const winnerName = bestLatest ? room.players.find(p => p.id === bestLatest.player)?.name ?? 'Гравець' : '—'
  const isWinBanner = Boolean(shownLatest && (myLatest ? myLatest.payout > 0 : totalPayout > 0))
  const historyRows = shownHistory.slice(0, 8).flatMap(spin =>
    spin.results.map((pay, idx) => ({ spin, pay, key: `${spin.id}-${pay.player}-${idx}` })),
  )

  const maxBet = Math.min(MAX_BET, balance)
  const parsedBet = Number(bet)
  const betOverBalance = Boolean(you && balance > 0 && bet.trim() !== '' && Number.isFinite(parsedBet) && parsedBet > maxBet)
  const validBet = bet.trim() !== '' && Number.isSafeInteger(parsedBet) && parsedBet >= 1 && parsedBet <= maxBet
  const locked = Boolean(intermission || settling || pending || spinning || myPendingBet)
  const canConfirm = Boolean(you && balance > 0 && !locked && validBet && (!pendingRound || remainingMs > 0))
  const factor = payoutMultiplier(pick)
  const potentialPayout = validBet ? parsedBet * factor : 0

  const adjustBet = (nextValue: number) => {
    const clamped = Math.max(1, Math.min(maxBet, Math.floor(nextValue)))
    setBet(String(clamped))
  }

  const zeroSelected = (pick.kind === 'number' && pick.value === 0) || (pick.kind === 'color' && pick.value === 'green')

  return (
    <section className="club-play casino-roulette" aria-busy={pending}>
      <div className="casino-table">
        <div className="casino-topline">
          <span><CircleDot size={17} /> Європейська рулетка · 37 секторів (зелений 0)</span>
          {you && <strong><Wallet size={16} />{fmt(balance)}</strong>}
        </div>

        <div className="casino-layout">
          <div className="casino-stage" ref={stage}>
            <RouletteWheel
              serial={latest?.id}
              number={latest?.number}
              spinning={spinning}
              onSpinPhase={setSpinPhase}
              onSpinState={onSpinState}
            />

            <div
              className={
                'casino-auto-timer' +
                (spinning ? ' is-spinning' : intermission ? ' is-intermission' : settling ? ' is-closing' : isClosingSoon ? ' is-closing' : '')
              }
              aria-live="polite"
            >
              <span className={'casino-timer-pill' + (spinning ? ' is-spinning-badge' : '')} aria-hidden="true">
                {spinning ? '•••' : intermission ? `${opensIn} с` : settling ? '0 с' : pendingRound ? `${seconds} с` : '—'}
              </span>
              <div className="casino-countdown-body">
                <b>
                  {spinning
                    ? (spinPhase === 'rolling' ? 'Кулька докатується по секторах…' : 'Ставки закрито · Колесо обертається…')
                    : intermission
                      ? `Підсумок раунду · нові ставки через ${opensIn} с`
                      : settling
                        ? 'Ставки закрито · запускаємо оберт…'
                        : pendingRound
                          ? (myPendingBet ? 'Ставку прийнято · очікуємо автооберт' : `Автооберт через ${seconds} с — зробіть ставку`)
                          : 'Підготовка наступного раунду…'}
                </b>
                <small>
                  {spinning
                    ? 'Спостерігайте за кулькою — виграшний сектор визначиться після зупинки'
                    : intermission
                      ? 'Пауза між раундами — готуйте вибір на наступний оберт'
                      : settling
                        ? 'Очікуємо результат від сервера…'
                        : pendingRound
                          ? (pendingRound.bets.length > 0
                            ? `Підтверджено ставок у раунді: ${pendingRound.bets.length}`
                            : 'Колесо крутиться автоматично навіть без ставок')
                          : 'Зачекайте мить перед новим відліком.'}
                </small>
                <span className="casino-countdown-bar" aria-hidden="true">
                  <i style={{ width: `${progressPct}%` }} />
                </span>
              </div>
            </div>

            <div
              className={
                'casino-result' +
                (spinning ? ' is-spinning' : isWinBanner ? ' is-win' : '')
              }
              aria-live="polite"
            >
              {spinning ? (
                <>
                  <span className="roulette-result-number quiet is-spinning-badge" aria-hidden="true">•••</span>
                  <div>
                    <b>{spinPhase === 'rolling' ? 'Кулька обирає сектор…' : 'Колесо набирає обертів…'}</b>
                    <small>Результат з’явиться після повної зупинки кульки.</small>
                  </div>
                </>
              ) : shownLatest ? (
                <>
                  <span key={shownLatest.id} className={'roulette-result-number result-' + shownLatest.color}>{shownLatest.number}</span>
                  <div>
                    {latestResults.length === 0 ? (
                      <>
                        <b>Випало {shownLatest.number} · {rouletteNames[shownLatest.color]}</b>
                        <small>Автооберт без ставок у попередньому раунді</small>
                        <strong>Встигніть підтвердити ставку на поточний оберт</strong>
                      </>
                    ) : (
                      <>
                        <b>{winnerName} · {rouletteNames[shownLatest.color]}</b>
                        <small>
                          {bestLatest
                            ? `Ставка на ${spinPickLabel(bestLatest)} · ${fmt(bestLatest.stake)}`
                            : `Учасників у раунді: ${latestResults.length}`}
                        </small>
                        <strong className={isWinBanner ? 'is-paid' : ''}>
                          {isWinBanner ? (
                            <><Sparkles size={13} aria-hidden="true" /> Виплата {fmt(myLatest ? myLatest.payout : totalPayout)}</>
                          ) : (
                            'Цього разу без виграшу'
                          )}
                        </strong>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <span className="roulette-result-number result-green">0</span>
                  <div>
                    <b>Колесо запущено</b>
                    <small>Ставки відкриті — встигніть підтвердити до завершення таймера</small>
                    <strong>Зелений 0 виплачує ×36 разом зі ставкою</strong>
                  </div>
                </>
              )}
            </div>

            {!spinning && pendingRound && pendingRound.bets.length > 0 && (
              <ul className="casino-pending-bets" aria-label="Підтверджені ставки раунду">
                {pendingRound.bets.map(item => (
                  <li key={item.player} className={item.player === you ? 'is-mine' : undefined}>
                    <b>{room.players.find(p => p.id === item.player)?.name ?? 'Гравець'}{item.player === you ? ' (ви)' : ''}</b>
                    <span>{pickSummary(item.pick)}</span>
                    <strong>{fmt(item.stake)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form
            className="casino-bet-panel"
            onSubmit={event => {
              event.preventDefault()
              if (!canConfirm || submittingRef.current) return
              submittingRef.current = true
              // On phones the confirm button sits below the wheel. Follow only our own bet.
              if (stage.current && stage.current.getBoundingClientRect().top < 0) {
                stage.current.scrollIntoView({
                  block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                })
              }
              void send({ type: 'confirm', round: roundSerial, bet: parsedBet, pick }).finally(() => {
                submittingRef.current = false
              })
            }}
          >
            <div className="casino-cloth" role="group" aria-label="Ігрове поле рулетки" inert={locked}>
              <div className="casino-numbers-grid">
                <button
                  type="button"
                  className={
                    'cloth-cell cloth-zero' +
                    (zeroSelected ? ' is-selected' : '') +
                    (shownLatest?.number === 0 ? ' is-landed' : '')
                  }
                  aria-label="Число 0, зелений, виплата ×36"
                  aria-pressed={zeroSelected}
                  onClick={() => setPick({ kind: 'number', value: 0 })}
                >
                  <span className="cloth-num">0</span>
                  <small>×36</small>
                  {zeroSelected && <i className="cloth-chip" aria-hidden="true">◎</i>}
                </button>

                {Array.from({ length: 36 }, (_, idx) => {
                  const num = idx + 1
                  const color = rouletteColor(num)
                  const selected = pick.kind === 'number' && pick.value === num
                  const covered = pick.kind !== 'number' && coversNumber(pick, num)
                  const landed = shownLatest?.number === num
                  const col = Math.floor(idx / 3) + 2
                  const row = 3 - (idx % 3)
                  return (
                    <button
                      key={num}
                      type="button"
                      className={
                        `cloth-cell cloth-${color}` +
                        (selected ? ' is-selected' : '') +
                        (covered ? ' is-covered' : '') +
                        (landed ? ' is-landed' : '')
                      }
                      style={{ '--col': col, '--row': row } as CSSProperties}
                      aria-label={`Число ${num}, ${rouletteNames[color].toLocaleLowerCase('uk-UA')}, виплата ×36`}
                      aria-pressed={selected}
                      onClick={() => setPick({ kind: 'number', value: num })}
                    >
                      <span className="cloth-num">{num}</span>
                      {selected && <i className="cloth-chip" aria-hidden="true">◎</i>}
                    </button>
                  )
                })}
              </div>

              <div className="casino-outside-dozens" role="group" aria-label="Ставки на дюжини">
                {([
                  [1, '1–12'],
                  [2, '13–24'],
                  [3, '25–36'],
                ] as const).map(([dozen, label]) => {
                  const candidate: RoulettePick = { kind: 'dozen', value: dozen }
                  const selected = isSamePick(pick, candidate)
                  return (
                    <button
                      key={dozen}
                      type="button"
                      className={'outside-btn' + (selected ? ' is-selected' : '')}
                      aria-pressed={selected}
                      onClick={() => setPick(candidate)}
                    >
                      <span>{label}</span>
                      <small>×3</small>
                    </button>
                  )
                })}
              </div>

              <div className="casino-outside-even" role="group" aria-label="Ставки на колір і парність">
                <button
                  type="button"
                  className={'outside-btn' + (isSamePick(pick, { kind: 'parity', value: 'even' }) ? ' is-selected' : '')}
                  aria-pressed={isSamePick(pick, { kind: 'parity', value: 'even' })}
                  onClick={() => setPick({ kind: 'parity', value: 'even' })}
                >
                  <span>Парне</span>
                  <small>×2</small>
                </button>
                <button
                  type="button"
                  className={'outside-btn outside-red' + (isSamePick(pick, { kind: 'color', value: 'red' }) ? ' is-selected' : '')}
                  aria-pressed={isSamePick(pick, { kind: 'color', value: 'red' })}
                  onClick={() => setPick({ kind: 'color', value: 'red' })}
                >
                  <span>Червоний</span>
                  <small>×2</small>
                </button>
                <button
                  type="button"
                  className={'outside-btn outside-green' + (zeroSelected ? ' is-selected' : '')}
                  aria-pressed={pick.kind === 'color' && pick.value === 'green'}
                  onClick={() => setPick({ kind: 'color', value: 'green' })}
                >
                  <span>Зелений 0</span>
                  <small>×36</small>
                </button>
                <button
                  type="button"
                  className={'outside-btn outside-black' + (isSamePick(pick, { kind: 'color', value: 'black' }) ? ' is-selected' : '')}
                  aria-pressed={isSamePick(pick, { kind: 'color', value: 'black' })}
                  onClick={() => setPick({ kind: 'color', value: 'black' })}
                >
                  <span>Чорний</span>
                  <small>×2</small>
                </button>
                <button
                  type="button"
                  className={'outside-btn' + (isSamePick(pick, { kind: 'parity', value: 'odd' }) ? ' is-selected' : '')}
                  aria-pressed={isSamePick(pick, { kind: 'parity', value: 'odd' })}
                  onClick={() => setPick({ kind: 'parity', value: 'odd' })}
                >
                  <span>Непарне</span>
                  <small>×2</small>
                </button>
              </div>
            </div>

            <div className="casino-selection-bar">
              <div>
                <small>Ваша ставка</small>
                <strong key={pickSummary(pick)}>{pickSummary(pick)} · ×{factor}</strong>
              </div>
              <div className="casino-potential">
                <small>Можлива виплата</small>
                <strong>{validBet ? fmt(potentialPayout) : '—'}</strong>
              </div>
            </div>

            <div className="casino-quick-chips" role="group" aria-label="Швидкий вибір ставки">
              {QUICK_CHIPS.map(value => (
                <button
                  key={value}
                  type="button"
                  className="casino-chip-btn"
                  aria-pressed={validBet && parsedBet === value}
                  disabled={!you || !balance || locked || value > maxBet}
                  onClick={() => setBet(String(value))}
                >
                  {value}
                </button>
              ))}
              <button
                type="button"
                className="casino-chip-btn"
                disabled={!you || !balance || locked || maxBet < 1}
                onClick={() => adjustBet((validBet ? parsedBet : 2) / 2)}
              >
                ½
              </button>
              <button
                type="button"
                className="casino-chip-btn"
                disabled={!you || !balance || locked || maxBet < 1}
                onClick={() => adjustBet((validBet ? parsedBet : 1) * 2)}
              >
                ×2
              </button>
              <button
                type="button"
                className="casino-chip-btn"
                aria-pressed={validBet && maxBet > 0 && parsedBet === maxBet}
                disabled={!you || !balance || locked || maxBet < 1}
                onClick={() => setBet(String(maxBet))}
              >
                Макс.
              </button>
            </div>

            <div className="casino-wager-row">
              <label>
                Ставка, фішки
                <input
                  aria-label="Ставка, фішки"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(1, maxBet)}
                  step={1}
                  value={bet}
                  onChange={event => setBet(event.target.value)}
                  required
                  disabled={!you || !balance || locked}
                />
              </label>
              <button type="submit" className="button primary casino-spin-btn" disabled={!canConfirm}>
                <CircleDot size={17} className={spinning ? 'casino-spin-icon' : undefined} />
                {spinning
                  ? (spinPhase === 'rolling' ? 'Кулька докатується…' : 'Колесо крутиться…')
                  : intermission ? `Ставки через ${opensIn} с`
                    : settling ? 'Запускаємо оберт…'
                      : myPendingBet
                        ? 'Ставку підтверджено'
                        : pendingRound && seconds > 0
                          ? `Підтвердити ставку · ${seconds} с`
                          : 'Підтвердити ставку'}
              </button>
            </div>
            {betOverBalance && <p className="casino-note is-warning" role="alert">Ставка перевищує ваш баланс ({fmt(maxBet)}).</p>}

            {!you ? (
              <p className="casino-note">Увійдіть у кімнату як гравець, щоб робити ставки.</p>
            ) : !balance ? (
              <div className="casino-empty-balance">
                <p>{host ? 'На балансі немає фішок для ставки.' : 'Попросіть організатора поповнити ваш баланс.'}</p>
                {host && (
                  <button type="button" className="button primary" onClick={grant}>
                    <HandCoins size={16} /> Поповнити баланс
                  </button>
                )}
              </div>
            ) : (
              <p className="casino-note">
                Колесо обертається автоматично за таймером. Встигніть підтвердити одну ставку до кінця відліку. Виплата враховує ставку: 0 або число — ×36, дюжина — ×3, колір/парність — ×2.
              </p>
            )}
            {error && <div className="inline-error" role="alert">{error}</div>}
          </form>
        </div>

        <section className="casino-history" aria-label="Останні оберти">
          <div className="casino-history-head">
            <h2>Останні оберти <span>{shownHistory.length}</span></h2>
            {shownHistory.length > 0 && (
              <div className="casino-streak" aria-label="Останні випалі числа">
                {shownHistory.slice(0, 12).map(spin => (
                  <span
                    key={spin.id}
                    className={'streak-dot result-' + spin.color}
                    title={`${spin.number} · ${rouletteNames[spin.color]}`}
                  >
                    {spin.number}
                  </span>
                ))}
              </div>
            )}
          </div>
          {historyRows.length > 0 ? (
            <ol>
              {historyRows.map(({ spin, pay, key }) => (
                <li key={key}>
                  <span className={'roulette-result-number result-' + spin.color}>{spin.number}</span>
                  <div>
                    <b>{room.players.find(player => player.id === pay.player)?.name ?? 'Гравець'}</b>
                    <small>{spinPickLabel(pay)} · ставка {fmt(pay.stake)}</small>
                  </div>
                  <strong className={pay.payout > 0 ? 'paid' : ''}>
                    {pay.payout > 0 ? '+' + fmt(pay.payout) : '−' + fmt(pay.stake)}
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <p>Тут з’являться результати всіх гравців у кімнаті.</p>
          )}
        </section>
      </div>
    </section>
  )
}
