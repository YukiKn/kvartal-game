import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommunityEvent } from '../shared/community.ts'
import { io } from 'socket.io-client'
import type { LobbyInfo, Result, Session, Snapshot } from '../shared/protocol.ts'

export const roomFromUrl = () => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? ''
const key = 'kvartal-sessions'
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
  const [socket] = useState(() => io({ autoConnect: false }))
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
  const [restoring, setRestoring] = useState(Boolean(initial))
  const current = useRef<Session | undefined>(initial)
  const clock = useRef(0)
  const rpc = useCallback(async function request<T>(event: string, payload: unknown): Promise<T> {
    if (!socket.connected) throw new Error('Немає зв’язку із сервером.')
    let result: Result<T>
    try { result = await socket.timeout(6500).emitWithAck(event, payload) }
    catch { throw new Error('Сервер не відповів. Перевірте з’єднання.') }
    if (!result.ok) throw new Error(result.error)
    return result.data
  }, [socket])
  async function attach(event: 'create' | 'join', payload: unknown) {
    const session = await rpc<Session>(event, payload)
    current.current = session
    remember(session)
    setUrl(session)
  }
  const refreshAuth = useCallback(() => {
    if (!socket.connected) return
    socket.disconnect()
    socket.connect()
  },[socket])
  async function resume(session: Session) {
    try {
      const restored = await rpc<Session>('resume', session.token)
      current.current = restored
      remember(restored)
      setUrl(restored)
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
    const receive = (view: Snapshot) => {
      clock.current = view.serverTime - Date.now()
      setSnapshot(view)
      setLobbies(undefined)
      setRestoring(false)
    }
    const onConnect = async () => {
      setConnected(true)
      const session = current.current
      if (!session) return
      try { await resume(session) }
      catch (failure) {
        setRestoring(false)
        setError((failure as Error).message)
      }
    }
    const offline = () => setConnected(false)
    socket.on('connect', onConnect)
    socket.on('lobbies', setLobbies)
    socket.on('room', receive)
    socket.on('left', left)
    socket.on('disconnect', offline)
    socket.on('connect_error', offline)
    socket.connect()
    return () => {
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
  return { watchCommunity, watchAchievements, connected, delayed, snapshot, lobbies, clock, error, setError, restoring, rpc, attach, resume, exit, refreshAuth }
}
