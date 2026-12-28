import { roomStorage } from './savedRooms.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommunityEvent } from '../shared/community.ts'
import { restoreHistory, type RoomUpdate } from '../shared/history.ts'
import { io } from 'socket.io-client'
import { roomCommands } from '../shared/protocol.ts'
import type { LobbyInfo, Result, Session, Snapshot } from '../shared/protocol.ts'

export const roomFromUrl = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? ''
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
export const spectatorFromUrl = () => new URLSearchParams(location.search).get('watch') === '1'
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
  const scope = useRef<string | null | undefined>(undefined)
  const storage = useRef(roomStorage(null))
  const [saved, setSaved] = useState<Session[]>([])
  const [restoring, setRestoring] = useState(Boolean(roomFromUrl()))
  function remember(session: Session, remove = false) {
    const ok = storage.current.remember(session, remove)
    setSaved(storage.current.list())
    return ok
  }
  const [restored, setRestored] = useState(false)
  const connectionLost = useRef(false)
  const activeView = useRef<Snapshot | undefined>(undefined)
  const syncing = useRef(restoring)
  useEffect(() => {
    if (!restored) return
    const timer = setTimeout(() => setRestored(false), 3500)
    return () => clearTimeout(timer)
  }, [restored])
  const current = useRef<Session | undefined>(undefined)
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
        storage.current.clearPending((payload as {recoveryToken:string}).recoveryToken)
      }
      throw new Error(result.error)
    }
    return result.data
  }, [socket])
  function activate(session: Session) {
    current.current = session
    setUrl(session)
    if (remember(session)) storage.current.clearPending(session.token)
    else setError('Не вдалося зберегти місце для повторного входу.')
  }
  async function attach(event: 'create' | 'join', payload: object) {
    const recoveryToken = newToken()
    if (!storage.current.begin(recoveryToken))
      throw new Error('Браузер не зберігає місце. Дозвольте дані сайту перед входом у кімнату.')
    const session = await rpc<Session>(event, {...payload, recoveryToken})
    activate(session)
  }
  const refreshAuth = useCallback((owner: string | null) => {
    if (scope.current !== owner) clearRoom(false)
    scope.current = owner
    storage.current = roomStorage(owner)
    setSaved([])
    setConnected(false)
    socket.disconnect()
    // Refreshing an account intentionally replaces the socket.
    connectionLost.current = false
    setRestored(false)
    socket.connect()
  },[socket])
  async function resume(session: Session) {
    try {
      const restored = await rpc<Session>('resume', session.token)
      activate(restored)
    } catch (failure) {
      storage.current.rejectLegacy(session.token)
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
      const token = session?.token ?? storage.current.pendingToken()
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
        storage.current.rejectLegacy(token)
        if (message === 'Сесію не знайдено.') {
          storage.current.clearPending(token)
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
    const onScope = (owner: string | null) => {
      if (scope.current !== undefined && scope.current !== owner) {
        clearRoom(false)
        setSaved([])
        // Another tab changed the cookie or the session expired. Drop all
        // account-specific React state, including dialogs and notifications.
        window.location.reload()
        return
      }
      scope.current = owner
      storage.current = roomStorage(owner)
      setSaved(storage.current.list())
      const code = roomFromUrl()
      if (code && !current.current) current.current = storage.current.find(code, spectatorFromUrl())
      pendingAttempts = 0
      void onConnect()
    }
    const offline = () => {
      clearTimeout(retry)
      connectionLost.current = true
      setConnected(false)
      setRestored(false)
      syncing.current = Boolean(current.current || storage.current.pendingToken())
      setRestoring(syncing.current)
    }
    const reconnect = () => {
      if (!socket.connected) socket.connect()
    }
    window.addEventListener('online', reconnect)
    window.addEventListener('pageshow', reconnect)
    socket.on('sessionScope', onScope)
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
      socket.off('sessionScope', onScope)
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
  return { saved, savedSession: storage.current.find, watchCommunity, watchAchievements, connected, delayed, restored, snapshot, lobbies, clock, error, setError, restoring, rpc, attach, resume, exit, refreshAuth }
}
