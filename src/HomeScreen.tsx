import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Modal } from './Panels.tsx'
import type { ComponentProps, ReactNode } from 'react'
import { ArrowRight, CircleAlert, Link2, Plus, Dice5, User, Users } from 'lucide-react'
import type { LobbyInfo } from '../shared/protocol.ts'
import { countModeActivity, homeModeOrder, isSoloMode, modeSubtitles } from '../shared/lobby.ts'
import { modes } from './Modes.tsx'
import type { Mode } from './Modes.tsx'
import { LobbyDirectory } from './LobbyDirectory.tsx'

type DirectoryProps = ComponentProps<typeof LobbyDirectory>

export type HomeScreenProps = {
  lobbies?: LobbyInfo[]
  gameMode: Mode
  entryMode: 'browse' | 'create' | 'join'
  /** Користувач має акаунт і нікнейм, тож може створювати кімнати. */
  canPlay: boolean
  /** Користувач увійшов, але ще не обрав нікнейм. */
  needsNickname: boolean
  disabled: boolean
  error: string
  /** Форма входу за кодом (`<section className="panel entry-panel">`). */
  entryPanel?: ReactNode
  /** Глобальний чат для користувачів з нікнеймом. */
  chat?: ReactNode
  /** Відкриває окремий екран режиму. */
  onOpenMode: (mode: Mode, entryMode?: 'browse' | 'create' | 'join') => void
  /** Показує або ховає форму «Вхід за кодом» просто на початковому меню. */
  onToggleJoinCode: () => void
  onOpenAuth: () => void
  onJoinLobby: DirectoryProps['join']
  onResumeLobby: DirectoryProps['resume']
  onOpenProfile: (id: string) => void
}

export function HomeScreen({
  lobbies, gameMode, entryMode, canPlay, needsNickname, disabled, error, entryPanel, chat,
  onOpenMode, onToggleJoinCode, onOpenAuth, onJoinLobby, onResumeLobby, onOpenProfile,
}: HomeScreenProps) {
  const activity = countModeActivity(lobbies)
  const totalPlayers = Object.values(activity).reduce((sum, item) => sum + item.players, 0)
  const joining = entryMode === 'join'
  const [creating, setCreating] = useState(false)
  return <div className="home-screen">
    {chat && <aside className="home-side">{chat}</aside>}
    <div className="home-content">
      <section className="home-hero" aria-labelledby="home-title">
        {totalPlayers > 0 && <span className="home-hero-live"><i aria-hidden="true"/>Зараз у грі · {totalPlayers}</span>}
        <h1 id="home-title" tabIndex={-1}>Вечір у Кварталі</h1>
        <p>{needsNickname ? 'Оберіть нікнейм у профілі, щоб почати гру.' : 'Сім ігор для вашої компанії. Збирайте друзів за одним столом.'}</p>
        <div className="home-actions">
          <button type="button" className="button primary" onClick={canPlay ? () => setCreating(true) : onOpenAuth}>
            {canPlay ? <Plus size={18}/> : <ArrowRight size={18}/>}{needsNickname ? 'До профілю' : canPlay ? 'Створити кімнату' : 'Увійти в гру'}
          </button>
          <button type="button" className="button secondary home-join-toggle" onClick={onToggleJoinCode}
            aria-expanded={joining} aria-controls={joining ? 'home-join-panel' : undefined}>
            <Link2 size={17}/>Вхід за кодом
          </button>
        </div>
      </section>
      {joining && <div id="home-join-panel">{entryPanel}</div>}
      {creating && <Modal title="Оберіть гру для кімнати" close={() => setCreating(false)}>
        <div className="create-list">{homeModeOrder.filter(id => !isSoloMode(id)).map(id => <button key={id} type="button" onClick={() => onOpenMode(id,'create')}>
          <img alt="" width="42" height="42" src={`/club/${id}.webp`}/>{modes[id][0]}<ArrowRight size={18}/>
        </button>)}</div>
      </Modal>}
      <nav id="games" aria-labelledby="games-title">
        <h2 id="games-title"><Dice5 size={22}/>Ігри</h2>
        <div className="home-mode-grid">
          {homeModeOrder.map((id, index) => {
            const count = isSoloMode(id) ? 0 : activity[id].lobbies
            return <button key={id} type="button" className="home-mode-card" data-mode={id}
              style={{ '--card-index': index } as CSSProperties}
              onClick={() => onOpenMode(id)} title={modeSubtitles[id].subtitle}>
              <img className="home-art" onLoad={event=>event.currentTarget.classList.add('loaded')} width="437" height="437" src={`/club/${id}.webp`} alt=""/>
              <ArrowRight className="poster-arrow" size={30} aria-hidden="true"/>
              <strong>{modes[id][0]}</strong>
              <span className="poster-players">{isSoloMode(id) ? <User size={14} strokeWidth={2.1} aria-hidden="true"/> : <Users size={14} strokeWidth={2.1} aria-hidden="true"/>}{modeSubtitles[id].playersLabel}</span>
              {count > 0 && <span className="home-mode-live"><i aria-hidden="true"/>{count} лобі</span>}
            </button>
          })}
        </div>
      </nav>
      <div id="lobbies" className="home-main">
        {entryMode === 'browse' && error && <div className="inline-error" role="alert"><CircleAlert size={17} />{error}</div>}
        <LobbyDirectory variant="home" rooms={lobbies} gameMode={gameMode} disabled={disabled} join={onJoinLobby} resume={onResumeLobby}
          openProfile={onOpenProfile} onSelectMode={id => onOpenMode(id)}
          onCreateRoom={target => onOpenMode(target, 'create')} />
      </div>
    </div>
  </div>
}
