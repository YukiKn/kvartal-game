import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Sticker } from 'lucide-react'
import { stickerIds, stickerLabels, type StickerId } from '../shared/community.ts'

const ink = '#13383a'
const paper = '#fff9e8'
const gold = '#ffbe42'
const red = '#fa6448'

function Smile(){
  return <g fill={ink} stroke="none">
    <ellipse cx="44" cy="39" rx="3" ry="4.5"/><ellipse cx="64" cy="39" rx="3" ry="4.5"/>
    <path d="M48 47q6 8 12 0" stroke={ink} strokeWidth="3" fill="none"/>
  </g>
}

const art = {
  tram:<>
    <path d="M54 19 42 10l12-6 12 6Z" fill="none"/>
    <rect x="26" y="16" width="56" height="52" rx="11" fill={red}/>
    <rect x="31" y="22" width="46" height="21" rx="5" fill="#a3e4e3"/>
    <path d="M54 23v19M27 48h54" fill="none"/>
    <g fill={paper}><circle cx="37" cy="55" r="4"/><circle cx="71" cy="55" r="4"/></g>
    <path d="M47 54q7 8 14 0" fill="none"/>
  </>,
  dice:<g transform="rotate(-14 54 37)">
    <path d="m24 24 17-13h34l10 11v33L70 68H34L24 57Z" fill={gold}/>
    <rect x="24" y="22" width="47" height="46" rx="9" fill={paper}/>
    <path d="m68 25 11-10" fill="none"/>
    <g fill={ink} stroke="none">{[[36,34],[59,34],[47,45],[36,56],[59,56],[78,33],[78,46]].map(([x,y])=><circle key={x+'-'+y} cx={x} cy={y} r="4.4"/>)}</g>
  </g>,
  clover:<>
    <path fill="#56ce8b" d="M54 17C39-2 17 15 33 36 9 50 34 77 54 56 74 77 98 50 75 36 91 15 69-2 54 17Z"/>
    <Smile/>
  </>,
  fire:<>
    <path fill={red} d="M49 68C21 64 20 37 34 22q0 11 7 13C38 19 55 17 53 5q18 9 16 27l7-11c16 25 7 49-27 47Z"/>
    <path fill={gold} stroke="none" d="M53 66q-25-4-12-23l5 8q0-13 10-19 1 12 9 17l4-6q9 20-16 23"/>
    <Smile/>
  </>,
  crown:<>
    <path fill={gold} d="m20 17 20 13L54 9l15 21 19-13-9 45H30Z"/>
    <path d="M29 54h51" fill="none"/>
    <g fill={red}><circle cx="20" cy="17" r="5"/><circle cx="54" cy="10" r="5"/><circle cx="88" cy="17" r="5"/></g>
    <Smile/>
  </>,
  cat:<>
    <path fill="#eda755" d="m25 37 2-25 18 10q9-2 18 0l18-10 2 25q9 29-29 29T25 37Z"/>
    <g fill={paper}><circle cx="42" cy="38" r="8"/><circle cx="66" cy="38" r="8"/></g>
    <path d="m19 46 13 2m-10 9 11-4m56-7-13 2m10 9-11-4" fill="none"/>
    <g fill={ink}><circle cx="43" cy="38" r="2"/><circle cx="65" cy="38" r="2"/><ellipse cx="54" cy="51" rx="4" ry="5"/></g>
  </>,
  ace:<>
    <rect x="24" y="13" width="42" height="55" rx="5" transform="rotate(-16 45 41)" fill="#61babc"/>
    <g transform="rotate(13 61 38)">
      <rect x="39" y="9" width="44" height="57" rx="5" fill={paper}/>
      <path fill={red} stroke="none" d="M61 30C45 15 36 37 61 51 86 37 77 15 61 30"/>
    </g>
  </>,
  trophy:<>
    <path fill="none" strokeWidth="6" d="M36 22H20q0 20 22 20m30-20h16q0 20-22 20"/>
    <path fill={gold} d="M31 13h46Q76 46 59 49v9l12 3v6H37v-6l12-3v-9Q32 46 31 13Z"/>
    <path d="m54 20 4 7 9 1-7 6 2 8-8-4-8 4 2-8-7-6 9-1Z" stroke="none" fill={ink}/>
  </>
}

function ChatSticker({id}:{id:StickerId}){
  return <svg className="chat-sticker" role="img" aria-label={'Наліпка «'+stickerLabels[id]+'»'} viewBox="0 0 108 94">
    <g transform="rotate(-5 54 47)" strokeLinejoin="round" strokeLinecap="round" stroke={ink} strokeWidth="3.5">
      {art[id]}
      <path d="M11 30v10m-5-5h10m79 6v11m-5-5.5h10" stroke={gold} strokeWidth="4"/>
      <text x="54" y="80" textAnchor="middle" fill={ink} stroke={paper} strokeWidth="8" paintOrder="stroke"
        fontFamily="Arial, sans-serif" fontSize="17" fontWeight="900" letterSpacing="-.45">{stickerLabels[id]}</text>
    </g>
  </svg>
}

export function MessageContent({sticker,text}:{sticker?:StickerId|null;text:string}){
  return sticker&&stickerIds.includes(sticker) ? <ChatSticker id={sticker}/> : text
}

export function StickerPicker({send,busy,floating=false}:{send:(id:StickerId)=>void;busy:boolean;floating?:boolean}){
  const [expanded,toggle]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  const menu=useRef<HTMLDivElement>(null)
  // The board console clips overflow, so its picker needs the browser's top layer.
  useLayoutEffect(()=>{
    const panel=menu.current
    const button=trigger.current
    if(!floating||!expanded||!panel||!button)return
    panel.showPopover?.()
    const place=()=>{
      const rect=button.getBoundingClientRect()
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,rect.right+44-panel.offsetWidth))+'px'
      panel.style.top=Math.max(8,Math.min(innerHeight-panel.offsetHeight-8,rect.top-panel.offsetHeight-8))+'px'
    }
    place()
    window.addEventListener('resize',place)
    window.addEventListener('scroll',place,true)
    return ()=>{
      window.removeEventListener('resize',place)
      window.removeEventListener('scroll',place,true)
    }
  },[floating,expanded])
  useEffect(()=>{
    if(!expanded)return
    function dismiss(event:Event){
      if(!root.current?.contains(event.target as Node))toggle(false)
    }
    document.addEventListener('pointerdown',dismiss)
    document.addEventListener('focusin',dismiss)
    return ()=>{
      document.removeEventListener('pointerdown',dismiss)
      document.removeEventListener('focusin',dismiss)
    }
  },[expanded])
  return <div ref={root} onKeyDown={event=>{
    if(expanded&&event.key==='Escape'){
      event.preventDefault()
      event.stopPropagation()
      toggle(false)
      trigger.current?.focus()
    }
  }}>
    <button ref={trigger} type="button" className="sticker-toggle" title="Наліпки" aria-label="Наліпки"
      aria-expanded={expanded} disabled={busy} onClick={()=>toggle(!expanded)}><Sticker size={22}/></button>
    {expanded&&<div ref={menu} popover={floating?"manual":undefined} className="sticker-picker" role="group" aria-label="Виберіть наліпку">
      {stickerIds.map(id=><button key={id} type="button" title={stickerLabels[id]} aria-label={'Надіслати наліпку «'+stickerLabels[id]+'»'}
        onClick={()=>{toggle(false);send(id)}}><ChatSticker id={id}/></button>)}
    </div>}
  </div>
}
