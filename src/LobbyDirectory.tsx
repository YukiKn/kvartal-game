import { Avatar, Tags } from './Badge.tsx'
import { ArrowRight, Eye, History, Search, Users, X, LockKeyhole, ShieldCheck } from 'lucide-react'
import type { GameMode, LobbyInfo, Session } from '../shared/protocol.ts'
import { modes } from './Arcade.tsx'
import { savedRooms } from './connection.ts'
import { useState } from 'react'

export function LobbyDirectory({ rooms, gameMode, disabled, join, resume, openProfile }: {
  rooms?: LobbyInfo[]
  gameMode: GameMode
  disabled: boolean
  join: (room: LobbyInfo, mode: GameMode, watch: boolean) => void
  resume: (session: Session, mode: GameMode) => void
  openProfile?:(id:string)=>void
  onSelectMode?: (mode: GameMode) => void
  onCreateRoom?: (mode: GameMode) => void
}) {
  const [query, setQuery] = useState('')
  const saved = savedRooms()
  const otherRooms = saved.filter(session => !rooms?.some(room => room.code === session.code))
  const rows = (rooms ?? []).map(room => {
    const mode = room.modes.includes(gameMode) ? gameMode : room.modes[0] ?? 'board'
    const watch = room.playing || room.seats >= 6
    const session = saved.find(s => s.code === room.code && s.playerId !== null)
      ?? (watch ? saved.find(s => s.code === room.code) : undefined)
    return { room, mode, watch, session }
  }).sort((a, b) => Number(a.watch) - Number(b.watch) || Number(b.mode === gameMode) - Number(a.mode === gameMode))
  const needle = query.trim().toLocaleLowerCase('uk-UA').replace(/\s+/g, '')
  const visibleRows = needle ? rows.filter(({ room }) =>
    `${room.host}${room.code}${room.modes.map(mode => modes[mode][0]).join('')}`
      .toLocaleLowerCase('uk-UA').replace(/\s+/g, '').includes(needle)) : rows

  return <div className="lobby-directory">
    <div className="lobby-heading">
      <h2>Відкриті лобі</h2>
      <span role="status">{rooms ? (query ? visibleRows.length + ' з ' : '') + rooms.length : 'З’єднання…'}</span>
    </div>
    {!!rows.length && <label className="lobby-search">
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label="Пошук лобі за ім’ям, грою або кодом" placeholder="Організатор, гра або код"
        value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button type="button" aria-label="Очистити пошук" onClick={() => setQuery('')}><X size={16} /></button>}
    </label>}
    {rooms && !rows.length && <p className="lobby-empty">Поки що відкритих кімнат немає.</p>}
    {!!rows.length && !visibleRows.length && <p className="lobby-empty" role="status">Нічого не знайдено. Спробуйте інше ім’я, гру або код.</p>}
    {!!visibleRows.length && <ul className="lobby-rows">
      {visibleRows.map(({ room, mode, watch, session }) => {
        const [label, Icon] = modes[mode]
        const action = session ? 'Повернутися' : watch ? 'Дивитися' : 'Увійти'
        return <li key={room.code} className="lobby-row">
          {room.badge?.profileId&&openProfile?<Avatar profile={room.badge} onClick={()=>openProfile(room.badge!.profileId!)} label={'Відкрити профіль '+room.host}/>:room.badge?<Avatar profile={room.badge}/>:<span className="lobby-icon"><Icon size={20} /></span>}
          <button className="lobby-row-main" type="button" disabled={disabled}
            aria-label={action + ' · ' + room.host + ' · ' + label + ' · ' + room.code}
            onClick={() => session ? resume(session, mode) : join(room, mode, watch)}>
            <span className="lobby-copy">
              <strong title={room.host}>{room.host}</strong><Tags badge={room.badge}/>
              <span>{label} · <b>{room.code}</b></span>
              {(room.passwordProtected || room.registeredOnly) && <small className="lobby-access">{room.passwordProtected && <span><LockKeyhole size={13}/> Пароль</span>}{room.registeredOnly && <span><ShieldCheck size={13}/> З акаунтом</span>}</small>}
              {watch && <small>{room.playing ? 'Гра триває' : 'Місць немає'}</small>}
            </span>
            <span className="lobby-action">
              <span><Users size={13} /> {room.seats}/6</span>
              <b>{action} {watch && !session ? <Eye size={14}/> : <ArrowRight size={14}/>}</b>
            </span>
          </button>
        </li>
      })}
    </ul>}
    {!!otherRooms.length && <section className="saved-lobbies">
      <h2><History size={15}/> Мої кімнати</h2>
      <div>{otherRooms.map(session => <button type="button" key={session.token}
        disabled={disabled} onClick={() => resume(session, gameMode)}>
        {session.code} {session.playerId === null && <Eye size={14} aria-label="Глядач"/>} <ArrowRight size={14}/>
      </button>)}</div>
    </section>}
  </div>
}
