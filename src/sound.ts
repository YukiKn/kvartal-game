import { readSetting, writeSetting } from './savedRooms.ts'
import { useEffect, useRef, useState } from 'react'
import type { PublicRoom } from '../shared/protocol.ts'

const storageKey = 'kvartal-sound'
const scores = {
  turn: [440, 554, 659],
  next: [330, 415],
  roll: [220, 281, 334],
  card: [587, 740, 880],
  trade: [392, 494, 587],
  reward: [523, 784, 1047],
  loss: [392, 330, 262],
  win: [523, 659, 784, 1047],
} as const

export function useBoardSounds(room: PublicRoom | undefined, you: string | null) {
  const [enabled, setEnabled] = useState(() => readSetting(storageKey) !== 'off')
  const context = useRef<AudioContext | null>(null)
  const observed = useRef({ turn: '', winner: '', roll: 0, code: '', card: 0, roulette: 0, trades: '' })

  function unlock() {
    if (!window.AudioContext) return
    try {
      context.current ??= new AudioContext()
      if (context.current.state === 'suspended') void context.current.resume().catch(() => {})
    } catch {
      // Audio is optional on devices where Web Audio is unavailable.
    }
  }

  function play(score: keyof typeof scores, active = enabled) {
    const audio = context.current
    if (!active || !audio || audio.state !== 'running') return
    const now = audio.currentTime
    const pause = score === 'roll' ? 0.035 : 0.115
    const length = score === 'roll' ? 0.085 : 0.23
    scores[score].forEach((frequency, index) => {
      const start = now + index * pause
      const oscillator = audio.createOscillator()
      const gain = audio.createGain()
      oscillator.type = score === 'roll' ? 'triangle' : 'sine'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(score === 'roll' ? .055 : score === 'next' ? .06 : .12, start + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.001, start + length)
      oscillator.connect(gain).connect(audio.destination)
      oscillator.start(start)
      oscillator.stop(start + length)
    })
  }

  useEffect(() => {
    if (!enabled) return
    window.addEventListener('pointerup', unlock, { passive: true })
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerup', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [enabled])

  const player = room?.players[room.turn]
  const code = room?.code ?? ''
  const turn = room?.status === 'playing' && player ? `${room.round}:${player.id}` : ''
  const winner = room?.winner ?? ''
  const roll = room?.rollNumber ?? 0
  const card = room?.card?.id ?? 0
  const roulette = room?.roulette?.id ?? 0
  const trades = room?.trades.map(item => item.id).sort().join('|') ?? ''

  useEffect(() => {
    const previous = observed.current
    observed.current = { turn, winner, roll, code, card, roulette, trades }
    if (previous.code !== code) return
    if (winner && winner !== previous.winner) play('win')
    else if (turn && turn !== previous.turn) play(player?.id === you ? 'turn' : 'next')
    else if (roll > previous.roll) play('roll')
    else if (roulette && roulette !== previous.roulette) play(room?.roulette?.payout ? 'reward' : 'loss')
    else if (card && card !== previous.card) play('card')
    else if (trades && trades !== previous.trades) play('trade')
  }, [code, turn, winner, roll, card, roulette, trades, player?.id, you, enabled])

  function toggle() {
    const next = !enabled
    setEnabled(next)
    writeSetting(storageKey, next ? 'on' : 'off')
    if (next) {
      unlock()
      const audio = context.current
      if (audio) void audio.resume().then(() => play('turn', true)).catch(() => {})
    }
  }

  return { enabled, toggle }
}
