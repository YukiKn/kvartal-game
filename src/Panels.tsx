import { applyPreset, detectPreset, presetNames, tradeLabels, tradeRestriction, type Preset } from '../shared/roomSettings.ts'
import { completionOptions, mortgageFee, rentChanges, tradeBalances } from '../shared/trade.ts'
import { initialCapital, lapBonus } from '../shared/board.ts'
import { MessageContent, StickerPicker } from './ChatSticker.tsx'
import type { StickerId } from '../shared/community.ts'
import { Avatar, Tags } from './Badge.tsx'
import { modeLabels } from '../shared/protocol.ts'
import { useMemo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useAnimatedNumber, useRemaining } from './useMotion.ts'
import { ArrowLeftRight, Banknote, Bot, Building2, Check, ChevronDown, CircleHelp,
  Clock3, Coins, Crown, Eye, Flag, Gavel, History, House, LockKeyhole, MessageCircle,
  Send, Settings2, Ticket, UserMinus, Users, X } from 'lucide-react'
import { canMortgage, colors, developmentLevels, houseCost, groupRentMultiplier, groups, money, mortgageTurnsRemaining,
  mortgageDurationTurns, properties, rentLabel, rentRate, stationRents, turnCountLabel, utilityRates } from '../shared/board.ts'
import { botDifficulties, botDifficultyLabels, botProfileLabels, botProfiles, isBot, type BotDifficulty, type BotProfile } from '../shared/bots.ts'
import { category, mapText, type MapCell as Cell } from './boardMaps.ts'
import { crownStep, fromCrowns, toCrowns } from '../shared/money.ts'
import { defaultRules, maxLobbySalary } from '../shared/protocol.ts'
import type { Action, Bundle, Entry, Message, PublicRoom, Rules, Trade as TradeValue } from '../shared/protocol.ts'
import { CellIcon, TokenIcon, tokenNames, useBoard } from './Icons.tsx'
import { ownerInitials } from './ownership.ts'
import { rouletteChancePercent, rouletteMaximum, tokenIds } from '../shared/city.ts'
import type { TokenId } from '../shared/city.ts'

export type Profile = { name: string; color: number; token: TokenId }
export const initialProfile: Profile = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('kvartal-profile') ?? '{}')
    return { name: typeof saved.name === 'string' ? saved.name : '', color: colors[saved.color] ? saved.color : 0,
      token: tokenIds.includes(saved.token) ? saved.token : tokenIds[0] }
  } catch { return { name: '', color: 0, token: tokenIds[0] } }
})()
export type Act = (action: Action) => Promise<boolean>
type Member = PublicRoom['players'][number]

export function ProfileFields({ profile, change, used = [], showToken = true, readOnlyName = false, compact = false }: {
  profile: Profile; change: (profile: Profile) => void; used?: number[]; showToken?: boolean; readOnlyName?: boolean; compact?: boolean
}) {
  const colorNames = ['Бурштиновий', 'Зелений', 'Синій', 'Червоний', 'Фіолетовий', 'Бірюзовий']
  const choices = <>
    {showToken && <div className="field color-field">Колір фішки
      <div className="swatches" aria-label="Колір фішки">
        {colors.map((color, index) => <button key={color} type="button" className="swatch"
          aria-label={colorNames[index]} title={colorNames[index] + (used.includes(index) ? ' · зайнято' : '')}
          aria-pressed={profile.color === index} disabled={used.includes(index)}
          onClick={() => change({ ...profile, color: index })} style={{ '--swatch': color } as CSSProperties}>
          <span>{profile.color === index && <Check size={13} strokeWidth={3} />}</span>
        </button>)}
      </div>
    </div>}
    {showToken && <div className="field">Вигляд фішки
      <div className="pawn-picker" style={{ '--pawn': colors[profile.color] } as CSSProperties}>
        {tokenIds.map(token => <button key={token} type="button" aria-label={tokenNames[token]} title={tokenNames[token]}
          aria-pressed={token === profile.token} onClick={() => change({ ...profile, token })}>
          <TokenIcon token={token} size={20} />
        </button>)}
      </div>
    </div>}
  </>
  return <>
    {(!compact || !readOnlyName) && <label className="field">Ваше ім’я<input autoComplete="nickname" placeholder="Введіть ім’я" maxLength={24} value={profile.name} readOnly={readOnlyName}
      onChange={event => change({ ...profile, name: event.target.value })} /></label>}
    {compact && showToken ? <details className="token-options">
      <summary><span style={{color: colors[profile.color]}}><TokenIcon token={profile.token} size={22}/></span>
        Моя фішка <small>{tokenNames[profile.token]}</small><ChevronDown size={16}/></summary>
      {choices}
    </details> : choices}
  </>
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    if (matchMedia('(pointer: fine)').matches) element.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
    return () => element.close()
  }, [])
  return <dialog ref={ref} className="modal" onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === ref.current) close() }} aria-labelledby="dialog-title">
    <div className="modal-body">
      <header><h2 id="dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="Закрити" onClick={close}><X size={20} /></button></header>
      {children}
    </div>
  </dialog>
}

export function RulesContent({ rules = defaultRules }: { rules?: Rules }) {
  return <div className="rule-guide">
    <p>Купуйте компанії, отримуйте оренду та розбудовуйте квартали. Перемагає останній гравець, який не збанкрутував.</p>
    <div><Clock3 /><section><b>Перший хід і таймер</b>
      <p>Коли побачите «Ваш хід», натисніть «Кинути кубики». Виконайте дію на клітинці й натисніть «Завершити хід».</p>
      <p>На кожну дію є {rules.turnSeconds} с. Коли час спливе, гра сама кине кубики, витягне картку, пропустить рулетку або завершить хід залежно від етапу. Несплачений вчасно борг означає банкрутство.</p>
      <p>{rules.auctions ? `Якщо не купити вільну компанію вчасно, почнеться аукціон. Кожна нова ставка дає ще ${rules.auctionSeconds} с. Після відліку виграє найвища ставка. Пас означає вихід із цих торгів.` : 'Якщо не купити компанію вчасно, хід завершиться.'}</p>
    </section></div>
    <div><Flag /><section><b>Хід і дубль</b><p>Кидайте два кубики. Дубль дає ще один кидок після завершення дій. Третій дубль поспіль відправляє до в’язниці. За кола 1–14 ви отримуєте {money(rules.salary)}, за 15–29 — {money(lapBonus(rules.salary, 15))}, далі — 0 ₡. У грі вчотирьох стартові суми за чергою — {[0,1,2,3].map(i => money(initialCapital(rules.startCash, 4, i))).join(', ')}.</p></section></div>
    <div><Gavel /><section><b>Купівля та аукціон</b><p>Вільну компанію можна купити за вказану ціну. Якщо бракує грошей, заставте наявну компанію групи без будівель. Заставлена компанія не дає оренди. На викуп є по два ходи столу за кожного активного гравця на момент застави, щонайменше шість. Потім компанія повертається банку. {rules.auctions ? 'Якщо відмовитеся, усі активні гравці можуть робити ставки на аукціоні.' : 'У цій партії аукціони вимкнено.'}</p></section></div>
    <div><House /><section><b>Компанії</b><p>Повна група без застав подвоює базову оренду вулиць і дозволяє будувати. За хід можна додати один рівень забудови. П’ятий рівень замінює чотири будинки готелем. {rules.evenBuilding && 'Будувати і продавати будівлі потрібно рівномірно.'}</p></section></div>
    <div><LockKeyhole /><section><b>В’язниця</b><p>Перед кидком сплатіть {money(50)}, використайте перепустку або спробуйте викинути дубль. Після третьої невдалої спроби сплатіть збір і пересуньтеся за результатом кидка.</p></section></div>
    <div><ArrowLeftRight /><section><b>Обміни та борги</b><p>Міняйте компанії, крони й перепустки, доплачуйте за різницю та відповідайте зустрічною пропозицією. Активні обміни доступні між ходами.</p></section></div>
    <div><Flag /><section><b>Колоди</b><p>Після зупинки на Шансі або Міському фонді натисніть відповідну колоду в центрі поля. Якщо час вичерпається, сервер витягне картку автоматично.</p></section></div>
    {rules.roulette && <div><Coins /><section><b>Рулетка</b><p>У казино можна зробити ставку після зупинки. Рулетка також випадає у {rouletteChancePercent}% витягувань Шансу. За карткою можна зробити одну ставку від {money(1)} до {money(rouletteMaximum)}. Червоне і чорне виплачують подвійну ставку, а зелений нуль виплачує 36 ставок. Виплата включає ставку.</p></section></div>}
  </div>
}

export function BoardRuleFields({draft, setDraft}: {draft: Rules; setDraft: (value: Rules) => void}) {
  const [custom, setCustom] = useState(false)
  const preset = custom ? 'custom' : detectPreset(draft)
  const change = (rules: Rules) => { setCustom(true); setDraft(rules) }
  const numeric = [
    ['startCash', 'Капітал, ₡', 500, 5000, crownStep], ['salary', 'За старт, ₡', 0, maxLobbySalary, crownStep],
    ['turnSeconds', 'На дію, с', 30, 240, 1], ['auctionSeconds', 'На ставку, с', 10, 90, 1],
  ] as const
  const flags = [
    ['auctions', 'Аукціон після відмови від купівлі'],
    ['parkPot', 'Податки накопичуються в джекпоті казино'],
    ['evenBuilding', 'Рівномірна забудова в межах групи'],
    ['roulette', 'Рулетка в казино та в «Шансі»'],
  ] as const
  return <fieldset className="creation-rules">
    <legend>Квартал</legend>
    <label className="field">Режим партії
      <select value={preset} onChange={e => {
        const id = e.target.value as Preset
        setCustom(id === 'custom')
        setDraft(applyPreset(id, draft))
      }}>{(Object.keys(presetNames) as Preset[]).map(key => <option key={key} value={key}>{presetNames[key]}</option>)}</select>
    </label>
    <small className="preset-note">{preset === 'quick' ? 'Короткі таймери, нові обміни у свій хід, без рулетки на полі.'
      : preset === 'strategy' ? 'Більше часу для переговорів і ставок.' : preset === 'classic' ? 'Стандартні правила «Кварталу».'
      : 'Налаштуйте суми й таймери для своєї компанії.'} Таймер оновлюється на кожну дію.</small>
    <label className="field">Торгівля між гравцями
      <select value={draft.trading} onChange={e => change({ ...draft, trading: e.target.value as Rules['trading'] })}>
        {Object.entries(tradeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <div className="form-grid">{numeric.map(([key, label, min, max, step]) => <label className="field" key={key}>{label}
      <input type="number" disabled={key === 'auctionSeconds' && !draft.auctions} min={min * step} max={max * step} step={step} required
        value={Number.isFinite(draft[key]) ? draft[key] * step : ''}
        onChange={event => change({ ...draft, [key]: event.target.valueAsNumber / step })} />
    </label>)}</div>
    <small className="preset-note">За коло можна отримати від 0 до {money(maxLobbySalary)}. З 15-го кола максимум {money(100)}, з 30-го виплати припиняються.</small>
    {flags.map(([key, label]) => <label className="check-line listing-choice" key={key}><input type="checkbox" checked={draft[key]}
      onChange={event => change({ ...draft, [key]: event.target.checked,
        ...(key === 'auctions' && !event.target.checked ? { auctionSeconds: defaultRules.auctionSeconds } : {}) })} />{label}</label>)}
  </fieldset>
}

function AnimatedBalance({ amount, resetKey }: { amount: number; resetKey: string }) {
  const { displayValue, delta, trend, pulseKey } = useAnimatedNumber(amount, { duration: 400, resetKey })
  return <span className={`balance-wrap${trend ? ' is-' + trend : ''}`}>
    <b>{money(displayValue)}</b>
    {trend && delta !== 0 && <em key={pulseKey} className={`balance-delta is-${trend}`} aria-hidden="true">
      {delta > 0 ? '+' : '−'}{money(Math.abs(delta))}
    </em>}
  </span>
}

export function Players({ room, you, owned, act, pending, negotiate, ownerFocus, focusOwner, openProfile }: {
  room: PublicRoom; you: string | null; owned: () => void; act: Act; pending: boolean; negotiate: (player: string) => void
  ownerFocus?: string; focusOwner: (player: string) => void; openProfile?:(id:string)=>void
}) {
  const board = useBoard()
  const self = room.players.find(player => player.id === you)
  const playing = room.status === 'playing'
  const lobby = room.status === 'lobby'
  const freeSeats = Math.max(0, (room.rules.maxPlayers ?? 6) - room.players.length)
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium')
  const [botProfile, setBotProfile] = useState<BotProfile | 'auto'>('auto')
  return <section className="panel players-panel">
    <div className="panel-head"><h2><Users size={20} /> Гравці</h2><span className="muted">{room.players.length} / {room.rules.maxPlayers}</span></div>
    <div className="player-list">
      {room.players.map((player, index) => {
        const active = playing && room.turn === index
        const related = room.trades.find(trade => (trade.from === you && trade.to === player.id)
          || (trade.to === you && trade.from === player.id))
        const position = board[player.position]
        const propertyCount = Object.values(room.assets).filter(asset => asset.owner === player.id).length
        const playerIsBot = isBot(player)
        return <article key={player.id} className={`player${active ? ' player-active' : ''}${player.bankrupt ? ' bankrupt' : ''}${playerIsBot ? ' is-bot' : ''}`}
          style={{ '--player': colors[player.color] } as CSSProperties}>
          {player.badge?.profileId&&openProfile?<button type="button" className="avatar profile-avatar" aria-label={'Відкрити профіль '+player.name} title="Відкрити профіль гравця" onClick={()=>openProfile(player.badge!.profileId!)}>
            <Avatar profile={player.badge}/><i className={player.online ? 'online' : ''} />
          </button>:<div className="avatar" title={playerIsBot ? 'Комп’ютерний суперник' : player.online ? 'У мережі' : 'Поза мережею'}>
            {player.badge?<Avatar profile={player.badge}/>:<TokenIcon token={player.token} size={25} />}<i className={player.online ? 'online' : ''} />
          </div>}
          <div className="player-name">
            <b><span title={player.name}>{player.name}</span>{room.host === player.id && <Crown size={13} aria-label="Організатор" />}{playerIsBot && <span className="bot-badge" title={`${botDifficultyLabels[player.bot!.difficulty]} · ${botProfileLabels[player.bot!.profile]}`}><Bot size={12} aria-hidden="true" /></span>}</b>
            <Tags badge={player.badge}/>
            <small>{playerIsBot
              ? `${botDifficultyLabels[player.bot!.difficulty]} · ${botProfileLabels[player.bot!.profile]}`
              : `${player.id===you ? 'Ви · ' : ''}${player.online ? player.modes.map(id=>modeLabels[id]).join(' / ') : 'Поза мережею'}`}
              {player.jailed ? ' · У в’язниці' : ''}</small>
          </div>
          {!lobby ? <div className="player-balance">{player.withdrawn ? <b>Вийшов</b> : player.bankrupt ? <b>Банкрутство</b> : <AnimatedBalance amount={player.cash} resetKey={`${room.code}:${player.id}`} />}
            {!player.bankrupt && <button className="player-properties" type="button" disabled={!propertyCount}
              aria-pressed={ownerFocus === player.id} aria-label={`Виділити компанії · ${player.name}`}
              title="Виділити компанії на полі" onClick={() => focusOwner(player.id)}>
              <span className="owner-monogram" aria-hidden="true"
                style={{ '--owner-color': colors[player.color] } as CSSProperties}>{ownerInitials(player.name)}</span>
              <span>Компаній <b>{propertyCount}</b></span>
            </button>}
          </div> : <span className={player.ready ? 'ready-chip ready' : 'ready-chip'}>
            {player.ready && <Check size={12} />}{player.ready ? 'Готовий' : 'Очікує'}</span>}
          {!lobby && !player.bankrupt && <div className="player-meta">
            {active && <span className="turn-pill" aria-current="true">{player.id === you ? 'Ваш хід' : 'Зараз ходить'}</span>}
            <span className="player-place" title={position.name}>{player.id === you ? 'Ви на полі: ' : 'На полі: '}
              {'price' in position ? position.label ?? position.name : position.name}</span>
          </div>}
          {playing && self && !self.bankrupt && !player.bankrupt && self.id !== player.id && <button className="player-trade text-button"
            disabled={pending || (!related && !!tradeRestriction(room, you ?? '', true))}
            title={!related ? tradeRestriction(room, you ?? '', true) : undefined} aria-label={related ? `Переглянути обмін · ${player.name}` : `Запропонувати обмін · ${player.name}`}
            onClick={() => negotiate(player.id)}><ArrowLeftRight size={15} />{related ? 'Умови обміну' : tradeRestriction(room, you ?? '', true) ? 'Обмін недоступний' : 'Запропонувати обмін'}</button>}
          {lobby && room.host === you && player.id !== you && (playerIsBot
            ? <button className="icon-button remove-seat"
                aria-label={`Прибрати бота · ${player.name}`} title="Прибрати бота" disabled={pending}
                onClick={() => void act({ type: 'removeBot', id: player.id })}><UserMinus size={14} /></button>
            : !player.online && <button className="icon-button remove-seat"
                aria-label={`Звільнити місце · ${player.name}`} title="Звільнити місце" disabled={pending}
                onClick={() => void act({ type: 'removeOffline', id: player.id })}><UserMinus size={14} /></button>)}
        </article>
      })}
      {lobby && freeSeats > 0 && <div className="empty-seat"><Users size={17} /><span>Вільні місця</span><b>{freeSeats}</b></div>}
    </div>
    {lobby && room.host === you && freeSeats > 0 && <div className="bot-controls" aria-label="Додавання ботів">
      <div className="bot-controls-row">
        <label className="field">Складність
          <select value={botDifficulty} disabled={pending} onChange={event => setBotDifficulty(event.target.value as BotDifficulty)}>
            {botDifficulties.map(level => <option key={level} value={level}>{botDifficultyLabels[level]}</option>)}
          </select>
        </label>
        <label className="field">Профіль
          <select value={botProfile} disabled={pending} onChange={event => setBotProfile(event.target.value as BotProfile | 'auto')}>
            <option value="auto">Різні профілі</option>
            {botProfiles.map(item => <option key={item} value={item}>{botProfileLabels[item]}</option>)}
          </select>
        </label>
      </div>
      <div className="bot-controls-actions">
        <button type="button" className="button secondary" disabled={pending}
          onClick={() => void act({ type: 'addBot', difficulty: botDifficulty, ...(botProfile !== 'auto' ? { profile: botProfile } : {}) })}>
          <Bot size={15} /> Додати бота
        </button>
        {freeSeats > 1 && <button type="button" className="button secondary" disabled={pending}
          onClick={() => void act({ type: 'fillBots', difficulty: botDifficulty, ...(botProfile !== 'auto' ? { profile: botProfile } : {}) })}>
          Заповнити ({freeSeats})
        </button>}
      </div>
    </div>}
    <div className="player-footer"><span><Eye size={15} /> Глядачі <b>{room.spectators}</b></span>
      {self && !lobby && <button className="text-button" onClick={owned}><Building2 size={15} /> Моя власність</button>}</div>
    {!!room.viewers.length && <p className="ownership-hint">{room.viewers.map(v=>v.name+' · '+modeLabels[v.mode]).join(', ')}</p>}
    {!lobby && Object.values(room.assets).some(asset => asset.owner) && <p className="ownership-hint">Натисніть на кількість компаній гравця, щоб виділити їх на полі.</p>}
  </section>
}

const timestamp = (at: number) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' }).format(at)
type ActivityProps = {
  room: PublicRoom; send: (content: string | {sticker:StickerId}) => Promise<boolean>
  history: (tab: 'log' | 'chat', before: number) => Promise<(Entry | Message)[]>; connected: boolean
}

export function RoomChat({error,...props}:ActivityProps & {error:string}) {
  const [open,setOpen]=useState(false)
  const last=props.room.chat.at(-1)?.id ?? 0
  const [seen,setSeen]=useState(last)
  const unread=props.room.chat.filter(m=>m.id>seen).length
  return <>
    <button type="button" className="club-invite room-chat-toggle" title="Чат кімнати" aria-label="Чат кімнати"
      onClick={()=>setOpen(true)}><MessageCircle size={17}/><span>Чат</span>
      {!!unread&&!open&&<b className="notification-count">{unread}</b>}
    </button>
    {open&&<Modal title="Чат кімнати" close={()=>{setSeen(last);setOpen(false)}}>
      <Activity {...props} chatOnly/>
      {error&&<p className="inline-error" role="alert">{error}</p>}
    </Modal>}
  </>
}

export function Activity({room, send, history, connected, chatOnly=false}:ActivityProps & {chatOnly?:boolean}) {
  const board = useBoard()
  const [tab, setTab] = useState<'log' | 'chat'>(chatOnly?'chat':'log')
  const [text, setText] = useState('')
  const [old, setOld] = useState<(Entry | Message)[]>([])
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  const lastMessage = room.chat.at(-1)?.id ?? 0
  const [readThrough, setReadThrough] = useState(lastMessage)
  useEffect(() => {
    if (tab === 'chat') setReadThrough(lastMessage)
  }, [tab, lastMessage])
  const unread = tab === 'chat' ? 0 : room.chat.filter(message => message.id > readThrough).length
  const recent = tab === 'log' ? room.logs : room.chat
  const stream = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  useLayoutEffect(() => {
    const element = stream.current
    if (!element) return
    followLatest.current = true
    const observer = new ResizeObserver(() => {
      if (followLatest.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [tab])
  useLayoutEffect(() => {
    const element = stream.current
    if (element && followLatest.current) element.scrollTop = element.scrollHeight
  }, [tab, recent.at(-1)?.id])
  const entries = useMemo(() => {
    if (!old.length) return recent
    const ids = new Set(recent.map(entry => entry.id))
    return [...old.filter(entry => !ids.has(entry.id)), ...recent].sort((a, b) => a.id - b.id)
  }, [old, recent])
  const hasMore = !done && recent.length >= 80
  async function more() {
    setLoading(true)
    try {
      const page = await history(tab, entries[0].id)
      setOld(previous => [...page, ...previous])
      setDone(page.length < 80)
    } catch {
      // The request handler displays the error in the room.
    } finally { setLoading(false) }
  }
  return <section className={chatOnly?"panel activity room-chat":"panel activity"}>
    {!chatOnly&&<div className="activity-tabs">
      {(['log', 'chat'] as const).map(key => <button type="button" key={key} className={key === tab ? 'selected' : ''}
        aria-pressed={key === tab} disabled={loading} onClick={() => { setTab(key); setOld([]); setDone(false) }}>
        {key === 'log' ? <><History size={17} /> Журнал</> : <><MessageCircle size={17} /> Чат</>}
        {key === 'chat' && unread > 0 && <span className="unread-count" aria-label={`Непрочитаних повідомлень: ${unread}`}>{unread}</span>}
      </button>)}
    </div>}
    <div className="stream" ref={stream} aria-live="polite" onScroll={({currentTarget: el}) => {
      followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36
    }}>
      {hasMore && <button type="button" className="text-button older" disabled={loading || !connected} onClick={() => void more()}>Попередні записи</button>}
      {!entries.length && <div className="empty-activity"><MessageCircle size={23} /> Розпочніть розмову</div>}
      {entries.map(entry => 'name' in entry
        ? <div className="message" key={entry.id}><div><b style={{ '--author': entry.color === null ? undefined : colors[entry.color] } as CSSProperties}>{entry.name}</b><time>{timestamp(entry.at)}</time></div><p><MessageContent sticker={entry.sticker} text={entry.text}/></p></div>
        : <div className={`log-item log-${entry.kind}`} key={entry.id}><span /> <p>{entry.kind==='game'||entry.kind==='money'?mapText(board,entry.text):entry.text}</p><time>{timestamp(entry.at)}</time></div>)}
    </div>
    {tab === 'chat' && <form className="chat-form" onSubmit={async event => { event.preventDefault(); if (text.trim() && await send(text)) setText('') }}>
      <input placeholder="Повідомлення…" aria-label="Повідомлення" maxLength={280} value={text} onChange={event => setText(event.target.value)} />
      <StickerPicker floating busy={!connected} send={sticker=>void send({sticker})}/>
      <button className="icon-button send" aria-label="Надіслати" disabled={!connected || !text.trim()}><Send size={17} /></button>
    </form>}
  </section>
}

export function PropertyCard({ cell, room, you, act, pending }: { cell: Cell; room?: PublicRoom; you?: string | null; act: Act; pending: boolean }) {
  const asset = room?.assets[cell.id]
  const owner = room?.players.find(player => player.id === asset?.owner)
  const rent = 'price' in cell && asset && room ? rentRate(cell, room.assets) : null
  const group = 'price' in cell && cell.group ? groups[cell.group] : undefined
  const redemption = 'price' in cell ? cell.price / 2 + Math.ceil(cell.price / 20) : 0
  const mine = owner?.id && owner.id === you && room?.status === 'playing' && room.players[room.turn]?.id === you && room.phase !== 'auction'
  const neighbors = 'price' in cell && cell.group ? properties.filter(tile => tile.group === cell.group).map(tile => room?.assets[tile.id]) : [asset]
  const ownGroup = Boolean(owner && neighbors.every(item => item?.owner === owner.id && !item?.mortgaged))
  const buildable = ownGroup && (room?.rules.evenBuilding === false || neighbors.every(item => (item?.level ?? 0) >= (asset?.level ?? 0)))
  const sellable = room?.rules.evenBuilding === false || neighbors.every(item => (item?.level ?? 0) <= (asset?.level ?? 0))
  const special = {
    start: `Бонус за наступне коло · ${money(lapBonus(room?.rules.salary ?? defaultRules.salary, (room?.players.find(p => p.id === you)?.lapsCompleted ?? 0) + 1))}`,
    chance: 'На своєму ході натисніть колоду «Шанс» у центрі поля.',
    civic: 'На своєму ході натисніть колоду «Міський фонд» у центрі поля.',
    tax: 'Сплатіть збір, коли зупинилися на цій клітинці.',
    jail: 'Якщо ви прибули сюди за звичайним кидком, ви лише в гостях.',
    arrest: 'Перемістіться до в’язниці. Бонус за старт не нараховується.',
    casino: 'Зупиніться тут, щоб зробити одну ставку в рулетці. Ставку можна пропустити.',
  }
  return <div className="property-card">
    <div className="property-banner" style={{ '--district': group?.[1] ?? '#eab761' } as CSSProperties}>
      <CellIcon cell={cell} size={29} /><div><small>{category(cell)}</small>
        <b>{cell.name}</b></div>
      {'price' in cell && <div className="property-amount"><small>{rent ? 'Поточна оренда' : 'Ціна купівлі'}</small>
        <strong>{rent ? rentLabel(rent) : money(cell.price)}</strong></div>}
    </div>
    {'price' in cell ? <>
      <div className="property-status"><span>{owner ? <>Власник <b style={{ '--owner': colors[owner.color] } as CSSProperties}>{owner.name}</b></> : 'Вільна компанія'}</span>
      {asset?.mortgaged ? <span><LockKeyhole size={14} /> У заставі · ще {turnCountLabel(mortgageTurnsRemaining(asset, room?.turnNumber ?? 0))}</span>
        : asset?.level ? <span><House size={14} /> {developmentLevels[asset.level]}</span> : null}</div>
      {mine && group && asset && <button className="button primary build-now" disabled={pending || room?.phase === 'debt' || room?.builtThisTurn
          || !buildable || asset.level === 5 || (owner?.cash ?? 0) < houseCost(cell)}
          onClick={() => void act({ type: 'build', cell: cell.id })}><House size={16} />
          {room?.builtThisTurn ? 'Ліміт забудови на цей хід вичерпано' : `Побудувати за ${money(houseCost(cell))}`}</button>}
      <dl className="rent-table">
        {cell.rents?.map((rate, index) => <div key={index}>
          <dt>{developmentLevels[index]}</dt><dd>{money(rate)}</dd></div>)}
        {cell.kind === 'street' && <div><dt>Базова оренда повної групи без застав</dt><dd>{money(cell.rents![0] * groupRentMultiplier)}</dd></div>}
        {cell.kind === 'station' && stationRents.map((rate, index) => <div key={rate}><dt>Цифрових сервісів без застави · {index + 1}</dt><dd>{money(rate)}</dd></div>)}
        {cell.kind === 'utility' && utilityRates.map((rate, index) => <div key={rate}>
          <dt>{cell.logo ? 'Відеосервісів' : 'Кінотеатрів'} без застави · {index + 1}</dt><dd>Сума кубиків × {money(rate)}</dd></div>)}
        {group && <div><dt>Вартість будівництва одного рівня</dt><dd>{money(houseCost(cell))}</dd></div>}
        <div><dt>Вартість застави</dt><dd>{money(cell.price / 2)}</dd></div>
        <div><dt>Викуп застави</dt><dd>{money(redemption)}</dd></div>
      </dl>
      {mine && asset && <div className="action-group">
        {group && <>
          <button className="button secondary" disabled={pending || !asset.level || !sellable}
            onClick={() => void act({ type: 'sell', cell: cell.id })}>Продати будівлю</button>
          {neighbors.some(item => item?.level) && <button className="button secondary" disabled={pending}
            onClick={() => void act({ type: 'sellGroup', cell: cell.id })}>Продати забудову групи</button>}</>}
        {asset.mortgaged ? <button className="button secondary" disabled={pending || room?.phase === 'debt' || owner.cash < redemption}
          onClick={() => void act({ type: 'redeem', cell: cell.id })}>Викупити за {money(redemption)}</button>
          : <button className="button secondary" disabled={pending || !room || !canMortgage(cell, room.assets)}
            onClick={() => void act({ type: 'mortgage', cell: cell.id })}>Заставити за {money(cell.price / 2)} · {turnCountLabel(mortgageDurationTurns(room!.players.filter(p => !p.bankrupt).length))}</button>}
      </div>}
    </> : <p className="muted">{special[cell.kind]}{cell.kind === 'tax' ? ' ' + money(cell.amount!) : ''}</p>}
  </div>
}


export function MortgagePurchase({ room, you, act, pending, owned, close }: {
  room: PublicRoom; you: string | null; act: Act; pending: boolean; owned: () => void; close: () => void
}) {
  const board = useBoard()
  const self = room.players[room.turn]
  const target = board[self.position]
  if (room.status !== 'playing' || room.phase !== 'buy' || self.id !== you || !('price' in target)) {
    return <p className="muted">Ця пропозиція купівлі вже завершилася.</p>
  }
  const eligible = properties.filter(cell => room.assets[cell.id]?.owner === self.id && canMortgage(cell, room.assets))
  const shortfall = Math.max(0, target.price - self.cash)
  return <div className="mortgage-purchase">
    <p><b>{target.name}</b> коштує {money(target.price)}. Ваш баланс {money(self.cash)}. Застава триває {turnCountLabel(mortgageDurationTurns(room.players.filter(p => !p.bankrupt).length))}. Потім банк повертає компанію у вільний продаж.
      {shortfall > 0 ? <> Бракує <b>{money(shortfall)}</b>.</> : <> Можна купувати.</>}</p>
    {eligible.length ? <div className="asset-list">{eligible.map(cell =>
      <article className="asset-row mortgage-row" key={cell.id}>
        <span><CellIcon cell={board[cell.id]} size={21} /></span><b>{board[cell.id].name}</b>
        <button type="button" className="button secondary" disabled={pending}
          onClick={() => void act({ type: 'mortgage', cell: cell.id })}>Заставити за {money(Math.floor(cell.price / 2))}</button>
      </article>)}</div> : <p>Серед вашої власності немає компаній, готових до застави.</p>}
    <div className="action-group">
      <button className="button primary" disabled={pending || shortfall > 0}
        onClick={async () => { if (await act({ type: 'buy' })) close() }}>Купити за {money(target.price)}</button>
      <button type="button" className="button secondary" onClick={owned}>Моя власність</button>
    </div>
  </div>
}

function BundleFields({ title, player, room, value, set }: {
  title: string; player: Member; room: PublicRoom; value: Bundle; set: (value: Bundle) => void
}) {
  const board = useBoard()
  return <fieldset className="bundle"><legend>{title}</legend>
    <label className="field">Готівка, ₡ <input type="number" min={0} max={toCrowns(player.cash)} step={crownStep} required
      value={Number.isFinite(value.cash) ? toCrowns(value.cash) : ''}
      onChange={event => set({ ...value, cash: fromCrowns(event.target.valueAsNumber) })} /></label>
    {player.passes > 0 && <label className="field">Перепустки<input type="number" min={0} max={player.passes} required
      value={Number.isFinite(value.passes) ? value.passes : ''} onChange={event => set({ ...value, passes: event.target.valueAsNumber })} /></label>}
    {properties.filter(cell => room.assets[cell.id]?.owner === player.id).map(cell => {
      const built = cell.group && properties.some(item => item.group === cell.group && room.assets[item.id]?.level)
      return <label className="check-line swap-company" key={cell.id}><input type="checkbox" disabled={Boolean(built)}
        checked={value.cells.includes(cell.id)}
        onChange={event => set({ ...value, cells: event.target.checked ? [...value.cells, cell.id] : value.cells.filter(id => id !== cell.id) })} />
        <CellIcon cell={board[cell.id]} size={21} />{board[cell.id].name}{room.assets[cell.id].mortgaged ? ' · застава' : ''}</label>
    })}
  </fieldset>
}
const emptyBundle: Bundle = { cash: 0, cells: [], passes: 0 }
type TradeTerms = Pick<TradeValue, 'from' | 'to' | 'offer' | 'want'>
function tradeIssue(room: PublicRoom, terms: TradeTerms) {
  const paused = tradeRestriction(room, terms.from, false)
  if (paused) return paused
  if (![terms.offer, terms.want].some(b => b.cells.length || b.passes || b.cash)) return 'Додайте майно, крони або перепустку.'
  for (const [id, bundle] of [[terms.from, terms.offer], [terms.to, terms.want]] as const) {
    const p = room.players.find(x => x.id === id && !x.bankrupt)
    if (!p) return 'Учасник уже вибув.'
    if (!Number.isInteger(bundle.cash) || bundle.cash < 0) return 'Сума має бути кратною 10 ₡.'
    if (bundle.cash > p.cash || bundle.passes > p.passes) return p.name + ' не має достатньо коштів або перепусток.'
    if (bundle.cells.some(key => room.assets[key]?.owner !== id)) return 'Власник змінився. Відкрийте обмін знову.'
    if (bundle.cells.some(key => properties.some(c => c.id === key && c.group &&
      properties.some(x => x.group === c.group && room.assets[x.id]?.level)))) return 'Спочатку продайте забудову групи.'
  }
  const balances = tradeBalances(room, terms)
  if (balances.some(s => s.balance < 0)) return 'Бракує коштів для збору за заставу.'
  if (balances.some(s => s.blocked)) return 'Для передачі майна чи коштів треба повністю погасити борг після зборів.'
}
function TradePreview({ room, terms }: {room: PublicRoom; terms: TradeTerms}) {
  const board = useBoard()
  const name = (id: string) => room.players.find(p => p.id === id)?.name
  const issue = tradeIssue(room, terms)
  const balances = tradeBalances(room, terms)
  const paid = balances.find(s => s.debt && s.balance >= s.debt)?.debt ?? 0
  return <section aria-live="polite">
    {balances.map(s => <p key={s.id}><b>{name(s.id)}</b> {money(s.cash)} → {Number.isFinite(s.balance)
      ? money(s.balance - (s.debt ? paid : 0) + (room.debt?.to === s.id ? paid : 0)) : '—'}
      {s.fee > 0 && <> · збір {money(s.fee)}</>}
      {s.debt > 0 && <> · {paid ? 'погашення' : 'борг'} {money(s.debt)}</>}</p>)}
    {rentChanges(room.assets, terms).map(x => {
      const asset = room.assets[x.id]
      return <p key={x.id}>{board[x.id].name} · {name(x.owner)} · оренда {rentLabel(x.before)} → {rentLabel(x.after)}
        {asset.mortgaged && <> · застава ще {turnCountLabel(mortgageTurnsRemaining(asset, room.turnNumber))}
          {' · викуп '}{money(Math.floor(properties.find(p => p.id === x.id)!.price / 2) + mortgageFee(x.id))}</>}</p>
    })}
    {issue && <p role="status">{issue}</p>}
  </section>
}

export function TradeHint({ room, you, choose }: {
  room: PublicRoom; you: string; choose: (player: string, cell: number, price: number) => void
}) {
  const board = useBoard()
  const [hidden, setHidden] = useState(false)
  if (hidden || !room.tradeHint || tradeRestriction(room, you, true) || room.status !== 'playing') return null
  const options = completionOptions(room.assets).filter(x => x.buyer === you && room.tradeHint!.cells.includes(x.cell))
  if (!options.length) return null
  return <article className="trade-notice">
    <h3>Бракує однієї компанії до групи</h3>
    <p>Запропонуйте власнику обмін. У чернетці можна змінити ціну.</p>
    {options.map(x => <button type="button" className="button secondary" key={x.cell}
      onClick={() => { setHidden(true); choose(x.seller, x.cell, x.price) }}>
      {board[x.cell].name} · {money(x.price)}</button>)}
    <button type="button" className="button secondary" onClick={() => setHidden(true)}>Пропустити</button>
  </article>
}

export function TradeForm({ room, you, send, pending, targetId, counter, suggestion }: {
  room: PublicRoom; you: string; send: Act; pending: boolean; targetId?: string; counter?: TradeValue; suggestion?: {cell: number; price: number}
}) {
  const self = room.players.find(player => player.id === you)!
  const peers = room.players.filter(player => player.id !== you && !player.bankrupt)
  const [target, setTarget] = useState(counter?.from ?? targetId ?? peers[0]?.id ?? '')
  const [offer, setOffer] = useState<Bundle>(counter?.want ?? (suggestion ? { ...emptyBundle, cash: suggestion.price } : emptyBundle))
  const [want, setWant] = useState<Bundle>(counter?.offer ?? (suggestion ? { ...emptyBundle, cells: [suggestion.cell] } : emptyBundle))
  const peer = peers.find(player => player.id === target)
  const stale = Boolean(counter && !room.trades.some(trade => trade.id === counter.id))
  const terms = { from: you, to: target, offer, want }
  const restriction = tradeRestriction(room, you, !counter)
  const issue = restriction ?? tradeIssue(room, terms)
  return <form className="trade-form" onSubmit={event => {
    event.preventDefault()
    if (peer && !stale && !issue) void send({ type: 'trade', to: peer.id, offer, want, counter: counter?.id })
  }}>
    <label className="field">Гравець<select value={target} disabled={Boolean(counter)} onChange={event => {
      setTarget(event.target.value)
      if (suggestion) setOffer(emptyBundle)
      setWant(emptyBundle)
    }}>
      {peers.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
    <p>{stale ? 'Пропозиція вже змінилася. Відкрийте актуальні умови зі списку гравців.'
      : 'Виберіть компанії в обох колонках. Додайте крони з потрібного боку, якщо домовились про доплату.'}</p>
    {peer && <div className="form-grid"><BundleFields title="Ви віддаєте" player={self} room={room} set={setOffer} value={offer} />
      <BundleFields title="Ви отримуєте" player={peer} room={room} set={setWant} value={want} /></div>}
    {restriction && <p role="status">{restriction}</p>}
    {peer && !stale && !restriction && <TradePreview room={room} terms={terms} />}
    <button className="button primary" disabled={pending || !peer || stale || !!issue}>
      <ArrowLeftRight size={16} /> {counter ? 'Надіслати зустрічну' : 'Запропонувати обмін'}</button>
  </form>
}
function summarize(board: Cell[], bundle: Bundle) {
  return [bundle.cash ? money(bundle.cash) : '', ...bundle.cells.map(id => board[id].name),
    bundle.passes ? 'Перепустки · ' + bundle.passes : ''].filter(Boolean).join(', ') || '—'
}
export function TradeNotice({ room, trade, you, pending, act, counter }: {
  room: PublicRoom; trade: TradeValue; you: string | null; pending: boolean; act: Act; counter: () => void
}) {
  const board = useBoard()
  const received = trade.to === you
  const member = room.players.find(player => player.id === (received ? trade.from : trade.to))
  return <article key={`${trade.id}-${trade.revision ?? 1}`} className="trade-notice">
    <h3><ArrowLeftRight size={16} /> {(trade.revision ?? 1) > 1 ? 'Зустрічна пропозиція' : 'Пропозиція обміну'} · {member?.name}</h3>
    <p><b>Ви віддаєте</b> {summarize(board, received ? trade.want : trade.offer)}</p>
    <p><b>Ви отримуєте</b> {summarize(board, received ? trade.offer : trade.want)}</p>
    <TradePreview room={room} terms={trade} />
    <div className="action-group">{received && <button className="button primary" disabled={pending || !!tradeIssue(room, trade)}
      onClick={() => void act({ type: 'accept', id: trade.id })}>Прийняти</button>}
      {received && <button type="button" className="button secondary" disabled={pending || !!tradeRestriction(room, trade.to, false)}
        onClick={counter}>Зустрічна пропозиція</button>}
      <button className="button secondary" disabled={pending || room.phase === 'auction'}
        onClick={() => void act({ type: 'reject', id: trade.id })}>{received ? 'Відхилити' : 'Скасувати'}</button></div>
  </article>
}

const dicePips: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }
const rotations = [[0, 0], [0, -90], [-90, 0], [90, 0], [0, 90], [0, 180]]
export function Dice({ result, n }: { result?: [number, number] | null; n?: number }) {
  return <div className={`dice-pair${result && n ? ' rolled' : ''}`} key={n} role="img"
    aria-label={result ? `Кубики: ${result.join(' і ')}` : 'Кубики'}>
    {(result ?? [3, 5]).map((value, die) => {
      const [x, y] = rotations[value - 1]
      return <div className="die-city" key={die} style={{ '--rx': x + 'deg', '--ry': y + 'deg' } as CSSProperties}>
        <div className="die-cube">{Object.entries(dicePips).map(([face, pips]) =>
          <div className={`die-face face-${face}`} key={face}>
            {Array.from({ length: 9 }, (_, index) => <i key={index} className={pips.includes(index) ? 'pip' : ''} />)}
          </div>)}</div>
      </div>
    })}
  </div>
}
export function Timer({ room, offset }: { room: PublicRoom; offset: number }) {
  const left = useRemaining(room.deadline, offset, 200)
  if (room.deadline === null) return null
  const limit = 1000 * (room.phase === 'auction' ? room.rules.auctionSeconds : room.rules.turnSeconds)
  const remaining = Math.min(limit, left)
  const seconds = Math.ceil(remaining / 1000)
  const label = room.phase === 'auction' ? 'До завершення торгів' : 'Час на поточну дію'
  return <div className={`timer${seconds <= 10 ? ' urgent' : ''}`} title={label} role="timer" aria-label={label}>
    <span><Clock3 size={15} /> {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
    <div className="timer-track"><i style={{ width: remaining * 100 / limit + '%' }} /></div>
  </div>
}

export { Banknote, Building2, CircleHelp, Coins, Settings2, Ticket }
