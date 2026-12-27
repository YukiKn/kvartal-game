import { useEffect, useRef, useState } from 'react'
import { Bell, Check, Gamepad2, UserRound, Users, X } from 'lucide-react'
import { modes } from './Modes.tsx'
import type { Mode } from './Modes.tsx'
import { describeAuthError, request } from './authRequest.ts'

export type SiteNotifications = {
  friendRequests: { id: string; username: string }[]
  invites: { id: string; code: string; game: string; inviter: string }[]
}

type Invite = { code: string; game: string; inviteId: string }

type Props = {
  open: boolean
  notifications: SiteNotifications
  onOpenChange: (open: boolean) => void
  onRefresh: () => void
  onInvite: (invite: Invite) => void
}

export function NotificationsPopover({ open, notifications, onOpenChange, onRefresh, onInvite }: Props) {
  const popup = useRef<HTMLDivElement>(null)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = popup.current
    if (!element) return
    if (open && !element.matches(':popover-open')) element.showPopover()
    if (!open && element.matches(':popover-open')) element.hidePopover()
  }, [open])

  useEffect(() => {
    const element = popup.current
    if (!element) return
    const syncOpen = () => onOpenChange(element.matches(':popover-open'))
    element.addEventListener('toggle', syncOpen)
    return () => element.removeEventListener('toggle', syncOpen)
  }, [onOpenChange])

  async function respondFriend(id: string, accept: boolean) {
    const token = `friend:${id}`
    setPending(token)
    setError('')
    try {
      await request('/friends/respond', { friendId: id, accept })
      onRefresh()
    } catch (failure) {
      setError(describeAuthError(failure))
    } finally {
      setPending('')
    }
  }

  async function acceptInvite(id: string) {
    setPending(`invite:${id}`)
    setError('')
    try {
      const result = await request<Invite>(`/invites/${encodeURIComponent(id)}/accept`, {})
      onInvite(result)
      onRefresh()
      onOpenChange(false)
    } catch (failure) {
      setError(describeAuthError(failure))
    } finally {
      setPending('')
    }
  }

  async function declineInvite(id: string) {
    setPending(`invite:${id}`)
    setError('')
    try {
      await request(`/invites/${encodeURIComponent(id)}`, undefined, 'DELETE')
      onRefresh()
    } catch (failure) {
      setError(describeAuthError(failure))
    } finally {
      setPending('')
    }
  }

  const count = notifications.friendRequests.length + notifications.invites.length
  return <div id="site-notifications" className="notifications-popover" popover="auto" ref={popup}
    role="dialog" aria-labelledby="notifications-title">
    <header className="notifications-popover-head">
      <div><span className="notifications-mark"><Bell size={17}/></span><h2 id="notifications-title">Сповіщення</h2>{count > 0 && <span className="notifications-total">{count}</span>}</div>
      <button type="button" className="notifications-close" aria-label="Закрити сповіщення" onClick={() => onOpenChange(false)}><X size={17}/></button>
    </header>
    <section className="notification-group" aria-labelledby="friend-requests-title">
      <header><h3 id="friend-requests-title"><Users size={15}/>Запити в друзі</h3><span>{notifications.friendRequests.length}</span></header>
      {notifications.friendRequests.length ? notifications.friendRequests.map(item => <article className="notification-item" key={item.id}>
        <span className="notification-item-icon"><UserRound size={17}/></span>
        <div className="notification-item-copy"><strong>@{item.username}</strong><small>Хоче додати вас у друзі</small></div>
        <div className="notification-item-actions">
          <button type="button" className="notification-accept" disabled={!!pending} aria-label={'Прийняти запит від ' + item.username}
            onClick={() => void respondFriend(item.id, true)}><Check size={16}/></button>
          <button type="button" className="notification-dismiss" disabled={!!pending} aria-label={'Відхилити запит від ' + item.username}
            onClick={() => void respondFriend(item.id, false)}><X size={16}/></button>
        </div>
      </article>) : <p className="notification-empty">Нових запитів у друзі немає.</p>}
    </section>
    <section className="notification-group" aria-labelledby="game-invites-title">
      <header><h3 id="game-invites-title"><Gamepad2 size={15}/>Запрошення до гри</h3><span>{notifications.invites.length}</span></header>
      {notifications.invites.length ? notifications.invites.map(item => {
        const label = modes[item.game as Mode]?.[0] ?? item.game
        return <article className="notification-item notification-invite" key={item.id}>
          <span className="notification-item-icon invite-icon"><Gamepad2 size={17}/></span>
          <div className="notification-item-copy"><strong>@{item.inviter} запрошує до гри</strong><small>{label} · кімната {item.code}</small></div>
          <button type="button" className="notification-join" disabled={!!pending} onClick={() => void acceptInvite(item.id)}>
            {pending === `invite:${item.id}` ? 'Зачекайте…' : 'Приєднатись'}
          </button>
          <button type="button" className="notification-dismiss" disabled={!!pending} aria-label="Відхилити запрошення"
            onClick={() => void declineInvite(item.id)}><X size={16}/></button>
        </article>
      }) : <p className="notification-empty">Запрошень до гри немає.</p>}
    </section>
    {error && <p className="notification-error" role="alert">{error}</p>}
  </div>
}
