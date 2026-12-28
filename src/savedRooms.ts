import type { Session } from '../shared/protocol.ts'

export function readSetting(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function writeSetting(key: string, value: string) {
  try { localStorage.setItem(key, value); return true } catch { return false }
}

function readSessions(key: string): Session[] {
  try {
    const parsed = JSON.parse(readSetting(key) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    return Object.values(parsed).filter((s: any): s is Session =>
      s && typeof s.code === 'string' && /^[A-Z0-9]{5}$/.test(s.code) &&
      typeof s.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s.token) &&
      (s.playerId === null || typeof s.playerId === 'string'))
  } catch { return [] }
}

// A namespace is a display preference only. The server verifies every resume.
export function roomStorage(account: string | null) {
  const rejectedLegacy = new Set<string>()
  const suffix = account === null ? ':guest' : ':user:' + account
  const key = 'kvartal-sessions' + suffix
  const pendingKey = 'kvartal-pending-join' + suffix
  function pendingToken() {
    try {
      const item = JSON.parse(readSetting(pendingKey) ?? 'null')
      if (item?.expires > Date.now() && typeof item.token === 'string') return item.token as string
    } catch { /* Unavailable storage or malformed data. */ }
  }
  function clearPending(token: string) {
    if (pendingToken() === token) {
      try { localStorage.removeItem(pendingKey) } catch { /* Expires automatically. */ }
    }
  }
  function remember(session: Session, remove = false) {
    const saved = readSessions(key).filter(s => remove ? s.token !== session.token
      : s.code !== session.code || (s.playerId === null) !== (session.playerId === null))
    if (!remove) saved.push(session)
    const records = Object.fromEntries(saved.map(s => [s.code + (s.playerId ? '' : ':watch'), s]))
    if (!writeSetting(key, JSON.stringify(records))) return false
    try {
      const legacy = JSON.parse(readSetting('kvartal-sessions') ?? '{}')
      const entries = Object.entries(legacy)
      const keep = entries.filter(([, value]) => (value as Session | null)?.token !== session.token)
      if (keep.length !== entries.length) writeSetting('kvartal-sessions', JSON.stringify(Object.fromEntries(keep)))
    } catch { /* A damaged legacy record must not block current storage. */ }
    return true
  }
  return {
    remember, pendingToken, clearPending,
    begin: (token: string) => writeSetting(pendingKey, JSON.stringify({ token, expires: Date.now() + 600_000 })),
    list: () => readSessions(key).reverse(),
    rejectLegacy(token: string) { rejectedLegacy.add(token) },
    find(code: string, spectator: boolean) {
      // Old records have no owner. Never list them. Allow recovery with an
      // explicit room code, migrating only after the server authorizes it.
      const match = (s: Session) => s.code === code && (s.playerId === null) === spectator
      return readSessions(key).find(match) ??
        readSessions('kvartal-sessions').find(s => match(s) && !rejectedLegacy.has(s.token))
    },
  }
}
