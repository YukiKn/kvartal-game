import { useEffect, useRef, useState } from 'react'

function readReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReducedMotion)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches)
    setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => (typeof document === 'undefined' ? true : !document.hidden))
  useEffect(() => {
    if (typeof document === 'undefined') return
    const onChange = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

// Count down against server time. Timers are only a repaint trigger. A
// delayed tick or a background tab must never extend the actual deadline.
export function useRemaining(deadline: number | null, offset: number, step: number) {
  const visible = usePageVisible()
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!visible || deadline === null) return
    let timer: number
    const schedule = () => {
      const left = deadline - offset - Date.now()
      if (left <= 0) return
      timer = window.setTimeout(() => {
        redraw(value => value + 1)
        schedule()
      }, (left % step) || step)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [deadline, offset, step, visible])
  return deadline === null ? 0 : Math.max(0, deadline - offset - Date.now())
}

function easeOutExpo(t: number) {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)
}

export type AnimatedNumberState = {
  displayValue: number
  delta: number
  trend: 'up' | 'down' | null
  pulseKey: number
}

/**
 * Timestamp-driven numeric interpolation for balances and counters.
 * Snaps immediately on mount, resetKey change, prefers-reduced-motion, or hidden tab.
 */
export function useAnimatedNumber(
  target: number,
  options?: { duration?: number; resetKey?: string | number },
): AnimatedNumberState {
  const duration = options?.duration ?? 380
  const resetKey = options?.resetKey
  const reduced = useReducedMotion()

  const [state, setState] = useState<AnimatedNumberState>({
    displayValue: target,
    delta: 0,
    trend: null,
    pulseKey: 0,
  })
  const prevTargetRef = useRef(target)
  const prevResetRef = useRef(resetKey)
  const displayRef = useRef(target)
  const pulseRef = useRef(0)

  useEffect(() => {
    if (prevResetRef.current !== resetKey) {
      prevResetRef.current = resetKey
      prevTargetRef.current = target
      displayRef.current = target
      setState({ displayValue: target, delta: 0, trend: null, pulseKey: pulseRef.current })
      return
    }

    const previous = prevTargetRef.current
    if (previous === target) return
    prevTargetRef.current = target

    const delta = target - previous
    const trend: 'up' | 'down' = delta > 0 ? 'up' : 'down'
    const nextPulse = ++pulseRef.current

    if (reduced || (typeof document !== 'undefined' && document.hidden)) {
      displayRef.current = target
      setState({ displayValue: target, delta: 0, trend: null, pulseKey: nextPulse })
      return
    }

    const from = displayRef.current
    let rafId = 0
    let startTime: number | null = null
    let cancelled = false

    const snap = () => {
      if (cancelled) return
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      displayRef.current = target
      setState({ displayValue: target, delta: 0, trend: null, pulseKey: nextPulse })
    }

    const onVisibility = () => {
      if (document.hidden) snap()
    }
    document.addEventListener('visibilitychange', onVisibility)

    setState({ displayValue: from, delta, trend, pulseKey: nextPulse })

    const tick = (now: number) => {
      if (cancelled) return
      if (startTime === null) startTime = now
      const u = Math.min(1, (now - startTime) / duration)
      const current = u >= 1 ? target : Math.round(from + (target - from) * easeOutExpo(u))
      displayRef.current = current
      setState(prev => (prev.displayValue === current ? prev : { ...prev, displayValue: current }))
      if (u < 1) rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    const clearDelta = window.setTimeout(() => {
      if (!cancelled) setState(prev => ({ ...prev, delta: 0, trend: null }))
    }, 950)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (rafId) cancelAnimationFrame(rafId)
      window.clearTimeout(clearDelta)
    }
  }, [target, duration, resetKey, reduced])

  return state
}
