import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Check, CircleAlert, LogIn, LogOut, ShieldCheck, UserRound, X } from 'lucide-react'
import type { Auth } from 'firebase/auth'

export type AuthUser = { id: string; email: string | null; username: string | null; role: 'user' | 'admin' }
type Mode = 'login' | 'register' | 'admin'
type Props = { open: boolean; user: AuthUser | null; onClose: () => void; onUser: (user: AuthUser | null) => void }
type FirebaseClientConfig = { apiKey: string; authDomain: string; projectId: string; appId: string }
type AuthConfig = { registrationEnabled: boolean; adminEnabled: boolean; firebase: FirebaseClientConfig | null }
type AdminOverview = { users: number; verified: number }

async function getFirebaseClient(config: FirebaseClientConfig): Promise<{ auth: Auth; sdk: typeof import('firebase/auth') }> {
  const [appSdk, sdk] = await Promise.all([import('firebase/app'), import('firebase/auth')])
  const app = appSdk.getApps().find(candidate => candidate.options.projectId === config.projectId) ?? appSdk.initializeApp(config)
  const auth = sdk.getAuth(app)
  auth.languageCode = 'uk'
  return { auth, sdk }
}

function describeAuthError(failure: unknown) {
  const code = failure && typeof failure === 'object' && 'code' in failure ? String(failure.code) : ''
  if (code === 'auth/email-already-in-use') return 'Ця пошта вже зареєстрована. Увійдіть у профіль.'
  if (code === 'auth/invalid-email') return 'Перевірте адресу електронної пошти.'
  if (code === 'auth/weak-password') return 'Пароль має містити щонайменше 10 символів.'
  if (code === 'auth/too-many-requests') return 'Забагато спроб. Спробуйте трохи пізніше.'
  if (code === 'auth/network-request-failed') return 'Не вдалося з’єднатися з сервісом. Перевірте інтернет.'
  if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') return 'Електронна пошта або пароль неправильні.'
  return failure instanceof Error ? failure.message : 'Не вдалося виконати запит. Спробуйте ще раз.'
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/auth${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const result = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(result.error ?? 'Не вдалося виконати запит.')
  return result
}

export function AuthDialog({ open, user, onClose, onUser }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [config, setConfig] = useState<AuthConfig>({ registrationEnabled: false, adminEnabled: false, firebase: null })
  const [overview, setOverview] = useState<AdminOverview>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    else if (!open && element.open) element.close()
  }, [open])

  useEffect(() => {
    void request<AuthConfig>('/config').then(setConfig).catch(() => {})
  }, [open])

  useEffect(() => {
    if (new URLSearchParams(location.search).get('verified') !== '1') return
    setMessage('Електронну пошту підтверджено. Тепер увійдіть у профіль.')
    const next = new URL(location.href)
    next.searchParams.delete('verified')
    history.replaceState(null, '', next)
  }, [])

  useEffect(() => {
    if (!open || user?.role !== 'admin') { setOverview(undefined); return }
    void request<AdminOverview>('/admin/overview').then(setOverview).catch(() => setOverview(undefined))
  }, [open, user])

  function choose(next: Mode) {
    setMode(next)
    setMessage('')
    setError('')
    setPassword('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (mode === 'register') {
        if (!config.firebase) throw new Error('Реєстрація ще налаштовується.')
        const { auth, sdk } = await getFirebaseClient(config.firebase)
        const credential = await sdk.createUserWithEmailAndPassword(auth, email.trim(), password)
        try {
          await request('/register', { idToken: await credential.user.getIdToken(true) })
          await sdk.sendEmailVerification(credential.user, { url: `${location.origin}/?verified=1` })
        } finally {
          await sdk.signOut(auth).catch(() => {})
        }
        setMessage('Надіслали лист для підтвердження. Перевірте пошту та папку «Спам».')
        setPassword('')
      } else {
        if (mode === 'admin') {
          const result = await request<{ user: AuthUser }>('/admin/login', { username, password })
          onUser(result.user)
          setPassword('')
          setMessage('Ви увійшли як адміністратор.')
        } else {
          if (!config.firebase) throw new Error('Вхід ще налаштовується.')
          const { auth, sdk } = await getFirebaseClient(config.firebase)
          const credential = await sdk.signInWithEmailAndPassword(auth, email.trim(), password)
          try {
            await sdk.reload(credential.user)
            if (!credential.user.emailVerified) {
              await sdk.sendEmailVerification(credential.user, { url: `${location.origin}/?verified=1` })
              setMessage('Пошта ще не підтверджена. Ми повторно надіслали лист для підтвердження.')
              setPassword('')
              return
            }
            const result = await request<{ user: AuthUser }>('/login', { idToken: await credential.user.getIdToken(true) })
            onUser(result.user)
            setPassword('')
            setMessage('Вхід виконано.')
          } finally {
            await sdk.signOut(auth).catch(() => {})
          }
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

  return <dialog ref={dialog} className="auth-dialog" aria-labelledby="auth-title" onClose={onClose}>
    <div className="auth-card">
      <header className="auth-header">
        <div className="auth-title-mark"><ShieldCheck size={19}/></div>
        <div><span className="auth-eyebrow">Обліковий запис</span><h2 id="auth-title">{user ? 'Ваш профіль' : 'Вхід у «Квартал»'}</h2></div>
        <button className="auth-close" type="button" aria-label="Закрити" onClick={onClose}><X size={18}/></button>
      </header>

      {user ? <section className="auth-account">
        <div className="auth-account-icon">{user.role === 'admin' ? <ShieldCheck size={22}/> : <UserRound size={22}/>}</div>
        <div className="auth-account-copy"><strong>{user.role === 'admin' ? 'Адміністратор' : 'Гравець'}</strong>
          <span>{user.email ?? user.username}</span></div>
        {user.role === 'admin' && <span className="auth-role">ADMIN</span>}
        {user.role === 'admin' && <div className="auth-admin-stats">
          <div><strong>{overview?.users ?? '—'}</strong><span>акаунтів</span></div>
          <div><strong>{overview?.verified ?? '—'}</strong><span>підтверджено</span></div>
        </div>}
        <button type="button" className="auth-submit secondary" disabled={busy} onClick={() => void logout()}><LogOut size={16}/> Вийти</button>
      </section> : <>
        <nav className="auth-tabs" aria-label="Варіант входу">
          <button type="button" aria-pressed={mode === 'login'} onClick={() => choose('login')}>Вхід</button>
          <button type="button" aria-pressed={mode === 'register'} disabled={!config.registrationEnabled}
            title={!config.registrationEnabled ? 'Надсилання листів ще налаштовується' : undefined}
            onClick={() => choose('register')}>Реєстрація</button>
          <button type="button" aria-pressed={mode === 'admin'} disabled={!config.adminEnabled}
            onClick={() => choose('admin')}>Адмін</button>
        </nav>
        <form className="auth-form" onSubmit={event => void submit(event)}>
          {mode === 'admin' ? <label>Логін адміністратора
            <input value={username} onChange={event => setUsername(event.target.value)} required minLength={3} maxLength={32} autoComplete="username" />
          </label> : <label>Електронна пошта
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254}
              autoComplete={mode === 'register' ? 'email' : 'username'} placeholder="name@example.com" />
          </label>}
          <label>Пароль
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} required
              minLength={mode === 'register' ? 10 : 1} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
            {mode === 'register' && <small>Щонайменше 10 символів</small>}
          </label>
          {mode === 'register' && <p className="auth-privacy">Firebase обробляє пароль і надсилає лист підтвердження. Профіль та ігрова сесія зберігаються в базі «Кварталу».</p>}
          {error && <p className="auth-feedback error" role="alert"><CircleAlert size={16}/>{error}</p>}
          {message && <p className="auth-feedback success" role="status"><Check size={16}/>{message}</p>}
          {mode === 'register' && !config.registrationEnabled && <p className="auth-feedback hint">Реєстрація стане доступною після налаштування Firebase і бази даних.</p>}
          <button className="auth-submit" disabled={busy || (mode === 'register' && !config.registrationEnabled)}>
            {busy ? 'Зачекайте…' : mode === 'register' ? 'Створити акаунт' : mode === 'admin' ? 'Увійти як адмін' : 'Увійти'}
            {mode === 'admin' ? <ShieldCheck size={17}/> : <LogIn size={17}/>}
          </button>
        </form>
      </>}
      <footer className="auth-footer"><ArrowLeft size={14}/> Грати можна й без акаунта</footer>
    </div>
  </dialog>
}
