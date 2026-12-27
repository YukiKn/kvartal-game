import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Avatar, icons } from './Badge.tsx'
import { AvatarPortrait, portraitLabels } from './AvatarPortraits.tsx'
import type { CommunityEvent, Conversation, Thread, Letter } from '../shared/community.ts'
import {
  ArrowLeft, Ban, Bell, BellOff, Check, ChevronDown, ChevronRight, Coins, Crown, CupSoda, Flame, Gem, History, Layers,
  LockKeyhole, Mail, MessageCircle, Pencil, Search, Send, Shield, ShieldCheck, Spade,
  Sparkles, Swords, Target, Trash2, Trophy, UserPlus, X, Zap, Camera, CircleDot,
} from 'lucide-react'
import { MessageContent, StickerPicker } from './ChatSticker.tsx'
import {
  type StickerId, iconAvatars, portraitAvatars, tones,
  type Feed, type LeaderboardEntry, type MatchHistoryEntry, type Member, type PlayerProfile, type PresenceInfo, type Style, type Tag, type Tone,
} from '../shared/community.ts'
import {
  ACHIEVEMENTS, type AchievementIcon, type AchievementRarity, type UnlockedAchievement,
} from '../shared/achievements.ts'
import { modeLabels, type GameMode } from '../shared/protocol.ts'
import { describeAuthError, request } from './authRequest.ts'
import type { AuthUser } from './AuthDialog.tsx'

const labels: Record<typeof iconAvatars[number], string> = {
  tram: 'Трамвай', spade: 'Піка', dice: 'Кубик', gem: 'Кристал',
  crown: 'Корона', cat: 'Кіт', rocket: 'Ракета', star: 'Зірка',
}
const colors: Record<Tone, string> = {
  pine: 'Хвоя', ocean: 'Море', brick: 'Цегла', honey: 'Бурштин', slate: 'Графіт',
  berry: 'Вишня', indigo: 'Індиго', emerald: 'Смарагд', violet: 'Фіалка', crimson: 'Рубін',
}
const achievementIcons: Record<AchievementIcon, typeof Trophy> = {
  sparkles: Sparkles, gem: Gem, layers: Layers, shield: Shield, cup: CupSoda,
  crown: Crown, wheel: CircleDot, target: Target, spade: Spade, flame: Flame,
  coins: Coins, zap: Zap, swords: Swords, trophy: Trophy,
}
const rarityLabels: Record<AchievementRarity, string> = {
  common: 'Звичайне',
  rare: 'Рідкісне',
  epic: 'Епічне',
}
const achievementGameLabels: Record<string, string> = {
  arcade: 'Клуб',
  miner: 'Мінер',
  cups: 'Стаканчики',
  roulette: 'Рулетка',
  poker: 'Покер',
  blackjack: 'Блекджек',
  durak: 'Дурень',
}
const time = (value: string) => new Date(value).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
const shortDate = (value: string) => new Date(value).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
const playerPath = (id:string) => '/community/players/'+encodeURIComponent(id)
export type Watch = (callback:(kind:CommunityEvent)=>void)=>()=>void
type Props = { user:AuthUser; watch?:Watch }
type Open = (id:string)=>void

function useLive<T>(path:string,watch?:Watch,delay=0) {
  const [state,setState]=useState<{path:string;data?:T;error?:string}>()
  const [version,refresh]=useState(0)
  useEffect(()=>{
    let active=true
    let timer:number
    let loading=false
    let queued=false
    const load=()=>{
      if(loading){queued=true;return}
      window.clearTimeout(timer)
      timer=window.setTimeout(()=>{
        loading=true
        void request<T>(path).then(data=>{
          if(active)setState({path,data})
        }).catch(error=>{
          if(active)setState({path,error:describeAuthError(error)})
        }).finally(()=>{
          loading=false
          if(active && queued){queued=false;load()}
        })
      },delay)
    }
    load()
    const unwatch=watch?.(kind=>{if(kind==='profiles'||(kind==='presence'&&path!=='/community/chat')||
      ((kind==='direct'||kind==='direct-new'||kind==='direct-read')&&path.startsWith('/community/direct'))||(kind==='chat'&&path==='/community/chat'))load()})
    window.addEventListener('focus',load)
    return ()=>{active=false;window.clearTimeout(timer);unwatch?.();window.removeEventListener('focus',load)}
  },[path,version,watch,delay])
  const current=state?.path===path?state:undefined
  const retry=useCallback(()=>refresh(v=>v+1),[])
  const status=current?.error?<div className="auth-feedback error" role="alert">{current.error}
    <button type="button" className="button secondary" onClick={retry}>Повторити</button></div>
    : !current?<p role="status" className="club-empty">Завантажуємо…</p>:null
  return {data:current?.data,status,retry}
}

function useAction(){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function run(action:()=>Promise<void>){
    if(busy)return
    setBusy(true);setError('')
    try {await action()} catch(e){setError(describeAuthError(e))} finally {setBusy(false)}
  }
  return {busy,run,warning:error?<p className="auth-feedback error" role="alert">{error}</p>:null}
}

export function PresenceBadge({ activity, online }: { activity?: PresenceInfo; online?: boolean }) {
  const state = activity?.state ?? (online ? 'online' : 'offline')
  const gameName = activity?.game ? (modeLabels[activity.game as GameMode] ?? activity.game) : ''
  const label = state === 'in-game' ? (gameName ? `У грі · ${gameName}` : 'У грі') : state === 'online' ? 'Онлайн' : 'Не в мережі'
  return <span className="presence" data-online={state !== 'offline'} data-state={state}>{label}</span>
}

function Name({profile:p}:{profile:Member}){
  return <span className="member-name"><b>{p.username}</b>
    {p.admin&&<span className="member-rank"><ShieldCheck size={14}/>{p.owner?'Власник':'Адмін'}</span>}
    {p.tags.map(t=><span key={t.name} data-tone={t.tone} className="member-tag">{t.name}</span>)}
  </span>
}
function Banner({ profile: p, preview, unlockedCount }: { profile: Member; preview?: string; unlockedCount?: number }) {
  return <div className="member-banner" data-tone={p.tone}>
    <Avatar profile={p} preview={preview} />
    <div className="member-banner-copy">
      <div className="member-banner-title">
        <Name profile={p} />
        <div className="member-banner-meta">
          {(p.online !== undefined || p.activity) && <PresenceBadge activity={p.activity} online={p.online} />}
          {unlockedCount !== undefined && <span className="banner-achievement-pill"><Trophy size={13} aria-hidden="true" />{unlockedCount} / {ACHIEVEMENTS.length}</span>}
        </div>
      </div>
      {p.bio && <p className="member-bio">{p.bio}</p>}
    </div>
  </div>
}
export function AchievementsSection({ unlocked = [] }: { unlocked?: readonly UnlockedAchievement[] }) {
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all')
  const unlockedMap = new Map(unlocked.map(item => [item.id, item.unlockedAt]))
  const count = unlockedMap.size
  const percent = Math.round((count / ACHIEVEMENTS.length) * 100)
  const items = ACHIEVEMENTS.filter(def => {
    const has = unlockedMap.has(def.id)
    if (filter === 'unlocked') return has
    if (filter === 'locked') return !has
    return true
  })
  return <section className="achievements-section" aria-label="Досягнення в міні-іграх">
    <header className="achievements-head">
      <div>
        <h3><Trophy size={18} aria-hidden="true" /> Досягнення</h3>
        <p>Нагороди за перемоги та рекорди в міні-іграх</p>
      </div>
      <span className="achievements-counter">{count} / {ACHIEVEMENTS.length} · {percent}%</span>
    </header>
    <div className="achievements-progress" role="progressbar" aria-valuenow={count} aria-valuemin={0} aria-valuemax={ACHIEVEMENTS.length} aria-label="Прогрес досягнень">
      <i style={{ width: `${percent}%` }} />
    </div>
    <div className="achievements-filters" role="group" aria-label="Фільтр досягнень">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Усі ({ACHIEVEMENTS.length})</button>
      <button type="button" aria-pressed={filter === 'unlocked'} onClick={() => setFilter('unlocked')}>Відкриті ({count})</button>
      <button type="button" aria-pressed={filter === 'locked'} onClick={() => setFilter('locked')}>Закриті ({ACHIEVEMENTS.length - count})</button>
    </div>
    {items.length ? <div className="achievements-grid">
      {items.map(def => {
        const Icon = achievementIcons[def.icon]
        const unlockedAt = unlockedMap.get(def.id)
        const isOpen = unlockedAt !== undefined
        return <article key={def.id} className={`achievement-card rarity-${def.rarity}${isOpen ? ' is-unlocked' : ' is-locked'}`}>
          <span className="achievement-icon" aria-hidden="true"><Icon size={20} /></span>
          <div className="achievement-copy">
            <div className="achievement-top">
              <strong>{def.title}</strong>
              <span className={`achievement-rarity rarity-${def.rarity}`}>{rarityLabels[def.rarity]}</span>
            </div>
            <p>{def.description}</p>
            <div className="achievement-foot">
              <span className="achievement-game">{achievementGameLabels[def.game] ?? def.game}</span>
              <span className="achievement-state">
                {isOpen ? <><Check size={13} aria-hidden="true" />{shortDate(unlockedAt)}</> : <><LockKeyhole size={12} aria-hidden="true" />Закрито</>}
              </span>
            </div>
          </div>
        </article>
      })}
    </div> : <p className="member-stats-empty">{filter === 'unlocked' ? 'Поки немає відкритих досягнень. Зіграйте в міні-гру!' : 'Усі досягнення вже відкриті!'}</p>}
  </section>
}
export function StatsSection({ stats, winStreak }: { stats: readonly { game: string; played: number; wins: number }[]; winStreak?: { current: number; best: number } }) {
  const totalPlayed = stats.reduce((sum, item) => sum + Number(item.played), 0)
  const totalWins = stats.reduce((sum, item) => sum + Number(item.wins), 0)
  const totalLosses = Math.max(0, totalPlayed - totalWins)
  const winRate = totalPlayed ? Math.round((totalWins / totalPlayed) * 100) : 0
  const favorite = stats.length ? [...stats].sort((a, b) => Number(b.played) - Number(a.played))[0] : undefined
  return <section className="stats-showcase" aria-label="Статистика ігор">
    <header className="member-stats-head">
      <div><h3>Статистика</h3><p>{favorite ? `Найчастіше: ${modeLabels[favorite.game as GameMode] ?? favorite.game}` : 'Результати за всіма іграми'}</p></div>
    </header>
    {totalPlayed > 0 && <div className="stats-kpi-row">
      <div><strong>{totalPlayed}</strong><span>Партій</span></div>
      <div><strong>{totalWins} / {totalLosses}</strong><span>Перем. / пораз.</span></div>
      <div className="is-rate"><strong>{winRate}%</strong><span>Вінрейт</span></div>
      {winStreak && winStreak.best > 0 && <div><strong>{winStreak.current} / {winStreak.best}</strong><span>Серія / рекорд</span></div>}
    </div>}
    {stats.length ? <div className="stats-game-grid">
      {stats.map(stat => {
        const played = Number(stat.played)
        const wins = Number(stat.wins)
        const rate = played ? Math.round((wins / played) * 100) : 0
        return <div key={stat.game} className="stats-game-card">
          <div>
            <b>{modeLabels[stat.game as GameMode] ?? stat.game}</b>
            <small>Перемог {wins} з {played}</small>
          </div>
          <strong>{rate}%</strong>
          <div className="stats-bar" aria-hidden="true"><i style={{ width: `${rate}%` }} /></div>
        </div>
      })}
    </div> : <p className="member-stats-empty">Завершених партій ще немає.</p>}
  </section>
}
function Palette({value,change}:{value:Tone;change:(value:Tone)=>void}){
  return <div className="member-palette">{tones.map(t=><button key={t} type="button" data-tone={t}
    title={colors[t]} aria-label={colors[t]} aria-pressed={t===value} onClick={()=>change(t)}>{value===t&&<Check size={17}/>}</button>)}</div>
}
export function MyCard({user,watch}:Props){
  const {data,status,retry}=useLive<PlayerProfile>(playerPath(user.id),watch)
  const [style,edit]=useState<Style>()
  const picker=useRef<HTMLInputElement>(null)
  const [upload,setUpload]=useState<{file:File;url:string}|null>()
  const [fileError,setFileError]=useState('')
  const [saved,setSaved]=useState(false)
  const {run,busy,warning}=useAction()
  if(!data)return status
  const preview={...data,...style,photo:upload===null?null:data.photo}
  return <div className="player-hub">
    <Banner profile={preview} preview={upload?.url} unlockedCount={data.achievements?.length ?? 0}/>
    {!style?<div className="member-settings profile-settings">
      {user.email&&<div className="profile-email"><Mail size={17}/><span><small>Пошта акаунта</small><strong>{user.email}</strong></span></div>}
      <button className="button secondary" onClick={()=>{setUpload(undefined);setFileError("");edit({avatar:data.avatar,tone:data.tone,bio:data.bio});setSaved(false)}}><Pencil size={15}/> Оформити профіль</button></div>
    :<form className="member-editor" onSubmit={event=>{
      event.preventDefault()
      void run(async()=>{
        if(upload){
          const form=new FormData()
          form.set('style',JSON.stringify(style))
          form.set('image',upload.file)
          await request('/community/appearance',form,'PUT')
        } else await request('/community/appearance',{...style,removePhoto:upload===null},'PUT')
        setUpload(undefined)
        retry();edit(undefined);setSaved(true)
      })
    }}>
      <header className="profile-editor-head"><h3>Оформлення профілю</h3><p>Оберіть портрет із палітри, значок або власне фото, колір картки та опис.</p></header>
      <fieldset>
        <legend>Фото профілю з палітри</legend>
        <div className="portrait-palette">{portraitAvatars.map(id => {
          const active = !upload && !preview.photo && style.avatar === id
          return <button key={id} type="button" className="portrait-option" title={portraitLabels[id]} aria-label={portraitLabels[id]}
            aria-pressed={active} onClick={() => { setUpload(null); setFileError(''); edit({ ...style, avatar: id }) }}>
            <AvatarPortrait id={id} />
            {active && <span className="portrait-check" aria-hidden="true"><Check size={12} /></span>}
          </button>
        })}</div>
      </fieldset>
      <fieldset><legend>Класичні значки</legend><div className="member-icons">{iconAvatars.map(a=>{
        const Icon=icons[a]
        return <button key={a} type="button" title={labels[a]} aria-label={labels[a]} aria-pressed={!upload&&!preview.photo&&style.avatar===a}
          onClick={()=>{setUpload(null);setFileError('');edit({...style,avatar:a})}}><Icon size={20}/></button>
      })}</div></fieldset>
      <div className="member-actions"><input hidden type="file" ref={picker} accept="image/png,image/jpeg,image/webp" aria-label="Файл аватара" onChange={event=>{
        const file=event.currentTarget.files?.[0]
        event.currentTarget.value=''
        if(!file)return
        if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){
          setFileError('Оберіть JPG, PNG або WebP розміром до 5 МБ.');return
        }
        const reader=new FileReader()
        reader.onload=()=>{setFileError('');setUpload({file,url:String(reader.result)})}
        reader.onerror=()=>setFileError('Не вдалося прочитати фото.')
        reader.readAsDataURL(file)
      }}/>
        <button type="button" className="button secondary" onClick={()=>picker.current?.click()}><Camera size={16}/>Завантажити своє фото</button>
        {(preview.photo||upload)&&<button type="button" className="button secondary" onClick={()=>{setUpload(null);setFileError('')}}>Скинути фото</button>}
        <small>JPG, PNG або WebP до 5 МБ. Фото й теги видно в лобі та грі.</small>
      </div>
      {fileError&&<p role="alert" className="auth-feedback error">{fileError}</p>}
      <fieldset><legend>Кольорова палітра профілю</legend><Palette value={style.tone} change={tone=>edit({...style,tone})}/></fieldset>
      <label className="profile-bio-field">Про мене
        <textarea maxLength={160} rows={3} value={style.bio} aria-describedby="profile-bio-hint"
          placeholder="Кілька слів про себе" onChange={e=>edit({...style,bio:e.target.value})}/>
        <small id="profile-bio-hint">Видно іншим гравцям · {style.bio.length}/160</small>
      </label>
      {warning}
      <div className="member-actions"><button className="button primary" disabled={busy}>Зберегти оформлення</button>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>{setUpload(undefined);edit(undefined);setFileError('')}}>Скасувати</button></div>
    </form>}
    {saved&&<small role="status">Оформлення збережено</small>}
    {data.admin&&<p className="member-hint">Відкрийте профіль у вкладці «Гравці», щоб призначити адміністратора, змінити теги або обмежити чат.</p>}
  </div>
}

function Moderation({profile:p,owner,reload}:{profile:PlayerProfile;owner:boolean;reload:()=>void}){
  const {run,busy,warning}=useAction()
  const [name,setName]=useState('')
  const [tone,setTone]=useState<Tone>('ocean')
  const [note,setNote]=useState('')
  const muted=p.mutedUntil && Date.parse(p.mutedUntil)>Date.now()
  function apply(body:unknown,message:string){
    setNote('')
    void run(async()=>{
      await request(playerPath(p.id),body,'PUT')
      reload();setName('');setNote(message)
    })
  }
  const rights=p.admin?'Відкликати права':'Призначити адміністратором'
  return <section className="moderation">
    <h3><ShieldCheck size={18}/> Керування гравцем</h3>
    <div className="member-actions">
      <button disabled={busy} className="button secondary" onClick={()=>{
        if(window.confirm(rights+' у @'+p.username+'? '+(p.admin?'Гравець збереже свій профіль.':'Гравець зможе призначати інших адміністраторів, видавати теги та модерувати чат.')))
          apply({action:'admin',enabled:!p.admin},p.admin?'Права відкликано':'Права надано')
      }}>{rights}</button>
      {(!p.admin||owner)&&<button disabled={busy} className="button secondary" onClick={()=>apply({action:'mute',enabled:!muted},muted?'Обмеження знято':'Чат обмежено на годину')}>
        {muted?'Дозволити писати':'Заборонити писати на 1 год'}</button>}
    </div>
    <h4>Теги гравця · {p.tags.length} з 3</h4>
    {!!p.tags.length&&<div className="member-actions">{p.tags.map(t=><button key={t.name} className="member-tag" data-tone={t.tone} disabled={busy}
      aria-label={'Зняти тег '+t.name} onClick={()=>apply({action:'tags',tags:p.tags.filter(other=>other.name!==t.name)},'Тег знято')}>{t.name}<X size={15}/></button>)}</div>}
    {p.tags.length<3&&<form className="member-editor" onSubmit={event=>{
      event.preventDefault()
      const next:Tag={name:name.trim(),tone}
      apply({action:'tags',tags:[...p.tags,next]},'Тег додано')
    }}>
      <div className="community-input"><input value={name} aria-label="Назва тегу" placeholder="Назва тегу" required maxLength={22} onChange={e=>setName(e.target.value)}/>
        <button className="button primary" disabled={busy||!name.trim()}>Додати тег</button></div>
      <Palette value={tone} change={setTone}/>
    </form>}
    {warning}{note&&<small role="status">{note}</small>}
  </section>
}

export function MatchHistorySection({ matches = [] }: { matches?: readonly MatchHistoryEntry[] }) {
  return <section className="match-history-section" aria-label="Історія матчів">
    <header className="member-stats-head">
      <div><h3><History size={16} aria-hidden="true" /> Історія матчів</h3><p>Останні завершені партії</p></div>
    </header>
    {matches.length ? <ol className="match-history-list">
      {matches.map(item => <li key={item.id} className={item.won ? 'is-won' : 'is-lost'}>
        <span className="match-result-pill">{item.won ? 'Перемога' : 'Поразка'}</span>
        <div>
          <b>{modeLabels[item.game as GameMode] ?? item.game}</b>
          <small>{item.opponents > 0 ? `Суперників: ${item.opponents}` : 'Соло-партія'}</small>
        </div>
        <time dateTime={item.playedAt}>{shortDate(item.playedAt)}</time>
      </li>)}
    </ol> : <p className="member-stats-empty">Завершених матчів поки немає.</p>}
  </section>
}

export function SafetySection({ blocked = [], muted = [], onChanged }: {
  blocked?: readonly { id: string; username: string }[]
  muted?: readonly { id: string; username: string }[]
  onChanged: () => void
}) {
  const { busy, run, warning } = useAction()
  if (!blocked.length && !muted.length) return null
  return <section className="safety-section" aria-label="Конфіденційність і блокування">
    {blocked.length > 0 && <div>
      <h4><Ban size={15} aria-hidden="true" /> Заблоковані ({blocked.length})</h4>
      <div className="safety-list">{blocked.map(item => <div key={item.id} className="auth-social-row">
        <span>@{item.username}</span>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void run(async () => {
          await request(`/community/blocks/${encodeURIComponent(item.id)}`, undefined, 'DELETE')
          onChanged()
        })}>Розблокувати</button>
      </div>)}</div>
    </div>}
    {muted.length > 0 && <div>
      <h4><BellOff size={15} aria-hidden="true" /> Вимкнені повідомлення ({muted.length})</h4>
      <div className="safety-list">{muted.map(item => <div key={item.id} className="auth-social-row">
        <span>@{item.username}</span>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void run(async () => {
          await request(`/community/mutes/${encodeURIComponent(item.id)}`, undefined, 'DELETE')
          onChanged()
        })}>Увімкнути</button>
      </div>)}</div>
    </div>}
    {warning}
  </section>
}

export function Leaderboard({ watch, open }: { watch?: Watch; open: Open }) {
  const [game, setGame] = useState<'all' | GameMode>('all')
  const [scope, setScope] = useState<'all' | 'friends'>('all')
  const path = `/community/leaderboard?game=${encodeURIComponent(game)}&scope=${scope}`
  const { data, status } = useLive<{ leaders: LeaderboardEntry[]; me: LeaderboardEntry | null }>(path, watch)
  return <div className="player-hub leaderboard-hub">
    <div className="leaderboard-controls">
      <label className="field">Режим
        <select value={game} onChange={e => setGame(e.target.value as 'all' | GameMode)}>
          <option value="all">Усі ігри</option>
          {(Object.keys(modeLabels) as GameMode[]).map(id => <option key={id} value={id}>{modeLabels[id]}</option>)}
        </select>
      </label>
      <div className="leaderboard-scope" role="group" aria-label="Область рейтингу">
        <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Усі гравці</button>
        <button type="button" aria-pressed={scope === 'friends'} onClick={() => setScope('friends')}>Друзі</button>
      </div>
    </div>
    {status}
    {data && (data.leaders.length ? <ol className="leaderboard-list">
      {data.leaders.map(row => <li key={row.id} className={data.me?.id === row.id ? 'is-me' : undefined}>
        <button type="button" onClick={() => open(row.id)}>
          <span className={`lb-rank${row.rank <= 3 ? ' is-top-' + row.rank : ''}`}>#{row.rank}</span>
          <Avatar profile={row} />
          <span className="lb-user"><Name profile={row} /><PresenceBadge activity={row.activity} online={row.online} /></span>
          <span className="lb-stats"><strong>{row.wins} пер.</strong><small>{row.played} ігор · {row.winRate}%</small></span>
        </button>
      </li>)}
    </ol> : <p className="club-empty">{scope === 'friends' ? 'Додайте друзів або зіграйте партію, щоб з’явився рейтинг.' : 'Поки немає завершених партій у цьому режимі.'}</p>)}
    {data?.me && data.me.rank > 25 && <div className="leaderboard-me">
      <span>Ваше місце: <strong>#{data.me.rank}</strong></span>
      <span>{data.me.wins} перемог · {data.me.played} ігор ({data.me.winRate}%)</span>
    </div>}
  </div>
}

function Profile({id,user,watch,onFriend,write,roomCode,game}:Props&{id:string;onFriend:()=>void;write:Open;roomCode?:string;game:string}){
  const {data:p,status,retry}=useLive<PlayerProfile>(playerPath(id),watch)
  const {busy,run,warning}=useAction()
  const [inviteNote,setInviteNote]=useState('')
  if(!p)return status
  const other=p.id!==user.id && !p.owner
  const blocked = Boolean(p.blocked || p.blockedByPeer)
  return <>
    <Banner profile={p} unlockedCount={!p.owner ? p.achievements?.length ?? 0 : undefined}/>
    {p.id!==user.id&&<div className="player-profile-actions">
      <div className="member-actions">
        {!blocked && <button type="button" className="button secondary" onClick={()=>write(p.id)}><Mail size={16}/>Написати</button>}
        {roomCode&&other&&user.role==='user'&&!blocked&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void run(async()=>{
          await request(playerPath(p.id)+'/invite',{code:roomCode,game})
          setInviteNote('Запрошення до гри надіслано.')
        })}><Send size={16}/>Запросити до гри</button>}
        {other&&user.role==='user'&&!blocked&&<>
        {p.relationship==='accepted'?<span className="profile-relationship">У друзях</span>:p.relationship==='pending'?<span className="profile-relationship">Запит надіслано</span>:
          <button className="button primary" disabled={busy} onClick={()=>void run(async()=>{
            await request('/friends/request',{username:p.username});retry();onFriend()
          })}><UserPlus size={17}/>{p.relationship==='incoming'?'Прийняти запит':'Додати в друзі'}</button>}</>}
        {other&&user.role==='user'&&<>
          <button type="button" className="button secondary" disabled={busy} onClick={()=>void run(async()=>{
            await request('/community/mutes/'+encodeURIComponent(p.id),undefined,p.muted?'DELETE':'POST')
            retry();onFriend()
          })}>{p.muted?<Bell size={15}/>:<BellOff size={15}/>}{p.muted?'Увімкнути повід.':'Вимкнути повід.'}</button>
          <button type="button" className="button secondary" disabled={busy} onClick={()=>{
            if(!p.blocked && !window.confirm(`Заблокувати @${p.username}? Це видалить дружбу та заборонить повідомлення й запрошення.`)) return
            void run(async()=>{
              await request('/community/blocks/'+encodeURIComponent(p.id),undefined,p.blocked?'DELETE':'POST')
              retry();onFriend()
            })
          }}><Ban size={15}/>{p.blocked?'Розблокувати':'Заблокувати'}</button>
        </>}
      </div>
      {blocked && <p className="member-hint">{p.blocked ? 'Ви заблокували цього користувача.' : 'Взаємодія з цим користувачем недоступна.'}</p>}
      {warning}
    </div>}{inviteNote&&<small className="profile-action-note" role="status">{inviteNote}</small>}
    {!p.owner&&<StatsSection stats={p.stats} winStreak={p.winStreak}/>}
    {!p.owner&&<MatchHistorySection matches={p.recentMatches ?? []}/>}
    {!p.owner&&<AchievementsSection unlocked={p.achievements ?? []}/>}
    {other&&p.canModerate&&(!p.admin||user.role==='admin')&&<Moderation profile={p} owner={user.role==='admin'} reload={retry}/>}
  </>
}

function Directory({watch,open,query,setQuery,admins,setAdmins,online,setOnline}:{online:boolean;setOnline:(v:boolean)=>void;watch?:Watch;open:Open;query:string;setQuery:(q:string)=>void;admins:boolean;setAdmins:(value:boolean)=>void}){
  const {data,status}=useLive<{players:Member[]}>('/community/players?online='+(online?'1':'0')+'&admins='+(admins?'1':'0')+'&q='+encodeURIComponent(query.trim().replace(/^@/,'')),watch,180)
  return <>
    <label className="member-search"><Search size={18}/><input type="search" aria-label="Пошук гравців" placeholder="Нікнейм або його частина"
      maxLength={20} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="member-actions"><label className="member-filter"><input type="checkbox" checked={online} onChange={event=>setOnline(event.target.checked)}/>Онлайн</label>
    <label className="member-filter"><input type="checkbox" checked={admins} onChange={event=>setAdmins(event.target.checked)}/>Лише адміністратори</label></div>
    {status}
    {data&&(!data.players.length?<p className="club-empty">{query?'За цим нікнеймом нікого не знайдено.':online?'Зараз нікого немає онлайн.':admins?'Інших призначених адміністраторів немає.':'Інших гравців поки немає.'}</p>:
      <div className="member-list">{data.players.map(p=><button key={p.id} onClick={()=>open(p.id)}>
        <Avatar profile={p}/><span><Name profile={p}/><PresenceBadge activity={p.activity} online={p.online}/>{p.bio&&<small>{p.bio}</small>}</span><ChevronRight size={17}/>
      </button>)}{data.players.length===30&&<p>Уточніть нікнейм, щоб звузити пошук.</p>}</div>)}
  </>
}

export function HomeChat(props:Props&{open:Open}){
  const [draft,setDraft]=useState('')
  const [collapsed,setCollapsed]=useState(false)
  return <section className={`panel player-hub home-chat${collapsed?' is-collapsed':''}`} aria-label="Загальний чат">
    <div className="panel-head"><h2><MessageCircle size={18}/>Загальний чат</h2>
      <button type="button" className="chat-collapse-trigger" aria-controls="home-chat-content" aria-expanded={!collapsed}
        aria-label={collapsed?'Розгорнути загальний чат':'Згорнути загальний чат'} title={collapsed?'Розгорнути чат':'Згорнути чат'}
        onClick={()=>setCollapsed(value=>!value)}><ChevronDown size={18}/></button>
    </div>
    <div className="home-chat-content" id="home-chat-content" hidden={collapsed}>
      <GlobalChat {...props} draft={draft} setDraft={setDraft}/>
    </div>
  </section>
}

function GlobalChat({user,watch,open,draft,setDraft}:Props&{open:Open;draft:string;setDraft:(v:string)=>void}){
  const {data,status,retry}=useLive<Feed>('/community/chat',watch)
  const log=useRef<HTMLDivElement>(null)
  const bottom=useRef(true)
  const {run,busy,warning}=useAction()
  const [unread,setUnread]=useState(false)
  const last=data?.messages.at(-1)?.id
  useLayoutEffect(()=>{
    const el=log.current
    if(!el)return
    if(bottom.current)el.scrollTop=el.scrollHeight
    else setUnread(true)
  },[last])
  useEffect(()=>{
    const el=log.current
    if(!el)return
    const resize=new ResizeObserver(()=>{
      if(bottom.current)el.scrollTop=el.scrollHeight
    })
    resize.observe(el)
    return ()=>resize.disconnect()
  },[!!data])
  useEffect(()=>{
    if(!data?.mutedUntil)return
    const timer=setTimeout(retry,Math.max(1000,Date.parse(data.mutedUntil)-Date.now()+100))
    return ()=>clearTimeout(timer)
  },[data?.mutedUntil,retry])
  function send(sticker?:StickerId){
    if(!sticker&&!draft.trim())return
    void run(async()=>{
      await request('/community/chat',sticker?{sticker}:{body:draft.trim()})
      if(!sticker)setDraft('')
      bottom.current=true
      setUnread(false)
      retry()
    })
  }
  if(!data)return status
  return <>
    <div className="chat-stream" ref={log} role="log" aria-label="Загальний чат" onScroll={e=>{
      const el=e.currentTarget
      bottom.current=el.scrollHeight-el.clientHeight-el.scrollTop<36
      if(bottom.current)setUnread(false)
    }}>
      {!data.messages.length&&<div className="club-empty"><MessageCircle size={30}/>Тут можна зібрати компанію для гри.</div>}
      {data.messages.map((m,i)=>{
        const date=new Date(m.created)
        const prior=data.messages[i-1]
        return <div key={m.id}>
          {(!prior||new Date(prior.created).toDateString()!==date.toDateString())&&<div className="chat-date">{date.toLocaleDateString('uk-UA',{day:'numeric',month:'long'})}</div>}
          <article className="chat-post">
            <button type="button" className="chat-author" onClick={()=>open(m.author.id)}><Avatar profile={m.author}/><Name profile={m.author}/></button>
            <time dateTime={m.created}>{time(m.created)}</time>
            {(data.admin||user.id===m.author.id)&&<button type="button" className="chat-remove" aria-label="Видалити повідомлення" disabled={busy}
              onClick={()=>{if(window.confirm('Видалити повідомлення від @'+m.author.username+'?'))void run(async()=>{
                await request('/community/chat/'+m.id,undefined,'DELETE');retry()
              })}}><Trash2 size={15}/></button>}
            <p><MessageContent sticker={m.sticker} text={m.body}/></p>
          </article>
        </div>
      })}
    </div>
    {unread&&<button className="button secondary" onClick={()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight}}>До останніх повідомлень</button>}
    {warning}
    {data.mutedUntil?<p className="member-hint">Ви зможете писати після {time(data.mutedUntil)}.</p>:
    <form className="community-input chat-composer" onSubmit={e=>{e.preventDefault();send()}}>
      <input aria-label="Повідомлення в загальний чат" placeholder="Написати всім…" maxLength={500} value={draft} readOnly={busy} onChange={e=>setDraft(e.target.value)}/>
      <StickerPicker send={send} busy={busy}/>
      <button className="button primary" aria-label="Надіслати" disabled={busy||!draft.trim()}><Send size={18}/></button>
    </form>}
  </>
}

export function Mailbox({watch,peer,write,browse}:{watch?:Watch;peer:string;write:Open;browse:()=>void}){
  if(peer)return <DirectThread key={peer} peer={peer} watch={watch} back={()=>write('')}/>
  return <Conversations watch={watch} write={write} browse={browse}/>
}
function Conversations({watch,write,browse}:{watch?:Watch;write:Open;browse:()=>void}){
  const {data,status}=useLive<{conversations:Conversation[]}>('/community/direct',watch)
  return <div className="player-hub">
    <button className="button secondary" onClick={browse}><Pencil size={16}/>Новий діалог</button>
    {status}
    {data&&!data.conversations.length&&<p className="club-empty">Знайдіть гравця та натисніть «Написати» в його профілі.</p>}
    <div className="member-list">{data?.conversations.map(({peer:p,latest,unread})=>
      <button key={p.id} onClick={()=>write(p.id)}>
        <Avatar profile={p}/><span><Name profile={p}/><small>{latest.mine?'Ви · ':''}{latest.body}</small>
          <small className="presence" data-online={p.online}>{p.online?'Онлайн':'Не в мережі'}</small></span>
        <span>{!!unread&&<b className="mail-count">{unread}</b>}<small>{time(latest.created)}</small></span>
      </button>)}</div>
  </div>
}
function mergeLetters(earlier:Letter[],recent:Letter[]){
  return Array.from(new Map([...earlier,...recent].map(message=>[message.id,message])).values())
}
function DirectThread({peer,watch,back}:{peer:string;watch?:Watch;back:()=>void}){
  const path='/community/direct/'+encodeURIComponent(peer)
  const {data,status,retry}=useLive<Thread>(path,watch)
  const [draft,setDraft]=useState('')
  const [history,setHistory]=useState<Letter[]>([])
  useEffect(()=>{
    if(data?.messages.length)setHistory(previous=>mergeLetters(previous,data.messages))
  },[data])
  const [start,setStart]=useState(false)
  const log=useRef<HTMLDivElement>(null)
  const atEnd=useRef(true)
  const [below,setBelow]=useState(false)
  const {busy,run,warning}=useAction()
  const last=data?.messages.at(-1)?.id
  useLayoutEffect(()=>{
    const el=log.current
    if(!last||!el)return
    if(atEnd.current)el.scrollTop=el.scrollHeight
    else setBelow(true)
  },[last,path])
  useEffect(()=>{
    const el=log.current
    if(!last||!el)return
    const mark=()=>{
      if(document.visibilityState==='visible' && atEnd.current)
        void request(path+'/read',{through:last},'PUT').catch(()=>{})
    }
    mark()
    document.addEventListener('visibilitychange',mark)
    el.addEventListener('scrollend',mark)
    return ()=>{document.removeEventListener('visibilitychange',mark);el.removeEventListener('scrollend',mark)}
  },[last,path])
  if(!data)return status
  function send(sticker?:StickerId){
    if(!sticker&&!draft.trim())return
    void run(async()=>{
      await request(path,sticker?{sticker}:{body:draft.trim()})
      if(!sticker)setDraft('')
      atEnd.current=true
      setBelow(false)
      retry()
    })
  }
  const messages=mergeLetters(history,data.messages)
  const p=data.peer as Member & { blocked?: boolean; blockedByPeer?: boolean; muted?: boolean }
  const isBlocked = Boolean(p.blocked || p.blockedByPeer)
  return <div className="player-hub">
    <div className="mail-peer">
      <button className="member-back" aria-label="До діалогів" onClick={back}><ArrowLeft size={20}/></button>
      <Avatar profile={p}/><div><Name profile={p}/><PresenceBadge activity={p.activity} online={p.online}/></div>
      <button type="button" className="icon-button" disabled={busy}
        title={p.muted ? 'Увімкнути повідомлення' : 'Вимкнути повідомлення'}
        aria-label={p.muted ? 'Увімкнути повідомлення' : 'Вимкнути повідомлення'}
        onClick={() => void run(async () => {
          await request('/community/mutes/' + encodeURIComponent(p.id), undefined, p.muted ? 'DELETE' : 'POST')
          retry()
        })}>{p.muted ? <Bell size={17}/> : <BellOff size={17}/>}</button>
    </div>
    <div role="log" aria-label="Особисте листування" className="chat-stream mail-log" ref={log} onScroll={e=>{
      const el=e.currentTarget
      atEnd.current=el.scrollHeight-el.scrollTop-el.clientHeight<30
      if(atEnd.current)setBelow(false)
    }}>
      {!start&&data.messages.length===60&&<button className="button secondary" disabled={busy} onClick={()=>void run(async()=>{
        const previous=await request<Thread>(path+'?before='+messages[0].id)
        setHistory(current=>mergeLetters(previous.messages,current));setStart(previous.messages.length<60)
      })}>Попередні повідомлення</button>}
      {!messages.length&&<p className="club-empty"><Mail size={25}/>Почніть розмову з {p.username}</p>}
      {messages.map((m,i)=><div key={m.id}>
        {(!i||new Date(messages[i-1].created).toDateString()!==new Date(m.created).toDateString())&&
          <div className="chat-date">{new Date(m.created).toLocaleDateString('uk-UA')}</div>}
        <p className={'letter'+(m.mine?' mine':'')}><MessageContent sticker={m.sticker} text={m.body}/> <time dateTime={m.created}>{time(m.created)}</time></p>
      </div>)}
    </div>
    {below&&<button className="button secondary" onClick={()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight}}>До нових повідомлень</button>}
    {warning}
    {isBlocked ? <p className="member-hint">{p.blocked ? 'Ви заблокували цього користувача.' : 'Надсилання повідомлень недоступне.'}</p> :
    <form className="community-input chat-composer" onSubmit={e=>{e.preventDefault();send()}}>
      <input aria-label="Особисте повідомлення" placeholder={'Написати '+p.username} maxLength={1000} readOnly={busy} value={draft} onChange={e=>setDraft(e.target.value)}/>
      <StickerPicker send={send} busy={busy}/>
      <button className="button primary" aria-label="Надіслати особисте повідомлення" disabled={busy||!draft.trim()}><Send size={18}/></button>
    </form>}
  </div>
}

export function Community({user,watch,section,onFriend,write,initialPlayerId,roomCode,game='board'}:Props&{write:Open;section:'players'|'chat';onFriend:()=>void;initialPlayerId?:string;roomCode?:string;game?:string}){
  const [selected,select]=useState(initialPlayerId??'')
  const [query,setQuery]=useState('')
  const [online,setOnline]=useState(false)
  const [admins,setAdmins]=useState(false)
  const [draft,setDraft]=useState('')
  return <div className="player-hub">
    {selected?<><button type="button" className="member-back" onClick={()=>select('')}><ArrowLeft size={16}/>{section==='chat'?'До чату':'До пошуку'}</button>
      <Profile user={user} watch={watch} id={selected} write={write} onFriend={onFriend} roomCode={roomCode} game={game}/></>
    :section==='players'?<Directory watch={watch} open={select} query={query} setQuery={setQuery} admins={admins} setAdmins={setAdmins} online={online} setOnline={setOnline}/>:
      <GlobalChat user={user} watch={watch} open={select} draft={draft} setDraft={setDraft}/>}
  </div>
}
