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
