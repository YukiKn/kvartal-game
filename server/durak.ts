import { checkTableCredit } from './wallet.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { DurakHand, DurakTable, DurakView, RoomState } from '../shared/protocol.ts'
import { defencePair, matches } from '../shared/cards.ts'
import { deck } from './cardGames.ts'
import { GameError } from './game.ts'
import { removePokerPlayer } from './poker.ts'

export const durakSchema = z.discriminatedUnion('type',[
  z.object({type:z.literal('sit'),buy:z.number().int().min(1).max(100000)}).strict(),
  z.object({type:z.literal('stand')}).strict(),
  z.object({type:z.literal('deal')}).strict(),
  z.object({type:z.literal('play'),revision:z.uuid(),index:z.number().int().min(0).max(51)}).strict(),
  z.object({type:z.literal('transfer'),revision:z.uuid(),index:z.number().int().min(0).max(51)}).strict(),
  z.object({type:z.literal('cheat'),revision:z.uuid(),index:z.number().int().min(0).max(51)}).strict(),
  z.object({type:z.literal('challenge'),revision:z.uuid(),card:z.object({rank:z.number().int().min(2).max(14),suit:z.enum(['♠','♥','♦','♣'])}).strict()}).strict(),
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
  h.seats.forEach(seat=>{seat.won=winners.includes(seat)})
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
  // A transfer may leave several attacks for the same defender.
  if (!h.taking && h.piles.some(pair=>pair.length===1)) return turn(h,h.defender,now)
  const i=order(h,h.attacker).find(i=>i!==h.defender && h.seats[i].hand.length && !h.passed.includes(i))
  if (i===undefined || h.piles.length>=h.limit) return finishTrick(room,h,now)
  turn(h,i,now)
}
function move(room:RoomState,h:DurakHand,a:Exclude<Extract<DurakAction,{revision:string}>,{type:'challenge'}>,now:number) {
  if (h.pendingCheat) throw new GameError('Зачекайте, поки завершиться перевірка шулерського ходу.')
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
      const pair=defencePair(card,h.piles,h.trump)
      if (a.type==='transfer') {
        ensure(h.mode==='transfer','Переведення вимкнене в налаштуваннях.')
        ensure(h.piles.every(pair=>pair.length===1),'Після першого відбиття перевести атаку вже не можна.')
        ensure(h.piles.length<6,'За один хід можна атакувати лише шістьма картами.')
        ensure(matches(card,h.piles.filter(pair=>pair.length===1)),'Для переведення потрібна карта того ж рангу.')
        const target=order(h,h.defender+1).find(i=>i!==h.defender && h.seats[i].hand.length>0)
        ensure(target!==undefined,'Немає гравця для переведення атаки.')
        const covered=h.piles.filter(pair=>pair.length===2).length
        const cardsToDefend=h.piles.length-covered+1
        ensure(h.seats[target].hand.length>=cardsToDefend,`Наступному гравцю потрібно щонайменше ${cardsToDefend} карт для переведення.`)
        p.hand.splice(a.index,1)
        h.piles.push([card])
        h.attacker=h.defender
        h.defender=target
        h.limit=Math.min(6,h.seats[target].hand.length+covered)
        h.passed=[]
        h.taking=false
        h.message=p.name+' переводить атаку на '+h.seats[target].name
        return turn(h,target,now)
      }
      const legal=!!pair
      if (a.type==='cheat') {
        ensure(h.cheaters && !legal,'Шулерська карта тут не потрібна або вимкнена.')
        beginCheat(room,h,p,card,true,now)
        return
      }
      ensure(legal,'Ця карта не б’є карту на столі.')
      pair.push(card)
      h.message=p.name+' відбивається'
    } else {
      const legal=!h.piles.length || matches(card,h.piles)
      if (a.type==='cheat') {
        ensure(h.cheaters && !legal,'Шулерська карта тут не потрібна або вимкнена.')
        ensure(h.piles.length<h.limit,'Ліміт карт атаки вичерпаний.')
        beginCheat(room,h,p,card,false,now)
        return
      }
      ensure(a.type!=='transfer','Переведення може зробити лише захисник.')
      ensure(legal,'Такого рангу немає на столі.')
      h.piles.push([card])
      h.passed=[]
      h.message=p.name+(h.piles.length===1?' атакує':' підкидає')
    }
    p.hand.splice(a.index,1)
    if (!defending && !h.taking) return turn(h,h.defender,now)
  }
  offerThrow(room,h,now)
}
function beginCheat(room:RoomState,h:DurakHand,p:DurakHand['seats'][number],card:DurakHand['seats'][number]['hand'][number],defending:boolean,now:number) {
  ensure(!h.cheatBlocked?.includes(p.id),'Вас уже викрили. Шулерство заблоковане до кінця роздачі.')
  ensure((h.cheatUses?.[p.id] ?? 0)<3,'Ви вже використали всі спроби шулерства.')
  p.hand.splice(p.hand.indexOf(card),1)
  if (defending) h.piles.find(pair=>pair.length===1)!.push(card)
  else h.piles.push([card])
  h.cheatUses ??= {}
  h.cheatUses[p.id]=(h.cheatUses[p.id] ?? 0)+1
  h.pendingCheat={by:p.id,until:now+6000,card,defending}
  h.revision=randomUUID()
  h.deadline=now+6000
  h.message=p.name+' кладе карту'
}
function acceptCheat(room:RoomState,h:DurakHand,now:number) {
  const pending=h.pendingCheat
  if (!pending) return
  delete h.pendingCheat
  const p=h.seats.find(seat=>seat.id===pending.by)
  if (!p) return
  h.message=p.name+' успішно провернув шулерський хід'
  if (pending.defending) {
    if (h.turn===h.defender) return offerThrow(room,h,now)
  } else if (!h.taking) return turn(h,h.defender,now)
  return offerThrow(room,h,now)
}
export function durakTick(room:RoomState,now:number) {
  const h=room.durak?.hand
  if (!h?.deadline || h.deadline>now) return false
  if (h.pendingCheat) { acceptCheat(room,h,now); return true }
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
  if (a.type==='challenge') {
    ensure(h?.pendingCheat && h.pendingCheat.until>now && h.revision===a.revision,'Час викриття вже минув.')
    const pending=h.pendingCheat
    ensure(a.card.rank === pending.card.rank && a.card.suit === pending.card.suit, 'Ця карта не порушує правил.')
    ensure(id!==pending.by && h.seats.some(seat=>seat.id===id && seat.hand.length>0),'Викрити може лише інший гравець за столом.')
    const cheater=h.seats.find(seat=>seat.id===pending.by)
    ensure(cheater,'Гравця не знайдено.')
    const pile=h.piles.find(pair=>pair.some(c=>c.rank===pending.card.rank && c.suit===pending.card.suit))
    const index=pile?.findIndex(card=>card.rank===pending.card.rank && card.suit===pending.card.suit) ?? -1
    if (index>=0) pile!.splice(index,1)
    if (!pending.defending && h.piles.at(-1)?.length===0) h.piles.pop()
    cheater.hand.push(pending.card)
    h.cheatBlocked ??=[]
    if (!h.cheatBlocked.includes(cheater.id)) h.cheatBlocked.push(cheater.id)
    delete h.pendingCheat
    h.message=cheater.name+' викрито · більше не може шахраювати в цій роздачі'
    if (pending.defending) return turn(h,h.defender,now)
    return turn(h,h.seats.indexOf(cheater),now)
  }
  if ('revision' in a) {
    ensure(h?.deadline && h.seats[h.turn].id===id,'Зараз хід іншого гравця.')
    ensure(h.revision===a.revision && h.deadline>now,'Хід уже змінився.')
    return move(room,h,a,now)
  }
  ensure(!h?.deadline,'Триває роздача.')
  if (a.type==='stand') return removePokerPlayer(room,id,'durak')
  if (a.type==='sit') {
    ensure(t.waiting.length<Math.floor((room.arcadeRules?.durakDeck ?? 36)/6),'У колоді замало карт для ще одного гравця. Оберіть більшу колоду.')
    ensure(!t.waiting.some(p=>p.id===id),'Ви вже за столом.')
    ensure(!t.waiting.length || t.waiting[0].buy===a.buy,'Ставка столу змінилася.')
    ensure((room.cardGames?.[id]?.balance ?? 0)>=a.buy,'Недостатньо фішок.')
    t.waiting.push({id,buy:a.buy})
    return
  }
  const ready=t.waiting.filter(p=>online.has(p.id) && (room.cardGames?.[p.id]?.balance ?? 0)>=p.buy)
  ensure(ready.some(p=>p.id===id) || room.host===id,'Спершу сядьте за стіл.')
  ensure(ready.length>=2,'Потрібно двоє або більше гравців.')
  checkTableCredit(room, ready)
  const rules=room.arcadeRules
  const deckSize=rules?.durakDeck ?? 36
  ensure(ready.length*6<=deckSize,'Для цієї кількості гравців потрібна більша колода.')
  const cards=deck(15-deckSize/4)
  const trump=cards[0].suit
  const seats=ready.map(({id,buy})=>{
    room.cardGames![id].balance-=buy
    return {id,name:room.players.find(p=>p.id===id)!.name,hand:cards.splice(-6),payout:0}
  })
  const low=seats.map(p=>Math.min(...p.hand.filter(c=>c.suit===trump).map(c=>c.rank)))
  t.waiting=[]
  t.hand={seats,deck:cards,trump,piles:[],discard:[],attacker:0,defender:0,turn:0,limit:0,taking:false,
    passed:[],revision:'',deadline:null,message:'Карти роздано',bet:ready[0].buy,
    mode:rules?.durakMode ?? 'throw-in',deckSize,cheaters:rules?.durakCheaters ?? false,cheatUses:{},cheatBlocked:[]}
  startTrick(t.hand,low.indexOf(Math.min(...low)),now)
}
export function durakView(room:RoomState,you:string|null):DurakView|undefined {
  const t=room.durak
  if (!t) return
  if (!t.hand) return {waiting:t.waiting}
  const {deck,discard,passed:_passed,positions:_positions,pendingCheat,cheatUses,seats,...state}=t.hand
  return {waiting:t.waiting,hand:{...state,checking:Boolean(pendingCheat),cheatUses:you ? {[you]:cheatUses?.[you] ?? 0} : {},deckCount:deck.length,bottom:deck[0],discardCount:discard.length,
    seats:seats.map(p=>({...p,hand:p.id===you?p.hand:[],count:p.hand.length}))}}
}
