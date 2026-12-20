import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Cat, Check, ChevronRight, Crown, Dice5, Gem, MessageCircle, Pencil, Rocket, Search, Send, ShieldCheck, Spade, Star, TramFront, Trash2, UserPlus, X } from 'lucide-react'
import { avatars, tones, type Feed, type Member, type PlayerProfile, type Style, type Tag, type Tone } from '../shared/community.ts'
import { modeLabels, type GameMode } from '../shared/protocol.ts'
import { describeAuthError, request } from './authRequest.ts'
import type { AuthUser } from './AuthDialog.tsx'
import './community.css'

const icons = {tram:TramFront,spade:Spade,dice:Dice5,gem:Gem,crown:Crown,cat:Cat,rocket:Rocket,star:Star}
const labels = {tram:'Трамвай',spade:'Піка',dice:'Кубик',gem:'Кристал',crown:'Корона',cat:'Кіт',rocket:'Ракета',star:'Зірка'}
const colors = {pine:'Хвоя',ocean:'Море',brick:'Цегла',honey:'Бурштин',slate:'Графіт',berry:'Вишня'}
const time = (value:string) => new Date(value).toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'})
const playerPath = (id:string) => '/community/players/'+encodeURIComponent(id)
export type Watch = (callback:(kind:'chat'|'profiles')=>void)=>()=>void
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
    const unwatch=watch?.(kind=>{if(kind==='profiles'||path==='/community/chat')load()})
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

function Avatar({profile}:{profile:Style}){
  const Icon=icons[profile.avatar]??TramFront
  return <span className="member-icon" data-tone={profile.tone}><Icon aria-hidden="true"/></span>
}
function Name({profile:p}:{profile:Member}){
  return <span className="member-name"><b>{p.username}</b>
    {p.admin&&<span className="member-rank"><ShieldCheck size={14}/>{p.owner?'Власник':'Адмін'}</span>}
    {p.tags.map(t=><span key={t.name} data-tone={t.tone} className="member-tag">{t.name}</span>)}
  </span>
}
function Banner({profile:p}:{profile:Member}){
  return <div className="member-banner" data-tone={p.tone}>
    <Avatar profile={p}/><div><Name profile={p}/>{p.bio&&<p>{p.bio}</p>}</div>
  </div>
}
function Palette({value,change}:{value:Tone;change:(value:Tone)=>void}){
  return <div className="member-palette">{tones.map(t=><button key={t} type="button" data-tone={t}
    title={colors[t]} aria-label={colors[t]} aria-pressed={t===value} onClick={()=>change(t)}>{value===t&&<Check size={17}/>}</button>)}</div>
}
export function MyCard({user,watch}:Props){
  const {data,status,retry}=useLive<PlayerProfile>(playerPath(user.id),watch)
  const [style,edit]=useState<Style>()
  const [saved,setSaved]=useState(false)
  const {run,busy,warning}=useAction()
  if(!data)return status
  const preview={...data,...style}
  return <div className="player-hub">
    <Banner profile={preview}/>
    {!style?<div className="member-settings"><span>{user.email}</span>
      <button className="button secondary" onClick={()=>{edit({avatar:data.avatar,tone:data.tone,bio:data.bio});setSaved(false)}}><Pencil size={15}/> Оформити профіль</button></div>
    :<form className="member-editor" onSubmit={event=>{
      event.preventDefault()
      void run(async()=>{
        await request('/community/appearance',style,'PUT')
        retry();edit(undefined);setSaved(true)
      })
    }}>
      <fieldset><legend>Аватар</legend><div className="member-icons">{avatars.map(a=>{
        const Icon=icons[a]
        return <button key={a} type="button" title={labels[a]} aria-label={labels[a]} aria-pressed={style.avatar===a}
          onClick={()=>edit({...style,avatar:a})}><Icon size={20}/></button>
      })}</div></fieldset>
      <fieldset><legend>Колір профілю</legend><Palette value={style.tone} change={tone=>edit({...style,tone})}/></fieldset>
      <label>Про мене · видно іншим гравцям<input maxLength={160} value={style.bio}
        placeholder="Кілька слів про себе" onChange={e=>edit({...style,bio:e.target.value})}/></label>
      {warning}
      <div className="member-actions"><button className="button primary" disabled={busy}>Зберегти оформлення</button>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>edit(undefined)}>Скасувати</button></div>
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

function Profile({id,user,watch,onFriend}:Props&{id:string;onFriend:()=>void}){
  const {data:p,status,retry}=useLive<PlayerProfile>(playerPath(id),watch)
  const {busy,run,warning}=useAction()
  if(!p)return status
  const other=p.id!==user.id && !p.owner
  return <>
    <Banner profile={p}/>
    {other&&user.role==='user'&&<div className="member-actions">
      {p.relationship==='accepted'?<small>У друзях</small>:p.relationship==='pending'?<small>Запит надіслано</small>:
        <button className="button primary" disabled={busy} onClick={()=>void run(async()=>{
          await request('/friends/request',{username:p.username});retry();onFriend()
        })}><UserPlus size={17}/>{p.relationship==='incoming'?'Прийняти запит':'Додати в друзі'}</button>}
      {warning}</div>}
    {!p.owner&&<section className="member-stats"><h3>Статистика</h3>
      {p.stats.length?<table><thead><tr><th>Гра</th><th>Партії</th><th>Перемоги</th></tr></thead>
        <tbody>{p.stats.map(stat=><tr key={stat.game}><td>{modeLabels[stat.game as GameMode]??stat.game}</td><td>{stat.played}</td><td>{stat.wins}</td></tr>)}</tbody>
      </table>:<p>Завершених партій ще немає.</p>}</section>}
    {other&&p.canModerate&&(!p.admin||user.role==='admin')&&<Moderation profile={p} owner={user.role==='admin'} reload={retry}/>}
  </>
}

function Directory({watch,open,query,setQuery,admins,setAdmins}:{watch?:Watch;open:Open;query:string;setQuery:(q:string)=>void;admins:boolean;setAdmins:(value:boolean)=>void}){
  const {data,status}=useLive<{players:Member[]}>('/community/players?admins='+(admins?'1':'0')+'&q='+encodeURIComponent(query.trim().replace(/^@/,'')),watch,180)
  return <>
    <label className="member-search"><Search size={18}/><input type="search" aria-label="Пошук гравців" placeholder="Нікнейм або його частина"
      maxLength={20} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="member-filter"><input type="checkbox" checked={admins} onChange={event=>setAdmins(event.target.checked)}/>Лише адміністратори</label>
    {status}
    {data&&(!data.players.length?<p className="club-empty">{query?'За цим нікнеймом нікого не знайдено.':admins?'Інших призначених адміністраторів немає.':'Інших гравців поки немає.'}</p>:
      <div className="member-list">{data.players.map(p=><button key={p.id} onClick={()=>open(p.id)}>
        <Avatar profile={p}/><span><Name profile={p}/>{p.bio&&<small>{p.bio}</small>}</span><ChevronRight size={17}/>
      </button>)}{data.players.length===30&&<p>Уточніть нікнейм, щоб звузити пошук.</p>}</div>)}
  </>
}

function GlobalChat({user,watch,open,draft,setDraft}:Props&{open:Open;draft:string;setDraft:(v:string)=>void}){
  const {data,status,retry}=useLive<Feed>('/community/chat',watch)
  const log=useRef<HTMLDivElement>(null)
  const bottom=useRef(true)
  const {run,busy,warning}=useAction()
  const [unread,setUnread]=useState(false)
  const last=data?.messages.at(-1)?.id
  useEffect(()=>{
    const el=log.current
    if(!el)return
    if(bottom.current)el.scrollTop=el.scrollHeight
    else setUnread(true)
  },[last])
  useEffect(()=>{
    if(!data?.mutedUntil)return
    const timer=setTimeout(retry,Math.max(1000,Date.parse(data.mutedUntil)-Date.now()+100))
    return ()=>clearTimeout(timer)
  },[data?.mutedUntil,retry])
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
            <p>{m.body}</p>
          </article>
        </div>
      })}
    </div>
    {unread&&<button className="button secondary" onClick={()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight}}>До останніх повідомлень</button>}
    {warning}
    {data.mutedUntil?<p className="member-hint">Ви зможете писати після {time(data.mutedUntil)}.</p>:
    <form className="community-input" onSubmit={e=>{
      e.preventDefault()
      if(!draft.trim())return
      void run(async()=>{
        await request('/community/chat',{body:draft.trim()})
        bottom.current=true;setDraft('');retry()
      })
    }}>
      <input aria-label="Повідомлення в загальний чат" placeholder="Написати всім гравцям" maxLength={500} value={draft} readOnly={busy} onChange={e=>setDraft(e.target.value)}/>
      <button className="button primary" aria-label="Надіслати" disabled={busy||!draft.trim()}><Send size={18}/></button>
    </form>}
  </>
}

export function Community({user,watch,section,onFriend}:Props&{section:'players'|'chat';onFriend:()=>void}){
  const [selected,select]=useState('')
  const [query,setQuery]=useState('')
  const [admins,setAdmins]=useState(false)
  const [draft,setDraft]=useState('')
  return <div className="player-hub">
    {selected?<><button type="button" className="member-back" onClick={()=>select('')}><ArrowLeft size={16}/>{section==='chat'?'До чату':'До пошуку'}</button>
      <Profile user={user} watch={watch} id={selected} onFriend={onFriend}/></>
    :section==='players'?<Directory watch={watch} open={select} query={query} setQuery={setQuery} admins={admins} setAdmins={setAdmins}/>:
      <GlobalChat user={user} watch={watch} open={select} draft={draft} setDraft={setDraft}/>}
  </div>
}
