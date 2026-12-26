import type { ComponentProps, ReactNode } from 'react'
import { ArrowRight, CircleAlert, Link2, LogIn, Users } from 'lucide-react'
import type { GameMode, LobbyInfo } from '../shared/protocol.ts'
import { countModeActivity, homeModeOrder, modeSubtitles } from '../shared/lobby.ts'
import { modes } from './Arcade.tsx'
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

function playersWord(count: number) {
  const last = count % 10
  const tens = count % 100
  if (tens >= 11 && tens <= 14) return 'гравців'
  if (last === 1) return 'гравець'
  if (last >= 2 && last <= 4) return 'гравці'
  return 'гравців'
}

function lobbiesWord(count: number) {
  const last = count % 10
  const tens = count % 100
  if (tens >= 11 && tens <= 14) return 'відкритих лобі'
  if (last === 1) return 'відкрите лобі'
  if (last >= 2 && last <= 4) return 'відкриті лобі'
  return 'відкритих лобі'
}

export function HomeScreen({
  lobbies, gameMode, entryMode, canPlay, needsNickname, disabled, error, entryPanel, chat,
  onOpenMode, onToggleJoinCode, onOpenAuth, onJoinLobby, onResumeLobby, onOpenProfile,
}: HomeScreenProps) {
  const activity = countModeActivity(lobbies)
  const totalSeats = lobbies?.reduce((sum, room) => sum + room.seats, 0) ?? 0
  const joining = entryMode === 'join'
  const hasSide = joining || Boolean(chat)
  return <div className="home-screen">
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-copy">
        <p className="home-kicker">Квартал · настільний клуб</p>
        <h1 id="home-title" tabIndex={-1}>Оберіть гру або відкритий стіл</h1>
        <p className="home-lead">Приєднайтеся до кімнати, де вже збираються друзі, або відкрийте режим і створіть власний стіл.</p>
        {needsNickname && <p className="home-note">Оберіть нікнейм у профілі, щоб почати гру.</p>}
        {!canPlay && !needsNickname && <p className="home-note">Увійдіть або зареєструйтеся, щоб створити кімнату чи приєднатися до гри.</p>}
      </div>
      <div className="home-hero-side">
        <ul className="home-stats" aria-label="Активність у лобі" aria-live="polite">
          {lobbies
            ? <>
              <li><b>{lobbies.length}</b> {lobbiesWord(lobbies.length)}</li>
              <li><b>{totalSeats}</b> {playersWord(totalSeats)} за столами</li>
            </>
            : <li className="is-pending">З’єднання…</li>}
        </ul>
        <div className="home-actions">
          {!canPlay && <button type="button" className="button primary" onClick={onOpenAuth}>
            <LogIn size={17} />{needsNickname ? 'До профілю' : 'Увійти в гру'}
          </button>}
          <button type="button" className="button secondary home-join-toggle" onClick={onToggleJoinCode} aria-expanded={joining} aria-controls={joining ? 'home-join-panel' : undefined}>
            <Link2 size={17} />Вхід за кодом
          </button>
        </div>
      </div>
    </section>

    <section className="home-modes" aria-labelledby="home-modes-title">
      <div className="home-section-head">
        <h2 id="home-modes-title">Вибір режиму</h2>
        <span>Кожен режим відкривається на окремому екрані</span>
      </div>
      <div className="home-mode-grid">
        {homeModeOrder.map(id => {
          const [title, Icon] = modes[id as GameMode]
          const meta = modeSubtitles[id]
          const stats = activity[id]
          const live = stats.lobbies > 0
          return <button key={id} type="button" className="home-mode-card" data-mode={id}
            onClick={() => onOpenMode(id)}>
            <span className="home-mode-icon" aria-hidden="true"><Icon size={22} /></span>
            <strong>{title}</strong>
            <span className="home-mode-subtitle">{meta.subtitle}</span>
            <span className="home-mode-players"><Users size={13} aria-hidden="true" />{meta.playersLabel}</span>
            <span className={`home-mode-live${live ? ' is-live' : ''}`}>
              <i aria-hidden="true" />
              {!lobbies ? 'З’єднання…' : live ? `${stats.lobbies} лобі · ${stats.players} гр.` : 'Немає відкритих'}
            </span>
            <span className="home-mode-cue" aria-hidden="true">Обрати<ArrowRight size={14} /></span>
          </button>
        })}
      </div>
    </section>

    <div className={`home-layout${hasSide ? ' has-side' : ''}${joining ? ' has-entry' : ''}`}>
      <div className="home-main">
        {entryMode === 'browse' && error && <div className="inline-error" role="alert"><CircleAlert size={17} />{error}</div>}
        <LobbyDirectory variant="home" rooms={lobbies} gameMode={gameMode} disabled={disabled} join={onJoinLobby} resume={onResumeLobby}
          openProfile={onOpenProfile} onSelectMode={id => onOpenMode(id)}
          onCreateRoom={target => onOpenMode(target, 'create')} />
      </div>
      {hasSide && <aside className="home-side">
        {joining && <div id="home-join-panel">{entryPanel}</div>}
        {chat}
      </aside>}
    </div>
  </div>
}
