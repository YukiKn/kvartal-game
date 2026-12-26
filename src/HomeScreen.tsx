import { useEffect, useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { ArrowRight, CircleAlert, CircleHelp, Link2, LogIn, Map as MapIcon, Plus, Users } from 'lucide-react'
import type { GameMode, LobbyInfo } from '../shared/protocol.ts'
import { countModeActivity, homeModeOrder, modeSubtitles } from '../shared/lobby.ts'
import { modes, Preview } from './Arcade.tsx'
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
  /** Форма створення кімнати або входу за кодом (`<section className="panel entry-panel">`). */
  entryPanel?: ReactNode
  /** Глобальний чат для користувачів з нікнеймом. */
  chat?: ReactNode
  /** Компактне поле для вітрини режиму «Квартал». */
  board: ReactNode
  onSelectMode: (mode: Mode) => void
  onStartCreate: () => void
  onStartJoin: () => void
  onOpenAuth: () => void
  onOpenHelp: () => void
  onOpenMaps: () => void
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
  lobbies, gameMode, entryMode, canPlay, needsNickname, disabled, error, entryPanel, chat, board,
  onSelectMode, onStartCreate, onStartJoin, onOpenAuth, onOpenHelp, onOpenMaps, onJoinLobby, onResumeLobby, onOpenProfile,
}: HomeScreenProps) {
  const activity = countModeActivity(lobbies)
  const totalSeats = lobbies?.reduce((sum, room) => sum + room.seats, 0) ?? 0
  const [modeName] = modes[gameMode]
  const entering = entryMode !== 'browse'
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = grid.current
    const selected = box?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!box || !selected || box.scrollWidth <= box.clientWidth) return
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    box.scrollTo({ left: selected.offsetLeft - (box.clientWidth - selected.offsetWidth) / 2, behavior })
  }, [gameMode])
  return <div className="home-screen">
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-copy">
        <p className="home-kicker">Квартал · настільний клуб</p>
        <h1 id="home-title" tabIndex={-1}>Оберіть режим і стіл</h1>
        <p className="home-lead">Приєднайтеся до відкритої кімнати, де вже збираються друзі, або створіть власний стіл і запросіть компанію.</p>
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
          {canPlay
            ? <button type="button" className="button primary" onClick={onStartCreate} disabled={disabled}><Plus size={18} />Створити кімнату</button>
            : <button type="button" className="button primary" onClick={onOpenAuth}><LogIn size={17} />{needsNickname ? 'До профілю' : 'Увійти в гру'}</button>}
          <button type="button" className="button secondary" onClick={onStartJoin}><Link2 size={17} />За кодом</button>
          <button type="button" className="button home-help" onClick={onOpenHelp}><CircleHelp size={17} />Правила режиму</button>
        </div>
      </div>
    </section>

    <section className="home-modes" aria-labelledby="home-modes-title">
      <div className="home-section-head">
        <h2 id="home-modes-title">Вибір режиму</h2>
        <span>Зараз: {modeName}</span>
      </div>
      <div className="home-mode-grid" ref={grid}>
        {homeModeOrder.map(id => {
          const [title, Icon] = modes[id as GameMode]
          const meta = modeSubtitles[id]
          const stats = activity[id]
          const live = stats.lobbies > 0
          return <button key={id} type="button" className="home-mode-card" data-mode={id} aria-pressed={gameMode === id}
            onClick={() => onSelectMode(id)}>
            <span className="home-mode-icon" aria-hidden="true"><Icon size={22} /></span>
            <strong>{title}</strong>
            <span className="home-mode-subtitle">{meta.subtitle}</span>
            <span className="home-mode-players"><Users size={13} aria-hidden="true" />{meta.playersLabel}</span>
            <span className={`home-mode-live${live ? ' is-live' : ''}`}>
              <i aria-hidden="true" />
              {!lobbies ? 'З’єднання…' : live ? `${stats.lobbies} лобі · ${stats.players} гр.` : 'Немає відкритих'}
            </span>
          </button>
        })}
      </div>
    </section>

    <div className={`home-layout${entering ? ' has-entry' : ''}`}>
      <div className="home-main">
        {entryMode === 'browse' && error && <div className="inline-error" role="alert"><CircleAlert size={17} />{error}</div>}
        <LobbyDirectory rooms={lobbies} gameMode={gameMode} disabled={disabled} join={onJoinLobby} resume={onResumeLobby}
          openProfile={onOpenProfile} onSelectMode={onSelectMode}
          onCreateRoom={target => { onSelectMode(target); onStartCreate() }} />
      </div>
      <aside className="home-side">
        {entering && entryPanel}
        <section className="panel home-showcase" aria-labelledby="home-showcase-title">
          <div className="home-section-head">
            <h2 id="home-showcase-title">Вітрина режиму</h2>
            <span>{modeName}</span>
          </div>
          <div className={`home-showcase-stage${gameMode === 'board' ? ' is-board' : ''}`}>
            {gameMode !== 'board' ? <Preview mode={gameMode} help={onOpenHelp} /> : board}
          </div>
          <div className="home-showcase-actions">
            <button type="button" className="home-showcase-link" onClick={onOpenHelp}>
              <CircleHelp size={17} />Як грати в «{modeName}»<ArrowRight size={16} />
            </button>
            {gameMode === 'board' && <button type="button" className="home-showcase-link" onClick={onOpenMaps} aria-haspopup="dialog">
              <MapIcon size={17} />Мапа поля<ArrowRight size={16} />
            </button>}
          </div>
        </section>
        {chat}
      </aside>
    </div>
  </div>
}
