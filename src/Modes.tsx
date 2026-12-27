import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Coins, CupSoda, Dice5, Gem, Layers, Spade, CircleDot } from 'lucide-react'
import type { ArcadeRules } from '../shared/protocol.ts'
import { isSoloMode } from '../shared/lobby.ts'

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
export type CardsMode = Exclude<Mode, 'board'>
export const titles = { poker: 'Техаський холдем', durak: 'Дурень', blackjack: 'Блекджек', miner: 'Мінер', roulette:'Європейська рулетка', cups: 'Три стаканчики' }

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
