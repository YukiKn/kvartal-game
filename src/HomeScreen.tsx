import type { ComponentProps, ReactNode } from 'react'
import { ArrowRight, CircleAlert, Link2, LogIn, Users } from 'lucide-react'
import type { LobbyInfo } from '../shared/protocol.ts'
import { countModeActivity, homeModeOrder, modeSubtitles } from '../shared/lobby.ts'
import { modes, Showcase } from './Arcade.tsx'
import type { Mode } from './Arcade.tsx'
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
  const joining = entryMode === 'join'
  return <div className="home-screen">
    <section className="home-hero" aria-labelledby="home-title">
      <div>
        <h1 id="home-title" tabIndex={-1}>Оберіть гру</h1>
        <p>{needsNickname ? 'Оберіть нікнейм у профілі, щоб почати гру.'
          : canPlay ? 'Створіть кімнату або приєднайтеся до друзів.'
          : 'Увійдіть або зареєструйтеся, щоб грати з друзями.'}</p>
      </div>
      <div className="home-actions">
        {!canPlay && <button type="button" className="button primary" onClick={onOpenAuth}>
          <LogIn size={17} />{needsNickname ? 'До профілю' : 'Увійти в гру'}
        </button>}
        <button type="button" className={`button ${canPlay ? 'primary' : 'secondary'} home-join-toggle`} onClick={onToggleJoinCode}
          aria-expanded={joining} aria-controls={joining ? 'home-join-panel' : undefined}>
          <Link2 size={17} />Вхід за кодом
        </button>
      </div>
    </section>

    {joining && <div id="home-join-panel">{entryPanel}</div>}

    <nav className="home-mode-grid" aria-label="Вибір режиму">
      {homeModeOrder.map(id => {
        const [title] = modes[id]
        const meta = modeSubtitles[id]
        const count = activity[id].lobbies
        return <button key={id} type="button" className="home-mode-card" data-mode={id}
          onClick={() => onOpenMode(id)} title={meta.subtitle}>
          <div className="home-art" aria-hidden="true">
            {id === 'board' ? <img src="/city.webp" alt="" /> : <Showcase mode={id}/>}
          </div>
          <span className="home-caption">
            <strong>{title}<ArrowRight size={15} aria-hidden="true"/></strong>
            <span className="home-mode-players"><Users size={14} aria-hidden="true"/>{meta.playersLabel}</span>
          </span>
          {count > 0 && <span className="home-mode-live">{count} лобі</span>}
        </button>
      })}
    </nav>

    <div className={`home-layout${chat ? ' has-side' : ''}`}>
      <div className="home-main">
        {entryMode === 'browse' && error && <div className="inline-error" role="alert"><CircleAlert size={17} />{error}</div>}
        <LobbyDirectory variant="home" rooms={lobbies} gameMode={gameMode} disabled={disabled} join={onJoinLobby} resume={onResumeLobby}
          openProfile={onOpenProfile} onSelectMode={id => onOpenMode(id)}
          onCreateRoom={target => onOpenMode(target, 'create')} />
      </div>
      {chat && <aside className="home-side">{chat}</aside>}
    </div>
  </div>
}
