import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowRight, Bot, Crown, Eye, History, LockKeyhole, Plus, Search, ShieldCheck, Users, X } from 'lucide-react'
import { detectPreset, presetNames } from '../shared/roomSettings.ts'
import { colors } from '../shared/board.ts'
import { botDifficultyLabels, botProfileLabels, isBot } from '../shared/bots.ts'
import {
  countModeActivity,
  formatLobbyRules,
  groupLobbiesByMode,
  homeModeOrder,
  primaryLobbyMode, isWatchOnly,
  type LobbyPlayerInfo,
} from '../shared/lobby.ts'
import type { GameMode, LobbyInfo, Session } from '../shared/protocol.ts'
import { modes } from './Modes.tsx'
import { Avatar, Tags } from './Badge.tsx'
import { savedRooms } from './connection.ts'
import { TokenIcon } from './Icons.tsx'

const notableRules = new Set([
  'Перевідний',
  'З шулерами',
  'Казино-банк',
  'Без аукціонів',
  'Вільна забудова',
  'Без рулетки',
])

function pluralUk(count: number, one: string, few: string, many: string) {
  const abs = Math.abs(count)
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 >= 11 && mod100 <= 14) return many
  if (mod10 === 1) return one
  if (mod10 >= 2 && mod10 <= 4) return few
  return many
}

function playersCountLabel(count: number) {
  return `${count} ${pluralUk(count, 'гравець', 'гравці', 'гравців')}`
}

function seatsCountLabel(count: number) {
  return `${count} ${pluralUk(count, 'місце', 'місця', 'місць')}`
}

function lobbyPlayers(room: LobbyInfo, fallbackMode: GameMode): LobbyPlayerInfo[] {
  if (room.players && room.players.length > 0) return room.players
  return [{
    name: room.host,
    color: 0,
    token: 'tram',
    online: true,
    host: true,
    modes: room.modes.length ? room.modes : [fallbackMode],
    badge: room.badge,
  }]
}

function playerColor(index: number) {
  return colors[((index % colors.length) + colors.length) % colors.length]
}

export function LobbyDirectory({
  rooms,
  gameMode,
  variant = 'home',
  disabled,
  join,
  resume,
  openProfile,
  onSelectMode,
  onCreateRoom,
}: {
  rooms?: LobbyInfo[]
  gameMode: GameMode
  variant?: 'home' | 'mode'
  disabled: boolean
  join: (room: LobbyInfo, mode: GameMode, watch: boolean) => void
  resume: (session: Session, mode: GameMode) => void
  openProfile?: (id: string) => void
  onSelectMode?: (mode: GameMode) => void
  onCreateRoom?: (mode: GameMode) => void
}) {
  const isMode = variant === 'mode'
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState<GameMode | 'all'>('all')
  const saved = savedRooms()

  const activity = useMemo(() => countModeActivity(rooms), [rooms])
  const modeBaseGroup = useMemo(
    () => (isMode ? groupLobbiesByMode(rooms ?? [], { filterMode: gameMode })[0] : undefined),
    [rooms, isMode, gameMode],
  )
  const groups = useMemo(
    () => groupLobbiesByMode(rooms ?? [], {
      filterMode: isMode ? gameMode : filterMode,
      query,
    }),
    [rooms, isMode, gameMode, filterMode, query],
  )

  const displayedBaseRooms = isMode ? (modeBaseGroup?.rooms ?? []) : (rooms ?? [])
  const otherRooms = saved.filter(session => !displayedBaseRooms.some(room => room.code === session.code))

  const totalRooms = isMode ? (modeBaseGroup?.rooms.length ?? 0) : (rooms?.length ?? 0)
  const totalPlayers = useMemo(
    () => (isMode
      ? (modeBaseGroup?.seats ?? 0)
      : (rooms ?? []).reduce((sum, room) => sum + room.seats, 0)),
    [rooms, isMode, modeBaseGroup],
  )
  const visibleRooms = useMemo(
    () => groups.reduce((sum, group) => sum + group.rooms.length, 0),
    [groups],
  )
  const visiblePlayers = useMemo(
    () => groups.reduce((sum, group) => sum + group.seats, 0),
    [groups],
  )
  const hasFilters = Boolean(query.trim()) || (!isMode && filterMode !== 'all')

  const filterModes = useMemo(
    () => (isMode
      ? []
      : homeModeOrder.filter(mode =>
        activity[mode].lobbies > 0 || (filterMode !== 'all' && mode === filterMode),
      )),
    [isMode, activity, filterMode],
  )

  const summaryText = !rooms
    ? 'З’єднання…'
    : totalRooms === 0
      ? '0 лобі'
      : hasFilters
        ? `${visibleRooms} з ${totalRooms} лобі · ${playersCountLabel(visiblePlayers)}`
        : `${totalRooms} лобі · ${playersCountLabel(totalPlayers)}`

  const renderCard = (room: LobbyInfo, cardMode: GameMode) => {
    const [modeLabel] = modes[cardMode]
    const capacity = room.rules?.maxPlayers ?? 6
    const watch = isWatchOnly(room)
    const canWatch = room.rules?.allowSpectators !== false
    const session = saved.find(s => s.code === room.code && s.playerId !== null)
      ?? (watch && canWatch ? saved.find(s => s.code === room.code) : undefined)
    const action = session ? 'Повернутися' : watch ? canWatch ? 'Дивитися' : 'Без глядачів' : 'Увійти'
    const statusKind = room.playing ? 'playing' : room.seats >= capacity ? 'full' : 'open'
    const statusLabel = room.playing ? 'Гра триває' : room.seats >= capacity ? 'Місць немає' : 'Очікування'
    const rules = formatLobbyRules(room, cardMode)
    const players = lobbyPlayers(room, cardMode)
    const extraSeats = !room.players?.length && room.seats > players.length ? room.seats - players.length : 0
    const primaryMode = primaryLobbyMode(room)
    const secondaryModes = isMode
      ? []
      : Array.from(new Set(room.modes.length > 1 ? room.modes : [primaryMode]))
        .filter(mode => mode !== cardMode)
    const freeSeats = Math.max(0, capacity - room.seats)
    const footerNote = session
      ? 'Є збережена сесія'
      : room.playing
        ? 'Партія вже триває'
        : freeSeats === 0
          ? 'Усі місця зайняті'
          : `Вільно ${seatsCountLabel(freeSeats)}`

    return <article key={room.code} className="lobby-card" data-status={statusKind}>
      <div className="lobby-card-top">
        <div className="lobby-card-identity">
          <div className="lobby-card-host-wrap">
            <strong className="lobby-host" title={room.host}>{room.host}</strong>
            <Tags badge={room.badge} />
          </div>
          <div className="lobby-card-badges">
            <code className="lobby-code" title="Код кімнати">{room.code}</code>
            <span className="lobby-seats" title={`Зайнято ${room.seats} з ${capacity} місць`}>
              <Users size={13} aria-hidden="true" />
              <span>{room.seats}/{capacity}</span>
            </span>
          </div>
        </div>

        <div className="lobby-card-meta">
          <span className={`lobby-status is-${statusKind}`}>
            <i aria-hidden="true" />
            {statusLabel}
          </span>
          {room.passwordProtected && <span className="lobby-access-badge">
            <LockKeyhole size={12} aria-hidden="true" /> Пароль
          </span>}
          {!canWatch && <span className="lobby-access-badge">Без глядачів</span>}
          {room.registeredOnly && <span className="lobby-access-badge">
            <ShieldCheck size={12} aria-hidden="true" /> З акаунтом
          </span>}
          {secondaryModes.map(extraMode => {
            const [extraLabel, ExtraIcon] = modes[extraMode]
            return <span key={extraMode} className="lobby-secondary-mode" title={`Також грають: ${extraLabel}`}>
              <ExtraIcon size={12} aria-hidden="true" />
              <span>{extraLabel}</span>
            </span>
          })}
        </div>
      </div>

      <div className="lobby-rules-block">
        <span className="lobby-section-label">{cardMode === 'board' && room.rules ? presetNames[detectPreset(room.rules)] : 'Правила гри'}</span>
        <ul className="lobby-rules" aria-label="Правила гри">
          {rules.map(rule => <li
            key={rule}
            className={`lobby-rule-pill${notableRules.has(rule) ? ' is-notable' : ''}`}
          >
            {rule}
          </li>)}
        </ul>
      </div>

      <div className="lobby-players-block">
        <span className="lobby-section-label">Гравці в лобі</span>
        <div className="lobby-players">
          {players.map((player, index) => {
            const profileId = player.badge?.profileId
            const canOpenProfile = Boolean(profileId && openProfile)
            const chipTitle = isBot(player)
              ? `${player.name} · ${botDifficultyLabels[player.bot!.difficulty]}, ${botProfileLabels[player.bot!.profile]}`
              : `${player.name}${player.host ? ' · Організатор' : ''} · ${player.online ? 'у мережі' : 'не в мережі'}`
            const chipContent = <>
              {player.badge ? <Avatar profile={player.badge} /> : <span
                className="lobby-player-token"
                style={{ '--pawn': playerColor(player.color) } as CSSProperties}
              >
                <TokenIcon token={player.token} size={13} />
              </span>}
              <span className="lobby-player-name">{player.name}</span>
              {isBot(player) && <Bot size={12} className="lobby-player-bot" aria-hidden="true" />}
              {player.host && <Crown size={12} className="lobby-player-crown" aria-hidden="true" />}
              <span
                className={`lobby-player-dot ${player.online ? 'is-online' : 'is-offline'}`}
                aria-hidden="true"
              />
            </>

            return canOpenProfile ? <button
              key={`${player.name}-${player.color}-${index}`}
              type="button"
              className="lobby-player-chip is-interactive"
              title={`Відкрити профіль · ${chipTitle}`}
              aria-label={`Відкрити профіль ${player.name}${player.host ? ' (організатор)' : ''}`}
              onClick={() => openProfile!(profileId!)}
            >
              {chipContent}
            </button> : <span
              key={`${player.name}-${player.color}-${index}`}
              className="lobby-player-chip"
              title={chipTitle}
            >
              {chipContent}
            </span>
          })}
          {extraSeats > 0 && <span className="lobby-player-more">
            + ще {extraSeats}
          </span>}
        </div>
      </div>

      <footer className="lobby-card-footer">
        <span className="lobby-card-note">{footerNote}</span>
        <button
          type="button"
          className={`lobby-card-cta ${session ? 'is-resume' : watch ? 'is-watch' : 'is-join'}`}
          disabled={disabled || (!session && watch && !canWatch)}
          aria-label={`${action} · ${room.host} · ${modeLabel} · ${room.code}`}
          onClick={() => session ? resume(session, cardMode) : join(room, cardMode, watch)}
        >
          <span>{action}</span>
          {watch && !session ? <Eye size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
        </button>
      </footer>
    </article>
  }

  return <div className={`lobby-directory ${isMode ? 'is-mode' : 'is-home'}`}>
    <div className="lobby-heading">
      <h2>Відкриті лобі</h2>
      <span className="lobby-summary" role="status">{summaryText}</span>
    </div>

    {(totalRooms > 0 || Boolean(query)) && <label className="lobby-search">
      <Search size={17} aria-hidden="true" />
      <input
        type="search"
        aria-label={isMode
          ? 'Пошук лобі за організатором, гравцем, правилом або кодом'
          : 'Пошук лобі за організатором, гравцем, режимом, правилом або кодом'}
        placeholder={isMode ? 'Гравець, правило або код' : 'Гравець, режим, правило або код'}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {query && <button type="button" aria-label="Очистити пошук" onClick={() => setQuery('')}>
        <X size={16} aria-hidden="true" />
      </button>}
    </label>}

    {!isMode && totalRooms > 0 && (filterModes.length > 1 || filterMode !== 'all') && <div className="lobby-mode-filters" role="group" aria-label="Фільтр за режимом гри">
      <button
        type="button"
        className="lobby-mode-pill"
        aria-pressed={filterMode === 'all'}
        onClick={() => setFilterMode('all')}
      >
        <span>Усі режими</span>
        <span className="lobby-pill-count">{totalRooms}</span>
      </button>
      {filterModes.map(mode => {
        const [label, ModeIcon] = modes[mode]
        const count = activity[mode].lobbies
        return <button
          key={mode}
          type="button"
          className="lobby-mode-pill"
          aria-pressed={filterMode === mode}
          onClick={() => setFilterMode(mode)}
        >
          <ModeIcon size={14} aria-hidden="true" />
          <span>{label}</span>
          <span className="lobby-pill-count">{count}</span>
        </button>
      })}
    </div>}

    {!rooms && <div className="lobby-empty lobby-loading" role="status" aria-busy="true">
      <p>З’єднуємося із сервером та завантажуємо відкриті лобі…</p>
    </div>}

    {rooms && totalRooms === 0 && (isMode ? <div className="lobby-empty">
      <p>У режимі «{modes[gameMode][0]}» поки немає відкритих лобі.</p>
    </div> : <div className="lobby-empty">
      <p>Поки що відкритих лобі немає.</p>
      <small>Оберіть гру вище, щоб створити свою кімнату.</small>
    </div>)}

    {rooms && totalRooms > 0 && groups.length === 0 && <div className="lobby-empty" role="status">
      <p>За цим запитом відкритих лобі не знайдено.</p>
      <small>{isMode
        ? 'Спробуйте іншого гравця, правило чи код або очистіть пошук.'
        : 'Спробуйте іншого гравця, правило чи код або скиньте фільтри.'}</small>
      <div className="lobby-empty-actions">
        <button
          type="button"
          className="button secondary lobby-empty-cta"
          onClick={() => { setQuery(''); if (!isMode) setFilterMode('all') }}
        >
          {isMode ? 'Очистити пошук' : 'Показати всі лобі'}
        </button>
        {!isMode && onCreateRoom && filterMode !== 'all' && <button
          type="button"
          className="button primary lobby-empty-cta"
          disabled={disabled}
          onClick={() => onCreateRoom(filterMode)}
        >
          <Plus size={16} aria-hidden="true" /> Створити кімнату · {modes[filterMode][0]}
        </button>}
      </div>
    </div>}

    {groups.length > 0 && (isMode ? <div
      className="lobby-mode-list"
      role="region"
      aria-label={`Відкриті лобі · ${modes[gameMode][0]}`}
    >
      <div className="lobby-cards">
        {groups[0].rooms.map(room => renderCard(room, gameMode))}
      </div>
    </div> : <div className="lobby-groups">
      {groups.map(group => {
        const [modeLabel, ModeIcon] = modes[group.mode]
        return <section
          key={group.mode}
          className="lobby-mode-group"
          data-mode={group.mode}
          aria-label={`${modeLabel} · ${group.rooms.length} лобі`}
        >
          <header className="lobby-group-head">
            <div className="lobby-group-lead">
              <h3 className="lobby-group-title">
                {onSelectMode ? <button
                  type="button"
                  className="lobby-group-mode-button"
                  title={`Відкрити режим «${modeLabel}»`}
                  onClick={() => onSelectMode(group.mode)}
                >
                  <span className="lobby-group-icon" aria-hidden="true"><ModeIcon size={16} /></span>
                  <span>{modeLabel}</span>
                  <ArrowRight size={14} className="lobby-group-mode-arrow" aria-hidden="true" />
                </button> : <span className="lobby-group-mode-label">
                  <span className="lobby-group-icon" aria-hidden="true"><ModeIcon size={16} /></span>
                  <span>{modeLabel}</span>
                </span>}
              </h3>
              {groups.length > 1 && <span className="lobby-group-stats">
                {group.rooms.length} лобі · {playersCountLabel(group.seats)}
              </span>}
            </div>
            {onCreateRoom && <button
              type="button"
              className="lobby-group-create"
              disabled={disabled}
              onClick={() => onCreateRoom(group.mode)}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Створити кімнату</span>
            </button>}
          </header>

          <div className="lobby-cards">
            {group.rooms.map(room => renderCard(room, group.mode))}
          </div>
        </section>
      })}
    </div>)}

    {!!otherRooms.length && <section className="saved-lobbies">
      <h2><History size={15} aria-hidden="true" /> Мої кімнати</h2>
      <div>{otherRooms.map(session => <button
        type="button"
        key={session.token}
        disabled={disabled}
        onClick={() => resume(session, gameMode)}
      >
        {session.code} {session.playerId === null && <Eye size={14} aria-label="Глядач" />} <ArrowRight size={14} aria-hidden="true" />
      </button>)}</div>
    </section>}
  </div>
}
