// Cooldowns are at most one second. Retain idle counters briefly across reconnects.
export function socketLimits() {
  const counters = new Map<string, {start:number; calls:number; last:Map<string,number>}>()
  let nextCleanup = 0
  return (key:string, event:string, cooldown:number, now = Date.now()) => {
    if (now >= nextCleanup) {
      for (const [id,state] of counters) if (now - state.start > 2000) counters.delete(id)
      nextCleanup = now + 2000
    }
    let state = counters.get(key)
    if (!state) {
      state = {start:now, calls:0, last:new Map()}
      counters.set(key,state)
    }
    if (now - state.start >= 1000) { state.start = now; state.calls = 0 }
    const last = state.last.get(event)
    if (++state.calls > 24 || (last !== undefined && now - last < cooldown)) return false
    state.last.set(event,now)
    return true
  }
}

// All limits are process-local. Charge a protected join before starting scrypt,
// including a spectator join. Reconnecting does not reset the shared windows.
export function protectedJoins() {
  const attempts = new Map<string, number[]>()
  const windowMs = 60_000
  let cleanup = 0
  return (code: string, socketId: string, accountId: string | undefined, now = Date.now()) => {
    const since = now - windowMs
    if (cleanup <= now) {
      for (const [key, times] of attempts) if (times[times.length - 1] <= since) attempts.delete(key)
      cleanup = now + 10_000
    }
    const limits: [string, number][] = [['room:' + code, 30], ['socket:' + socketId, 6]]
    if (accountId) limits.push(['account:' + accountId, 6])
    const next = []
    for (const [key, max] of limits) {
      const times = (attempts.get(key) ?? []).filter(t => t > since)
      if (times.length >= max) return false
      next.push({ key, times })
    }
    for (const { key, times } of next) attempts.set(key, [...times, now])
    return true
  }
}

export function commandLimits() {
  const allow = socketLimits()
  const pending = new Map<string, number>()
  return (socketId: string, accountId: string | undefined, event: string, cooldown: number, now = Date.now()) => {
    const connection = 'socket:' + socketId
    const principal = accountId ? 'account:' + accountId : connection
    if (!allow(connection, event, cooldown, now)
      || (accountId && !allow(principal, event, cooldown, now))) return
    const count = pending.get(principal) ?? 0
    if (count >= 8) return
    pending.set(principal, count + 1)
    return () => {
      const left = (pending.get(principal) ?? 1) - 1
      if (left) pending.set(principal, left)
      else pending.delete(principal)
    }
  }
}
