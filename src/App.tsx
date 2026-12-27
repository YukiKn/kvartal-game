import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Bot, Mail, Map as MapIcon, MessageCircle, Bell, LogIn, LogOut, Maximize2, Minimize2, ArrowLeftRight, ArrowRight, ArrowUpRight, Building2, Check, CircleAlert, CircleHelp, Users,
  Copy, Dice5, Eye, Flag, Gavel, Link2, LockKeyhole, Plus, Search, Settings2, SlidersHorizontal, ShieldCheck, Target, Ticket, TramFront, Trophy, UserRound, Volume2, VolumeX, WifiOff, X } from 'lucide-react'
import { colors, minimumBid, money, rentChargeLabel } from '../shared/board.ts'
import type { Cell } from '../shared/board.ts'
import { crownStep, fromCrowns, toCrowns } from '../shared/money.ts'
import { botDifficulties, botDifficultyLabels, type BotDifficulty, type BotSpec } from '../shared/bots.ts'
import { defaultArcadeRules, defaultRules } from '../shared/protocol.ts'
import type { Action, Entry, LobbyInfo, Message, PublicRoom, Session, Trade } from '../shared/protocol.ts'
import { VictorySummary } from './BoardEffects.tsx'
import { useBoardSounds } from './sound.ts'
import { deferred } from './deferred.tsx'
import { CellIcon, LogoFilters, MapContext, useBoard } from './Icons.tsx'
import { mapBoard, mapText, mapIds, mapNames, type BoardMap } from './boardMaps.ts'
import { CellDirectory } from './CellDirectory.tsx'
import type { StickerId } from '../shared/community.ts'
import { ThemePicker } from './ThemePicker.tsx'
import { CardDetail, DeckShelf, deckNames, Roulette } from './CityTable.tsx'
import { Activity, RoomChat, Dice, initialProfile, Modal, MortgagePurchase, Players, ProfileFields, PropertyCard,
  RulesContent, BoardRuleFields, Timer, TradeForm, TradeHint, TradeNotice } from './Panels.tsx'
import type { Act, Profile } from './Panels.tsx'
import { lastSession, roomFromUrl, savedSession, spectatorFromUrl, useConnection } from './connection.ts'
import { useFieldScreen } from './useFieldScreen.ts'
import { AccessFields, RoomSettings, initialAccess } from './RoomSettings.tsx'
import { detectPreset, presetNames, tradeRestriction } from '../shared/roomSettings.ts'
import { Invite } from './Invite.tsx'
import { HomeScreen } from './HomeScreen.tsx'
import { LobbyDirectory } from './LobbyDirectory.tsx'
import { buildEntrySearch, isSoloMode, primaryLobbyMode, parseEntryRoute } from '../shared/lobby.ts'
import type { EntryView } from '../shared/lobby.ts'
import { achievementById, isAchievementId, type AchievementId } from '../shared/achievements.ts'
import { ArcadeRuleFields, ModeTabs, modes, type Mode } from './Modes.tsx'
import type { CardAct } from './Arcade.tsx'
import type { AuthUser, AuthSection } from './AuthDialog.tsx'
import { NotificationsPopover } from './NotificationsPopover.tsx'
import type { SiteNotifications } from './NotificationsPopover.tsx'

const AuthDialog = deferred(() => import('./AuthDialog.tsx').then(m => m.AuthDialog))
const HomeChat = deferred(() => import('./Community.tsx').then(m => m.HomeChat))
const GameBoard = deferred(() => import('./Board.tsx').then(m => m.GameBoard))
const Preview = deferred(() => import('./Preview.tsx').then(m => m.Preview))
const ArcadeRules = deferred(() => import('./Preview.tsx').then(m => m.ArcadeRules))
const Arcade = deferred(() => import('./Arcade.tsx').then(m => m.Arcade))
const SoloArcade = deferred(() => import('./Arcade.tsx').then(m => m.SoloArcade))

type Panel = 'roomSettings' | 'maps' | 'help' | 'profile' | 'trade' | 'assets' | 'invite' | 'bankrupt' | 'exit' | 'leave' | 'cells' | 'roulette' | 'casino' | 'card' | 'mortgagePurchase' | 'tradeView' | 'victory'
function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text)
  const input = document.createElement('textarea')
  input.value = text
  input.className = 'clipboard-buffer'
  const parent = document.querySelector('dialog[open]') ?? document.body
  parent.append(input)
  input.select()
  const copied = document.execCommand('copy')
  input.remove()
  return copied ? Promise.resolve() : Promise.reject(new Error('Копіювання недоступне.'))
}
function ActionBar({ room, you, act, pending, open, offset }: {
  room?: PublicRoom; you: string | null; act: Act; pending: boolean; open: (panel: Panel) => void; offset: number
}) {
  const board = useBoard()
  const [bid, setBid] = useState('')
  const self = room?.players.find(player => player.id === you)
  const current = room?.players[room.turn]
  const winner = room?.players.find(player => player.id === room.winner)
  const isTurn = self?.id === current?.id && Boolean(self)
  const active = room?.status === 'playing'
  const auction = room?.auction
  const rentCharge = active ? room.rentCharge : null
  const rentOwner = rentCharge && room?.players.find(player => player.id === rentCharge.owner)
  const rentPayer = rentCharge && room?.players.find(player => player.id === rentCharge.payer)
  const click = (type: Action['type']) => () => void act({ type } as Action)
  useEffect(() => { setBid('') }, [auction?.cell, auction?.price, auction?.leader])
  let title = 'Квартал'
  let detail = ''
  let actions: ReactNode
  if (room?.status === 'lobby') {
    title = 'Очікування гравців'
    detail = room.players.length < 2 ? 'Запросіть ще хоча б одного гравця.' : 'Коли всі будуть готові, організатор зможе почати гру.'
    const canStart = room.players.length >= 2 && room.players.every(player => player.ready && player.online)
    if (canStart) {
      title = 'Усі готові'
      detail = room.host === you ? 'Можна починати партію.' : 'Чекаємо, поки організатор почне гру.'
    }
    if (self) actions = <>
      {room.players.length < 2 && <button className="button primary" onClick={() => open('invite')}><Link2 size={16}/>Запросити друзів</button>}
      <button className={`button ${self.ready || room.players.length < 2 ? 'secondary' : 'primary'}`} disabled={pending}
        onClick={() => void act({ type: 'ready', ready: !self.ready, revision: room.settingsRevision ?? 0 })}><Check size={16} /> {self.ready ? 'Скасувати готовність' : 'Позначити готовність'}</button>
      {room.host === you && room.players.length >= 2 && <button className={`button ${canStart ? 'primary' : 'secondary'}`} disabled={pending || !canStart}
        onClick={click('start')}><ArrowRight size={16} /> Почати партію</button>}
    </>
    else detail = 'Ви спостерігаєте за кімнатою.'
  } else if (room?.status === 'finished') {
    title = `Переміг гравець ${winner?.name ?? '—'}`
    detail = 'Партія завершена. Її події залишаються в журналі.'
    actions = <>
      {room.host === you && <button className="button primary" disabled={pending} onClick={click('rematch')}><ArrowRight size={16} /> Повторний матч</button>}
      <button className="button secondary" onClick={() => open('victory')}><Trophy size={16} /> Підсумки партії</button>
    </>
  } else if (active && current) {
    title = isTurn ? 'Ваш хід' : `Хід · ${current.name}`
    detail = 'Очікуємо на кидок кубиків.'
    if (room.phase === 'auction' && auction) {
      const leader = room.players.find(player => player.id === auction.leader)
      const minBid = minimumBid(board[auction.cell], auction.price)
      title = `Аукціон · ${board[auction.cell].name}`
      detail = leader ? `${leader.name} лідирує зі ставкою ${money(auction.price)}. Мінімум ${money(minBid)}.` : `Перша ставка від ${money(minBid)}.`
      if (self && !self.bankrupt && !auction.passed.includes(self.id) && auction.leader !== self.id) {
        actions = <><form className="bid-form" onSubmit={event => { event.preventDefault(); void act({ type: 'bid', amount: fromCrowns(Number(bid)) }) }}>
          <input type="number" required step={crownStep} min={toCrowns(minBid)} max={toCrowns(self.cash)} placeholder={String(toCrowns(minBid))}
            aria-label="Ставка в кронах" value={bid} onChange={event => setBid(event.target.value)} />
          <button className="button primary" disabled={pending || self.cash < minBid}><Gavel size={16} /> Ставка</button>
        </form><button className="button secondary" disabled={pending} onClick={click('pass')}>Пас</button></>
      }
    } else if (room.phase === 'draw' && room.pendingDeck !== null) {
      detail = isTurn ? `Витягніть картку з колоди «${deckNames[room.pendingDeck]}».`
        : `Очікуємо на картку з колоди «${deckNames[room.pendingDeck]}».`
    } else if (room.phase === 'roulette') {
      detail = isTurn
        ? board[current.position].kind === 'casino' ? 'Казино дає право на одну ставку.' : 'Картка «Рулетка» дає право на одну ставку.'
        : `${current.name} вирішує, чи робити ставку.`
      if (isTurn) actions = <>
        <button className="button primary" disabled={pending || self!.cash < 1} onClick={() => open(board[current.position].kind === 'casino' ? 'casino' : 'roulette')}>
          <Target size={17} /> Відкрити рулетку
        </button>
        <button className="button secondary" disabled={pending} onClick={click('skipRoulette')}>Пропустити</button>
      </>
    } else if (room.phase === 'buy') {
      const cell = board[current.position]
      const shortfall = 'price' in cell ? Math.max(0, cell.price - current.cash) : 0
      detail = `${cell.name}${isTurn && shortfall ? ' · бракує ' + money(shortfall) : ''}`
      if (isTurn && room.rules.auctions) detail += ' · торги від ' + money(minimumBid(cell, 0))
      if (isTurn && 'price' in cell) actions = <>
        {shortfall > 0 && <button className="button secondary" disabled={pending} onClick={() => open('mortgagePurchase')}>
          <LockKeyhole size={16} /> Заставити компанії
        </button>}
        <button className="button primary" disabled={pending || shortfall > 0} onClick={click('buy')}>Купити за {money(cell.price)}</button>
        <button className="button secondary" disabled={pending} onClick={click('decline')}>{room.rules.auctions ? <Gavel size={16} /> : null}
          {room.rules.auctions ? 'На аукціон' : 'Відмовитись'}</button>
      </>
    } else if (room.phase === 'debt' && room.debt) {
      detail = rentCharge ? 'Поповніть баланс, щоб погасити борг.' : `${room.debt.reason} · до сплати ${money(room.debt.amount)}`
      if (isTurn) actions = <>
        <button className="button secondary" onClick={() => open('assets')}><Building2 size={16} /> Моя власність</button>
        <button className="button danger" disabled={pending} onClick={() => open('bankrupt')}>Оголосити банкрутство</button>
      </>
    } else if (room.phase === 'manage') {
      detail = room.extra ? 'Дубль дає право кинути ще раз.' : rentCharge ? '' : board[current.position].name
      if (isTurn) actions = <button className="button primary" disabled={pending} onClick={click('end')}>
        {room.extra ? 'До додаткового кидка' : 'Завершити хід'} <ArrowRight size={16} /></button>
    } else if (room.phase === 'roll') {
      if (current.jailed) detail = 'Для виходу сплатіть збір, використайте перепустку або викиньте дубль.'
      if (isTurn) actions = <>
        {self?.jailed && <><button className="button secondary" disabled={pending || self.cash < 50} onClick={click('jailPay')}><LockKeyhole size={15} /> Сплатити {money(50)}</button>
        {self.passes > 0 && <button className="button secondary" disabled={pending} onClick={click('jailCard')}><Ticket size={15} /> Перепустка</button>}</>}
        <button className="button primary" disabled={pending} onClick={click('roll')}><Dice5 size={18} /> Кинути кубики</button>
      </>
    }
    if (isTurn && room.phase !== 'auction' && room.phase !== 'draw' && room.phase !== 'roulette') actions = <>{actions}<button className="button secondary trade-button"
      disabled={pending || !!tradeRestriction(room, you ?? '', true)} onClick={() => open('trade')}><ArrowLeftRight size={16} /> {tradeRestriction(room, you ?? '', true) ? 'Обміни після сплати боргу' : 'Обмін'}</button></>
  }
  return <section className="control-bar" aria-label="Поточні дії">
    <div className="control-main">
      {winner ? <span className="trophy"><Trophy size={23} /></span> : <Dice result={room?.dice} n={room?.rollNumber} />}
      <div key={`${room?.turn ?? 'x'}-${room?.phase ?? 'x'}`} className="turn-info"><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
      {active && <Timer room={room} offset={offset} />}
    </div>
    {rentCharge && <div className={`rent-charge${rentCharge.paid ? '' : ' rent-debt'}`} role="status">
      <div><strong>{rentChargeLabel(rentCharge)}</strong>
        <small>{board[rentCharge.cell].name} · {rentPayer?.name} → {rentOwner?.name}</small></div>
      <b>{money(rentCharge.amount)}</b>
    </div>}
    {actions && <div className={`action-group control-actions${room?.status === 'lobby' ? ' waiting-actions' : ''}`}>{actions}</div>}
  </section>
}

export default function App() {
  const [boardMap,setBoardMap] = useState<BoardMap>(() => {
    try {
      const saved = localStorage.getItem('kvartal-board-map')
      return mapIds.find(id => id === saved) ?? 'local'
    } catch { return 'local' }
  })
  const cards = useMemo(()=>mapBoard(boardMap),[boardMap])
  const connection = useConnection()
  const { snapshot, connected, restoring, error, setError } = connection
  const [preparing, setPreparing] = useState(true)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authOpen, setAuthOpen] = useState<boolean | undefined>(() => {
    const query = new URLSearchParams(location.search)
    return query.get('verified') === '1' || query.get('reset') === '1' ? true : undefined
  })
  const [authMode,setAuthMode] = useState<'login'|'register'>('login')
  const [wideChat,setWideChat] = useState(() => matchMedia('(min-width: 1380px)').matches)
  const [chatHidden,setChatHidden] = useState(false)
  useEffect(() => {
    const media = matchMedia('(min-width: 1380px)')
    const update = () => setWideChat(media.matches)
    media.addEventListener('change',update)
    return () => media.removeEventListener('change',update)
  },[])
  const [authSection,setAuthSection]=useState<AuthSection>('profile')
  const [selectedPlayerId,setSelectedPlayerId]=useState('')
  const [siteNotifications, setSiteNotifications] = useState<SiteNotifications>({friendRequests:[],invites:[]})
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const seenNotificationIds = useRef<Set<string> | null>(null)
  const [notificationToast,setNotificationToast]=useState('')
  const [achievementToast,setAchievementToast]=useState<AchievementId[]>([])
  const [directToast,setDirectToast]=useState(false)
  // SoloArcade's load effect depends on this callback, including during lobby updates.
  const notifyAchievements = useCallback((ids?: string[]) => {
    const valid = (ids ?? []).filter(isAchievementId)
    if (valid.length > 0) setAchievementToast(valid)
  }, [])
  useEffect(() => connection.watchAchievements(notifyAchievements), [connection.watchAchievements, notifyAchievements])
  const [unread,setUnread]=useState(0)
  useEffect(()=>{
    if(!authUser?.username){setUnread(0);setDirectToast(false);return}
    let serial=0
    const refresh=()=>{
      const id=++serial
      void fetch('/api/auth/community/direct/unread',{cache:'no-store'}).then(response=>response.json()).then(result=>{
        if(id===serial){setUnread(result.unread??0);if(result.unread===0)setDirectToast(false)}
      }).catch(()=>{})
    }
    refresh()
    const stop=connection.watchCommunity?.(kind=>{
      if(kind==='direct-new'&&!(authOpen&&authSection==='direct'))setDirectToast(true)
      if(kind==='direct'||kind==='direct-new'||kind==='direct-read'||kind==='profiles')refresh()
    })
    window.addEventListener('focus',refresh)
    return ()=>{serial++;stop?.();window.removeEventListener('focus',refresh)}
  },[authUser?.id,authUser?.username,connection.watchCommunity,authOpen,authSection])
  const [notificationRefresh,refreshNotifications]=useState(0)
  function showNotifications() {
    refreshNotifications(value => value + 1)
    setNotificationsOpen(true)
  }
  function toggleNotifications() {
    if (notificationsOpen) setNotificationsOpen(false)
    else showNotifications()
  }
  useEffect(() => {
    let active = true
    // The profile determines the number of columns. Resolve it before revealing the lobby.
    const fonts = Promise.allSettled(['Geologica Variable', 'Manrope Variable'].map(family =>
      document.fonts.load(`600 16px "${family}"`, 'Квартал Ігри 123')))
    const account = fetch('/api/auth/me', {cache:'no-store', signal: AbortSignal.timeout(8000)})
      .then(response => response.ok ? response.json() : { user: null })
      .then(result => {
        if (!active) return
        setAuthUser(result.user ?? null)
        if (result.user?.username) changeProfile({...profile, name:result.user.username})
      }).catch(() => {})
    let timer: number
    const fontDeadline = new Promise<void>(resolve => { timer = window.setTimeout(resolve, 650) })
    void Promise.all([account, Promise.race([fonts, fontDeadline])]).then(() => {
      window.clearTimeout(timer)
      if (active) setPreparing(false)
    })
    return () => { active = false; window.clearTimeout(timer) }
  }, [])
  useEffect(() => {
    if (!authUser || authUser.role !== 'user') {
      setSiteNotifications({friendRequests:[],invites:[]})
      setNotificationsOpen(false)
      seenNotificationIds.current = null
      setNotificationToast('')
      return
    }
    let active = true
    let loading = false
    const refresh = async () => {
      if (loading || document.visibilityState === 'hidden') return
      loading = true
      try {
        const response = await fetch('/api/auth/notifications', { cache:'no-store' })
        if (!response.ok) return
        const next = await response.json() as SiteNotifications
        if (!active) return
        const friendRequests = Array.isArray(next.friendRequests) ? next.friendRequests : []
        const invites = Array.isArray(next.invites) ? next.invites : []
        const current = new Set([...friendRequests.map(item=>'friend:'+item.id), ...invites.map(item=>'invite:'+item.id)])
        const previous = seenNotificationIds.current
        if (previous) {
          const newFriend = friendRequests.find(item=>!previous.has('friend:'+item.id))
          const newInvite = invites.find(item=>!previous.has('invite:'+item.id))
          if (newFriend) setNotificationToast(`Новий запит у друзі від @${newFriend.username}`)
          else if (newInvite) setNotificationToast(`@${newInvite.inviter} запросив до гри · ${newInvite.code}`)
        }
        seenNotificationIds.current = current
        setSiteNotifications(previous => {
          const next = { friendRequests, invites }
          return JSON.stringify(previous) === JSON.stringify(next) ? previous : next
        })
      } catch { /* Keep the last visible notifications if a poll briefly fails. */ }
      finally { loading = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 15000)
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [authUser?.id,authUser?.role,notificationRefresh])
  const room = useMemo(()=>{
    const current = snapshot?.room
    if (!current?.card || boardMap==='local') return current
    const card = current.card
    return {...current,card:{...card,title:mapText(cards,card.title),detail:mapText(cards,card.detail)}}
  },[snapshot?.room,boardMap,cards])
  const you = snapshot?.you ?? null
  const self = room?.players.find(player => player.id === you)
  const sounds = useBoardSounds(room, you)
  const [tradeTarget, setTradeTarget] = useState<string>()
  const [suggestion, setSuggestion] = useState<{cell: number; price: number}>()
  const [tradeDraft, setTradeDraft] = useState<Trade>()
  const [tradeView, setTradeView] = useState<string>()
  const [initialRoute] = useState(() => parseEntryRoute(location.search))
  const [mode, setMode] = useState<'create' | 'join' | 'browse' | 'soloBoard'>(initialRoute.hasRoomCode ? 'join' : 'browse')
  const [soloBotCount, setSoloBotCount] = useState(3)
  const [soloBotDifficulty, setSoloBotDifficulty] = useState<BotDifficulty | 'mixed'>('medium')
  const canPlay = authUser?.role === 'user' && !!authUser.username
  const settings = useRef<HTMLDivElement>(null)
  const entryHeading = useRef<HTMLHeadingElement>(null)
  const [entryView, setEntryView] = useState<EntryView>(initialRoute.view)
  const [gameMode, setGameMode] = useState<Mode>(initialRoute.gameMode)
  const ModeIcon = modes[gameMode][1]
  const lastMode = useRef(mode)
  const lastView = useRef(entryView)
  useLayoutEffect(() => {
    const viewChanged = lastView.current !== entryView
    if (lastMode.current === mode && !viewChanged) return
    lastMode.current = mode
    lastView.current = entryView
    if (room) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const scrollToForm = mode !== 'browse' && (entryView === 'home' || matchMedia('(max-width: 1099px)').matches)
    if (viewChanged && !scrollToForm) window.scrollTo({ top: 0, behavior: 'instant' })
    if (entryView === 'home' && mode === 'browse' && !viewChanged) {
      document.querySelector<HTMLButtonElement>('.home-join-toggle')?.focus()
      return
    }
    const heading = entryHeading.current ?? document.getElementById('home-title')
    heading?.focus({ preventScroll: true })
    if (scrollToForm) {
      (entryHeading.current?.closest('.entry-panel') ?? heading)?.scrollIntoView({ block: 'start', behavior: reduce || viewChanged ? 'instant' : 'smooth' })
    }
  }, [mode, entryView, room])
  const [boardDraft, setBoardDraft] = useState(defaultRules)
  const [arcadeDraft, setArcadeDraft] = useState(defaultArcadeRules)
  function beginCreation() {
    setAccess(initialAccess)
    setBoardDraft(defaultRules)
    setArcadeDraft(defaultArcadeRules)
    setMode('create')
    setError('')
  }
  const [access, setAccess] = useState(initialAccess)
  const [joinPassword, setJoinPassword] = useState('')
  const [inviteId,setInviteId]=useState<string>()
  const [fromList,setFromList]=useState(false)
  const screen = useFieldScreen()
  const pokerHand = snapshot?.poker?.hand
  const pokerTurn = !!you && pokerHand?.seats[pokerHand.turn]?.id === you
  const durakHand = snapshot?.durak?.hand
  const bjHand = snapshot?.blackjack?.hand
  const currentHand=gameMode==='durak'?durakHand:gameMode==='poker'?pokerHand:gameMode==='blackjack'?bjHand:undefined
  const inRoom = useRef(false)
  useEffect(() => { inRoom.current = Boolean(room) }, [room])
  useEffect(() => {
    // У кімнаті зберігаємо ?room= і лише оновлюємо ?game= без нових записів в історії.
    if (!room) return
    const search = buildEntrySearch(location.search, { view: 'mode', gameMode })
    if (search !== location.search) history.replaceState(null, '', `${location.pathname}${search}${location.hash}`)
  }, [room?.code, gameMode])
  useEffect(() => {
    function syncRoute() {
      if (inRoom.current) return
      const route = parseEntryRoute(location.search)
      setEntryView(route.view)
      setGameMode(route.gameMode)
      if (route.hasRoomCode) {
        setCode(roomFromUrl())
        setSpectator(spectatorFromUrl())
        setMode('join')
        setFromList(false)
        setInviteId(undefined)
        setJoinPassword('')
        setError('')
      } else {
        browseRooms()
      }
    }
    window.addEventListener('popstate', syncRoute)
    return () => window.removeEventListener('popstate', syncRoute)
  }, [])
  function pushEntryUrl(view: EntryView, target: Mode) {
    const search = buildEntrySearch(location.search, { view, gameMode: target })
    if (search !== location.search) history.pushState(null, '', `${location.pathname}${search}${location.hash}`)
  }
  function openHomeMenu() {
    setEntryView('home')
    browseRooms()
    pushEntryUrl('home', gameMode)
  }
  function openMode(target: Mode, nextEntryMode: 'browse' | 'create' | 'join' = 'browse') {
    setGameMode(target)
    setEntryView('mode')
    browseRooms()
    if (!isSoloMode(target)) {
      if (nextEntryMode === 'create') beginCreation()
      else if (nextEntryMode === 'join') setMode('join')
    }
    pushEntryUrl('mode', target)
  }
  function backToModeLobbies() {
    browseRooms()
    const url = new URL(location.href)
    if (!url.searchParams.has('room') && !url.searchParams.has('watch')) return
    url.searchParams.delete('room')
    url.searchParams.delete('watch')
    url.searchParams.set('game', gameMode)
    history.replaceState(null, '', url)
  }
  function toggleJoinCode() {
    if (mode === 'join') browseRooms()
    else { setMode('join'); setError('') }
  }
  const [profile, setProfile] = useState<Profile>(initialProfile)
  const [code, setCode] = useState(roomFromUrl)
  const [spectator, setSpectator] = useState(spectatorFromUrl)
  const selectedLobby = connection.lobbies?.find(item => item.code === code)
  const needsAccount = !canPlay && (mode === 'create' || mode === 'soloBoard' || !spectator || selectedLobby?.registeredOnly)
  function browseRooms() {
    setMode('browse')
    setFromList(false)
    setInviteId(undefined)
    setSpectator(false)
    setJoinPassword('')
    setCode('')
    setError('')
  }
  const [taken, setTaken] = useState<number[]>([])
  const [panel, setPanel] = useState<Panel>()
  const [ownerSelection, setOwnerSelection] = useState<{ room: string; player: string }>()
  const ownerFocus = ownerSelection && room && room.code === ownerSelection.room && room.players.some(player =>
    player.id === ownerSelection.player && !player.bankrupt) && Object.values(room.assets).some(asset =>
    asset.owner === ownerSelection.player) ? ownerSelection.player : undefined
  function focusOwner(player: string) {
    if (!room) return
    setOwnerSelection(ownerFocus === player ? undefined : { room: room.code, player })
    if (matchMedia('(max-width: 690px)').matches) {
      document.querySelector('.table-column')?.scrollIntoView({
        block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
  }
  const [cell, setCell] = useState<Cell>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const formName = useRef<HTMLFormElement>(null)
  const previousRoom = lastSession()
  const joining = !room && mode === 'join' && !spectator && !restoring && connected && /^[A-Z0-9]{5}$/.test(code)
  const { rpc } = connection
  useEffect(()=>{
    if (room && !room.rules.miniGames && gameMode !== 'board') { setGameMode('board'); return }
    if (connected && !restoring && room?.code) void rpc('mode',gameMode).catch(()=>{})
  },[rpc,connected,restoring,room?.code,room?.rules.miniGames,gameMode,you])
  const lastRules = useRef<{code:string; revision:number} | null>(null)
  useEffect(() => {
    if (!room) { lastRules.current = null; return }
    const previous = lastRules.current
    const revision = room.settingsRevision ?? 0
    if (previous?.code === room.code && previous.revision !== revision && room.settingsNotice) setNotice(room.settingsNotice)
    lastRules.current = { code:room.code, revision }
  }, [room?.code, room?.settingsRevision, room?.settingsNotice])
  useEffect(() => {
    if (selectedLobby?.rules?.allowSpectators === false) setSpectator(false)
  }, [selectedLobby?.rules?.allowSpectators])
  useEffect(() => {
    setTaken([])
    if (!joining) return
    let cancelled = false
    const delay = setTimeout(() => {
      rpc<number[]>('usedColors', code).then(used => {
        if (!cancelled) setTaken(used)
      }).catch(() => {
        // The join request checks the colour again when the player submits.
      })
    }, 180)
    return () => { cancelled = true; clearTimeout(delay) }
  }, [joining, code, rpc])
  const freeColor = colors.findIndex((_, index) => !taken.includes(index))
  const entryProfile = joining && taken.includes(profile.color) && freeColor >= 0
    ? { ...profile, color: freeColor } : profile
  useEffect(() => {
    function searchField(event: KeyboardEvent) {
      if (gameMode !== 'board' || (!room && entryView === 'home') || event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], dialog')) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      setPanel('cells')
      setError('')
    }
    window.addEventListener('keydown', searchField)
    return () => window.removeEventListener('keydown', searchField)
  }, [setError, gameMode, room, entryView])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(()=>{
    if(!notificationToast)return
    const timeout=setTimeout(()=>setNotificationToast(''),6500)
    return()=>clearTimeout(timeout)
  },[notificationToast])
  useEffect(()=>{
    if(!achievementToast.length)return
    const timeout=setTimeout(()=>setAchievementToast([]),6500)
    return()=>clearTimeout(timeout)
  },[achievementToast])
  useEffect(()=>{
    if(!directToast)return
    const timeout=setTimeout(()=>setDirectToast(false),8000)
    return()=>clearTimeout(timeout)
  },[directToast])
  async function exitRoom(permanent: boolean) {
    if (await run(() => connection.exit(permanent))) {
      screen.restore()
      openHomeMenu()
      setAccess(initialAccess)
      close()
    }
  }
  const lastRoomCode = useRef(room?.code)
  useEffect(() => {
    if (lastRoomCode.current && !room) {
      setCell(undefined)
      setPanel(undefined)
      setOwnerSelection(undefined)
    }
    lastRoomCode.current = room?.code
  }, [room])
  function changeProfile(next: Profile) {
    setProfile(next)
    localStorage.setItem('kvartal-profile', JSON.stringify(next))
  }
  function handleAuthUser(user:AuthUser|null) {
    setAuthUser(user)
    if(user?.username) changeProfile({...profile,name:user.username})
    if (!authUser && user?.role === 'user' && user.username) {
      setAuthOpen(false)
      setError('')
    }
    connection.refreshAuth()
  }
  function show(next: Panel) {
    setCell(undefined)
    setError('')
    if (next === 'trade') { setTradeTarget(undefined); setTradeDraft(undefined); setSuggestion(undefined) }
    if (next === 'profile' && self) setProfile({ name: authUser?.username ?? self.name, color: self.color, token: self.token })
    setPanel(next)
  }
  function negotiate(playerId: string, cell?: number, price?: number) {
    const existing = room?.trades.find(trade => (trade.from === you && trade.to === playerId) || (trade.to === you && trade.from === playerId))
    if (existing) {
      setTradeView(existing.id)
      show('tradeView')
    } else {
      show('trade')
      setTradeTarget(playerId)
      if (cell !== undefined && price !== undefined) setSuggestion({cell, price})
    }
  }
  function counterOffer(trade: Trade) {
    show('trade')
    setTradeTarget(trade.from)
    setTradeDraft(trade)
  }
  function inspect(next: Cell) {
    setPanel(undefined)
    setError('')
    setCell(next)
  }
  function close() { setPanel(undefined); setCell(undefined); setError('') }
  async function run(operation: () => Promise<unknown>) {
    if (busy) return false
    setError('')
    setBusy(true)
    try { await operation(); return true }
    catch (failure) { setError((failure as Error).message); return false }
    finally { setBusy(false) }
  }
  const act: Act = action => run(() => connection.rpc('action', action))
  const cardAct: CardAct = action => run(() => connection.rpc('cardAction', action))
  const openAuth=(section:AuthSection='profile')=>{setSelectedPlayerId('');if(section==='notifications')setNotificationToast('');setAuthSection(section);setAuthOpen(true)}
  const openPlayerProfile=(id:string)=>{setSelectedPlayerId(id);setAuthSection('players');setAuthOpen(true)}
  async function enterLobby(lobby: LobbyInfo, target: Mode, watch: boolean) {
    const signIn = !canPlay && (!watch || lobby.registeredOnly)
    if (signIn || lobby.passwordProtected || !profile.name.trim()) {
      setCode(lobby.code)
      setMode('join')
      setInviteId(undefined)
      setJoinPassword('')
      setSpectator(watch)
      setFromList(true)
      setGameMode(target)
      setEntryView('mode')
      pushEntryUrl('mode', target)
      setError('')
      if (signIn) openAuth()
      return
    }
    if (await run(() => connection.attach('join', {
      code: lobby.code, mode: target, profile: { ...profile, name: profile.name.trim() }, spectator: watch, fromList: true,
    }))) { setGameMode(target); setEntryView('mode') }
  }
  async function resumeLobby(session: Session, target: Mode) {
    if(session.playerId && (authUser?.role !== 'user' || !authUser.username)) {
      setError('Увійдіть у свій акаунт, щоб повернутися до гри.')
      openAuth()
      return
    }
    if (await run(() => connection.resume(session))) { setGameMode(target); setEntryView('mode') }
  }
  async function submit() {
    if (mode === 'browse') return
    if (needsAccount) {
      openAuth()
      return false
    }
    const session = mode === 'join' ? savedSession(code, spectator) : undefined
    const target = entryView === 'home' && selectedLobby ? primaryLobbyMode(selectedLobby) : gameMode
    if (session) return resumeLobby(session, target)
    if (!profile.name.trim()) {
      formName.current?.querySelector<HTMLInputElement>('[autocomplete="nickname"]')?.focus()
      setError('Введіть своє ім’я.')
      return false
    }
    const data = { ...entryProfile, name: (authUser?.username ?? profile.name).trim() }
    const soloBots: BotSpec[] | undefined = mode === 'soloBoard'
      ? Array.from({ length: soloBotCount }, (_, index) => ({
          difficulty: soloBotDifficulty === 'mixed' ? botDifficulties[index % botDifficulties.length] : soloBotDifficulty,
        }))
      : undefined
    const joined = await run(() => mode === 'soloBoard'
      ? connection.attach('create', { ...data, listed: false, registeredOnly: false, mode: 'board',
          rules: { ...boardDraft, maxPlayers: Math.max(boardDraft.maxPlayers, 1 + soloBotCount) }, bots: soloBots, autoStart: true })
      : mode === 'create' ? connection.attach('create', { ...data, listed: access.listed, registeredOnly: access.registeredOnly, mode: target,
          rules: boardDraft, arcadeRules: arcadeDraft, password: access.passwordEnabled ? access.password : undefined })
      : connection.attach('join', { code, mode: target, profile: data, spectator, fromList, password: joinPassword || undefined, inviteId }))
    if (joined) {
      setAccess(initialAccess)
      setJoinPassword('')
      setGameMode(mode === 'soloBoard' ? 'board' : target)
      setEntryView('mode')
    }
    return joined
  }
  async function receiveInvite(invite:{code:string;game:string;inviteId:string}) {
    const next=invite.game as Mode
    setMode('join'); setJoinPassword(''); setCode(invite.code); setInviteId(invite.inviteId); setFromList(false); setSpectator(false); setGameMode(next); setEntryView('mode'); pushEntryUrl('mode', next)
    if (authUser?.role !== 'user' || !authUser.username) { openAuth(); setError('Увійдіть і задайте нікнейм у профілі, щоб приєднатися.'); return }
    const payload={code:invite.code,mode:next,profile:{...profile,name:authUser.username},spectator:false,inviteId:invite.inviteId}
    if(await run(()=>connection.attach('join',payload))) setError('')
  }
  async function copy(text: string) {
    try { await copyText(text); setError(''); setNotice('Скопійовано'); return true }
    catch { show('invite'); setError('Виділіть і скопіюйте посилання вручну.'); return false }
  }
  async function older(channel: 'log' | 'chat', before: number) {
    try { return await connection.rpc<(Entry | Message)[]>('history', { channel, before }) }
    catch (failure) { setError((failure as Error).message); throw failure }
  }
  const chatProps = {connected,history:older,send:(content:string|{sticker:StickerId})=>run(()=>connection.rpc('chat',content))}
  const lobby = room?.status === 'lobby'
  const statusText = !room ? 'Локальна гра' : lobby ? 'Кімната очікування' : room.status === 'finished' ? 'Партію завершено' : `Раунд ${room.round}`
  const viewedOffer = room?.trades.find(trade => trade.id === tradeView)
  const inactive = busy || !connected || restoring
  const sideReminders = screen.expanded && gameMode === 'board'
  const reminders = <div className="turn-reminders">
      {gameMode !== 'board' && room?.status === 'playing' && <button className="board-reminder" onClick={()=>setGameMode('board')}>
        Квартал · {room.players[room.turn]?.id === you ? 'Ваш хід' : 'Ходить '+room.players[room.turn]?.name} <Timer room={room} offset={connection.clock.current}/> <ArrowRight size={16}/></button>}
      {gameMode !== 'poker' && pokerTurn && <button className="board-reminder" onClick={()=>setGameMode('poker')}>Покер · Ваш хід <ArrowRight size={16}/></button>}
      {gameMode !== 'durak' && you && !!durakHand?.deadline && !durakHand.checking && durakHand.seats[durakHand.turn]?.id===you && <button className="board-reminder" onClick={()=>setGameMode('durak')}>Дурень · Ваш хід <ArrowRight size={16}/></button>}
      {gameMode !== 'blackjack' && you && bjHand?.seats[bjHand.turn]?.id===you && <button className="board-reminder" onClick={()=>setGameMode('blackjack')}>Блекджек · Ваш хід <ArrowRight size={16}/></button>}
  </div>

  const entryForm = mode === 'browse' ? undefined :
            <form ref={formName} onSubmit={event => { event.preventDefault(); void submit() }}>
              {mode === 'join' && <>
                <label className="field room-key">Код кімнати<input placeholder="K7M4Q" maxLength={5}
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} required pattern="[A-Z0-9]{5}"
                  onChange={event => {setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));setFromList(false);setInviteId(undefined);setJoinPassword('');setError('')}} /></label>
                <label className="check-line listing-choice"><input type="checkbox" disabled={selectedLobby?.rules?.allowSpectators === false} checked={spectator}
                  onChange={event => { setSpectator(event.target.checked); setError('') }} /><Eye size={16}/>{selectedLobby?.rules?.allowSpectators === false ? 'Глядачів вимкнено' : 'Увійти як глядач'}</label>
                {(!selectedLobby || selectedLobby.passwordProtected) && <label className="field">Пароль кімнати<input type="password" value={joinPassword} onChange={event=>setJoinPassword(event.target.value)} maxLength={72} autoComplete="current-password" required={selectedLobby?.passwordProtected && !inviteId} placeholder={selectedLobby?.passwordProtected ? 'Введіть пароль' : 'Якщо кімната захищена'}/></label>}
              </>}
              {mode === 'create' && (gameMode === 'board'
                ? <BoardRuleFields draft={boardDraft} setDraft={setBoardDraft}/>
                : <ArcadeRuleFields mode={gameMode} rules={arcadeDraft} setRules={setArcadeDraft}/>)}
              {mode === 'create' && <AccessFields rules={boardDraft} change={setBoardDraft} access={access} setAccess={setAccess} board={gameMode === 'board'}/>}
              {mode === 'soloBoard' && <>
                <div className="solo-bot-grid">
                  <label className="field">Суперників
                    <select value={soloBotCount} onChange={event => setSoloBotCount(Number(event.target.value))}>
                      {[1, 2, 3, 4, 5].map(count => <option key={count} value={count}>{count}</option>)}
                    </select>
                  </label>
                  <label className="field">Складність
                    <select value={soloBotDifficulty} onChange={event => setSoloBotDifficulty(event.target.value as BotDifficulty | 'mixed')}>
                      {botDifficulties.map(level => <option key={level} value={level}>{botDifficultyLabels[level]}</option>)}
                      <option value="mixed">Змішана</option>
                    </select>
                  </label>
                </div>
                <p className="solo-bot-hint">Боти автоматично отримають різні стратегічні профілі (агресивний, обережний, торговець, збалансований) і гратимуть за тими самими правилами.</p>
                <details className="token-options solo-rules-details">
                  <summary><Settings2 size={16} /> Правила поля</summary>
                  <BoardRuleFields draft={boardDraft} setDraft={setBoardDraft} />
                </details>
              </>}
              {!needsAccount && <ProfileFields profile={entryProfile} change={changeProfile} used={joining ? taken : []} showToken={mode === 'create' || mode === 'soloBoard' || !spectator} readOnlyName={!!authUser?.username} compact/>}
              {error && !panel && !cell && <div className="inline-error" role="alert"><CircleAlert size={17} /> {error}</div>}
              {needsAccount ? <button type="button" className="button primary entry-submit" onClick={()=>openAuth()}><LogIn size={17}/>{authUser?.role==='user'?'Обрати нікнейм':'Увійти в акаунт'}</button> :
                <button className="button primary entry-submit" disabled={inactive || restoring}>
                  {restoring ? 'Відновлюємо сесію…' : mode === 'soloBoard' ? 'Почати гру з ботами' : mode === 'create' ? 'Створити кімнату' : spectator ? 'Дивитися гру' : 'Увійти до кімнати'} <ArrowRight size={18}/>
                </button>}
    </form>
  const resumeLink = previousRoom && mode !== 'browse' ? <button type="button" className="text-button resume-link" disabled={inactive || restoring}
    onClick={() => void resumeLobby(previousRoom, gameMode)}>Повернутися до {previousRoom.code}{previousRoom.playerId === null ? ' як глядач' : ''}<ArrowUpRight size={15} /></button> : undefined
  const soloMode = !room && entryView === 'mode' && mode === 'browse' && isSoloMode(gameMode) ? gameMode : undefined
  const entryCapacity = mode === 'create' ? boardDraft.maxPlayers : mode === 'join' ? selectedLobby?.rules?.maxPlayers ?? 6 : 6
  const deckSize = mode === 'create' ? arcadeDraft.durakDeck : mode === 'join' ? selectedLobby?.arcadeRules?.durakDeck : undefined
  const upper = gameMode === 'durak' && deckSize === 24 ? Math.min(entryCapacity, 4) : entryCapacity
  const lower = gameMode === 'roulette' ? 1 : 2
  const playerRange = lower === upper ? String(upper) : lower + '–' + upper
  const entryPanel = entryView === 'home' && mode === 'join' ? <section className="panel entry-panel">
    <button type="button" className="icon-button close-join" aria-label="Закрити" onClick={browseRooms}><X size={20}/></button>
    <div className="entry-title">
      <h2 className="entry-heading" tabIndex={-1} ref={entryHeading}>Вхід за кодом</h2>
    </div>
    {entryForm}
    {resumeLink}
  </section> : undefined
  const modePicker = room?.rules.miniGames === false ? <span className="active-mode-badge">Квартал</span> : <ModeTabs mode={gameMode} change={id=>{setGameMode(id); setError('')}}
        turn={room?.status === 'playing' && room.players[room.turn]?.id === you}/>
  if (preparing || (!room && restoring && !connection.delayed)) {
    return <div className="club-loading" role="status">
      <TramFront size={32} aria-hidden="true"/>
      {restoring ? 'Відновлюємо кімнату…' : 'Відкриваємо Квартал…'}
    </div>
  }
  return <MapContext value={cards}>
    <a className="skip-game" href="#play-area" onClick={event => {
      event.preventDefault()
      document.getElementById('play-area')?.focus()
    }}>Перейти до гри</a>
    <LogoFilters />
    {/* Keep an opened dialog mounted for pending sign-ins and native focus restoration. */}
    {authOpen !== undefined && <AuthDialog initialMode={authMode} unread={unread} watch={connection.watchCommunity} open={authOpen} user={authUser} initialSection={authSection} initialPlayerId={selectedPlayerId} onClose={() => {
      setAuthOpen(false)
      setAuthMode('login')
      if (authOpen && authUser?.role==='user') refreshNotifications(n=>n+1)
    }} onUser={handleAuthUser}
      roomCode={room?.status==='finished'?undefined:room?.code} game={gameMode} registeredOnly={room ? room.registeredOnly : mode === 'join' && selectedLobby?.registeredOnly} onInvite={invite=>void receiveInvite(invite)} />}
    <header className={`topbar${room ? ' play-topbar' : ''}`}><div className="topbar-inner">
      {room ? <button type="button" className="brand" onClick={() => show('exit')} aria-label="До головного меню">
        <span className="brand-mark"><TramFront size={25}/></span><strong>Квартал</strong>
      </button> : entryView === 'mode' ? <button type="button" className="brand" onClick={openHomeMenu} aria-label="До початкового меню">
        <span className="brand-mark"><TramFront size={25}/></span><strong>Квартал</strong>
      </button> : <div className="brand"><span className="brand-mark"><TramFront size={25}/></span><strong>Квартал</strong></div>}
      {!room && entryView === 'home' && <nav className="club-nav" aria-label="Головне меню">
        <a href="#games"><Dice5 size={18}/>Ігри</a>
        <a href="#lobbies"><Users size={18}/>Відкриті лобі</a>
        {authUser?.username && <button type="button" onClick={()=>openAuth('players')}><Search size={17}/>Гравці</button>}
      </nav>}
      {room && modePicker}
      {!room && entryView === 'mode' && <>
        <button type="button" className="home-menu-back" onClick={openHomeMenu} aria-label="Початкове меню" title="Початкове меню"><ArrowLeft size={16} aria-hidden="true" /><span>Початкове меню</span></button>
        <span className="active-mode-badge"><ModeIcon size={16} aria-hidden="true" /><span>{modes[gameMode][0]}</span></span>
      </>}
      <div className="table-tools">
        {room && <button type="button" aria-label="Налаштування кімнати" title="Налаштування кімнати" onClick={() => show('roomSettings')}>
          <SlidersHorizontal size={18}/><span>Кімната</span></button>}
        {gameMode === 'board' && (room || entryView === 'mode') && <>
          <button type="button" onClick={()=>show('maps')} title={'Мапа · '+mapNames[boardMap]} aria-label={'Мапа · '+mapNames[boardMap]} aria-haspopup="dialog">
            <MapIcon size={18}/><span>{boardMap==='local' ? 'Мапа' : mapNames[boardMap]}</span>
          </button>
          <button type="button" aria-label="Пошук по полю" aria-keyshortcuts="/" title="Пошук по полю (/)" onClick={() => show('cells')}>
            <Search size={18} /><span>Пошук</span>
          </button>
        </>}
        <button type="button" className="field-screen" aria-label={screen.label} title={screen.label} onClick={screen.toggle} aria-pressed={screen.expanded}>
          {screen.expanded ? <Minimize2 size={18}/> : <Maximize2 size={18}/>}<span>{screen.expanded ? 'Згорнути' : 'На весь екран'}</span>
        </button>
        {room && <button type="button" className="exit-game" onClick={() => show('exit')} aria-label="Вийти з гри" title="Вийти з гри">
          <LogOut size={18}/><span>Вийти</span>
        </button>}
      </div>
      <div className="top-actions">
        {authUser?.username && <button type="button" className="icon-button global-chat-trigger" onClick={()=>openAuth('direct')}
          aria-label={`Особисті повідомлення${unread ? ' · '+unread : ''}`} title="Особисті повідомлення"><Mail size={19}/>{!!unread&&<span className="notification-count">{unread>99?'99+':unread}</span>}</button>}
        {authUser?.role === 'user' && <button type="button" className="notification-trigger" onClick={toggleNotifications}
          aria-label={`Сповіщення${siteNotifications.friendRequests.length+siteNotifications.invites.length ? ` · ${siteNotifications.friendRequests.length+siteNotifications.invites.length} нових` : ''}`}
          title="Запити в друзі та запрошення до гри" aria-controls="site-notifications" aria-expanded={notificationsOpen}>
          <Bell size={17}/>{!!(siteNotifications.friendRequests.length+siteNotifications.invites.length) && <span className="notification-count">
            {siteNotifications.friendRequests.length+siteNotifications.invites.length > 99 ? '99+' : siteNotifications.friendRequests.length+siteNotifications.invites.length}</span>}
        </button>}
        {authUser?.role === 'user' && <NotificationsPopover open={notificationsOpen} notifications={siteNotifications}
          onOpenChange={setNotificationsOpen} onRefresh={() => refreshNotifications(value => value + 1)} onInvite={invite => void receiveInvite(invite)}/>}
        <button type="button" className="icon-button preferences-toggle" popoverTarget="preferences" aria-label="Налаштування сайту" title="Налаштування сайту"><Settings2 size={20}/></button>
        <div id="preferences" className="preferences" popover="auto" ref={settings}>
          <div>Тема сайту <ThemePicker /></div>
          <button type="button" aria-pressed={sounds.enabled} onClick={sounds.toggle}>
            {sounds.enabled ? <Volume2 size={19}/> : <VolumeX size={19}/>} Звук <span>{sounds.enabled ? 'Увімкнено' : 'Вимкнено'}</span>
          </button>
          {(room || entryView === 'mode') && <button type="button" onClick={() => { settings.current?.hidePopover(); show('help') }}><CircleHelp size={19}/>Правила гри</button>}
          <div className={`network ${connected ? '' : 'offline'}`} role="status">
            {connected ? <i /> : <WifiOff size={15} />} {connected ? (restoring ? 'Синхронізація…' : 'У мережі') : 'Без зв’язку'}
          </div>
        </div>
        <button type="button" className={`account-trigger${authUser?.role === 'admin' ? ' is-admin' : ''}`} onClick={() => openAuth()}
          aria-label={authUser ? `Акаунт ${authUser.username ?? authUser.email}` : 'Увійти або зареєструватися'}
          title={authUser ? authUser.role === 'admin' ? 'Панель адміністратора' : authUser.username ?? authUser.email ?? 'Обліковий запис' : 'Увійти або зареєструватися'}>
          {authUser?.role === 'admin' ? <ShieldCheck size={17}/> : <UserRound size={17}/>}<span>{authUser ? authUser.role === 'admin' ? 'Адмін' : authUser.username ?? authUser.email : 'Увійти'}</span>
        </button>
        {!authUser && !room && <button type="button" className="club-register" onClick={() => {setAuthMode('register'); openAuth()}}>Реєстрація</button>}
      </div>
    </div></header>

    <main data-game={gameMode} id="play-area" data-board-map={boardMap} tabIndex={-1} className={`workspace ${room || soloMode ? 'play-workspace' : 'entry-workspace'}${!room && entryView === 'home' ? ' home-workspace' : ''} ${(room || entryView === 'mode') && gameMode !== 'board' ? 'club-workspace' : ''}${currentHand?.deadline?' round-workspace':''}`}>
      {connection.delayed && !room && !soloMode && <div className="inline-error connection-warning" role="status"><WifiOff size={17}/>
        <span>Сервер поки не відповідає. Повторюємо підключення автоматично.</span></div>}
      {soloMode && canPlay && (!connected || connection.restored) && <div
        className={`inline-error connection-warning${connected ? ' recovered' : ''}`} role="status">
        {connected ? <><Check size={17}/> Зв’язок відновлено.</> : <><WifiOff size={17}/> Зв’язок втрачено. Підключаємося…</>}
      </div>}
      {room && (!connected || restoring || connection.restored) && <div
        className={`inline-error connection-warning${connected && !restoring ? ' recovered' : ''}`} role="status">
        {!connected ? <><WifiOff size={17}/> Зв’язок втрачено. Інші гравці можуть продовжувати гру. Підключаємося…</>
          : restoring ? 'Отримуємо останній стан кімнати…'
          : <><Check size={17}/> {room.status === 'finished' ? 'Зв’язок відновлено. Партію завершено.' : 'Зв’язок відновлено. Дані гри актуальні.'}</>}
      </div>}
      {!sideReminders && reminders}
      {soloMode ? (canPlay ? <SoloArcade key={authUser?.id ?? 'solo'} mode={soloMode} connected={connected} rpc={rpc}
        onSelectMode={next => openMode(next)} onHelp={() => show('help')} onUnlock={notifyAchievements}/> :
        <section className="solo-auth-gate">
          <div className="panel solo-auth-card">
            <h1 tabIndex={-1} ref={entryHeading}>{modes[soloMode][0]} · Соло</h1>
            <p>{authUser?.role === 'user' ? 'Оберіть нікнейм у профілі, щоб почати соло-гру та відкривати досягнення.' : 'Увійдіть або зареєструйтеся, щоб грати без лобі та зберігати досягнення у профілі.'}</p>
            <div className="room-choices">
              <button type="button" className="button primary" onClick={() => openAuth()}><LogIn size={17}/>{authUser?.role === 'user' ? 'До профілю' : 'Увійти в гру'}</button>
              <button type="button" className="button secondary" onClick={() => show('help')}><CircleHelp size={17}/>Правила</button>
            </div>
          </div>
          <Preview mode={soloMode} help={() => show('help')}/>
        </section>) : !room && entryView === 'home' ? <HomeScreen lobbies={connection.lobbies} gameMode={gameMode} entryMode={mode === 'soloBoard' ? 'browse' : mode} canPlay={canPlay} needsNickname={authUser?.role === 'user' && !canPlay}
        disabled={inactive || restoring} error={!panel && !cell ? error : ''} entryPanel={entryPanel}
        chat={authUser?.username ? <HomeChat key={authUser.id} user={authUser} watch={connection.watchCommunity} open={openPlayerProfile}/> : undefined}
        onOpenMode={openMode} onToggleJoinCode={toggleJoinCode} onOpenAuth={() => openAuth()}
        onJoinLobby={enterLobby} onResumeLobby={resumeLobby} onOpenProfile={openPlayerProfile}/> : !room ?
      <div className="layout">
        <aside className="sidebar">
          <section className="panel entry-panel">
            {mode !== 'browse' && <button type="button" className="text-button back-lobbies" onClick={backToModeLobbies}>
              <ArrowLeft size={16}/>До лобі
            </button>}
            <div className="entry-title">
              <h1 tabIndex={-1} ref={entryHeading}>{mode === 'soloBoard' ? 'Гра з ботами' : mode === 'create' ? 'Нова кімната' : mode === 'join' ? 'Вхід за кодом' : modes[gameMode][0]}</h1>
              {playerRange && <span><Users size={16}/>{playerRange} {upper <= 4 ? 'гравці' : 'гравців'}</span>}
            </div>
            {mode === 'browse' ? <>
              {!canPlay && <p className="entry-intro">{authUser?.role === 'user' ? 'Оберіть нікнейм у профілі, щоб почати гру.' : 'Увійдіть або зареєструйтеся, щоб створити кімнату чи приєднатися до гри.'}</p>}
              <div className="room-choices">
                {canPlay ? <button type="button" className="button primary" onClick={beginCreation}><Plus size={18}/>Створити кімнату</button> :
                  <button type="button" className="button primary" onClick={() => openAuth()}><LogIn size={17}/>{authUser?.role === 'user' ? 'До профілю' : 'Увійти в гру'}</button>}
                <button type="button" className="button secondary" onClick={() => { setMode('join'); setError('') }}><Link2 size={17}/>За кодом</button>
              </div>
              {gameMode === 'board' && canPlay && <button type="button" className="button secondary solo-board-launch"
                onClick={() => { setBoardDraft(defaultRules); setMode('soloBoard'); setError('') }}>
                <Bot size={17} /> Грати наодинці з ботами
              </button>}
              {error && !panel && !cell && <div className="inline-error" role="alert"><CircleAlert size={17}/>{error}</div>}
              <LobbyDirectory variant="mode" rooms={connection.lobbies} gameMode={gameMode} disabled={inactive || restoring} join={enterLobby} resume={resumeLobby} openProfile={openPlayerProfile}/>
            </> : entryForm}
            {resumeLink}
          </section>
          {gameMode === 'board' && <button className="guide-link" type="button" onClick={() => show('help')}>
            <CircleHelp size={18} /> Як грати в «Квартал» <ArrowUpRight size={16} />
          </button>}
        </aside>
        {authUser?.username && <HomeChat key={authUser.id} user={authUser} watch={connection.watchCommunity} open={openPlayerProfile}/>}
        <div className="table-column">
          {gameMode !== 'board' ? <Preview mode={gameMode} settings={mode==='create' ? arcadeDraft : undefined} help={() => show('help')}/>
            : <GameBoard room={undefined} you={you} ownerFocus={undefined} clearOwnerFocus={() => setOwnerSelection(undefined)} select={tile => inspect(tile)}/>}
        </div>
      </div> : gameMode !== 'board' ?
        <>
        {wideChat && <aside className="room-rail panel" hidden={chatHidden} aria-label="Чат кімнати">
          <div className="panel-head"><h2><MessageCircle size={18}/>Чат кімнати</h2>
            <button type="button" className="icon-button" aria-label="Згорнути чат" onClick={()=>setChatHidden(true)}><X size={18}/></button>
          </div>
          <Activity key={room.code} room={room} {...chatProps} chatOnly/>
        </aside>}
        <Arcade chat={wideChat ? <button type="button" className="club-invite" aria-expanded={!chatHidden} onClick={()=>setChatHidden(!chatHidden)}>
          <MessageCircle size={17}/>{chatHidden ? 'Чат' : 'Згорнути чат'}
        </button> : <RoomChat room={room} {...chatProps} error={error}/>} key={room.code+gameMode} mode={gameMode} room={room} you={you} game={snapshot?.cardGame} balances={snapshot?.balances} openProfile={openPlayerProfile}
          durak={snapshot?.durak} table={gameMode==='blackjack'?snapshot?.blackjack:gameMode==='poker'?snapshot?.poker:undefined} offset={connection.clock.current} send={a=>run(()=>connection.rpc(gameMode,a))}
          pending={inactive} act={cardAct} invite={()=>show('invite')} error={error} clear={()=>setError('')}/>
        </> :
      <div className="layout">
        <div className="table-column in-room">
          <GameBoard key={room?.code} room={room} you={you} ownerFocus={ownerFocus} clearOwnerFocus={() => setOwnerSelection(undefined)} select={tile => {
            const deck = tile.kind === 'chance' ? 0 : tile.kind === 'civic' ? 1 : null
            if (!inactive && deck !== null && room?.phase === 'draw' && room.pendingDeck === deck && room.players[room.turn]?.id === you) {
              void act({ type: 'draw', deck })
            } else if (tile.kind === 'casino' && room) show('casino')
            else inspect(tile)
          }}>
            {room && <>
              <div className="board-console-head">
                <div className="console-brand"><Flag size={18} /><strong>{statusText}</strong></div>
                {room.status === 'playing' && self && !self.bankrupt && <button className="balance-link" type="button"
                  onClick={() => show('assets')} aria-label={`Моя власність. Баланс ${money(self.cash)}`} title="Моя власність">
                  <Building2 size={16} /> {money(self.cash)}
                </button>}
                <button type="button" className="room-chip" onClick={() => void copy(room.code)} aria-label={`Скопіювати код кімнати ${room.code}`}>
                  <b>{room.code}</b><Copy size={14} />
                </button>
              </div>
              {!lobby && <DeckShelf room={room} you={you} act={act} inactive={inactive} inspect={() => show('card')} />}
              <ActionBar room={room} you={you} act={act} pending={inactive} open={show} offset={connection.clock.current} />
              <Activity room={room} {...chatProps}/>
            </>}
          </GameBoard>
        </div>
        {room && <aside className="sidebar">
          {sideReminders && reminders}
            {lobby && <button className="room-overview" type="button" onClick={() => show('roomSettings')}>
              <strong>{presetNames[detectPreset(room.rules)]}</strong>
              <span>{money(room.rules.startCash)} · {room.rules.turnSeconds} с · {room.players.length}/{room.rules.maxPlayers} місць</span>
              <span>{room.host === you ? 'Змінити правила' : 'Переглянути правила'} →</span>
            </button>}
            {room.tradeHint && you && <TradeHint key={room.code + you} room={room} you={you} choose={negotiate} />}
            <Players room={room} you={you} act={act} pending={inactive} negotiate={negotiate} owned={() => show('assets')}
              ownerFocus={ownerFocus} focusOwner={focusOwner} openProfile={openPlayerProfile} />
            <section className="panel room-panel">
              <div className="panel-head"><h2><Link2 size={19} /> Кімната</h2><span className="room-code">{room.code}</span></div>
              <div className="room-buttons">
                {(!lobby || !self || room.players.length >= 2) && <button type="button" className="button secondary" onClick={() => show('invite')}><Link2 size={16} /> Запросити друзів</button>}
                {lobby && self && <button type="button" className="icon-button" aria-label="Мій профіль" title="Мій профіль"
                  onClick={() => show('profile')}><UserRound size={18} /><span>Профіль</span></button>}
              </div>
              {lobby && self && room.players.length > 1 && <p>Готові до гри · {room.players.filter(player => player.ready && player.online).length} з {room.players.length}</p>}
            </section>
            {room.trades.filter(trade => trade.from === you || trade.to === you).map(trade =>
              <TradeNotice key={trade.id} room={room} trade={trade} you={you} pending={inactive} act={act} counter={() => counterOffer(trade)} />)}
            {error && !panel && !cell && <div className="inline-error" role="alert"><CircleAlert size={17} /> {error}</div>}
        </aside>}
      </div>
      }
    </main>

    {(panel || cell) && <Modal key={cell?.id ?? panel} close={close} title={cell ? 'Картка клітинки' : ({
      roomSettings: 'Налаштування кімнати', maps: 'Мапа поля', help: 'Правила гри', profile: 'Мій профіль', trade: tradeDraft ? 'Зустрічна пропозиція' : 'Обмін', tradeView: 'Умови обміну', victory: 'Підсумки партії',
      assets: 'Моя власність', invite: 'Запросити друзів', bankrupt: 'Банкрутство', exit: 'Вийти з гри', leave: 'Залишити кімнату?', cells: 'Клітинки поля', roulette: 'Рулетка', casino: 'Казино', card: 'Картка події', mortgagePurchase: 'Застава для купівлі',
    } as const)[panel!]}>
      {panel === 'roomSettings' && room && <RoomSettings key={room.code + '-' + (room.settingsRevision ?? 0) + '-' + room.host}
        room={room} you={you} act={act} pending={inactive} close={close}/>}
      {panel === 'maps' && <div className="map-options">
        {mapIds.map(id => <button key={id} type="button" aria-pressed={id===boardMap} onClick={()=>{
          setBoardMap(id)
          try { localStorage.setItem('kvartal-board-map',id) } catch { /* Available for this tab only. */ }
          close()
        }}>
          <span className="map-samples" aria-hidden="true">
            {mapBoard(id).filter(cell=>[3,21,37].includes(cell.id)).map(cell=><CellIcon key={cell.id} cell={cell}/>)}
          </span>
          <b>{mapNames[id]}</b>{id===boardMap && <Check size={18}/>}
        </button>)}
        <p>Мапа змінює вигляд карток тільки для вас. Ціни, правила та власники залишаються ті самі.</p>
      </div>}
      {cell && <PropertyCard cell={cell} room={room} you={you} act={act} pending={inactive} />}
      {panel === 'mortgagePurchase' && room && <MortgagePurchase room={room} you={you} act={act}
        pending={inactive} owned={() => show('assets')} close={close} />}
      {panel === 'victory' && room && <VictorySummary room={room} />}
      {(panel === 'roulette' || panel === 'casino') && room && <Roulette room={room} you={you} act={act} inactive={inactive} />}
      {panel === 'card' && room && <CardDetail room={room} />}
      {panel === 'help' && (gameMode === 'board' ? <RulesContent rules={room?.rules ?? (mode==='create' ? boardDraft : undefined)} /> : <ArcadeRules mode={gameMode} settings={room?.arcadeRules ?? (mode==='create' ? arcadeDraft : undefined)}/>)}
      {panel === 'profile' && room && <form className="profile-form" onSubmit={async event => {
        event.preventDefault()
        if (await act({ type: 'profile', profile })) close()
      }}><ProfileFields profile={profile} readOnlyName={!!authUser?.username} change={changeProfile} used={room.players.filter(player => player.id !== you).map(player => player.color)} />
      <button className="button primary" disabled={inactive}><Check size={17} /> Зберегти профіль</button></form>}
      {panel === 'tradeView' && room && (viewedOffer ? <TradeNotice room={room} trade={viewedOffer} you={you} pending={inactive}
        act={async action => { const ok = await act(action); if (ok) close(); return ok }} counter={() => counterOffer(viewedOffer)} />
        : <p>Цю пропозицію вже змінено або закрито.</p>)}
      {panel === 'trade' && room && you && <TradeForm key={tradeDraft?.id ?? tradeTarget ?? 'new'}
        room={room} you={you} pending={inactive} targetId={tradeTarget} counter={tradeDraft} suggestion={suggestion} send={async action => {
        const ok = await act(action)
        if (ok) close()
        return ok
      }} />}
      {(panel === 'cells' || panel === 'assets') && <CellDirectory room={room} you={you} ownOnly={panel === 'assets'}
        act={act} pending={inactive} clearError={() => setError('')} />}
      {panel === 'invite' && room && <>
        <p>{room.listed ? 'Відкрите лобі' : 'Вхід за кодом або запрошенням'} · {room.rules.allowSpectators ? 'Глядачі дозволені' : 'Без глядачів'}</p>
        {room.host === you && lobby && <button type="button" className="button secondary" onClick={() => show('roomSettings')}>Змінити доступ</button>}
        <Invite code={room.code} game={gameMode} host={room.host===you} connected={connected} copy={copy}/>
      </>}
      {panel === 'bankrupt' && <><p>Ви передасте активи кредитору або банку й завершите участь у цій партії.</p>
        <button className="button danger" disabled={inactive} onClick={async () => { if (await act({ type: 'bankrupt' })) close() }}>Підтвердити банкрутство</button></>}
      {panel === 'exit' && room && <>
        <p>{self ? 'У меню ви зможете повернутися за це місце. Поки вас немає, гра триває.' : 'Ви зможете повернутися до перегляду з меню.'}</p>
        <div className="action-group">
          <button className="button primary" disabled={inactive} onClick={() => void exitRoom(false)}>До меню</button>
          <button className="button secondary" disabled={inactive} onClick={() => self ? show('leave') : void exitRoom(true)}>
            {self ? 'Залишити кімнату' : 'Завершити перегляд'}
          </button>
        </div></>}
      {panel === 'leave' && room && self && <>
        <p>Ви втратите місце й фішки в усіх режимах цієї кімнати. Повернутися за це місце буде неможливо.</p>
        {room.status === 'playing' && !self.bankrupt && <p>Ви вибудете з «Кварталу». Майно отримає банк або ваш кредитор.</p>}
        {room.host === you && room.players.some(p => p.id !== you && !p.withdrawn) && <p>Інший гравець стане організатором.</p>}
        <div className="action-group">
          <button className="button secondary" disabled={busy} onClick={close}>Залишитися</button>
          <button className="button danger" disabled={inactive} onClick={() => void exitRoom(true)}>Вийти остаточно</button>
        </div></>}
      {error && <div className="inline-error" role="alert"><CircleAlert size={17} /> {error}</div>}
    </Modal>}
    {notice && <div className="toast" role="status"><Check size={17} /> {notice}</div>}
    {notificationToast && <div className="notification-toast" role="status"><button type="button" onClick={showNotifications}>
      <Bell size={18}/><span>{notificationToast}<small>Натисніть, щоб переглянути</small></span>
    </button><button type="button" aria-label="Закрити сповіщення" onClick={()=>setNotificationToast('')}><X size={16}/></button></div>}
    {achievementToast.length > 0 && <div className="achievement-toast" role="status"><button type="button" onClick={() => { setAchievementToast([]); openAuth('profile') }}>
      <Trophy size={20} aria-hidden="true"/>
      <span>{achievementToast.length === 1
        ? `Досягнення: ${achievementById[achievementToast[0]]?.title ?? achievementToast[0]}`
        : `Відкрито досягнень: ${achievementToast.length}`}
        <small>Натисніть, щоб переглянути в профілі</small>
      </span>
    </button><button type="button" aria-label="Закрити сповіщення про досягнення" onClick={() => setAchievementToast([])}><X size={16}/></button></div>}
    {directToast&&unread>0&&authUser?.username&&<div className="notification-toast direct-toast" role="status"><button type="button" onClick={()=>{setDirectToast(false);openAuth('direct')}}>
      <MessageCircle size={18}/><span>Нове особисте повідомлення<small>Натисніть, щоб відкрити діалоги</small></span>
    </button><button type="button" aria-label="Закрити сповіщення про повідомлення" onClick={()=>setDirectToast(false)}><X size={16}/></button></div>}
  </MapContext>
}
