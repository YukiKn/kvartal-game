import { useEffect, useState } from 'react'
import { Check, Copy, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import './invite.css'

type Info = { local?: string[] }

function ShareLink({label,url,copy}:{label:string;url:string;copy:(value:string)=>Promise<boolean>}) {
  const [copied,setCopied]=useState(false)
  useEffect(()=>{
    if(!copied)return
    const id=setTimeout(()=>setCopied(false),2500)
    return()=>clearTimeout(id)
  },[copied])
  return <div className="invite-option"><b>{copied?'Скопійовано':label}</b>
    <div className="invite-row"><input readOnly value={url} aria-label={label} onFocus={event=>event.target.select()}/>
      <button className="icon-button" aria-label={'Скопіювати · '+label} onClick={async()=>setCopied(await copy(url))}>
        {copied?<Check size={18}/>:<Copy size={18}/>}
      </button>
    </div>
  </div>
}

export function Invite({code,game,host,connected,copy}:{code:string;game:string;host:boolean;connected:boolean;copy:(value:string)=>Promise<boolean>}) {
  const [attempt,setAttempt]=useState(0)
  const [addresses,setAddresses]=useState<string[]>([])
  const [status,setStatus]=useState<'checking'|'done'|'error'>('checking')
  useEffect(()=>{
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),5000)
    let active=true
    setStatus('checking')
    fetch('/api/info',{cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw new Error()
        const info:Info=await response.json()
        if(active)setAddresses(info.local??[])
        if(active)setStatus('done')
      }).catch(()=>{if(active)setStatus('error')})
      .finally(()=>clearTimeout(timeout))
    return()=>{active=false;clearTimeout(timeout);controller.abort()}
  },[attempt])
  const query='?room='+encodeURIComponent(code)+'&game='+encodeURIComponent(game)
  const localHost=['localhost','127.0.0.1','::1'].includes(location.hostname)
  const localMode=location.protocol==='http:'&&(localHost||/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(location.hostname))
  const links=localMode&&addresses.length?addresses:[location.origin]
  const working=status==='done'&&connected
  return <div className="invite-list">
    <div className="net-line" role="status">
      {working?<Wifi size={18}/>:<WifiOff size={18}/>}
      <strong>{status==='checking'?'Перевіряємо адресу сервера…':working?'Посилання готове':'Сервер недоступний'}</strong>
      <button className="text-button" disabled={status==='checking'} onClick={()=>setAttempt(value=>value+1)}><RefreshCw size={14}/> Оновити</button>
    </div>
    {!working&&status!=='checking'&&<p>Перевірте з’єднання з грою та оновіть список адрес.</p>}
    {working&&<>
      <p>Надішліть друзям посилання з кодом кімнати <b>{code}</b>. Вони зможуть приєднатися у браузері.</p>
      {links.map((base,index)=><ShareLink key={base} label={localMode?`Локальна адреса ${index+1}`:'Посилання на гру'} url={base+'/?'+query.slice(1)} copy={copy}/>)}
      {host&&localMode&&<p className="invite-note">Для локальної гри друзі мають бути в тій самій мережі, а вікно сервера має залишатися відкритим.</p>}
    </>}
  </div>
}
