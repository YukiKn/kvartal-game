import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommunityEvent } from '../shared/community.ts'
import { restoreHistory, type RoomUpdate } from '../shared/history.ts'
import { io } from 'socket.io-client'
import { roomCommands } from '../shared/protocol.ts'
import type { LobbyInfo, Result, Session, Snapshot } from '../shared/protocol.ts'

export const roomFromUrl = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? ''
const key = 'kvartal-sessions'
const pendingKey = 'kvartal-pending-join'
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
function pendingToken() {
  try {
    const pending = JSON.parse(localStorage.getItem(pendingKey) ?? 'null')
    if (pending?.expires > Date.now() && typeof pending.token === 'string') return pending.token as string
  } catch { /* Storage is unavailable. */ }
}
function clearPending(token: string) {
  if (pendingToken() === token) localStorage.removeItem(pendingKey)
}
function sessions(): Record<string, Session> {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') } catch { return {} }
}
export const spectatorFromUrl = () => new URLSearchParams(location.search).get('watch') === '1'
function remember(session: Session, remove = false) {
  const saved = sessions()
  const spectator = session.playerId === null
  for (const [id, previous] of Object.entries(saved)) {
    if (previous.code !== session.code || (previous.playerId === null) !== spectator) continue
    if (!remove || previous.token === session.token) delete saved[id]
  }
  if (!remove) saved[spectator ? session.code + ':watch' : session.code] = session
  localStorage.setItem(key, JSON.stringify(saved))
}
export const savedSession = (code: string, spectator: boolean) =>
  Object.values(sessions()).find(session => session.code === code && (session.playerId === null) === spectator)
export const lastSession = () => Object.values(sessions()).at(-1)
export const savedRooms = () => Object.values(sessions()).reverse()
function setUrl(session?: Session) {
  const next = new URL(location.href)
  if (session) next.searchParams.set('room', session.code)
  else next.searchParams.delete('room')
  if (session?.playerId === null) next.searchParams.set('watch', '1')
  else next.searchParams.delete('watch')
  history.replaceState(null, '', next)
}
export function useConnection() {
  const [socket] = useState(() => io({ autoConnect: false, auth: { historyV1: true } }))
  const [connected, setConnected] = useState(false)
  const [delayed,setDelayed] = useState(false)
  useEffect(()=>{
    if (connected) {setDelayed(false);return}
    const timer = setTimeout(()=>setDelayed(true),6000)
    return ()=>clearTimeout(timer)
  },[connected])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [lobbies, setLobbies] = useState<LobbyInfo[]>()
  const [error, setError] = useState('')
  const [initial] = useState(() => {
    const code = roomFromUrl()
    const legacy = sessions()[code]
    return savedSession(code, spectatorFromUrl()) ?? (legacy?.playerId === null ? legacy : undefined)
  })
  const [restoring, setRestoring] = useState(Boolean(initial || pendingToken()))
  const [restored, setRestored] = useState(false)
  const connectionLost = useRef(false)
  const activeView = useRef<Snapshot | undefined>(undefined)
  const syncing = useRef(restoring)
  useEffect(() => {
    if (!restored) return
    const timer = setTimeout(() => setRestored(false), 3500)
    return () => clearTimeout(timer)
  }, [restored])
  const current = useRef<Session | undefined>(initial)
  const clock = useRef(0)
  const rpc = useCallback(async function request<T>(event: string, payload: unknown): Promise<T> {
    if (!socket.connected) throw new Error('Немає зв’язку із сервером.')
    const view = activeView.current
    if (roomCommands.has(event)) {
      if (!view || syncing.current) throw new Error('Зачекайте, поки відновиться стан гри.')
      payload = {code:view.room.code, player:view.you, version:view.commandVersion ?? 0, payload}
    }
    let result: Result<T>
    const connectionId = socket.id
    try {
      result = await socket.timeout(12000).emitWithAck(event, payload)
    } catch {
      if (socket.connected && socket.id === connectionId) socket.disconnect().connect()
      throw new Error('Підтвердження не надійшло. Перевіряємо збережений стан.')
    }
    if (!result.ok) {
      if (result.error === 'Стан гри змінився. Оновлюємо дані.' || result.error === 'Помилка сервера. Спробуйте ще раз.') {
        socket.disconnect().connect()
      } else if (event === 'create' || event === 'join') {
        clearPending((payload as {recoveryToken:string}).recoveryToken)
      }
      throw new Error(result.error)
    }
    return result.data
  }, [socket])
  function activate(session: Session) {
    current.current = session
    remember(session)
    setUrl(session)
    clearPending(session.token)
  }
  async function attach(event: 'create' | 'join', payload: object) {
    const recoveryToken = newToken()
    localStorage.setItem(pendingKey, JSON.stringify({token: recoveryToken, expires: Date.now() + 10 * 60_000}))
    const session = await rpc<Session>(event, {...payload, recoveryToken})
    activate(session)
  }
  const refreshAuth = useCallback(() => {
    if (!socket.connected) return
    socket.disconnect()
    socket.connect()
  },[socket])
  async function resume(session: Session) {
    try {
      const restored = await rpc<Session>('resume', session.token)
      activate(restored)
    } catch (failure) {
      if ((failure as Error).message === 'Сесію не знайдено.') {
        remember(session, true)
        current.current = undefined
        setSnapshot(undefined)
      }
      throw failure
    }
  }
  function clearRoom(permanent: boolean) {
    if (permanent && current.current) remember(current.current, true)
    current.current = undefined
    activeView.current = undefined
    syncing.current = false
    setSnapshot(undefined)
    setRestoring(false)
    setUrl()
  }
  async function exit(permanent: boolean) {
    await rpc(permanent ? 'leave' : 'detach', null)
    clearRoom(permanent)
  }
  useEffect(() => {
    const left = (code: string) => {
      if (current.current?.code === code) clearRoom(true)
    }
    const receive = (update: RoomUpdate) => {
      const previous = activeView.current
      if (previous?.room.code === update.room.code && (previous.room.version ?? 0) > (update.room.version ?? 0)) return
      const view = restoreHistory(previous, update)
      if (!view) {
        // Never display an incomplete history. Resume requests a full first frame.
        socket.disconnect().connect()
        return
      }
      activeView.current = view
      syncing.current = false
      clock.current = view.serverTime - Date.now()
      setSnapshot(view)
      setLobbies(undefined)
      setRestoring(false)
    }
    let retry: ReturnType<typeof setTimeout> | undefined
    let pendingAttempts = 0
    const onConnect = async () => {
      setConnected(true)
      const session = current.current
      const token = session?.token ?? pendingToken()
      if (!token) {
        if (connectionLost.current) setRestored(true)
        connectionLost.current = false
        syncing.current = false
        setRestoring(false)
        return
      }
      const id = socket.id
      syncing.current = true
      setRestoring(true)
      try {
        const restored = await rpc<Session>('resume', token)
        if (socket.id !== id) return
        activate(restored)
        connectionLost.current = false
        setRestored(true)
        setError('')
      } catch (failure) {
        if (socket.id !== id || !socket.connected) return
        const message = (failure as Error).message
        const awaitingJoin = !session && message === 'Сесію не знайдено.' && pendingAttempts++ < 2
        if (awaitingJoin || message.includes('Забагато запитів')) {
          retry = setTimeout(onConnect, 1500)
          return
        }
        if (message === 'Сесію не знайдено.') {
          clearPending(token)
          if (session) remember(session, true)
          current.current = undefined
        }
        activeView.current = undefined
        syncing.current = false
        setSnapshot(undefined)
        setRestoring(false)
        setError(message)
      }
    }
    const offline = () => {
      clearTimeout(retry)
      connectionLost.current = true
      setConnected(false)
      setRestored(false)
      syncing.current = Boolean(current.current || pendingToken())
      setRestoring(syncing.current)
    }
    const reconnect = () => {
      if (!socket.connected) socket.connect()
    }
    window.addEventListener('online', reconnect)
    window.addEventListener('pageshow', reconnect)
    socket.on('connect', onConnect)
    socket.on('lobbies', setLobbies)
    socket.on('room', receive)
    socket.on('left', left)
    socket.on('disconnect', offline)
    socket.on('connect_error', offline)
    socket.connect()
    return () => {
      clearTimeout(retry)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('pageshow', reconnect)
      socket.off('connect', onConnect)
      socket.off('lobbies', setLobbies)
      socket.off('room', receive)
      socket.off('left', left)
      socket.off('disconnect', offline)
      socket.off('connect_error', offline)
      socket.disconnect()
    }
  }, [socket])
  const watchCommunity = useCallback((refresh: (kind: CommunityEvent) => void) => {
    const reconnect = () => refresh('profiles')
    socket.on('communityChanged',refresh)
    socket.on('connect',reconnect)
    return () => {
      socket.off('communityChanged',refresh)
      socket.off('connect',reconnect)
    }
  },[socket])
  const watchAchievements = useCallback((notify: (ids: string[]) => void) => {
    socket.on('achievementUnlocked', notify)
    return () => { socket.off('achievementUnlocked', notify) }
  }, [socket])
  return { watchCommunity, watchAchievements, connected, delayed, restored, snapshot, lobbies, clock, error, setError, restoring, rpc, attach, resume, exit, refreshAuth }
}
