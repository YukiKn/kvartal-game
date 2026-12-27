import { useState } from 'react'
import { defaultArcadeRules, modeLabels, type PublicRoom, type Rules } from '../shared/protocol.ts'
import { detectPreset, presetNames, tradeLabels } from '../shared/roomSettings.ts'
import { formatLobbyRules } from '../shared/lobby.ts'
import { money, initialCapital } from '../shared/board.ts'
import { BoardRuleFields, type Act } from './Panels.tsx'
import { ArcadeRuleFields } from './Modes.tsx'

export const initialAccess = { listed: true, registeredOnly: false, passwordEnabled: false, password: '' }
type Access = typeof initialAccess
export function AccessFields({ rules, change, access, setAccess, room, board = true }: {
  rules: Rules; change: (rules: Rules) => void; access: Access; setAccess: (value: Access) => void
  room?: PublicRoom; board?: boolean
}) {
  const minimum = Math.max(2, room?.players.length ?? 0)
  return <fieldset className="room-access">
    <legend>Місця й доступ</legend>
    <label className="field">Максимум гравців
      <select value={rules.maxPlayers} onChange={e => change({ ...rules, maxPlayers: Number(e.target.value) })}>
        {[2,3,4,5,6].map(n => <option key={n} disabled={n < minimum} value={n}>{n}</option>)}
      </select>
    </label>
    <label className="check-line listing-choice"><input type="checkbox" checked={rules.allowSpectators}
      disabled={!!room?.spectators} onChange={e => change({ ...rules, allowSpectators: e.target.checked })}/>Дозволити глядачів</label>
    {!!room?.spectators && <small>Перегляд можна вимкнути після виходу глядачів.</small>}
    {board && <label className="check-line listing-choice"><input type="checkbox" checked={rules.miniGames}
      onChange={e => change({ ...rules, miniGames: e.target.checked })}/>Мініігри кімнати та карткові столи</label>}
    <label className="check-line listing-choice"><input type="checkbox" checked={access.listed}
      onChange={e => setAccess({ ...access, listed: e.target.checked })}/>Показувати у відкритих лобі</label>
    {!access.listed && <small>Вхід за кодом або запрошенням. Кімнати немає в загальному списку.</small>}
    <label className="check-line listing-choice"><input type="checkbox" checked={access.registeredOnly}
      onChange={e => setAccess({ ...access, registeredOnly: e.target.checked })}/>Лише для зареєстрованих</label>
    <label className="check-line listing-choice"><input type="checkbox" checked={access.passwordEnabled}
      onChange={e => setAccess({ ...access, passwordEnabled: e.target.checked, password: '' })}/>Захистити паролем</label>
    {access.passwordEnabled && <label className="field">{room?.passwordProtected ? 'Новий пароль' : 'Пароль кімнати'}
      <input type="password" value={access.password} onChange={e => setAccess({ ...access, password: e.target.value })}
        required={!room?.passwordProtected} minLength={4} maxLength={72} autoComplete="new-password"
        placeholder={room?.passwordProtected ? 'Залиште порожнім, щоб зберегти' : 'Від 4 до 72 символів'}/>
    </label>}
  </fieldset>
}

export function RoomSettings({ room, you, act, pending, close }: {
  room: PublicRoom; you: string | null; act: Act; pending: boolean; close: () => void
}) {
  const [rules, setRules] = useState(room.rules)
  const [arcade, setArcade] = useState(room.arcadeRules ?? defaultArcadeRules)
  const [access, setAccess] = useState<Access>({ listed: !!room.listed, registeredOnly: !!room.registeredOnly,
    passwordEnabled: room.passwordProtected, password: '' })
  const r = room.rules
  const editing = room.status === 'lobby' && room.host === you
  const changed = JSON.stringify(rules) !== JSON.stringify(r) ||
    JSON.stringify(arcade) !== JSON.stringify(room.arcadeRules ?? defaultArcadeRules) ||
    access.listed !== !!room.listed || access.registeredOnly !== !!room.registeredOnly ||
    access.passwordEnabled !== room.passwordProtected || !!access.password
  return <div className="room-settings">
    <h3>{presetNames[detectPreset(r)]} · {room.players.length}/{r.maxPlayers}</h3>
    {room.settingsNotice && room.status === 'lobby' && <p role="status">{room.settingsNotice}</p>}
    {!editing ? <>
      <dl className="rent-table">
        <div><dt>Капітал / за коло</dt><dd>{money(r.startCash)} / {money(r.salary)}</dd></div>
        <div><dt>Час на дію</dt><dd>{r.turnSeconds} с</dd></div>
        <div><dt>Аукціон</dt><dd>{r.auctions ? r.auctionSeconds + ' с на ставку' : 'Вимкнено'}</dd></div>
        <div><dt>Обміни</dt><dd>{tradeLabels[r.trading]}</dd></div>
        <div><dt>Забудова</dt><dd>{r.evenBuilding ? 'Рівномірна' : 'Вільна'}</dd></div>
        <div><dt>Податки</dt><dd>{r.parkPot ? 'У джекпот' : 'У банк'}</dd></div>
        <div><dt>Рулетка на полі</dt><dd>{r.roulette ? 'Так' : 'Ні'}</dd></div>
        <div><dt>Мініігри кімнати</dt><dd>{r.miniGames ? 'Доступні' : 'Вимкнено'}</dd></div>
        <div><dt>Глядачі</dt><dd>{r.allowSpectators ? 'Дозволено' : 'Вимкнено'}</dd></div>
        <div><dt>Доступ</dt><dd>{room.listed ? 'У списку' : 'За кодом'}{room.registeredOnly && ' · з акаунтом'}{room.passwordProtected && ' · пароль'}</dd></div>
      </dl>
      {r.miniGames && (['durak','poker','blackjack','roulette'] as const).map(id =>
        <p key={id}><b>{modeLabels[id]}</b> · {formatLobbyRules(room,id).join(' · ')}</p>)}
      <p>{room.status === 'lobby' ? 'Зміни до старту вносить організатор.' : 'Після старту правила зафіксовано.'}</p>
    </> : <form onSubmit={async e => {
      e.preventDefault()
      if (pending || !changed) return
      const password = access.passwordEnabled ? access.password || undefined : null
      if (await act({ type: 'rules', revision: room.settingsRevision ?? 0, rules,
        arcadeRules: rules.miniGames ? arcade : undefined,
        access: { listed: access.listed, registeredOnly: access.registeredOnly, password } })) close()
    }}>
      <BoardRuleFields draft={rules} setDraft={setRules}/>
      <AccessFields rules={rules} change={setRules} access={access} setAccess={setAccess} room={room}/>
      {rules.miniGames && <details><summary>Правила карткових столів</summary>
        {(['durak','poker','blackjack'] as const).map(mode =>
          <ArcadeRuleFields key={mode} mode={mode} rules={arcade} setRules={setArcade}/>)}
      </details>}
      <p>Після зміни правил усі гравці підтверджують готовність ще раз.</p>
      <button className="button primary" disabled={!changed || pending}>Зберегти налаштування</button>
    </form>}
    {room.players.length === 4 && Number.isInteger(editing ? rules.startCash : r.startCash) && <p>Стартові суми за чергою · {[0,1,2,3].map(i => money(initialCapital(editing ? rules.startCash : r.startCash, 4, i))).join(' / ')}</p>}
  </div>
}
