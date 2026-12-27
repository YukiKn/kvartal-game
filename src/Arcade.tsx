import { Avatar, Tags, SeatBadge } from './Badge.tsx'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { ArrowRight, Bomb, Gem, Check, ChevronDown, CircleHelp, Coins, CupSoda, Dice5, HandCoins, Layers, Link2, Crown, Users, Eye, LockKeyhole, Spade, Wallet, CircleDot } from 'lucide-react'
import { defaultArcadeRules, modeLabels, type ArcadeRules, type DurakView, type SoloView } from '../shared/protocol.ts'
import { isSoloMode } from '../shared/lobby.ts'
type SoloMode = 'miner' | 'cups'
import type { DurakAction } from '../server/durak.ts'
import { possibleRanks, madeCards } from '../shared/poker.ts'
import { colors } from '../shared/board.ts'
import { TokenIcon } from './Icons.tsx'
import type { CardGameView, PlayingCard, PublicRoom, PokerView } from '../shared/protocol.ts'
import type { PokerAction, BlackjackAction } from '../server/poker.ts'
import type { CardAction } from '../server/cardGames.ts'
import type { RouletteAction } from '../server/roulette.ts'
import type { CupsAction } from '../shared/cups.ts'
import { CupsShowcase, CupsTable } from './CupsGame.tsx'
import { RouletteTable, RouletteWheel } from './RouletteGame.tsx'
import { multiplier, cashOut, defencePair, blackjackValue, matches, orderDurakHand, pokerNames } from '../shared/cards.ts'
import type { DurakHandOrder } from '../shared/cards.ts'
import { Modal } from './Panels.tsx'
import { CardPrint, Cavern, Crystal, ScoreArc, CardFan } from './TableArt.tsx'
import { ModeArt } from './ModeArt.tsx'
import { useAnimatedNumber } from './useMotion.ts'
import './arcade.css'
import './tables.css'
import './durak.css'
import './card-room.css'
import './roulette.css'
import './cups.css'

export const modes = {
  board: ['Квартал', Dice5],
  durak: ['Дурень', Layers],
  poker: ['Покер', Spade],
  blackjack: ['Блекджек', Coins],
  miner: ['Мінер', Gem],
  roulette: ['Рулетка', CircleDot],
  cups: ['Стаканчики', CupSoda],
} as const
export type Mode = keyof typeof modes
type CardsMode = Exclude<Mode, 'board'>
export type CardAct = (action: CardAction) => Promise<boolean>
const titles = { poker: 'Техаський холдем', durak: 'Дурень', blackjack: 'Блекджек', miner: 'Мінер', roulette:'Європейська рулетка', cups: 'Три стаканчики' }
const rules = {
  poker: ['Зберіть найсильнішу п’ятірку з двох власних і п’яти спільних карт.', 'Грають від двох до шести людей. Знак D позначає дилера.', 'Чек пропускає хід без доплати, кол зрівнює ставку. Для рейзу вкажіть загальну ставку в цьому колі. Ол-ін ставить увесь залишок за столом. Пас завершує вашу участь у роздачі.', 'На хід є 60 секунд. Далі спрацьовує чек або пас. Після роздачі залишок і виграш повертаються на баланс. Для нової роздачі сядьте за стіл знову.'],
  durak: ['Грають 2–6 людей з однаковою ставкою. Першим атакує власник найменшого козиря.', 'Бийте старшою картою тієї ж масті або козирем. Козир можна побити лише старшим козирем.', 'Підкидайте за рангами на столі або пасуйте. Ліміт — шість карт і не більше, ніж у захисника на початку атаки.', 'Після відбою захисник атакує. Якщо забирає карти, пропускає хід. На рішення є 60 секунд.', 'Коли колода скінчиться, позбудьтеся карт. Останній із картами програє, решта ділять банк. Якщо після вичерпання колоди та сама позиція повториться тричі, буде нічия. За нічиєї ставки повертаються.'],
  blackjack: ['Зберіть більше очок за інших гравців, не перевищивши 21. Перший учасник задає ставку для всіх. Перша карта кожного суперника закрита до кінця роздачі.', 'Туз дає 1 або 11 очок. Валет, дама й король дають по 10. Блекджек із двох карт сильніший за 21 з трьох і більше.', 'Банк ділять найкращі руки. Якщо перебір у всіх, ставки повертаються. Через 60 секунд без дії гравець зупиняється.'],
  miner: ['Відкривайте клітинки без мін, щоб підвищити множник.', 'Натисніть «Забрати», щоб отримати ставку з множником. Сума округлюється вниз до цілої фішки.', 'Міна на будь-якому ході завершує раунд без виплати. Остання безпечна клітинка зараховує виграш автоматично.'],
  roulette: ['Ставте на будь-яке число, зелений 0, колір, парність або дюжину на європейському столі з 37 секторами.', 'Зелений нуль програє ставки на червоне, чорне, парність і дюжини, а ставка на 0 або «Зелений 0» виплачує 36× разом зі ставкою. Дюжина дає 3×, колір чи парність — 2×.', 'Колесо обертається автоматично за таймером незалежно від того, чи хтось встиг зробити ставку. Підтвердьте одну ставку до завершення відліку.'],
  cups: ['Під одним із трьох стаканчиків схована золота монетка «Кварталу». Гра відкривається одразу без лобі.', 'Зробіть ставку, простежте за перетасуванням і оберіть стаканчик. За вгаданий стаканчик ви отримуєте виплату 3× разом зі ставкою (чистий виграш 2×).', 'На старті доступно 1 000 фішок. Якщо баланс сягне нуля після раундів, його можна поповнити одним натисканням.'],
}
export function ArcadeRules({mode,settings=defaultArcadeRules}: {mode: Exclude<Mode, 'board'>;settings?:ArcadeRules}) {
  const lines=mode==='durak' ? [settings.durakDeck===24 ? rules.durak[0].replace('2–6','2–4') : rules.durak[0],rules.durak[1],
    settings.durakMode==='transfer'?'До першого відбиття захисник може перевести атаку картою того ж рангу, якщо наступний гравець має достатньо карт.':'Підкидайте карти того ж рангу, що вже лежить на столі, або пасуйте.',
    rules.durak[3],rules.durak[4],`Колода містить ${settings.durakDeck} ${settings.durakDeck===36?'карт':'карти'}.`+(settings.durakCheaters?' Шулер має до трьох спроб за роздачу. Після викриття цей прийом блокується до кінця роздачі.':' Шулерські ходи вимкнені.')]
    : mode==='poker' ? [rules.poker[0],rules.poker[1]+` Блайнди ${settings.pokerBlind} / ${settings.pokerBlind*2} фішок.`,...rules.poker.slice(2)]
    : mode==='blackjack' ? [...rules.blackjack,`У грі використовується ${settings.blackjackDecks} ${settings.blackjackDecks===1?'колода':settings.blackjackDecks===4?'колоди':'колод'}.`]
    : rules[mode]
  return <div className="club-rules"><h3>{titles[mode]}</h3>{lines.map(line => <p key={line}>{line}</p>)}</div>
}
export function ArcadeRuleFields({mode,rules,setRules}: {
  mode: CardsMode; rules: ArcadeRules; setRules:(rules:ArcadeRules)=>void
}) {
  if (mode==='roulette' || mode==='cups') return null
  return <fieldset className="creation-rules">
    <legend>{modes[mode][0]}</legend>
    {mode==='durak' && <>
      <label className="field">Розмір колоди
        <select value={rules.durakDeck} onChange={event=>setRules({...rules,durakDeck:Number(event.target.value) as ArcadeRules['durakDeck']})}>
          <option value={24}>24 карти · до 4 гравців</option>
          <option value={36}>36 карт · від шістки</option>
          <option value={52}>52 карти · повна колода</option>
        </select>
      </label>
      <fieldset className="attack-choice">
        <legend>Режим атаки</legend>
        <label><input type="radio" name="attack" checked={rules.durakMode==='throw-in'} onChange={()=>setRules({...rules,durakMode:'throw-in'})}/>Підкидний</label>
        <label><input type="radio" name="attack" checked={rules.durakMode==='transfer'} onChange={()=>setRules({...rules,durakMode:'transfer'})}/>Перевідний</label>
      </fieldset>
      <label className="check-line listing-choice"><input type="checkbox" checked={rules.durakCheaters} onChange={event=>setRules({...rules,durakCheaters:event.target.checked})}/>Дозволити шулерські ходи</label>
    </>}
    {mode==='poker' && <label className="field">Малий і великий блайнди
      <select value={rules.pokerBlind} onChange={event=>setRules({...rules,pokerBlind:Number(event.target.value) as ArcadeRules['pokerBlind']})}>
        <option value={1}>1 / 2 фішки</option><option value={2}>2 / 4 фішки</option><option value={5}>5 / 10 фішок</option>
      </select>
    </label>}
    {mode==='blackjack' && <label className="field">Кількість колод
      <select value={rules.blackjackDecks} onChange={event=>setRules({...rules,blackjackDecks:Number(event.target.value) as ArcadeRules['blackjackDecks']})}>
        <option value={1}>1 колода</option><option value={4}>4 колоди</option><option value={6}>6 колод</option>
      </select>
    </label>}
    {mode==='miner' && <label className="field">Початкова кількість мін
      <select value={rules.minerDefaultMines} onChange={event=>setRules({...rules,minerDefaultMines:Number(event.target.value) as ArcadeRules['minerDefaultMines']})}>
        <option value={1}>1 міна</option><option value={3}>3 міни</option><option value={5}>5 мін</option>
      </select>
    </label>}
  </fieldset>
}

export function ModeTabs({mode, change, turn}: {mode: Mode; change: (mode: Mode) => void; turn: boolean}) {
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!open) return
    const closeOutside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false)}
    const closeEscape=(event:KeyboardEvent)=>{
      if(event.key==='Escape') {
        setOpen(false)
        root.current?.querySelector('button')?.focus()
      }
    }
    root.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus()
    window.addEventListener('pointerdown',closeOutside)
    window.addEventListener('keydown',closeEscape)
    return()=>{window.removeEventListener('pointerdown',closeOutside);window.removeEventListener('keydown',closeEscape)}
  },[open])
  const [label,Icon]=modes[mode]
  return <div className="game-mode-picker" ref={root} onBlur={event=>{
    if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))setOpen(false)
  }}>
    <button type="button" className="game-mode-trigger" aria-expanded={open} aria-haspopup="menu" onClick={()=>setOpen(!open)}>
      <span>Режим</span><strong><Icon size={17}/>{label}{mode==='board'&&turn&&<i aria-label="Ваш хід"/>}</strong><ChevronDown size={16}/>
    </button>
    {open&&<div className="game-mode-menu" role="menu" aria-label="Оберіть режим гри" onKeyDown={event=>{
      const items=Array.from(event.currentTarget.querySelectorAll('button'))
      const index=items.indexOf(document.activeElement as HTMLButtonElement)
      const next:Record<string,number>={ArrowDown:index+1,ArrowRight:index+1,ArrowUp:index-1,ArrowLeft:index-1,Home:0,End:items.length-1}
      if(Object.hasOwn(next,event.key)) {
        event.preventDefault()
        items[(next[event.key]+items.length)%items.length].focus()
      }
    }}>{(Object.keys(modes) as Mode[]).filter(id => !isSoloMode(id)).map(id=>{
      const [name]=modes[id]
      return <button key={id} data-mode={id} type="button" role="menuitemradio" aria-checked={mode===id} onClick={()=>{change(id);setOpen(false);root.current?.querySelector('button')?.focus()}}>
        <img src={`/club/${id}.webp`} alt="" width="34" height="34"/><span>{name}</span>{id==='board'&&turn&&<i aria-label="Ваш хід"/>}{mode===id&&<Check size={16}/>}</button>
    })}</div>}
  </div>
}

const rankText = (rank: number) => ['J','Q','K','A'][rank - 11] ?? String(rank)
function Face({card,made}: {card?: PlayingCard;made?:boolean}) {
  if (!card) return <span className="pc back" role="img" aria-label="Закрита карта"/>
  const corner = <span aria-hidden="true">{rankText(card.rank)}<small>{card.suit}</small></span>
  return <span role="img" aria-label={rankText(card.rank)+card.suit} className={'pc' + (made?' made':'') + ('♥♦'.includes(card.suit) ? ' red' : '')}>{corner}<CardPrint card={card}/>{corner}</span>
}
type HandLayout='fan'|'row'|'compact'
// Keep a stable slot for the hole card, including in multi-deck blackjack.
function Hand({cards = [], hidden = 0, made}: {cards?:PlayingCard[];hidden?:number;made?:Set<PlayingCard>}) {
  const n=cards.length+hidden
  return <div className="pc-row dealt-hand" style={{'--cards':n,'--gaps':Math.max(1,n-1)} as CSSProperties}>
    {Array.from({length:n},(_,i)=>{
      const card=cards[i-hidden]
      const angle=(i-(n-1)/2)*Math.min(12,35/Math.max(1,n-1))
      return <div key={i} className="card-slot" style={{'--angle':angle+'deg','--arc':angle*angle*.035+'%', '--delay':Math.min(i,6)*55+'ms'} as CSSProperties}>
        <Face card={card} made={made?.has(card)}/>
      </div>
    })}
  </div>
}
function HandLayoutPicker({value,onChange}:{value:HandLayout;onChange:(layout:HandLayout)=>void}) {
  return <label className="hand-layout-picker"><span>Розкладка карт</span><select aria-label="Розкладка карт" value={value} onChange={event=>onChange(event.target.value as HandLayout)}><option value="fan">Віяло</option><option value="row">Ряд</option><option value="compact">Компактно</option></select></label>
}
function HandOrderPicker({value,onChange}:{value:DurakHandOrder;onChange:(order:DurakHandOrder)=>void}) {
  return <label className="hand-order-picker"><span>Порядок карт</span><select aria-label="Порядок карт" value={value} onChange={event=>onChange(event.target.value as DurakHandOrder)}>
    <option value="suit">За мастями</option><option value="rank">За старшинством</option><option value="dealt">Як отримані</option>
  </select></label>
}
function Showcase({mode}: {mode: CardsMode}) {
  if (mode==='miner') return <div className="jewel-art"><Crystal/><Crystal/><Crystal/></div>
  if (mode==='roulette') return <RouletteWheel/>
  if (mode==='cups') return <CupsShowcase/>
  return <CardFan mode={mode}/>
}
export function Preview({mode, help, settings}: {mode: CardsMode; help:()=>void; settings?:ArcadeRules}) {
  return <div key={mode} className={'felt preview felt-'+mode}>
    <ModeArt mode={mode}/>
    <div className="preview-copy">
      <h2>{titles[mode]}</h2>
      <p>{mode==='durak' && settings?.durakDeck===24 ? rules.durak[0].replace('2–6','2–4') : rules[mode][0]}</p>
      <button type="button" className="preview-rules" onClick={help}>Правила гри <ArrowRight size={16}/></button>
    </div>
  </div>
}

const examples = ['A♠ J♥ 9♦ 6♣ 2♠','Q♠ Q♥ 9♦ 6♣ 2♠','K♠ K♥ 8♣ 8♦ 3♠','7♦ 7♠ 7♥ K♣ 2♠','9♠ 8♥ 7♦ 6♣ 5♠',
  'A♦ J♦ 8♦ 4♦ 2♦','9♣ 9♦ 9♥ 5♠ 5♥','K♠ K♥ K♦ K♣ 2♣','9♥ 8♥ 7♥ 6♥ 5♥','A♠ K♠ Q♠ J♠ 10♠']
const descriptions = ['Без іншої комбінації','Дві одного рангу','Дві різні пари','Три одного рангу','П’ять рангів поспіль','П’ять однієї масті','Трійка й пара','Чотири одного рангу','Стріт однієї масті','Від 10 до туза однієї масті']
function Guide({h,you}: {h?:LiveHand;you:string|null}) {
  const me=h?.seats.find(p=>p.id===you)
  const rank=me?.rank
  const next=useMemo(()=>me && h?.deadline && !me.folded ? possibleRanks([...me.hand,...h.board]) : new Set<number>(),[h,me])
  return <aside className="club-aside guide">
    {me && <div className="guide-key"><LockKeyhole size={13}/> Лише ви бачите свою руку
      {!!next.size && <span>◆ Можливо з наступною картою</span>}</div>}
    {examples.map((example,i) => <div key={i} aria-current={i === rank} className={'poker-combo'+(i === rank ? ' current' : '')}>
      <div><strong>{pokerNames[i]} {next.has(i) && <em aria-label="Можливо з наступною картою">◆</em>} {i === rank && <Check size={14} aria-label="Ваша комбінація"/>}</strong><small>{descriptions[i]}</small></div>
      <span>{example.split(' ').map(card => <b key={card} className={/[♥♦]/.test(card)?'red':''}>{card.slice(0,-1)}<i>{card.slice(-1)}</i></b>)}</span>
    </div>).reverse()}</aside>
}
function Roster({room,you,mode,openProfile}:{room:PublicRoom;you:string|null;mode:Mode;openProfile?:(id:string)=>void}) {
  return <section className="club-roster" aria-label="Лобі">
    <strong><Users size={16}/> Лобі · {room.players.filter(p=>p.online).length}/{room.players.filter(p=>!p.withdrawn).length}</strong>
    {room.players.filter(p=>!p.withdrawn).map(p=><div key={p.id} className={!p.online?'away':p.modes.includes(mode)?'here':''}>
      <span style={{color:colors[p.color]}}>{p.badge?.profileId&&openProfile?<Avatar profile={p.badge} onClick={()=>openProfile(p.badge!.profileId!)} label={'Відкрити профіль '+p.name}/>:p.badge?<Avatar profile={p.badge}/>:<TokenIcon token={p.token} size={19}/>}</span>
      <div><b>{p.name}{you===p.id && ' · Ви'} {p.id===room.host && <Crown size={12} aria-label="Організатор"/>}</b>
      <Tags badge={p.badge}/><small>{p.online?p.modes.map(id=>modeLabels[id]).join(' / '):'Поза мережею'}</small></div>
    </div>)}
    {room.viewers.map((v,i)=><div key={i} className="viewer"><span><Eye size={15}/></span><div><b>{v.name}</b><small>Глядач · {modeLabels[v.mode]}</small></div></div>)}
  </section>
}

// Measure the old hand before the next move. The server only sends the
// local player's cards, so other moves start at the previous active seat.
function useTrickMotion(revision:string,layout:HandLayout,order:DurakHandOrder,width:number) {
  const center=useRef<HTMLDivElement>(null)
  const previous=useRef<{cards:Set<string>; hand:Map<string,DOMRect>; width:number; rival?:DOMRect}|undefined>(undefined)
  useLayoutEffect(()=>{
    const node=center.current
    const felt=node?.parentElement
    if(!node || !felt || matchMedia('(prefers-reduced-motion: reduce)').matches){
      previous.current=undefined
      return
    }
    const cards=new Set<string>()
    const last=previous.current
    node.querySelectorAll<HTMLElement>('.trick-pairs .pc').forEach(el=>{
      const key=el.getAttribute('aria-label')!
      cards.add(key)
      if(!last || last.cards.has(key))return
      const from=last.hand.get(key)??last.rival
      if(!from)return
      const to=el.getBoundingClientRect()
      const x=from.left+from.width/2-to.left-to.width/2
      const y=from.top+from.height/2-to.top-to.height/2
      el.animate([
        {translate:x+'px '+y+'px',scale:last.hand.has(key)?1.26:.68,rotate:(x>0?14:-14)+'deg'},
        {translate:'0 0',scale:1,rotate:'0deg'}
      ],{duration:310,easing:'cubic-bezier(.21,.78,.23,1)'})
    })
    const hand=new Map<string,DOMRect>()
    // Measure once, then slide retained cards into the gaps after a move or sort.
    const buttons=Array.from(felt.querySelectorAll<HTMLButtonElement>('.playable button'))
    const moves: {button:HTMLButtonElement;dx:number;dy:number}[]=[]
    for (const button of buttons) {
      const key=button.getAttribute('aria-label')!
      const rect=button.getBoundingClientRect()
      hand.set(key,rect)
      const before=last?.width===width ? last.hand.get(key) : undefined
      if(!before) continue
      const dx=before.left-rect.left, dy=before.top-rect.top
      if(Math.abs(dx)+Math.abs(dy)>2) moves.push({button,dx,dy})
    }
    for (const {button,dx,dy} of moves) {
      button.animate([{translate:`${dx}px ${dy}px`},{translate:'0 0'}],
        {duration:235,easing:'cubic-bezier(.2,.78,.28,1)'})
    }
    previous.current={cards,hand,width,rival:felt.querySelector('.rival.acting .rival-cards')?.getBoundingClientRect()}
  },[revision,layout,order,width])
  return center
}

type DurakRound = NonNullable<DurakView['hand']>
function DurakField({room,h,you,send,busy,layout,changeLayout,cardOrder,changeCardOrder,offset,openProfile}:{room:PublicRoom;h:DurakRound;you:string|null;send:PokerProps['send'];busy:boolean;layout:HandLayout;changeLayout:(v:HandLayout)=>void;cardOrder:DurakHandOrder;changeCardOrder:(v:DurakHandOrder)=>void;offset:number;openProfile?:(id:string)=>void}) {
  const me=h.seats.find(p=>p.id===you)
  const mine=!!me && me===h.seats[h.turn] && !h.checking && !!h.deadline
  const defending=h.turn===h.defender
  const hand=me?orderDurakHand(me.hand,h.trump,cardOrder):[]
  const tray=useRef<HTMLDivElement>(null)
  const [trayWidth,setTrayWidth]=useState(0)
  useEffect(()=>{
    const node=tray.current
    if(!node) return
    const observer=new ResizeObserver(([entry])=>setTrayWidth(entry.contentRect.width))
    observer.observe(node)
    return ()=>observer.disconnect()
  },[me?.id])
  // Keep a readable corner on each card. The straight row scrolls by choice.
  const split=layout!=='row' && trayWidth>0 && hand.length>Math.max(8,Math.floor((trayWidth-110)/32)+1)
  const mid=Math.ceil(hand.length/2)
  const rows=split?[hand.slice(0,mid),hand.slice(mid)]:[hand]
  const center=useTrickMotion(h.revision,layout,cardOrder,trayWidth)
  const [choice,setChoice]=useState<{revision:string;index:number;card:PlayingCard;cheat:boolean}>()
  const pending=mine && choice?.revision===h.revision ? choice : undefined
  const open=h.piles.filter(pair=>pair.length===1)
  const opponents=h.seats.filter(p=>p!==me)
  return <>
    <div className="rivals">{opponents.map(p=>{
      const i=h.seats.indexOf(p)
      const role=!h.deadline ? p.payout ? '+'+fmt(p.payout) : 'Програш' : !p.count && !h.deckCount?'Без карт':i===h.defender?h.taking?'Бере':'Захист':i===h.attacker?'Атака':'Підкидає'
      return <div key={p.id} className={'rival'+(h.turn===i?' acting':'')}>
        <div className="rival-cards"><Hand hidden={Math.min(p.count,6)}/><b aria-label={'Карт у руці · '+p.count}>{p.count}</b></div>
        <SeatBadge name={p.name} badge={room.players.find(player=>player.id===p.id)?.badge} onProfile={openProfile}/><strong title={p.name}>{p.name}</strong><small>{role}</small>
      </div>
    })}</div>
    <div className="durak-center" ref={center}>
      <div className="stock"><div className="draw-stack">{h.deckCount>1 && <Face/>}
        {h.bottom ? <Face card={h.bottom}/> : <span className="pc slot">{h.trump}</span>}</div>
        <b>Козир {h.trump} · {h.deckCount}</b></div>
      <div className="trick-pairs">{h.piles.length ? h.piles.map(pair=><div className="durak-pair" key={pair[0].rank+pair[0].suit}>
        {pair.map(card=>{
          const mayChallenge=!!you && h.cheaters && !!h.deadline && h.seats.some(seat=>seat.id===you && seat.count>0)
          return mayChallenge
            ? <button className="table-card-challenge" type="button" key={card.rank+card.suit} aria-label={'Перевірити карту '+rankText(card.rank)+card.suit} title="Перевірити цю карту"
                disabled={busy} onClick={()=>void send({type:'challenge',revision:h.revision,card})}><Face card={card}/></button>
            : <Face key={card.rank+card.suit} card={card}/>
        })}</div>) :
        <span>{h.deadline ? mine?'Виберіть карту':h.seats[h.attacker].name+' атакує':'Партію завершено'}</span>}</div>
      <div className="stock discard"><div className="discard-stack">
        {h.discardCount ? Array.from({length:Math.min(5,h.discardCount)},(_,i)=>
          <div key={h.discardCount+'-'+i} style={{transform:'translateY('+(-i*1.6)+'px) rotate('+[5,-8,9,-4,3][i]+'deg)'}}><Face/></div>) : <span className="pc slot" aria-hidden="true"/>}
        </div><b>Відбій · {h.discardCount}</b></div>
    </div>
    <div className="durak-action-rail">
      {pending ? <div className="club-actions">
        {h.deadline && <PokerTimer until={h.deadline} offset={offset}/>}
        {!pending.cheat && <button className="button secondary" disabled={busy} onClick={()=>void send({type:'play',index:pending.index,revision:h.revision})}>Відбити</button>}
        <button className="button primary" disabled={busy} onClick={()=>void send({type:pending.cheat?'cheat':'transfer',index:pending.index,revision:h.revision})}>
          {pending.cheat?'Зіграти як шулер':'Перевести'}</button>
        <button className="cancel-move" onClick={()=>setChoice(undefined)}>Скасувати</button>
      </div> : <DurakDock h={h} you={you} send={send} busy={busy} offset={offset}/>}
    </div>
    {me && <div ref={tray} className={'durak-self'+(split?' split-hand':'')}>
      {rows.map((row,line)=><div key={line} className={'playable spread-'+layout} style={{'--intervals':Math.max(row.length-1,1)} as CSSProperties}>
        {row.map(({card,index},position)=>{
          const valid=mine && (defending ? !!defencePair(card,h.piles,h.trump) : !h.piles.length || matches(card,h.piles))
          const transfer=mine && defending && h.mode==='transfer' && h.piles.length<6 && h.piles.every(pair=>pair.length===1) && matches(card,open)
          const cheat=mine && !!h.cheaters && !valid && !transfer && !h.cheatBlocked?.includes(me.id) && (h.cheatUses?.[me.id] ?? 0)<3
          const fan=(position-(row.length-1)/2)*Math.min(4,(split?12:22)/Math.max(1,row.length-1))
          return <button key={card.rank+card.suit} disabled={busy || (!valid && !transfer && !cheat)} onClick={()=>{
            if (cheat || (valid && transfer)) return setChoice({revision:h.revision,index,card,cheat})
            setChoice(undefined)
            void send({type:transfer?'transfer':'play',index,revision:h.revision})
          }} style={{'--delay':Math.min(position,6)*48+'ms','--angle':fan+'deg','--lift':(fan*fan/100)+'em'} as CSSProperties}
          aria-label={rankText(card.rank)+card.suit}><Face card={card}/></button>
        })}
      </div>)}
      <div className="hand-bar">
        <SeatBadge name={me.name} badge={room.players.find(player=>player.id===me.id)?.badge} onProfile={openProfile}/><strong>Ви · {me.count}{me.payout?' · +'+fmt(me.payout):''}</strong>
        <HandLayoutPicker value={layout} onChange={changeLayout}/><HandOrderPicker value={cardOrder} onChange={changeCardOrder}/>
      </div>
    </div>}
  </>
}
function DurakDock({h,you,send,busy,offset}:{h:DurakRound;you:string|null;send:PokerProps['send'];busy:boolean;offset:number}) {
  const current=h.seats[h.turn]
  const mine=!!h.deadline && current?.id===you && !h.checking
  const defending=h.turn===h.defender
  return <>
    <div className="club-status" role="status">{!h.checking && h.message}
      {h.deadline && !h.checking && <b>{mine?'Ваш хід':'Ходить '+current.name} · <PokerTimer until={h.deadline} offset={offset}/></b>}
      {!!h.cheatBlocked?.includes(you ?? '') && <small>Вас викрили. Шулерство вимкнене до кінця роздачі.</small>}
    </div>
    {mine && (defending || !!h.piles.length) && <div className="club-actions">
      {defending ? <button className="button secondary" disabled={busy} onClick={()=>void send({type:'take',revision:h.revision})}>Забрати карти</button>
        : !!h.piles.length && <button className="button primary" disabled={busy} onClick={()=>void send({type:'pass',revision:h.revision})}>{h.taking || h.seats.length>2?'Пас':'Бито'}</button>}
    </div>}
  </>
}

type PokerProps = {bj:boolean;isDurak:boolean;durak?:DurakView; room:PublicRoom; you:string|null; table?:PokerView; balance:number; busy:boolean; offset:number
  send:(a:PokerAction|BlackjackAction|DurakAction|RouletteAction|CupsAction)=>Promise<boolean>; error:string; invite:()=>void; grant:()=>void;layout:HandLayout;changeLayout:(v:HandLayout)=>void;cardOrder:DurakHandOrder;changeCardOrder:(v:DurakHandOrder)=>void;openProfile?:(id:string)=>void}
type LiveHand = NonNullable<PokerView['hand']>

function PokerTimer({until,offset}:{until:number;offset:number}) {
  const [now,setNow] = useState(Date.now)
  useEffect(()=>{
    const timer = setInterval(()=>setNow(Date.now()),250)
    return ()=>clearInterval(timer)
  },[])
  const seconds = Math.max(0,Math.ceil((until-now-offset)/1000))
  return <span className={seconds<=10?'urgent-poker':''}>{seconds} с</span>
}
function Moves({hand:h,send,busy}:{hand:LiveHand;send:PokerProps['send'];busy:boolean}) {
  const p = h.seats[h.turn]
  const max = p.street+p.stack
  const min = Math.min(max,h.price+h.minRaise)
  const due = Math.min(p.stack,h.price-p.street)
  const [amount,setAmount] = useState(String(min))
  const validRaise=Number.isInteger(Number(amount)) && Number(amount)>=min && Number(amount)<=max
  const move = (move:'check'|'fold'|'call'|'allIn')=>void send({type:'move',move,revision:h.revision})
  return <div className="moves">
    {h.canRaise && min < max && <form onSubmit={e=>{e.preventDefault();void send({type:'raise',to:Number(amount),revision:h.revision})}}>
      <label>{h.price?'Рейз до':'Ставка'} <input type="number" min={min} max={max} required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <input aria-label="Розмір ставки" type="range" min={min} max={max} value={Math.max(min,Number(amount))} onChange={e=>setAmount(e.target.value)}/>
      <button className="button primary" disabled={busy||!validRaise}>{h.price?'Підвищити':'Поставити'}{validRaise?' · '+fmt(Number(amount)):''}</button>
    </form>}
    <div className="club-actions">
      <button className="button secondary" disabled={busy} onClick={()=>move('fold')}>Пас</button>
      <button className="button primary" disabled={busy} onClick={()=>move(due?'call':'check')}>{due ? (due===p.stack ? 'Кол ол-ін ' : 'Кол ')+fmt(due) : 'Чек'}</button>
      {h.canRaise && <button className="button secondary" disabled={busy} onClick={()=>move('allIn')}>Ол-ін · {fmt(p.stack)}</button>}
    </div>
  </div>
}

function SharedTable({bj,isDurak,durak,room,you,table,balance,busy,offset,send,error,invite,grant,layout,changeLayout,cardOrder,changeCardOrder,openProfile}:PokerProps) {
  const arcId = useId()
  const equal=bj || isDurak
  const dh=isDurak?durak?.hand:undefined
  const waiting = (isDurak?durak:table)?.waiting ?? []
  const h = table?.hand
  // A new deal can replace a completed hand directly. Remount once per deal,
  // keeping card positions stable through turns and socket updates.
  const live=Boolean((dh??h)?.deadline)
  const [deal,setDeal]=useState({live,number:0})
  if(deal.live!==live)setDeal({live,number:deal.number+Number(live)})
  const me = h?.seats.find(p=>p.id===you)
  const made = !bj && me && !me.folded && h ? madeCards([...me.hand,...h.board]) : undefined
  const joined = waiting.some(w=>w.id===you)
  const online = (id:string)=>room.players.find(p=>p.id===id)?.online
  const capacity = Math.min(room.rules.maxPlayers, isDurak && room.arcadeRules?.durakDeck===24 ? 4 : 6)
  const ready = waiting.filter(p=>online(p.id)).length
  const [buy,setBuy] = useState<string>()
  const max = Math.min(balance,100000)
  const fixed = equal && waiting.length>0
  const minBuy = equal ? 1 : 2
  const value = fixed ? String(waiting[0].buy) : buy ?? String(Math.min(equal?10:100,max))
  const parsedBuy = Number(value)
  const validBuy = value.trim()!=='' && Number.isSafeInteger(parsedBuy) && parsedBuy>=minBuy && parsedBuy<=max
  const turn = h?.seats[h.turn]
  const host = room.host===you
  const opponents = h?.seats.filter(p=>p!==me) ?? []
  const pot = h?.seats.reduce((sum,p)=>sum+p.total,0) ?? 0
  return <div className="club-play">
    <section key={deal.number} className={'felt multiplayer '+(h?'in-hand ':'')+(isDurak?dh?'felt-durak dealt':'felt-durak':bj?'felt-blackjack':'felt-poker holdem')}>
      {bj && <svg viewBox="0 0 900 390" preserveAspectRatio="none" className="table-lettering" aria-hidden="true">
        <defs><path id={arcId} d="M92 124 C180 400 720 400 808 124"/></defs>
        <path d="M82 130 C178 412 722 412 818 130" fill="none" stroke="currentColor" strokeWidth="2"/>
        <text fill="currentColor" textAnchor="middle" fontSize="16" letterSpacing="3">
          <textPath href={`#${arcId}`} startOffset="19%">БЛЕКДЖЕК</textPath>
          <textPath href={`#${arcId}`} startOffset="81%">КВАРТАЛ</textPath>
        </text>
      </svg>}
      {dh ? <DurakField room={room} h={dh} you={you} busy={busy} send={send} layout={layout} changeLayout={changeLayout} cardOrder={cardOrder} changeCardOrder={changeCardOrder} offset={offset} openProfile={openProfile}/> : !h ? <><Showcase mode={isDurak?'durak':bj?'blackjack':'poker'}/><h2>{isDurak?'Дурень':bj?'Блекджек':'Покер'} із друзями</h2>
        <p>{capacity === 2 ? '2' : '2–' + capacity} {capacity <= 4 ? 'гравці' : 'гравців'} · {equal?'Спільний банк':`Блайнди ${room.arcadeRules?.pokerBlind ?? 1} / ${(room.arcadeRules?.pokerBlind ?? 1)*2} ◎`}</p>
        <button className="invite-poker" onClick={invite}><Link2 size={16}/> Запросити друзів · {room.code}</button>
      </> : <>
        <div className="opponents">{opponents.map(p=><div key={p.id} className={'p-seat'+(turn===p?' acting':'')+(p.folded?' folded':'')+(p.payout?' paid':'')}>
          <SeatBadge name={p.name} badge={room.players.find(player=>player.id===p.id)?.badge} onProfile={openProfile}/><strong>{!bj && p===h.seats[h.button] && <i>D</i>} {p.name}{!online(p.id) && ' · офлайн'}</strong>
          {bj ? <Hand cards={p.hand} hidden={Number(!h.showdown)}/> : <Hand hidden={p.folded?0:2}/>}
          {!bj && !!p.street && <span key={p.street} className="seat-bet"><i/>{fmt(p.street)}</span>}
          <b>{bj ? blackjackValue(p.hand)+(h.showdown?' оч.':' + ?') : fmt(h.deadline?p.stack:p.stack+p.payout)}</b>
          <small>{p.folded?'Пас':p.payout?'+'+fmt(p.payout):p.action || (p.stack?'Очікує':'Ол-ін')}</small>
        </div>)}</div>
        <div className="community">
          <strong key={pot}><span className="pot-chips" aria-hidden="true"><i/><i/><i/></span>Банк {fmt(pot)}</strong>
          {bj ? me && <ScoreArc value={blackjackValue(me.hand)}/> : <><div className="pc-row">{h.board.map(card=><Face key={card.rank+card.suit} card={card} made={made?.has(card)}/>)}{Array.from({length:5-h.revealed},(_,i)=><span key={i} className="pc slot" aria-hidden="true"/>)}</div>
          <div className="streets">{['Префлоп','Флоп','Терн','Ривер'].map((name,i)=>
            <span key={name} aria-current={h.revealed===[0,3,4,5][i]?'step':undefined} className={h.revealed>=[0,3,4,5][i]?'dealt':''}>{name}</span>)}</div></>}
        </div>
        {me && <div className={'seat my-seat'+(turn===me?' acting':'')+(me.payout?' paid':'')}><Hand cards={me.hand} made={made}/><SeatBadge name={me.name} badge={room.players.find(player=>player.id===me.id)?.badge} onProfile={openProfile}/>
          {bj ? <small>{h.deadline ? turn===me?'Ваші карти':me.action || 'Ви' : 'Виплата '+fmt(me.payout)}</small> : <small>{h.seats[h.button]===me&&<><i className="dealer-mark" aria-label="Дилер">D</i> </>}Ви · {me.folded?'Пас':pokerNames[me.rank!]} · {h.deadline?'Стек '+fmt(me.stack):'Повернуто '+fmt(me.stack+me.payout)}</small>}
        </div>}
      </>}
    </section>
    <div className="club-dock poker-dock">
      {error && <div className="inline-error" role="alert">{error}</div>}
      {h && <div className="club-status" role="status"><span key={h.message}>{h.message}</span>
        {h.deadline && turn && <b>{turn===me?'Ваш хід':'Ходить '+turn.name} · <PokerTimer until={h.deadline} offset={offset}/></b>}
      </div>}
      {dh?.deadline ? null : h?.deadline ? <>
        {me && !bj && h.price>0 && <div className="street-info">Ваша ставка {fmt(me.street)} · Поточна {fmt(h.price)}</div>}
        {me===turn && (bj ? <div className="club-actions">
          <button className="button secondary" disabled={busy} onClick={()=>void send({type:'stop',revision:h.revision})}>Зупинитися</button>
          <button className="button primary" disabled={busy} onClick={()=>void send({type:'hit',revision:h.revision})}>Взяти карту</button>
        </div> : <Moves key={h.revision} hand={h} busy={busy} send={send}/>)}
        {!me && <p>Можна сісти за стіл після цієї роздачі.</p>}
      </> : <>
        <div className="waiting"><b>{h || dh?'Наступна роздача':'За столом'} · {ready}/{capacity}</b>
          {waiting.map(p=><span key={p.id} className={'waiting-seat'+(!online(p.id)?' is-offline':'')}>
            <i className="seat-dot" aria-hidden="true"/>
            <em>{room.players.find(player=>player.id===p.id)?.name}</em>
            <strong>{fmt(p.buy)}</strong>
            {!online(p.id)&&<small>офлайн</small>}
          </span>)}
          {!waiting.length && !equal && h && <span className="waiting-meta">Блайнди {room.arcadeRules?.pokerBlind ?? 1} / {(room.arcadeRules?.pokerBlind ?? 1)*2} ◎</span>}
        </div>
        {!you ? <p>Ви спостерігаєте за столом.</p> : joined ?
          <div className="club-actions"><button className="button secondary" disabled={busy} onClick={()=>void send({type:'stand'})}>Встати зі столу</button>
            {ready<2 && <button className="button primary" onClick={invite}>Запросити друзів</button>}</div>
          : waiting.length>=capacity ? <p>Усі місця за столом зайняті.</p>
          : balance<(fixed?Number(value):minBuy) ? <div className="empty-wallet">{host?<button className="button primary" onClick={grant}>Поповнити баланс</button>:'Попросіть організатора видати вам фішки.'}</div>
          : <form className="buy-in" onSubmit={e=>{e.preventDefault();if(validBuy)void send({type:'sit',buy:parsedBuy})}}>
            <label>{equal?'Ставка':'Взяти за стіл'} <input type="number" inputMode="numeric" readOnly={fixed} required min={minBuy} max={max} value={value} onChange={e=>setBuy(e.target.value)}/></label>
            {!fixed && <div className="buy-in-presets" role="group" aria-label="Швидкий вибір суми">
              {[10,50,100].map(preset=><button key={preset} type="button" className="quick" aria-pressed={validBuy && parsedBuy===preset} disabled={busy || preset>max} onClick={()=>setBuy(String(preset))}>{preset}</button>)}
              <button type="button" className="quick" aria-pressed={validBuy && max>0 && parsedBuy===max} disabled={busy || max<minBuy} onClick={()=>setBuy(String(max))}>Макс.</button>
            </div>}
            <button className="button primary" disabled={busy || !validBuy}>Сісти за стіл</button>
          </form>}
        {(joined || host) && ready>=2 && <button className="button primary" disabled={busy} onClick={()=>void send({type:'deal'})}>Почати роздачу <ArrowRight size={17}/></button>}
      </>}
    </div>
  </div>
}

type Props = {chat:ReactNode;durak?:DurakView;table?:PokerView; offset:number; send:PokerProps['send']; mode: CardsMode; room: PublicRoom; you: string | null; game?: CardGameView; balances?: Record<string,number>
  openProfile?:(id:string)=>void
  pending: boolean; act: CardAct; invite: () => void; error: string; clear: () => void}
const fmt = (n: number) => n.toLocaleString('uk-UA') + ' ◎'
function AnimatedClubBalance({ balance, loaded = true, resetKey }: { balance: number; loaded?: boolean; resetKey: string }) {
  const { displayValue, delta, trend, pulseKey } = useAnimatedNumber(balance, { duration: 400, resetKey })
  return <strong className={`club-balance${trend ? ' is-' + trend : ''}`} aria-label={'Баланс · ' + fmt(balance)}>
    <Wallet size={16} aria-hidden="true" />
    <span>{loaded ? fmt(displayValue) : '…'}</span>
    {loaded && trend && delta !== 0 && <em key={pulseKey} className={`balance-delta is-${trend}`} aria-hidden="true">
      {delta > 0 ? '+' : '−'}{fmt(Math.abs(delta))}
    </em>}
  </strong>
}

export function Arcade({chat,durak,table,offset,send,mode, room, you, game = {balance:0}, balances, pending, act, invite, error, clear,openProfile}: Props) {
  const [wallet, setWallet] = useState(false)
  const [target, setTarget] = useState(you ?? '')
  const [amount, setAmount] = useState('100')
  const [receipt, setReceipt] = useState('')
  const [layout,setLayout]=useState<HandLayout>(()=>{
    const saved=localStorage.getItem('kvartal-hand-layout')
    return saved==='row'||saved==='compact'?saved:'fan'
  })
  const changeLayout=(next:HandLayout)=>{setLayout(next);localStorage.setItem('kvartal-hand-layout',next)}
  const [cardOrder,setCardOrder]=useState<DurakHandOrder>(()=>{
    const saved=localStorage.getItem('kvartal-durak-hand-order')
    return saved==='rank'||saved==='dealt'?saved:'suit'
  })
  const changeCardOrder=(next:DurakHandOrder)=>{setCardOrder(next);localStorage.setItem('kvartal-durak-hand-order',next)}
  const host = room.host === you
  const recipient = room.players.find(p=>p.id === target && !p.withdrawn)
  const balance = game.balance
  const playing=Boolean((mode==='durak'?durak?.hand:table?.hand)?.deadline)
  const [showGuide,setShowGuide]=useState(false)
  const [showPlayers,setShowPlayers]=useState(false)
  const transfer=(playing?durak?.hand?.mode:room.arcadeRules?.durakMode)==='transfer'
  const grant = () => {clear(); setReceipt(''); setWallet(true)}
  return <>
    <header className={'club-head'+(playing?' round-head':'')}><h1>{mode==='durak'?(transfer?'Перевідний':'Підкидний')+(playing?'':' дурень'):titles[mode]}</h1>
      <button className="club-invite" onClick={invite} title="Запросити друзів"><Link2 size={16}/> {room.code}</button>
      {chat}
      {playing && <button type="button" className="club-invite" aria-label="Гравці лобі" title="Гравці лобі" aria-expanded={showPlayers} onClick={()=>setShowPlayers(v=>!v)}><Users size={16}/>{room.players.filter(p=>p.online).length}</button>}
      {mode==='poker' && <button type="button" className="club-invite combos-toggle" aria-label="Комбінації" title="Комбінації" onClick={()=>setShowGuide(true)}><Spade size={16}/><span>Комбінації</span></button>}
      {you && <AnimatedClubBalance balance={balance} resetKey={`${room.code}:${you}`} />}
      {host && <button className="button secondary" onClick={grant} title="Видати фішки" aria-label="Видати фішки"><HandCoins size={17}/><span>Видати фішки</span></button>}
    </header>
    {(!playing || showPlayers) && <Roster room={room} you={you} mode={mode} openProfile={openProfile}/>}
    <div className={'club-layout'+(mode!=='miner'?' card-layout':'')+(mode==='durak'?' durak-layout':'')}>{mode==='miner' ? <Miner key={room.arcadeRules?.minerDefaultMines} defaultMines={room.arcadeRules?.minerDefaultMines ?? 3} game={game} act={act} pending={pending} you={you} error={wallet?'':error} host={host} grant={grant}/> : mode==='roulette' ? <RouletteTable room={room} balance={balance} you={you} host={host} grant={grant} pending={pending} error={wallet?'':error} offset={offset} send={send}/> : mode==='cups' ? <CupsTable room={room} game={game} you={you} host={host} grant={grant} pending={pending} error={wallet?'':error} send={action=>send(action)}/> :
      <SharedTable isDurak={mode==='durak'} durak={durak} bj={mode==='blackjack'} room={room} you={you} table={table} balance={balance} busy={pending} openProfile={openProfile}
      offset={offset} send={send} error={wallet?'':error} invite={invite} grant={grant} layout={layout} changeLayout={changeLayout} cardOrder={cardOrder} changeCardOrder={changeCardOrder}/>}
    </div>
    {showGuide && <Modal title="Комбінації" close={()=>setShowGuide(false)}><Guide h={table?.hand} you={you}/></Modal>}
    {wallet && host && <Modal title="Видати фішки" close={()=>{clear(); setWallet(false)}}>
      <form className="club-wallet" onSubmit={async e=>{
        e.preventDefault()
        if (recipient && await act({type:'grant',revision:room.grantRevision ?? 0,to:recipient.id,amount:Number(amount)})) setReceipt(recipient.name+' отримує '+fmt(Number(amount)))
      }}>
        <label className="field">Гравець<select required value={target} onChange={e=>{setTarget(e.target.value); setReceipt('')}}>
          {room.players.filter(p=>!p.withdrawn).map(p=><option key={p.id} value={p.id}>{p.name}{p.id===you?' (ви)':''} · {fmt(balances?.[p.id] ?? 0)}</option>)}
        </select></label>
        <label className="field">Кількість фішок<input required min={1} max={100000} type="number" value={amount} onChange={e=>{setReceipt('');setAmount(e.target.value)}}/></label>
        {error && <div className="inline-error">{error}</div>}
        {receipt && <p role="status"><Check size={17}/> {receipt}</p>}
        <button className="button primary" disabled={pending || !recipient}>Видати {fmt(Number(amount))}</button>
      </form></Modal>}
  </>
}

const MINER_QUICK_BETS = [10, 25, 50] as const
const MINER_MINE_OPTIONS = [1, 2, 3, 4, 5] as const

function Miner({game,act,pending,you,error,host,grant,defaultMines}: {game:CardGameView;act:CardAct;pending:boolean;you:string|null;error:string;host:boolean;grant:()=>void;defaultMines:number}) {
  const betInputId = useId()
  const m = game.miner
  const playing = m?.status==='playing'
  const [bet,setBet] = useState(String(Math.min(game.balance || 10,10)))
  const [count,setCount] = useState(m?.count ?? defaultMines)
  const submittingRef = useRef(false)
  const runMiner = (action: CardAction) => {
    if (pending || submittingRef.current) return
    submittingRef.current = true
    void act(action).finally(() => { submittingRef.current = false })
  }
  const activeMines = m?.count ?? count
  const safeTotal = 25 - activeMines
  const n = m?.safe.length ?? 0
  const factor = (k:number)=>'×'+multiplier(activeMines,k).toFixed(2).replace('.',',')
  const maxBet = Math.min(100000, game.balance)
  const parsedBet = Number(bet)
  const betOverBalance = Boolean(you && game.balance > 0 && bet.trim() !== '' && Number.isFinite(parsedBet) && parsedBet > maxBet)
  const validBet = bet.trim()!=='' && Number.isSafeInteger(parsedBet) && parsedBet>=1 && parsedBet<=maxBet
  const history = game.minerHistory ?? []
  const adjustBet = (nextValue:number) => {
    const clamped = Math.max(1, Math.min(maxBet, Math.floor(nextValue)))
    setBet(String(clamped))
  }
  const currentCash = playing && n > 0 ? cashOut(m.bet, m.count, n) : 0
  const nextStep = Math.min(safeTotal, n + 1)
  const nextCash = playing
    ? cashOut(m.bet, m.count, nextStep)
    : validBet ? cashOut(parsedBet, count, 1) : 0
  const payoutLabel = playing
    ? (n > 0 ? 'Виплата зараз' : '1-й кристал')
    : m?.status==='won' ? 'Виграш'
    : m?.status==='lost' ? 'Втрачено'
    : '1-й кристал'
  const payoutValue = playing
    ? fmt(n > 0 ? currentCash : nextCash)
    : m?.status==='won' ? fmt(m.payout)
    : m?.status==='lost' ? fmt(m.bet)
    : validBet ? fmt(nextCash) : '—'
  const statusTone = m?.status==='won' ? 'won' : m?.status==='lost' ? 'lost' : playing ? 'playing' : 'idle'
  return <section className="club-play miner-room" aria-busy={pending}>
    <div className="felt miner-felt felt-miner">
      <Cavern/>
      <div className="miner-hud" aria-label="Стан гри Мінер">
        <div className="miner-stat">
          <small>Міни</small>
          <span><Bomb size={16}/> {activeMines}</span>
        </div>
        <div className={'miner-stat is-factor'+(m?.status==='lost'?' is-lost':m?.status==='won'?' is-won':'')}>
          <small>Множник</small>
          <strong key={n}>{m?.status==='lost'?'Міна!':factor(n)}</strong>
        </div>
        <div className="miner-stat">
          <small>Кристали</small>
          <span><Crystal/> {n} / {safeTotal}</span>
        </div>
        <div className={'miner-stat is-payout'+(playing && n > 0 || m?.status==='won' ? ' is-paid' : '')+(m?.status==='lost' ? ' is-lost' : '')}>
          <small>{payoutLabel}</small>
          <strong key={playing ? n : statusTone}>{payoutValue}</strong>
        </div>
      </div>
      <progress className="miner-progress" value={n} max={safeTotal} aria-label="Знайдено кристалів"/>
      <div className="miner-grid">{Array.from({length:25},(_,index)=>{
        const safe = m?.safe.includes(index)
        const mine = m?.mines?.includes(index)
        const distance = mine && m?.hit != null
          ? Math.abs(Math.floor(index/5) - Math.floor(m.hit/5)) + Math.abs(index%5 - m.hit%5) : 0
        return <button key={index} type="button"
          style={{'--reveal-delay':distance*32+'ms'} as CSSProperties}
          className={safe?'found':mine?index===m?.hit?'blast':'mine':''}
          aria-label={'Клітинка '+(index+1)+(safe?' · кристал':mine?' · міна':'')} disabled={pending || !playing || safe}
          onClick={()=>m && runMiner({type:'minerPick',index,revision:m.revision})}>
          {safe ? <Crystal/> : mine ? <Bomb/> : <span className="rock-cut" aria-hidden="true"/>}
        </button>
      })}</div>
      <p className={'miner-banner tone-'+statusTone} role="status">{playing
        ? (n === 0
          ? `Ставка ${fmt(m.bet)} · Відкрийте першу клітинку (${factor(1)} → ${fmt(nextCash)})`
          : `Ставка ${fmt(m.bet)} · Наступний кристал ${factor(nextStep)} (${fmt(nextCash)})`)
        : m?.status==='won' ? `Зараховано ${fmt(m.payout)} · відкрито ${n} з ${safeTotal}`
        : m?.status==='lost' ? `Міна! Втрачено ${fmt(m.bet)}`
        : 'Оберіть ставку та кількість мін, щоб почати раунд'}</p>
    </div>
    <div className="club-dock miner-dock">
      {error && <div className="inline-error" role="alert">{error}</div>}
      {!you ? <p className="miner-dock-note">Увійдіть у кімнату як гравець, щоб робити ставки.</p> : playing ?
        <div className="miner-live-dock">
          {n === 0 && <p className="miner-cash-hint">Відкрийте першу клітинку на полі, щоб забрати виграш.</p>}
          <button type="button" className={'button primary miner-cash-btn'+(n > 0 ? ' is-ready' : '')} disabled={!n || pending} onClick={()=>runMiner({type:'minerCash',revision:m.revision})}>
            <Coins size={17}/> {n > 0 ? `Забрати ${fmt(currentCash)} · ${factor(n)}` : `Забрати ${fmt(0)}`}
          </button>
        </div>
        : !game.balance ? <div className="empty-wallet">{host
          ? <button type="button" className="button primary" onClick={grant}><HandCoins size={16}/> Поповнити баланс</button>
          : <p className="miner-dock-note">Попросіть організатора видати вам фішки.</p>}</div>
        : <form className="miner-setup" onSubmit={e=>{e.preventDefault();if(validBet)runMiner({type:'minerStart',bet:parsedBet,count})}}>
          <div className="miner-setup-grid">
            <div className="miner-mines-group">
              <span className="miner-field-label">Міни <small>· 1-й кристал {factor(1)}</small></span>
              <div className="miner-pill-row" role="group" aria-label="Кількість мін">
                {MINER_MINE_OPTIONS.map(k=><button key={k} type="button" className="miner-pill" aria-pressed={count===k} disabled={pending} onClick={()=>setCount(k)}>
                  <Bomb size={13}/>{k}
                </button>)}
              </div>
            </div>
            <div className="miner-bet-group">
              <label className="miner-field-label" htmlFor={betInputId}>Ставка, фішки</label>
              <div className="miner-bet-controls">
                <input id={betInputId} type="number" inputMode="numeric" min={1} max={Math.max(1,maxBet)} step={1} required value={bet} onChange={e=>setBet(e.target.value)} disabled={pending}/>
                <div className="miner-pill-row miner-quick-bets" role="group" aria-label="Швидкий вибір ставки">
                  {MINER_QUICK_BETS.map(v=><button key={v} type="button" className="miner-pill" aria-pressed={validBet && parsedBet===v} disabled={pending || v>maxBet} onClick={()=>setBet(String(v))}>{v}</button>)}
                  <button type="button" className="miner-pill" disabled={pending || maxBet<1} onClick={()=>adjustBet((validBet ? parsedBet : 2) / 2)}>½</button>
                  <button type="button" className="miner-pill" disabled={pending || maxBet<1} onClick={()=>adjustBet((validBet ? parsedBet : 1) * 2)}>×2</button>
                  <button type="button" className="miner-pill" aria-pressed={validBet && maxBet>0 && parsedBet===maxBet} disabled={pending || maxBet<1} onClick={()=>setBet(String(maxBet))}>Макс.</button>
                </div>
              </div>
            </div>
          </div>
          {betOverBalance && <p className="miner-dock-note is-warning" role="alert">Ставка перевищує ваш баланс ({fmt(maxBet)}).</p>}
          <button type="submit" className="button primary miner-start-btn" disabled={pending || !validBet}><Gem size={17}/> Почати · {validBet ? fmt(parsedBet) : '—'}</button>
        </form>}
    </div>
    <section className="miner-history" aria-label="Останні раунди">
      <h2>Останні раунди <span>{history.length}</span></h2>
      {history.length > 0 ? <ol>
        {history.slice(0, 8).map(turn => {
          const won = turn.status === 'won'
          return <li key={turn.id}>
            <span className={'miner-history-badge' + (won ? ' is-won' : '')} aria-hidden="true">
              {won ? `×${turn.multiplier.toFixed(2).replace('.', ',')}` : '✕'}
            </span>
            <div>
              <b>{won ? `Кристалів: ${turn.opened}` : `Підрив на ${turn.opened + 1}-му кроці`}</b>
              <small>{turn.mines} {turn.mines === 1 ? 'міна' : turn.mines < 5 ? 'міни' : 'мін'} · ставка {fmt(turn.bet)}</small>
            </div>
            <strong className={won ? 'paid' : ''}>{won ? '+' + fmt(turn.payout) : '−' + fmt(turn.bet)}</strong>
          </li>
        })}
      </ol> : <p>Тут з’являться результати ваших раундів.</p>}
    </section>
  </section>
}

const SOLO_KEY_STORAGE = 'kvartal-solo-key'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function getSoloKey() {
  try {
    const existing = localStorage.getItem(SOLO_KEY_STORAGE)
    if (existing && UUID_RE.test(existing)) return existing
    const next = crypto.randomUUID()
    localStorage.setItem(SOLO_KEY_STORAGE, next)
    return next
  } catch {
    return crypto.randomUUID()
  }
}

export function SoloArcade({
  mode,
  onSelectMode,
  onHelp,
  onUnlock,
  connected,
  rpc,
}: {
  mode: SoloMode
  onSelectMode: (mode: SoloMode) => void
  onHelp: () => void
  onUnlock?: (ids: string[]) => void
  connected: boolean
  rpc: <T>(event: string, payload: unknown) => Promise<T>
}) {
  const [soloKey] = useState(getSoloKey)
  const soloVersion = useRef(0)
  const busyRef = useRef(false)
  const [data, setData] = useState<SoloView>({ game: { balance: 0 } })
  const [pending, setPending] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')

  const runSolo = useCallback(async (action: CardAction | CupsAction | { type: 'load' | 'refill' }) => {
    if (action.type !== 'load' && busyRef.current) return false
    busyRef.current = true
    setError('')
    setPending(true)
    try {
      const next = await rpc<SoloView>('solo', { key: soloKey, action, version: soloVersion.current })
      soloVersion.current = next.commandVersion ?? 0
      setData(next)
      setLoaded(true)
      if (next.unlockedAchievements?.length) onUnlock?.(next.unlockedAchievements)
      return true
    } catch (failure) {
      const message = (failure as Error).message
      setError(message)
      if (action.type !== 'load' && message.includes('Стан гри змінився')) {
        void rpc<SoloView>('solo', { key: soloKey, action: { type: 'load' }, version: soloVersion.current })
          .then(next => { soloVersion.current = next.commandVersion ?? 0; setData(next); setLoaded(true) })
          .catch(() => {})
      }
      return false
    } finally {
      busyRef.current = false
      setPending(false)
    }
  }, [rpc, soloKey, onUnlock])

  useEffect(() => {
    if (!connected) return
    void runSolo({ type: 'load' })
  }, [connected, runSolo])

  const balance = data.game.balance
  const playing = data.game.miner?.status === 'playing' || data.game.cups?.status === 'playing'
  const canRefill = loaded && connected && !pending && balance === 0 && !playing

  return (
    <div className="solo-arcade">
      <header className="club-head solo-head">
        <h1>{titles[mode]}</h1>
        <div className="solo-mode-switch" role="group" aria-label="Соло міні-ігри">
          {(['miner', 'cups'] as const).map(id => {
            const [label, Icon] = modes[id]
            return (
              <button
                key={id}
                type="button"
                className={'club-invite' + (mode === id ? ' is-active' : '')}
                aria-pressed={mode === id}
                onClick={() => onSelectMode(id)}
              >
                <Icon size={15} aria-hidden="true" /> {label}
              </button>
            )
          })}
        </div>
        <button type="button" className="club-invite" onClick={onHelp}>
          <CircleHelp size={15} aria-hidden="true" /> Правила
        </button>
        <AnimatedClubBalance balance={balance} loaded={loaded} resetKey={`solo:${mode}:${loaded ? 1 : 0}`} />
        {canRefill && (
          <button type="button" className="button primary" onClick={() => void runSolo({ type: 'refill' })}>
            <HandCoins size={16} aria-hidden="true" /> Поповнити 1 000 ◎
          </button>
        )}
      </header>
      <div className="club-layout solo-layout">
        {mode === 'miner' ? (
          <Miner
            defaultMines={3}
            game={data.game}
            act={action => runSolo(action)}
            pending={pending || !connected || !loaded}
            you="solo"
            error={error}
            host={true}
            grant={() => void runSolo({ type: 'refill' })}
          />
        ) : (
          <CupsTable
            soloHistory={data.cupsGame?.history}
            game={data.game}
            you="solo"
            host={true}
            grant={() => void runSolo({ type: 'refill' })}
            pending={pending || !connected || !loaded}
            error={error}
            send={action => runSolo(action)}
          />
        )}
      </div>
    </div>
  )
}
