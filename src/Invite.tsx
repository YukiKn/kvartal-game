import { useEffect, useState } from 'react'
import { Check, Copy, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import './invite.css'

type Network = { url: string; adapter: string; vpn: boolean }
type Info = { networks?: Network[]; local?: string[] }

function ShareLink({ label, url, copy }: {label:string; url:string; copy:(value:string)=>Promise<boolean>}) {
  const [copied, setCopied] = useState(false)
  useEffect(()=>{
    if (!copied) return
    const id = setTimeout(()=>setCopied(false),2500)
    return ()=>clearTimeout(id)
  },[copied])
  return <div className="invite-option"><b>{copied ? 'Скопійовано' : label}</b>
    <div className="invite-row"><input readOnly value={url} aria-label={label} onFocus={e=>e.target.select()}/>
      <button className="icon-button" aria-label={'Скопіювати · '+label} onClick={async ()=>setCopied(await copy(url))}>
        {copied ? <Check size={18}/> : <Copy size={18}/>}
      </button>
    </div>
  </div>
}

export function Invite({code,game,host,connected,copy}:{code:string;game:string;host:boolean;connected:boolean;copy:(value:string)=>Promise<boolean>}) {
  const [attempt,setAttempt] = useState(0)
  const [addresses,setAddresses] = useState<Network[]>([])
  const [status,setStatus] = useState<'checking'|'done'|'error'>('checking')
  useEffect(()=>{
    const controller = new AbortController()
    const timeout = setTimeout(()=>controller.abort(),5000)
    let active = true
    setStatus('checking')
    setAddresses([])
    fetch('/api/info',{cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if (!response.ok) throw new Error()
        const info:Info = await response.json()
        const networks = info.networks ?? info.local?.map(url=>({url,adapter:'Локальна мережа',vpn:false})) ?? []
        if (!active) return
        setAddresses(networks.map(item=>({...item,vpn:item.vpn || /^http:\/\/26\./.test(item.url)})))
        setStatus('done')
      }).catch(()=>{if(active) setStatus('error')}).finally(()=>clearTimeout(timeout))
    return ()=>{active=false;clearTimeout(timeout);controller.abort()}
  },[attempt,connected])
  const vpn = addresses.filter(item=>item.vpn)
  const port = location.port || (location.protocol==='https:'?'443':'80')
  const query = '?room='+code+'&game='+game
  const working = status==='done' && connected
  return <div className="invite-list">
    <div className="net-line" role="status">
      {working && vpn.length>0 ? <Wifi size={18}/> : <WifiOff size={18}/>}
      <strong>{status==='checking'?'Оновлюємо адреси…':!working?'Сервер не відповідає':vpn.length?'Адресу Radmin знайдено':'Адреси Radmin немає'}</strong>
      <button className="text-button" disabled={status==='checking'} onClick={()=>setAttempt(n=>n+1)}><RefreshCw size={14}/> Оновити</button>
    </div>
    {!working && status!=='checking' && <p>На комп’ютері хоста відкрийте <b>start.bat</b>. Звірте порт у вікні сервера й натисніть «Оновити».</p>}
    {working && !vpn.length && <p>Для гри через VPN запустіть Radmin VPN на хості, приєднайтеся до мережі друзів і натисніть «Оновити». Адреси нижче діють лише в локальній мережі.</p>}
    {working && <p>Код кімнати <b>{code}</b>. Надішліть друзям повне посилання разом із <b>http://</b> і портом <b>{port}</b>.</p>}
    {working && (vpn.length?vpn:addresses).map(item=><ShareLink key={item.url} label={item.vpn?'Гра через Radmin VPN':item.adapter} url={item.url+'/'+query} copy={copy}/>)}
    {host && <section className="host-help">
      <h3>Друзі не можуть зайти?</h3>
      <ol>
        <li><b>Залиште сервер відкритим.</b> На хості перевірте <a target="_blank" rel="noreferrer" href={'http://localhost:'+port+'/'}>localhost:{port}</a>. Якщо сторінка не відкривається, звірте порт у вікні запуску.</li>
        <li><b>Перевірте мережу.</b> Усі мають приєднатися до однієї мережі Radmin VPN. Попросіть друга клацнути правою кнопкою на імені хоста й вибрати «Ping».</li>
        <li><b>Перевірте доступ з ПК друга.</b> {vpn.length>0 && working ? 'Надішліть посилання нижче. Воно перевіряє сайт і з’єднання з грою окремо.' : 'Коли з’явиться адреса Radmin, тут буде посилання на перевірку.'}
        {working && vpn.map(item=><ShareLink key={item.url} label="Перевірка для друга" url={item.url+'/check.html'+query} copy={copy}/>)}</li>
      </ol>
      <details><summary>Навіть перевірка не відкривається</summary>
        <p>Звірте IP хоста в Radmin VPN та порт {port}. Друг має відкрити посилання у браузері через HTTP. Якщо адреса правильна, перевірте доступ для Node.js на хості.</p>
        <p>У «Безпеці Windows» відкрийте «Брандмауер і захист мережі» → «Дозволити роботу програми через брандмауер» → «Змінити параметри». Перевірте дозвіл для <b>Node.js JavaScript Runtime</b> у профілі мережі Radmin VPN. Вимикати брандмауер не потрібно.</p>
        {!!vpn.length && <p>Якщо Ping проходить, а сторінка не відкривається, попросіть друга виконати цю команду в PowerShell на його ПК.</p>}
        {working && vpn.map(item=><code key={item.url}>Test-NetConnection {new URL(item.url).hostname} -Port {port}</code>)}
        {!!vpn.length && <p>У PowerShell друга <b>TcpTestSucceeded : False</b> означає, що з’єднатися з портом не вдалося. Якщо результат True, звірте http:// і спробуйте інший браузер.</p>}
      </details>
    </section>}
  </div>
}
