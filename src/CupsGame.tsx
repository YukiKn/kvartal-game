import { useEffect, useId, useRef, useState } from 'react'
import { CupSoda, HandCoins, RotateCw, Sparkles, Wallet } from 'lucide-react'
import { useReducedMotion } from './useMotion.ts'
import { CUPS_MAX_BET, type CupIndex, type CupSwap, type CupsAction, type CupsTurn } from '../shared/cups.ts'
import type { CardGameView, PublicRoom } from '../shared/protocol.ts'

export type CupsTableProps = {
  room?: PublicRoom
  soloHistory?: CupsTurn[]
  game?: CardGameView
  you: string | null
  host: boolean
  grant: () => void
  pending: boolean
  error: string
  send: (action: CupsAction) => Promise<boolean>
}

const fmt = (n: number) => n.toLocaleString('uk-UA') + ' ◎'
const CUP_INDICES: readonly CupIndex[] = [0, 1, 2]
const QUICK_BETS = [10, 25, 50] as const

const CONVERGE_MS = 180
const FANOUT_MS = 120

function easeInOutSine(t: number) {
  return 0.5 - 0.5 * Math.cos(Math.PI * t)
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3
}

type SwapStep = {
  fromSlots: [CupIndex, CupIndex, CupIndex]
  frontCup: CupIndex
  backCup: CupIndex
  stillCup: CupIndex
  a: CupIndex
  b: CupIndex
}

function buildShufflePlan(swaps: CupSwap[]) {
  const startSlotToCup: [CupIndex, CupIndex, CupIndex] = [0, 1, 2]
  for (let i = swaps.length - 1; i >= 0; i--) {
    const [a, b] = swaps[i]
    const tmp = startSlotToCup[a]
    startSlotToCup[a] = startSlotToCup[b]
    startSlotToCup[b] = tmp
  }

  const startPos: [number, number, number] = [0, 1, 2]
  for (let slot = 0; slot < 3; slot++) {
    startPos[startSlotToCup[slot]] = slot
  }

  const slotToCup: [CupIndex, CupIndex, CupIndex] = [...startSlotToCup]
  const steps: SwapStep[] = []
  for (const [a, b] of swaps) {
    if (a === b) continue
    const fromSlots: [CupIndex, CupIndex, CupIndex] = [0, 1, 2]
    for (let slot = 0; slot < 3; slot++) {
      fromSlots[slotToCup[slot]] = slot as CupIndex
    }
    const frontCup = slotToCup[a]
    const backCup = slotToCup[b]
    const stillSlot = (3 - a - b) as CupIndex
    const stillCup = slotToCup[stillSlot]
    steps.push({ fromSlots, frontCup, backCup, stillCup, a, b })
    slotToCup[a] = backCup
    slotToCup[b] = frontCup
  }

  return { startPos, steps }
}

function KvartalCoin({ glowing = false }: { glowing?: boolean }) {
  const uid = useId()
  return (
    <svg
      className={'cups-coin' + (glowing ? ' is-glowing' : '')}
      viewBox="0 0 76 48"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-face`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#fff7d1" />
          <stop offset="42%" stopColor="#f4cb6b" />
          <stop offset="82%" stopColor="#c98f32" />
          <stop offset="100%" stopColor="#94621b" />
        </radialGradient>
        <linearGradient id={`${uid}-edge`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8a5916" />
          <stop offset="35%" stopColor="#f3cd74" />
          <stop offset="70%" stopColor="#b87e25" />
          <stop offset="100%" stopColor="#774b11" />
        </linearGradient>
      </defs>
      <ellipse cx="38" cy="36" rx="30" ry="10" fill="#041815" opacity="0.58" />
      <path
        d="M11 23v6c0 6.8 12.1 12.2 27 12.2s27-5.4 27-12.2v-6H11Z"
        fill={`url(#${uid}-edge)`}
      />
      <ellipse
        cx="38"
        cy="23"
        rx="27"
        ry="12.2"
        fill={`url(#${uid}-face)`}
        stroke="#ffe8a8"
        strokeWidth="1.5"
      />
      <ellipse
        cx="38"
        cy="23"
        rx="21.5"
        ry="9.2"
        fill="none"
        stroke="#9b661c"
        strokeWidth="1.1"
        strokeDasharray="2.4 1.8"
      />
      <text
        x="38"
        y="27.2"
        textAnchor="middle"
        fill="#6b420c"
        fontSize="14.5"
        fontWeight="800"
        fontFamily="var(--display), sans-serif"
      >
        ◎
      </text>
      <ellipse cx="29" cy="18.5" rx="7" ry="2.2" fill="#fffdf0" opacity="0.45" transform="rotate(-12 29 18.5)" />
    </svg>
  )
}

function CupVessel({ highlighted = false }: { highlighted?: boolean }) {
  const uid = useId()
  return (
    <svg className="cups-vessel" viewBox="0 0 120 132" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="1" y2="0.12">
          <stop offset="0%" stopColor="#4f1825" />
          <stop offset="22%" stopColor="#8e2c3f" />
          <stop offset="44%" stopColor="#ad3c4f" />
          <stop offset="72%" stopColor="#6c1f30" />
          <stop offset="100%" stopColor="#3c111c" />
        </linearGradient>
        <linearGradient id={`${uid}-brass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8b6428" />
          <stop offset="26%" stopColor="#f3d484" />
          <stop offset="52%" stopColor="#fff0be" />
          <stop offset="78%" stopColor="#c99944" />
          <stop offset="100%" stopColor="#77521d" />
        </linearGradient>
        <linearGradient id={`${uid}-top`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c5495c" />
          <stop offset="100%" stopColor="#651c2d" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="45%" stopColor="#fff3d4" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Main inverted tapered cup body */}
      <path
        d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z"
        fill={`url(#${uid}-body)`}
        stroke={highlighted ? '#f8dc91' : '#d2ab5d'}
        strokeOpacity={highlighted ? '0.95' : '0.45'}
        strokeWidth={highlighted ? '1.8' : '1.1'}
      />

      {/* Specular lacquer highlight */}
      <path
        d="M38 25 L50 25 L43 111 L28 109 Z"
        fill={`url(#${uid}-sheen)`}
      />

      {/* Inverted base (top surface of the overturned cup) */}
      <ellipse
        cx="60"
        cy="23"
        rx="29"
        ry="8.5"
        fill={`url(#${uid}-top)`}
        stroke={`url(#${uid}-brass)`}
        strokeWidth="2.4"
      />
      <ellipse
        cx="60"
        cy="23"
        rx="20.5"
        ry="5.2"
        fill="none"
        stroke="#f7dfa0"
        strokeOpacity="0.45"
        strokeWidth="1"
      />

      {/* Upper brass accent band */}
      <path
        d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z"
        fill={`url(#${uid}-brass)`}
      />

      {/* Subtle geometric diamond motif */}
      <path
        d="M60 61 L69 72 L60 83 L51 72 Z"
        fill="none"
        stroke="#f3d284"
        strokeOpacity="0.7"
        strokeWidth="1.4"
      />
      <circle cx="60" cy="72" r="2.6" fill="#f7dca0" opacity="0.82" />

      {/* Lower brass rim */}
      <path
        d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z"
        fill={`url(#${uid}-brass)`}
      />
      <path
        d="M18.5 101.5 C39 110 81 110 101.5 101.5"
        fill="none"
        stroke="#4b1320"
        strokeWidth="1.2"
        opacity="0.7"
      />
    </svg>
  )
}

export function CupsShowcase() {
  const uid = useId()
  return (
    <svg
      className="cups-showcase"
      viewBox="0 0 420 225"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-spot`} cx="50%" cy="58%" r="52%">
          <stop offset="0%" stopColor="#f5d17d" stopOpacity="0.22" />
          <stop offset="65%" stopColor="#1b5e4d" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#092925" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-cup`} x1="0" y1="0" x2="1" y2="0.12">
          <stop offset="0%" stopColor="#4f1825" />
          <stop offset="24%" stopColor="#8e2c3f" />
          <stop offset="46%" stopColor="#ae3d50" />
          <stop offset="75%" stopColor="#6a1e2f" />
          <stop offset="100%" stopColor="#3c111c" />
        </linearGradient>
        <linearGradient id={`${uid}-brass`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8b6428" />
          <stop offset="28%" stopColor="#f4d585" />
          <stop offset="52%" stopColor="#fff1c2" />
          <stop offset="80%" stopColor="#c79742" />
          <stop offset="100%" stopColor="#77521d" />
        </linearGradient>
        <radialGradient id={`${uid}-coin`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#fff8d4" />
          <stop offset="45%" stopColor="#f4cb6b" />
          <stop offset="85%" stopColor="#c88d31" />
          <stop offset="100%" stopColor="#94621b" />
        </radialGradient>
      </defs>

      {/* Table glow and brass arc */}
      <ellipse cx="210" cy="166" rx="186" ry="44" fill={`url(#${uid}-spot)`} />
      <ellipse cx="210" cy="176" rx="176" ry="27" fill="none" stroke="#e4c273" strokeOpacity="0.24" strokeDasharray="4 6" />

      {/* Shadows on the felt */}
      <ellipse cx="92" cy="175" rx="44" ry="12" fill="#041917" opacity="0.58" />
      <ellipse cx="210" cy="179" rx="40" ry="11" fill="#041917" opacity="0.45" />
      <ellipse cx="328" cy="175" rx="44" ry="12" fill="#041917" opacity="0.58" />

      {/* Left cup */}
      <g transform="translate(36 62) scale(0.93)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#d2ab5d" strokeOpacity="0.5" strokeWidth="1.2" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#7c2436" stroke={`url(#${uid}-brass)`} strokeWidth="2.4" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f3d284" strokeOpacity="0.7" strokeWidth="1.4" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>

      {/* Right cup */}
      <g transform="translate(272 62) scale(0.93)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#d2ab5d" strokeOpacity="0.5" strokeWidth="1.2" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#7c2436" stroke={`url(#${uid}-brass)`} strokeWidth="2.4" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f3d284" strokeOpacity="0.7" strokeWidth="1.4" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>

      {/* Golden Kvartal coin under middle cup */}
      <g transform="translate(172 146)">
        <ellipse cx="38" cy="23" rx="34" ry="15" fill="#f7cf6c" opacity="0.22" />
        <path d="M12 20v5.5c0 6.5 11.6 11.7 26 11.7s26-5.2 26-11.7V20H12Z" fill="#a87220" />
        <ellipse cx="38" cy="20" rx="26" ry="11.7" fill={`url(#${uid}-coin)`} stroke="#ffebb0" strokeWidth="1.5" />
        <ellipse cx="38" cy="20" rx="20" ry="8.6" fill="none" stroke="#99641a" strokeWidth="1.1" strokeDasharray="2.3 1.7" />
        <text x="38" y="24.2" textAnchor="middle" fill="#6b420c" fontSize="14" fontWeight="800" fontFamily="var(--display), sans-serif">◎</text>
      </g>

      {/* Center cup slightly lifted to reveal the coin */}
      <g className="cups-showcase-lifted" transform="translate(150 22) rotate(-7 60 66)">
        <path d="M31 24 C31 19 89 19 89 24 L103 108 C103 118 17 118 17 108 Z" fill={`url(#${uid}-cup)`} stroke="#f5d585" strokeOpacity="0.85" strokeWidth="1.5" />
        <ellipse cx="60" cy="23" rx="29" ry="8.5" fill="#8b293b" stroke={`url(#${uid}-brass)`} strokeWidth="2.5" />
        <path d="M27.8 43 C44 48.5 76 48.5 92.2 43 L93.2 49 C76 54.5 44 54.5 26.8 49 Z" fill={`url(#${uid}-brass)`} />
        <path d="M60 61 L69 72 L60 83 L51 72 Z" fill="none" stroke="#f7dc96" strokeOpacity="0.85" strokeWidth="1.5" />
        <circle cx="60" cy="72" r="2.6" fill="#fbe4aa" />
        <path d="M17.2 103 C38 112 82 112 102.8 103 L104 110 C82 120 38 120 16 110 Z" fill={`url(#${uid}-brass)`} />
      </g>
    </svg>
  )
}

export function CupsTable({ room, soloHistory, game, you, host, grant, pending, error, send }: CupsTableProps) {
  const balance = game?.balance ?? 0
  const round = game?.cups
  const reducedMotion = useReducedMotion()

  const [bet, setBet] = useState(() => String(Math.min(balance || 25, 25)))
  const [settledRevision, setSettledRevision] = useState<string | null>(null)
  const submittingRef = useRef(false)
  const runCups = (action: CupsAction) => {
    if (pending || submittingRef.current) return
    submittingRef.current = true
    void send(action).finally(() => { submittingRef.current = false })
  }

  const slotRefs = useRef<(HTMLDivElement | null)[]>([null, null, null])
  const moverRefs = useRef<(HTMLSpanElement | null)[]>([null, null, null])

  const isPlaying = round?.status === 'playing'
  const shuffling = Boolean(isPlaying && !reducedMotion && settledRevision !== round.revision)

  useEffect(() => {
    const clearTransforms = () => {
      for (const node of moverRefs.current) {
        if (!node) continue
        node.style.transform = ''
        node.style.zIndex = ''
      }
    }

    if (!round || round.status !== 'playing') {
      clearTransforms()
      return
    }

    if (reducedMotion || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      clearTransforms()
      setSettledRevision(round.revision)
      return
    }

    if (settledRevision === round.revision) {
      clearTransforms()
      return
    }

    const { startPos, steps } = buildShufflePlan(round.swaps)
    const swapsTotalMs = steps.length > 0 ? Math.min(1480, Math.max(900, steps.length * 225)) : 0
    const swapDuration = steps.length > 0 ? swapsTotalMs / steps.length : 0
    const totalDuration = CONVERGE_MS + FANOUT_MS + swapsTotalMs

    const measureStep = () => {
      const r0 = slotRefs.current[0]?.getBoundingClientRect()
      const r1 = slotRefs.current[1]?.getBoundingClientRect()
      if (r0 && r1 && r1.left > r0.left) {
        return (r1.left + r1.width / 2) - (r0.left + r0.width / 2)
      }
      return 112
    }

    // Read layout once, then only on resizes. Each frame writes transforms only.
    let stepPx = measureStep()
    const observer = new ResizeObserver(() => { stepPx = measureStep() })
    for (const slot of slotRefs.current) if (slot) observer.observe(slot)

    let rafId = 0
    let startTime: number | null = null
    let cancelled = false

    const applyCup = (cup: CupIndex, pos: number, dy: number, scale: number, tilt: number, z: number, stepPx: number) => {
      const node = moverRefs.current[cup]
      if (!node) return
      const dx = (pos - cup) * stepPx
      node.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${tilt.toFixed(2)}deg)`
      node.style.zIndex = String(z)
    }

    const tick = (now: number) => {
      if (cancelled) return
      if (startTime === null) startTime = now
      const elapsed = now - startTime

      if (elapsed < CONVERGE_MS) {
        const u = easeInOutSine(elapsed / CONVERGE_MS)
        for (const cup of CUP_INDICES) {
          const pos = cup + (1 - cup) * u
          const dy = cup === 1 ? 4 * u : -3 * u
          const scale = cup === 1 ? 1 + 0.03 * u : 1 - 0.02 * u
          const z = cup === 1 ? 3 : 2
          applyCup(cup, pos, dy, scale, 0, z, stepPx)
        }
      } else if (elapsed < CONVERGE_MS + FANOUT_MS) {
        const u = easeOutCubic((elapsed - CONVERGE_MS) / FANOUT_MS)
        for (const cup of CUP_INDICES) {
          const pos = 1 + (startPos[cup] - 1) * u
          const dy = (cup === 1 ? 4 : -3) * (1 - u)
          const scale = 1 + (cup === 1 ? 0.03 : -0.02) * (1 - u)
          applyCup(cup, pos, dy, scale, 0, cup === 1 ? 3 : 2, stepPx)
        }
      } else if (elapsed < totalDuration && steps.length > 0) {
        const swapElapsed = elapsed - CONVERGE_MS - FANOUT_MS
        const stepIdx = Math.min(steps.length - 1, Math.floor(swapElapsed / swapDuration))
        const p = Math.min(1, (swapElapsed - stepIdx * swapDuration) / swapDuration)
        const u = easeInOutSine(p)
        const arc = Math.sin(Math.PI * p)
        const step = steps[stepIdx]
        const span = Math.abs(step.b - step.a)
        const arcPx = span === 2 ? Math.min(30, stepPx * 0.27) : Math.min(22, stepPx * 0.2)
        const dir = step.b > step.a ? 1 : -1

        const frontPos = step.a + (step.b - step.a) * u
        const backPos = step.b + (step.a - step.b) * u
        const stillPos = step.fromSlots[step.stillCup]

        applyCup(step.frontCup, frontPos, arcPx * arc, 1 + 0.09 * arc, dir * 3.2 * arc, 4, stepPx)
        applyCup(step.backCup, backPos, -arcPx * 0.78 * arc, 1 - 0.08 * arc, -dir * 2.4 * arc, 1, stepPx)
        applyCup(step.stillCup, stillPos, 0, 1, 0, 2, stepPx)
      } else {
        clearTransforms()
        setSettledRevision(round.revision)
        return
      }

      rafId = window.requestAnimationFrame(tick)
    }

    const settleNow = () => {
      if (cancelled) return
      cancelled = true
      window.cancelAnimationFrame(rafId)
      clearTransforms()
      setSettledRevision(round.revision)
    }

    const onVisibility = () => {
      if (document.hidden) settleNow()
    }
    document.addEventListener('visibilitychange', onVisibility)

    rafId = window.requestAnimationFrame(tick)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      observer.disconnect()
      window.cancelAnimationFrame(rafId)
      clearTransforms()
    }
  }, [round?.status, round?.revision, reducedMotion, settledRevision])

  const maxBet = Math.min(CUPS_MAX_BET, balance)
  const parsedBet = Number(bet)
  const betOverBalance = Boolean(you && balance > 0 && bet.trim() !== '' && Number.isFinite(parsedBet) && parsedBet > maxBet)
  const validBet = bet.trim() !== '' && Number.isSafeInteger(parsedBet) && parsedBet >= 1 && parsedBet <= maxBet
  const adjustBet = (nextValue: number) => {
    const clamped = Math.max(1, Math.min(maxBet, Math.floor(nextValue)))
    setBet(String(clamped))
  }
  const canStart = Boolean(you && balance > 0 && !pending && !isPlaying && validBet)
  const canPick = Boolean(you && isPlaying && !shuffling && !pending)

  const statusTone = round?.status === 'won' ? 'won' : round?.status === 'lost' ? 'lost' : isPlaying && !shuffling ? 'pick' : 'idle'
  let statusText: string
  if (round?.status === 'won') {
    statusText = `Вгадано! Виплата ${fmt(round.payout)}`
  } else if (round?.status === 'lost') {
    statusText = round.coinCup !== undefined
      ? `Цього разу мимо — монетка була під стаканчиком №${round.coinCup + 1}`
      : 'Цього разу мимо'
  } else if (isPlaying) {
    if (shuffling) {
      statusText = 'Стаканчики перетасовуються…'
    } else if (reducedMotion) {
      statusText = 'Стаканчики перетасовано — оберіть один із трьох'
    } else {
      statusText = 'Оберіть стаканчик, під яким монетка'
    }
  } else if (!you) {
    statusText = 'Ви спостерігаєте за столом «Три стаканчики»'
  } else if (!balance) {
    statusText = 'Поповніть баланс, щоб розпочати раунд'
  } else {
    statusText = 'Зробіть ставку та натисніть «Перетасувати»'
  }

  const startLabel = isPlaying
    ? (shuffling ? 'Стаканчики рухаються…' : 'Оберіть стаканчик')
    : round
      ? 'Перетасувати знову'
      : 'Перетасувати'

  const history = room?.cupsGame?.history ?? soloHistory ?? []

  return (
    <section className="club-play cups-room" aria-busy={pending}>
      <div className="cups-table">
        <div className="cups-topline">
          <span><CupSoda size={17} /> Три стаканчики · виплата ×3</span>
          {you && <strong><Wallet size={16} />{fmt(balance)}</strong>}
        </div>

        <div className="cups-layout">
          <div className="cups-stage">
            <div className={'cups-arena' + (canPick ? ' is-picking' : '') + (shuffling ? ' is-shuffling' : '')}>
              <div className="cups-slots" role="group" aria-label="Стаканчики на столі">
                {CUP_INDICES.map(index => {
                  const isInitialShowcase = !round && index === 1
                  const isRevealed = round?.status === 'won' || round?.status === 'lost'
                  const isPicked = isRevealed && round.pickedCup === index
                  const isCoinSlot = isInitialShowcase || (isRevealed && round.coinCup === index)
                  const isLifted = isInitialShowcase || isPicked || (round?.status === 'lost' && round.coinCup === index)
                  const isWonCup = round?.status === 'won' && isPicked
                  const isMissedCup = round?.status === 'lost' && isPicked

                  return (
                    <div
                      key={index}
                      ref={node => { slotRefs.current[index] = node }}
                      className={
                        'cups-slot' +
                        (isLifted ? ' is-lifted' : '') +
                        (isWonCup ? ' is-won' : '') +
                        (isMissedCup ? ' is-missed' : '')
                      }
                    >
                      <button
                        type="button"
                        className="cups-cup-btn"
                        aria-label={isPlaying && !shuffling ? `Стаканчик ${index + 1} — обрати` : `Стаканчик ${index + 1}`}
                        disabled={!canPick}
                        onClick={() => {
                          if (round && canPick) {
                            runCups({ type: 'pick', cup: index, revision: round.revision })
                          }
                        }}
                      >
                        <span className="cups-felt-pad" aria-hidden="true" />
                        {isCoinSlot && (
                          <span className="cups-coin-holder" aria-hidden="true">
                            <KvartalCoin glowing={isWonCup || (round?.status === 'lost' && round.coinCup === index)} />
                          </span>
                        )}
                        <span
                          ref={node => { moverRefs.current[index] = node }}
                          className="cups-cup-mover"
                        >
                          <span className="cups-cup-visual">
                            <span className="cups-cup-shadow" aria-hidden="true" />
                            <CupVessel highlighted={isWonCup || (canPick && !pending)} />
                          </span>
                        </span>
                      </button>
                      <span className="cups-slot-label" aria-hidden="true">
                        №{index + 1}
                        {isWonCup && <b>Виграш</b>}
                        {isMissedCup && <b>Порожньо</b>}
                        {round?.status === 'lost' && round.coinCup === index && <b>Монетка</b>}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className={'cups-status tone-' + statusTone} aria-live="polite">
              <span key={statusTone} className="cups-status-dot" aria-hidden="true">
                {round?.status === 'won' ? <Sparkles size={16} /> : <CupSoda size={16} />}
              </span>
              <div>
                <strong>{statusText}</strong>
                {isPlaying && (
                  <small>Ставка {fmt(round.bet)} · можлива виплата {fmt(round.bet * 3)}</small>
                )}
              </div>
            </div>
          </div>

          <div className="cups-controls">
            <form
              className="cups-bet-panel"
              onSubmit={event => {
                event.preventDefault()
                if (canStart) runCups({ type: 'start', bet: parsedBet })
              }}
            >
              <label className="cups-bet-field">
                <span>Ставка, фішки</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(1, maxBet)}
                  step={1}
                  value={bet}
                  onChange={event => setBet(event.target.value)}
                  disabled={!you || !balance || pending || isPlaying}
                  required
                />
              </label>

              <div className="cups-quick-row" role="group" aria-label="Швидкий вибір ставки">
                {QUICK_BETS.map(value => (
                  <button
                    key={value}
                    type="button"
                    className="cups-quick-btn"
                    aria-pressed={validBet && parsedBet === value}
                    disabled={!you || !balance || pending || isPlaying || value > maxBet}
                    onClick={() => setBet(String(value))}
                  >
                    {value}
                  </button>
                ))}
                <button
                  type="button"
                  className="cups-quick-btn"
                  disabled={!you || !balance || pending || isPlaying || maxBet < 1}
                  onClick={() => adjustBet((validBet ? parsedBet : 2) / 2)}
                >
                  ½
                </button>
                <button
                  type="button"
                  className="cups-quick-btn"
                  disabled={!you || !balance || pending || isPlaying || maxBet < 1}
                  onClick={() => adjustBet((validBet ? parsedBet : 1) * 2)}
                >
                  ×2
                </button>
                <button
                  type="button"
                  className="cups-quick-btn"
                  aria-pressed={validBet && maxBet > 0 && parsedBet === maxBet}
                  disabled={!you || !balance || pending || isPlaying || maxBet < 1}
                  onClick={() => setBet(String(maxBet))}
                >
                  Макс.
                </button>
              </div>

              <button
                type="submit"
                className="button primary cups-start-btn"
                disabled={!canStart}
              >
                <RotateCw size={17} className={shuffling ? 'cups-spin-icon' : undefined} />
                {startLabel}
              </button>
              {betOverBalance && <p className="cups-notice is-warning" role="alert">Ставка перевищує ваш баланс ({fmt(maxBet)}).</p>}

              <p className="cups-rule-hint">
                Ставка списується одразу. За вгаданий стаканчик виплата <strong>×3</strong> разом зі ставкою (чистий виграш <strong>×2</strong>).
              </p>

              {!you ? (
                <p className="cups-notice">Увійдіть у кімнату як гравець, щоб робити ставки.</p>
              ) : !balance && !isPlaying ? (
                <div className="cups-empty-balance">
                  <p>{host ? 'На балансі немає фішок для ставки.' : 'На балансі немає фішок. Попросіть організатора поповнити ваш баланс.'}</p>
                  {host && (
                    <button type="button" className="button primary" onClick={grant}>
                      <HandCoins size={16} /> Поповнити баланс
                    </button>
                  )}
                </div>
              ) : null}

              {error && <div className="inline-error" role="alert">{error}</div>}
            </form>
          </div>
        </div>

        <section className="cups-history" aria-label="Останні раунди">
          <h2>Останні раунди <span>{history.length}</span></h2>
          {history.length > 0 ? (
            <ol>
              {history.slice(0, 8).map(turn => {
                const playerName = room ? room.players.find(p => p.id === turn.player)?.name ?? 'Гравець' : 'Ви'
                const won = turn.payout > 0
                return (
                  <li key={turn.id}>
                    <span className={'cups-history-badge' + (won ? ' is-won' : '')} aria-hidden="true">
                      №{turn.coinCup + 1}
                    </span>
                    <div>
                      <b>{playerName}</b>
                      <small>
                        Обрав №{turn.pickedCup + 1} · монетка №{turn.coinCup + 1} · ставка {fmt(turn.stake)}
                      </small>
                    </div>
                    <strong className={won ? 'paid' : ''}>
                      {won ? '+' + fmt(turn.payout) : '−' + fmt(turn.stake)}
                    </strong>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p>Тут з’являться результати раундів.</p>
          )}
        </section>
      </div>
    </section>
  )
}
