import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { DurakHand, DurakTable, DurakView, RoomState } from '../shared/protocol.ts'
import { beats, matches } from '../shared/cards.ts'
import { deck } from './cardGames.ts'
import { GameError } from './game.ts'
import { removePokerPlayer } from './poker.ts'

export const durakSchema = z.discriminatedUnion('type',[
  z.object({type:z.literal('sit'),buy:z.number().int().min(1).max(100000)}).strict(),
  z.object({type:z.literal('stand')}).strict(),
  z.object({type:z.literal('deal')}).strict(),
  z.object({type:z.literal('play'),revision:z.uuid(),index:z.number().int().min(0).max(35)}).strict(),
  z.object({type:z.literal('take'),revision:z.uuid()}).strict(),
  z.object({type:z.literal('pass'),revision:z.uuid()}).strict(),
])
export type DurakAction = z.infer<typeof durakSchema>
function ensure(ok:unknown, message:string): asserts ok {
  if (!ok) throw new GameError(message)
}
function order(h:DurakHand, start:number) {
  return h.seats.map((_,i)=>(start+i)%h.seats.length)
}
function next(h:DurakHand, start:number) {
  return order(h,start).find(i=>h.seats[i].hand.length)!
}
function turn(h:DurakHand, i:number, now:number) {
  h.turn=i
  h.revision=randomUUID()
  h.deadline=now+60000
}
function startTrick(h:DurakHand, start:number, now:number) {
  h.attacker=next(h,start)
  h.defender=next(h,h.attacker+1)
  h.limit=Math.min(6,h.seats[h.defender].hand.length)
  h.taking=false
  h.passed=[]
  turn(h,h.attacker,now)
}
function finishTrick(room:RoomState,h:DurakHand,now:number) {
  const d=h.seats[h.defender]
  const cards=h.piles.flat()
  if (h.taking) d.hand.push(...cards)
  else { h.discard.push(...cards); delete h.positions }
  h.message=h.taking ? d.name+' забирає карти' : 'Відбій · '+cards.length+(cards.length<=4?' карти':' карт')
  h.piles=[]
  // Draw clockwise, with the defender always replenishing last.
  for (const i of [...order(h,h.attacker).filter(i=>i!==h.defender),h.defender]) {
    const hand=h.seats[i].hand
    while (hand.length<6 && h.deck.length) hand.push(h.deck.pop()!)
  }
  const remaining=h.seats.filter(p=>p.hand.length)
  if (remaining.length>1) {
    startTrick(h,h.defender+Number(h.taking),now)
    // Only a take without drawing or discarding can repeat a position. Keep
    // the exact order of cards private, including after a server restart.
    if (h.deck.length) return
    const key = h.attacker + ':' + h.seats.map(p => p.hand.map(c => c.rank+c.suit).join('')).join('/')
    const history = h.positions ??= []
    history.push(key)
    if (history.length > 144) history.shift()
    if (history.filter(k => k === key).length < 3) return
    return settleDurak(room,h,h.seats,'Нічия після трьох повторів · Ставки повернуто')
  }
  const winners=h.seats.filter(p=>!p.hand.length)
  settleDurak(room,h,winners,remaining.length ? 'Дурень — '+remaining[0].name : 'Нічия · Ставки повернуто')
}
function settleDurak(room:RoomState,h:DurakHand,winners:DurakHand['seats'],message:string) {
  h.deadline=null
  h.turn=-1
  delete h.positions
  const bank=h.bet*h.seats.length
  winners.forEach((p,i)=>{
    p.payout=Math.floor(bank/winners.length)+Number(i<bank%winners.length)
    room.cardGames![p.id].balance+=p.payout
  })
  h.message=message+(winners.length===h.seats.length?'':' · Банк '+bank+' ◎ → '+winners.map(p=>p.name).join(', '))
}

export function finishAbandonedDurak(room:RoomState,present:Set<string>) {
  const h=room.durak?.hand
  if (!h?.deadline || h.seats.every(p=>present.has(p.id))) return
  const remaining=h.seats.filter(p=>present.has(p.id))
  if (remaining.length && remaining.filter(p=>p.hand.length).length<2)
    settleDurak(room,h,remaining,'Гравець залишив кімнату')
}
function offerThrow(room:RoomState,h:DurakHand,now:number) {
  const i=order(h,h.attacker).find(i=>i!==h.defender && h.seats[i].hand.length && !h.passed.includes(i))
  if (i===undefined || h.piles.length>=h.limit) return finishTrick(room,h,now)
  turn(h,i,now)
}
function move(room:RoomState,h:DurakHand,a:Extract<DurakAction,{revision:string}>,now:number) {
  const p=h.seats[h.turn]
  const defending=h.turn===h.defender
  if (a.type==='take') {
    ensure(defending,'Забрати карти може лише захисник.')
    h.taking=true
    h.message=p.name+' бере · Можна підкинути'
  } else if (a.type==='pass') {
    ensure(!defending && h.piles.length,'Спершу зіграйте карту.')
    h.passed.push(h.turn)
  } else {
    const card=p.hand[a.index]
    ensure(card,'Цієї карти немає в руці.')
    if (defending) {
      const pair=h.piles.at(-1)!
      ensure(beats(card,pair[0],h.trump),'Ця карта не б’є карту на столі.')
      pair.push(card)
      h.message=p.name+' відбивається'
    } else {
      ensure(!h.piles.length || matches(card,h.piles),'Такого рангу немає на столі.')
      h.piles.push([card])
      h.passed=[]
      h.message=p.name+(h.piles.length===1?' атакує':' підкидає')
    }
    p.hand.splice(a.index,1)
    if (!defending && !h.taking) return turn(h,h.defender,now)
  }
  offerThrow(room,h,now)
}
export function durakTick(room:RoomState,now:number) {
  const h=room.durak?.hand
  if (!h?.deadline || h.deadline>now) return false
  const revision=h.revision
  if (h.turn===h.defender) move(room,h,{type:'take',revision},now)
  else if (h.piles.length) move(room,h,{type:'pass',revision},now)
  else {
    const hand=h.seats[h.turn].hand
    const weight=(i:number)=>hand[i].rank+Number(hand[i].suit===h.trump)*20
    const index=hand.reduce((best,_,i)=>weight(i)<weight(best)?i:best,0)
    move(room,h,{type:'play',index,revision},now)
  }
  return true
}
export function durakAction(room:RoomState,id:string,a:DurakAction,online:Set<string>,now:number) {
  ensure(room.players.some(p=>p.id===id),'Гравця не знайдено.')
  const t=(room.durak ??= {waiting:[]} as DurakTable)
  const h=t.hand
  if ('revision' in a) {
    ensure(h?.deadline && h.seats[h.turn].id===id,'Зараз хід іншого гравця.')
    ensure(h.revision===a.revision && h.deadline>now,'Хід уже змінився.')
    return move(room,h,a,now)
  }
  ensure(!h?.deadline,'Триває роздача.')
  if (a.type==='stand') return removePokerPlayer(room,id,'durak')
  if (a.type==='sit') {
    ensure(!t.waiting.some(p=>p.id===id),'Ви вже за столом.')
    ensure(!t.waiting.length || t.waiting[0].buy===a.buy,'Ставка столу змінилася.')
    ensure((room.cardGames?.[id]?.balance ?? 0)>=a.buy,'Недостатньо фішок.')
    t.waiting.push({id,buy:a.buy})
    return
  }
  const ready=t.waiting.filter(p=>online.has(p.id) && (room.cardGames?.[p.id]?.balance ?? 0)>=p.buy)
  ensure(ready.some(p=>p.id===id) || room.host===id,'Спершу сядьте за стіл.')
  ensure(ready.length>=2,'Потрібно двоє або більше гравців.')
  const cards=deck(6)
  const trump=cards[0].suit
  const seats=ready.map(({id,buy})=>{
    room.cardGames![id].balance-=buy
    return {id,name:room.players.find(p=>p.id===id)!.name,hand:cards.splice(-6),payout:0}
  })
  const low=seats.map(p=>Math.min(...p.hand.filter(c=>c.suit===trump).map(c=>c.rank)))
  t.waiting=[]
  t.hand={seats,deck:cards,trump,piles:[],discard:[],attacker:0,defender:0,turn:0,limit:0,taking:false,
    passed:[],revision:'',deadline:null,message:'Карти роздано',bet:ready[0].buy}
  startTrick(t.hand,low.indexOf(Math.min(...low)),now)
}
export function durakView(room:RoomState,you:string|null):DurakView|undefined {
  const t=room.durak
  if (!t) return
  if (!t.hand) return {waiting:t.waiting}
  const {deck,discard,passed:_passed,positions:_positions,seats,...state}=t.hand
  return {waiting:t.waiting,hand:{...state,deckCount:deck.length,bottom:deck[0],discardCount:discard.length,
    seats:seats.map(p=>({...p,hand:p.id===you?p.hand:[],count:p.hand.length}))}}
}
