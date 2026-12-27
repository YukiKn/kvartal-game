import { useEffect, useRef, useState } from 'react'
import brandSheet from './map-brands.svg'
import type { FirebaseOptions } from 'firebase/app'
import type { FormEvent } from 'react'
import { request, describeAuthError } from './authRequest.ts'
import { AchievementsSection, Community, Leaderboard, Mailbox, MatchHistorySection, MyCard, PresenceBadge, SafetySection, StatsSection, type Watch } from './Community.tsx'
import type { UnlockedAchievement } from '../shared/achievements.ts'
import type { MatchHistoryEntry, PresenceInfo } from '../shared/community.ts'
import { Eye, EyeOff, Mail, Users, MessageCircle, Bell, Check, CircleAlert, LogIn, LogOut, ShieldCheck, Trophy, UserRound, X, UserPlus, UserCheck, Send, Trash2 } from 'lucide-react'
import { modeLabels } from '../shared/protocol.ts'

export type AuthUser = { id: string; email: string | null; username: string | null; role: 'user' | 'admin'; usernameChangeAvailable?: boolean }
type Mode = 'reset' | 'login' | 'register' | 'admin'
export type AuthSection = 'profile' | 'notifications' | 'players' | 'chat' | 'direct' | 'leaderboard'
type Props = { initialMode?: 'login'|'register'; unread?:number; watch?:Watch; open: boolean; user: AuthUser | null; onClose: () => void; onUser: (user: AuthUser | null) => void; initialSection?:AuthSection
  initialPlayerId?:string; roomCode?: string; game?: string; registeredOnly?:boolean; onInvite?: (invite: {code:string;game:string;inviteId:string}) => void }
type AuthConfig = { google?: FirebaseOptions; registrationEnabled: boolean; adminEnabled: boolean }
type AdminOverview = { users: number; verified: number }
type SocialData = {
  stats: { game: string; played: number; wins: number }[]
  achievements?: UnlockedAchievement[]
  recentMatches?: MatchHistoryEntry[]
  blocked?: { id: string; username: string }[]
  muted?: { id: string; username: string }[]
  friends: { id: string; username: string; online?: boolean; activity?: PresenceInfo }[]
  incoming: { id: string; username: string }[]
  outgoing: { id: string; username: string }[]
  invites: { id: string; code: string; game: string; inviter: string }[]
}

export function AuthDialog({ initialMode='login', unread=0, watch, open, user, onClose, onUser, initialSection='profile', initialPlayerId, roomCode, game='board', registeredOnly=false, onInvite }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [showPassword,setShowPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [configLoaded, setConfigLoaded] = useState(false)
  const [config, setConfig] = useState<AuthConfig>({ registrationEnabled: false, adminEnabled: false })
  const [overview, setOverview] = useState<AdminOverview>()
  const [social, setSocial] = useState<SocialData>()
  const [section,setSection]=useState<AuthSection>('profile')
  const profileOpen=section==='profile'
  const [peer,setPeer]=useState('')
  function write(id:string){setPeer(id);setSection('direct');dialog.current?.scrollTo(0,0)}
  const [pickedPlayerId, setPickedPlayerId] = useState('')
  const titles={direct:'Особисті повідомлення',profile:'Ваш профіль',notifications:'Сповіщення',players:'Гравці',chat:'Загальний чат',leaderboard:'Таблиця лідерів'}
  const HeaderIcon={direct:Mail,profile:user?.role==='admin'?ShieldCheck:UserRound,notifications:Bell,players:Users,chat:MessageCircle,leaderboard:Trophy}[section]
  useEffect(()=>{dialog.current?.scrollTo(0,0)},[section,open])
  const inbox=user?.role==='user' && section==='notifications'
  const [socialError,setSocialError]=useState('')
  const [friendName, setFriendName] = useState('')
  const [friendNote, setFriendNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      setMode(initialMode)
      element.showModal()
    }
    if (!open) {
      if (element.open) element.close()
      if (!busy) choose('login')
    }
  }, [open, busy, initialMode])

  useEffect(()=>{
    if(open) {
      setPeer(initialSection==='direct'?initialPlayerId??'':'')
      setSection(initialSection)
      setFriendNote('')
      setError('')
      setSocialError('')
    }
  },[open,initialSection,initialPlayerId])

  useEffect(() => {
    if (!open || user) return
    void request<AuthConfig>('/config').then(data => {
      setConfig(data)
      setConfigLoaded(true)
      if (data.google) void import('./googleSignIn.ts').catch(() => {})
    }).catch(() => setError('Не вдалося завантажити налаштування входу. Відкрийте вікно ще раз.'))
  }, [open, user])

  useEffect(() => {
    const next = new URL(location.href)
    const reset = next.searchParams.get('reset') === '1'
    if (!reset && next.searchParams.get('verified') !== '1') return
    setMessage(reset ? 'Увійдіть із новим паролем.' : 'Електронну пошту підтверджено. Тепер увійдіть у профіль.')
    next.searchParams.delete('reset')
    next.searchParams.delete('verified')
    history.replaceState(null, '', next)
  }, [])

  useEffect(() => {
    if (!open || user?.role !== 'admin') { setOverview(undefined); return }
    void request<AdminOverview>('/admin/overview').then(setOverview).catch(() => setOverview(undefined))
  }, [open, user])
  useEffect(() => {
    if (!open || !user || user.role!=='user') { setSocial(undefined); return }
    setUsername(user.username ?? '')
    let active = true
    let loading = false
    const refresh = async () => {
      if (document.hidden || loading) return
      loading = true
      try {
        const data = await request<SocialData>('/social')
        if (active) { setSocial(data); setSocialError('') }
      } catch (failure) {
        if (active) setSocialError(describeAuthError(failure))
      } finally { loading = false }
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 15000)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [open,user?.id,user?.role])

  function choose(next: Mode) {
    setShowPassword(false)
    setMode(next)
    setMessage('')
    setError('')
    setPassword('')
  }

  async function loginWithGoogle() {
    if (busy || !config.google) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { googleToken } = await import('./googleSignIn.ts')
      const idToken = await googleToken(config.google)
      const result = await request<{ user: AuthUser }>('/google', { idToken })
      setPassword('')
      setSection('profile')
      onUser(result.user)
      setMessage(result.user.username ? 'Вхід виконано.' : '')
    } catch (failure) {
      setError(describeAuthError(failure))
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (mode === 'reset') {
        await request('/password-reset', { email: email.trim() })
        choose('login')
        setMessage('Якщо для цієї пошти є акаунт, ви отримаєте лист із посиланням. Перевірте також папку «Спам».')
      } else if (mode === 'register') {
        const result = await request<{ verificationSent: boolean }>('/register', { email: email.trim(), password, username: username.trim() })
        setMessage(result.verificationSent
          ? 'Надіслали лист для підтвердження. Перевірте пошту та папку «Спам».'
          : 'Акаунт створено, але лист не надіслано. Спробуйте увійти пізніше, щоб повторити надсилання.')
        setPassword('')
      } else {
        if (mode === 'admin') {
          const result = await request<{ user: AuthUser }>('/admin/login', { username, password })
          onUser(result.user)
          setPassword('')
          setMessage('Ви увійшли як адміністратор.')
        } else {
          const result = await request<{ user: AuthUser }>('/login', { email: email.trim(), password })
          onUser(result.user)
          setPassword('')
          setMessage('Вхід виконано.')
        }
      }
    } catch (failure) {
      setError(describeAuthError(failure))
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    try {
      await request('/logout', {})
      onUser(null)
      setMode('login')
      setMessage('Ви вийшли з облікового запису.')
      setOverview(undefined)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function updateUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setFriendNote('')
    try {
      const result=await request<{user:AuthUser}>('/profile',{username:username.trim()},'PUT')
      setUsername(result.user.username ?? ''); onUser(result.user); setFriendNote('Нікнейм збережено.')
    } catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function reloadSocial() {
    try { setSocial(await request<SocialData>('/social')); setSocialError('') }
    catch(failure) { setSocialError(describeAuthError(failure)) }
  }
  async function addFriend(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setFriendNote('')
    try { await request('/friends/request',{username:friendName.trim()}); setFriendName(''); setFriendNote('Запит у друзі надіслано.'); await reloadSocial() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function respondFriend(friendId:string,accept:boolean) {
    setBusy(true); setError('')
    try { await request('/friends/respond',{friendId,accept}); await reloadSocial() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function removeFriend(friendId:string) {
    setBusy(true); setError('')
    try { await request(`/friends/${encodeURIComponent(friendId)}`,undefined,'DELETE'); await reloadSocial() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function sendInvites() {
    if (!roomCode) return
    setBusy(true); setError(''); setFriendNote('')
    try { const result=await request<{sent:number}>('/invites',{code:roomCode,game}); setFriendNote(result.sent?`Запрошення надіслано друзям (${result.sent}).`:'Додайте друзів, щоб запросити їх до гри.') ; await reloadSocial() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function inviteOne(friendId: string, friendUsername: string) {
    if (!roomCode) return
    setBusy(true); setError(''); setFriendNote('')
    try {
      await request(`/community/players/${encodeURIComponent(friendId)}/invite`, { code: roomCode, game })
      setFriendNote(`Запрошення надіслано @${friendUsername}.`)
    } catch (failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function acceptInvite(id:string) {
    setBusy(true); setError('')
    try { const result=await request<{code:string;game:string;inviteId:string}>(`/invites/${id}/accept`,{}); onInvite?.(result); onClose() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }
  async function declineInvite(id:string) {
    setBusy(true); setError('')
    try { await request(`/invites/${id}`,undefined,'DELETE'); await reloadSocial() }
    catch(failure) { setError(describeAuthError(failure)) }
    finally { setBusy(false) }
  }

  return <dialog ref={dialog} className={user ? "auth-dialog" : "auth-dialog sign-in-dialog"} aria-labelledby="auth-title" onClose={onClose}>
    <div className="auth-card">
      <header className="auth-header">
        <div className="auth-title-mark"><HeaderIcon size={19}/></div>
        <div><h2 id="auth-title">{user ? titles[section] : mode === 'reset' ? 'Відновлення пароля' : mode === 'register' ? 'Реєстрація' : mode === 'admin' ? 'Вхід адміністратора' : 'Вхід у «Квартал»'}</h2></div>
        <button className="auth-close" type="button" aria-label="Закрити" onClick={onClose}><X size={18}/></button>
      </header>

      {user ? <section className="auth-account">
        {profileOpen && !user.username && <><div className="auth-account-icon">{user.role === 'admin' ? <ShieldCheck size={22}/> : <UserRound size={22}/>}</div>
        <div className="auth-account-copy"><strong>{user.username ? '@'+user.username : user.role === 'admin' ? 'Адміністратор' : 'Профіль без нікнейму'}</strong>
          <span>{user.email ?? user.username}</span></div></>}
        <nav className="auth-section-tabs community-nav" aria-label="Розділи акаунта">
          <button type="button" aria-pressed={section==='profile'} onClick={()=>{setSection('profile');setError('');setFriendNote('')}}><UserRound size={15}/>Профіль</button>
          {user.username&&<>
            <button type="button" aria-pressed={section==='players'} onClick={()=>{setPickedPlayerId('');setSection('players')}}><Users size={15}/>Гравці</button>
            <button type="button" aria-pressed={section==='leaderboard'} onClick={()=>setSection('leaderboard')}><Trophy size={15}/>Рейтинг</button>
            <button type="button" aria-pressed={section==='chat'} onClick={()=>setSection('chat')}><MessageCircle size={15}/>Чат</button>
            <button type="button" aria-pressed={section==='direct'} onClick={()=>write('')}><Mail size={15}/>Особисті{!!unread&&<i>{unread}</i>}</button>
          </>}
          {user.role==='user'&&<button type="button" aria-pressed={section==='notifications'} onClick={()=>{setSection('notifications');setError('');setFriendNote('')}}><Bell size={15}/>Сповіщення
            {!!(social?.incoming.length||social?.invites.length) && <i>{(social?.incoming.length??0)+(social?.invites.length??0)}</i>}</button>}
        </nav>
        {open && user.username && profileOpen && <MyCard key={user.id} user={user} watch={watch}/>}
        {open && (section==='chat'||section==='players') && <Community write={write} key={section+user.id+(pickedPlayerId||'')} section={section} user={user} watch={watch} onFriend={()=>void reloadSocial()}
          initialPlayerId={section==='players'?(pickedPlayerId||initialPlayerId):undefined} roomCode={roomCode} game={game}/>}
        {open && section==='leaderboard' && <Leaderboard watch={watch} open={id=>{setPickedPlayerId(id);setSection('players')}}/>}
        {open && section==='direct' && <Mailbox key={user.id} peer={peer} write={write} watch={watch} browse={()=>{setPickedPlayerId('');setSection('players')}}/>}
        {(profileOpen||inbox) && socialError && <div className="auth-feedback error" role="alert">{socialError}
          <button type="button" className="button secondary" onClick={()=>void reloadSocial()}>Повторити</button></div>}
        {profileOpen && user.role === 'admin' && <div className="auth-admin-stats">
          <div><strong>{overview?.users ?? '—'}</strong><span>акаунтів</span></div>
          <div><strong>{overview?.verified ?? '—'}</strong><span>підтверджено</span></div>
        </div>}
        {user.role==='user' && section==='profile' && <>
          <form className="auth-form auth-profile-form" onSubmit={event=>void updateUsername(event)}>
            {user.usernameChangeAvailable!==false ? <label>Нікнейм · можна змінити один раз
              <input value={username} onChange={event=>setUsername(event.target.value)} required minLength={3} maxLength={20}
                pattern="[\p{L}\p{N}_\-]{3,20}" title="3–20 літер, цифр, дефісів або підкреслень" autoComplete="nickname" placeholder="Наприклад, MistoFox" />
            </label> : <div className="auth-username-locked"><span>Нікнейм</span><strong>@{user.username}</strong><small>Разову зміну вже використано</small></div>}
            {!user.username && <small>Оберіть нікнейм, щоб грати в кімнатах лише для зареєстрованих.</small>}
            {user.usernameChangeAvailable!==false && <button className="auth-submit secondary" disabled={busy || !username.trim() || username.trim()===user.username}><Check size={16}/>{user.username?'Змінити нікнейм':'Зберегти нікнейм'}</button>}
          </form>
          <StatsSection stats={social?.stats ?? []} />
          <MatchHistorySection matches={social?.recentMatches ?? []} />
          <AchievementsSection unlocked={social?.achievements ?? []} />
          <section className="auth-social"><header><h3>Друзі</h3><span>{social?.friends.length ?? 0}</span>{roomCode && <button className="button secondary" type="button" disabled={busy || !social?.friends.length} onClick={()=>void sendInvites()}><Send size={15}/> Запросити всіх</button>}</header>
            <form className="auth-friend-add" onSubmit={event=>void addFriend(event)}><input value={friendName} onChange={event=>setFriendName(event.target.value)} minLength={3} maxLength={20} required placeholder="Нікнейм гравця" aria-label="Нікнейм гравця"/><button className="button secondary" disabled={busy}><UserPlus size={16}/> Додати</button></form>
            {social?.friends.map(item=><div className="auth-social-row" key={item.id}>
              <button type="button" className="friend-open-btn" onClick={()=>{setPickedPlayerId(item.id);setSection('players')}}>
                <b>@{item.username}</b><PresenceBadge activity={item.activity} online={item.online}/>
              </button>
              {roomCode && <button type="button" disabled={busy} onClick={()=>void inviteOne(item.id,item.username)} title={'Запросити '+item.username} aria-label={'Запросити '+item.username}><Send size={15}/></button>}
              <button type="button" onClick={()=>write(item.id)} aria-label={'Написати '+item.username}><Mail size={15}/></button>
              <button type="button" onClick={()=>void removeFriend(item.id)} aria-label={'Видалити '+item.username}><Trash2 size={15}/></button>
            </div>)}
            {!!social?.outgoing.length && <small>Очікують відповіді: {social.outgoing.map(item=>'@'+item.username).join(', ')}</small>}
          </section>
          <SafetySection blocked={social?.blocked} muted={social?.muted} onChanged={()=>void reloadSocial()} />
          {friendNote && <p className="auth-feedback success" role="status"><Check size={16}/>{friendNote}</p>}
          {error && <p className="auth-feedback error" role="alert"><CircleAlert size={16}/>{error}</p>}
        </>}
        {inbox && <div className="auth-notifications">
          {!social && !socialError && <p role="status">Завантажуємо сповіщення…</p>}
          <section className="auth-social"><header><h3>Запити в друзі</h3><span>{social?.incoming.length??0}</span></header>
            {social?.incoming.map(item=><div className="auth-social-row is-pending" key={item.id}><span><UserCheck size={15}/>@{item.username} <small>хоче додати вас у друзі</small></span>
              <button type="button" disabled={busy} onClick={()=>void respondFriend(item.id,true)} aria-label={'Прийняти '+item.username}><Check size={16}/></button>
              <button type="button" disabled={busy} onClick={()=>void respondFriend(item.id,false)} aria-label={'Відхилити '+item.username}><X size={16}/></button></div>)}
            {social && !social.incoming.length && <p className="auth-notification-empty">Нових запитів у друзі немає.</p>}
          </section>
          <section className="auth-social"><header><h3>Запрошення до гри</h3><span>{social?.invites.length??0}</span></header>
            {social?.invites.map(item=><div className="auth-invite-row" key={item.id}><div><b>@{item.inviter} запрошує до гри</b><small>{modeLabels[item.game as keyof typeof modeLabels]??item.game} · кімната {item.code}</small></div>
              <button className="button primary" type="button" disabled={busy} onClick={()=>void acceptInvite(item.id)}>Приєднатися</button>
              <button className="icon-button" type="button" disabled={busy} onClick={()=>void declineInvite(item.id)} aria-label="Відхилити запрошення"><X size={16}/></button></div>)}
            {social && !social.invites.length && <p className="auth-notification-empty">Запрошень до гри немає.</p>}
          </section>
          {friendNote && <p className="auth-feedback success" role="status"><Check size={16}/>{friendNote}</p>}
          {error && <p className="auth-feedback error" role="alert"><CircleAlert size={16}/>{error}</p>}
        </div>}
        {profileOpen && <button type="button" className="auth-submit secondary" disabled={busy} onClick={() => void logout()}><LogOut size={16}/> Вийти</button>}
      </section> : <>
        {mode === 'admin' ? null : mode === 'reset' ? <p className="auth-reset-copy">Вкажіть пошту свого акаунта. У листі буде посилання, за яким можна створити новий пароль.</p> :
        <nav className="auth-tabs" aria-label="Варіант входу">
          <button type="button" aria-pressed={mode === 'login'} onClick={() => choose('login')}>Вхід</button>
          <button type="button" aria-pressed={mode === 'register'} disabled={!config.registrationEnabled}
            title={!config.registrationEnabled ? 'Надсилання листів ще налаштовується' : undefined}
            onClick={() => choose('register')}>Реєстрація</button>
        </nav>}
        <form className="auth-form" onSubmit={event => void submit(event)}>
          {mode === 'admin' ? <label>Логін адміністратора
            <input value={username} onChange={event => setUsername(event.target.value)} required minLength={3} maxLength={32} autoComplete="username" />
          </label> : <>
          <label>Електронна пошта
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254}
              autoComplete={mode === 'login' ? 'username' : 'email'} placeholder="name@example.com" />
          </label>
          {mode==='register' && <label>Унікальний нікнейм
            <input value={username} onChange={event=>setUsername(event.target.value)} required minLength={3} maxLength={20} pattern="[\p{L}\p{N}_\-]{3,20}"
              autoComplete="nickname" placeholder="Наприклад, MistoFox" />
            <small>3–20 літер, цифр, дефісів або підкреслень</small>
          </label>}</>}
          {mode !== 'reset' && <label>Пароль
            <span className="auth-password"><input type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} required
              minLength={mode === 'register' ? 10 : 1} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
              <button type="button" aria-label={showPassword?'Приховати пароль':'Показати пароль'} onClick={()=>setShowPassword(v=>!v)}>
                {showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}
              </button>
            </span>
            {mode === 'register' && <small>Щонайменше 10 символів</small>}
          </label>}
          {mode === 'login' && <button type="button" disabled={busy} className="auth-link" onClick={() => choose('reset')}>Забули пароль?</button>}
          {mode === 'register' && <p className="auth-privacy">Firebase обробляє пароль і надсилає лист підтвердження. Профіль та ігрова сесія зберігаються в базі «Кварталу».</p>}
          {error && <p className="auth-feedback error" role="alert"><CircleAlert size={16}/>{error}</p>}
          {message && <p className="auth-feedback success" role="status"><Check size={16}/>{message}</p>}
          {mode === 'register' && configLoaded && !config.registrationEnabled && <p className="auth-feedback hint">Реєстрація стане доступною після налаштування Firebase і бази даних.</p>}
          <button className="auth-submit" disabled={busy || (mode === 'register' && !config.registrationEnabled)}>
            {busy ? 'Зачекайте…' : mode === 'reset' ? 'Надіслати посилання' : mode === 'register' ? 'Створити акаунт' : mode === 'admin' ? 'Увійти як адмін' : 'Увійти'}
            {mode === 'reset' ? <Mail size={17}/> : mode === 'admin' ? <ShieldCheck size={17}/> : <LogIn size={17}/>}
          </button>
          {config.google && (mode === 'login' || mode === 'register') && <>
            <div className="auth-or">або</div>
            <button type="button" className="auth-google" disabled={busy} onClick={loginWithGoogle}>
              <svg width="19" height="19" aria-hidden="true"><use href={brandSheet + '#google'}/></svg>
              Продовжити з Google
            </button>
          </>}
          {(mode === 'reset' || mode === 'admin') && <button type="button" className="auth-link" disabled={busy} onClick={() => choose('login')}>Повернутися до входу</button>}
        </form>
      </>}
      {!user && mode === 'login' && (registeredOnly || config.adminEnabled) && <footer className="auth-footer">
        {registeredOnly && <span>Для цієї кімнати потрібен акаунт</span>}
        {config.adminEnabled && <button type="button" disabled={busy} onClick={()=>choose('admin')}><ShieldCheck size={15}/>Вхід для адміністратора</button>}
      </footer>}
    </div>
  </dialog>
}
