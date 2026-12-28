import { checkTableCredit } from './wallet.ts'
import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { PokerHand, PokerSeat, PokerView, RoomState } from '../shared/protocol.ts'
import { bestPoker, compareScores, deck } from './cardGames.ts'
import { blackjackValue } from '../shared/cards.ts'
import { GameError } from './game.ts'

export const pokerSchema = z.discriminatedUnion('type', [
  z.object({type:z.literal('sit'), buy:z.number().int().min(2).max(100000)}).strict(),
  z.object({type:z.literal('stand')}).strict(),
  z.object({type:z.literal('deal')}).strict(),
  z.object({type:z.literal('move'), revision:z.uuid(), move:z.enum(['fold','check','call','allIn'])}).strict(),
  z.object({type:z.literal('raise'), revision:z.uuid(), to:z.number().int().min(1).max(100000)}).strict(),
])
export type PokerAction = z.infer<typeof pokerSchema>
function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new GameError(message)
}
const inHand = (seat: PokerSeat) => !seat.folded
const canAct = (seat: PokerSeat) => inHand(seat) && seat.stack > 0
const canRaise = (h: PokerHand, p: PokerSeat) =>
  canAct(p) && p.stack+p.street > h.price && h.seats.some(other=>other!==p && canAct(other)) &&
  (p.actedAt === null || h.price-p.actedAt >= h.minRaise)
const clockwise = (h: PokerHand, after: number) => [...h.seats.slice(after+1), ...h.seats.slice(0,after+1)]
function put(p: PokerSeat, amount: number) {
  p.stack -= amount
  p.street += amount
  p.total += amount
}

// Each interval between contribution levels is a separate pot. Folded chips
// count toward its value but folded players cannot win it.
function settle(room: RoomState, h: PokerHand) {
  h.deadline = null
  h.turn = -1
  h.seats.forEach(p=>{p.won=false})
  const live = h.seats.filter(inHand)
  h.showdown = live.length > 1
  if (h.showdown) h.revealed = 5
  const scores = new Map(live.map(p=>[p, bestPoker([...p.hand,...h.board])]))
  const order = clockwise(h,h.button)
  const levels = [...new Set(h.seats.map(p=>p.total))].sort((a,b)=>a-b)
  let previous = 0
  const messages: string[] = []
  for (const level of levels) {
    if (!level) continue
    const paid = order.filter(p=>p.total>=level)
    const amount = (level-previous)*paid.length
    previous = level
    if (paid.length===1) {
      paid[0].stack += amount
      paid[0].total -= amount
      paid[0].street = Math.max(0,paid[0].street-amount)
      continue
    }
    const eligible = paid.filter(inHand)
    const winners = eligible.filter(p=>!eligible.some(q=>compareScores(scores.get(q)!,scores.get(p)!)>0))
    ensure(winners.length, 'Не вдалося визначити переможця банку.')
    winners.forEach(p=>{p.won=true})
    winners.forEach((p,i)=>{p.payout += Math.floor(amount/winners.length) + Number(i < amount%winners.length)})
    messages.push((messages.length ? 'Побічний ' : 'Банк ') + amount + ' ◎ → ' + winners.map(p=>p.name).join(', '))
  }
  for (const p of h.seats) room.cardGames![p.id].balance += p.stack+p.payout
  h.message = messages.join(' · ')
}

function advance(room: RoomState, h: PokerHand, after: number, now: number) {
  h.revision = randomUUID()
  if (h.seats.filter(inHand).length < 2) return settle(room,h)
  const actors = h.seats.filter(canAct)
  const next = clockwise(h,after).find(p=>canAct(p) &&
    (p.street < h.price || (actors.length>1 && p.actedAt===null)))
  if (next) {
    h.turn = h.seats.indexOf(next)
    h.deadline = now + 60000
    return
  }
  if (actors.length < 2 || h.revealed === 5) return settle(room,h)
  h.revealed = h.revealed === 0 ? 3 : h.revealed+1
  h.price = 0
  h.minRaise = (room.arcadeRules?.pokerBlind ?? 1) * 2
  for (const p of h.seats) {
    p.street = 0
    p.actedAt = null
    if (canAct(p)) p.action = ''
  }
  advance(room,h,h.button,now)
}

function move(room: RoomState, h: PokerHand, action: Extract<PokerAction,{type:'move'|'raise'}>, now: number, auto=false) {
  const p = h.seats[h.turn]
  const max = p.street+p.stack
  if (action.type === 'move' && action.move === 'fold') {
    p.folded = true
    p.action = 'Пас'
  } else {
    let target: number
    if (action.type === 'raise') target = action.to
    else if (action.move === 'allIn') target = max
    else {
      ensure((action.move === 'check') === (h.price===p.street),'Ставка змінилася. Перевірте доступний хід.')
      target = Math.min(h.price,max)
    }
    if (action.type === 'raise' || target>h.price) {
      const by = target-h.price
      ensure(canRaise(h,p) && target<=max && by>0 && (by>=h.minRaise || target===max),'Недоступне підвищення.')
      h.minRaise = Math.max(h.minRaise,by)
      p.action = (h.price ? 'Рейз до ' : 'Ставка ') + target
      h.price = target
    } else p.action = target===p.street ? 'Чек' : 'Кол '+(target-p.street)
    put(p,target-p.street)
    if (!p.stack) p.action = 'Ол-ін · '+p.street
    p.actedAt = h.price
  }
  h.message = p.name+' · '+p.action+(auto?' за таймером':'')
  advance(room,h,h.turn,now)
}

export function pokerTick(room: RoomState, now: number) {
  const h = room.poker?.hand
  if (!h?.deadline || h.deadline>now) return false
  move(room,h,{type:'move',revision:h.revision,move:h.seats[h.turn].street<h.price?'fold':'check'},now,true)
  return true
}

export function removePokerPlayer(room: RoomState, id: string, mode:'poker'|'blackjack'|'durak'='poker') {
  const table = room[mode]
  if (!table) return
  ensure(!table.hand?.deadline || !table.hand.seats.some(p=>p.id===id),'Дочекайтеся кінця роздачі, щоб звільнити місце.')
  table.waiting = table.waiting.filter(p=>p.id!==id)
}

export function pokerAction(room: RoomState, id: string, a: PokerAction, online: Set<string>, now: number) {
  const table = (room.poker ??= {waiting:[]} as NonNullable<RoomState['poker']>)
  const h = table.hand
  ensure(room.players.some(p=>p.id===id),'Гравця не знайдено.')
  if (a.type==='move' || a.type==='raise') {
    ensure(h?.deadline && h.turn>=0 && h.seats[h.turn].id===id,'Зараз хід іншого гравця.')
    ensure(h.revision===a.revision && h.deadline>now,'Хід уже змінився.')
    return move(room,h,a,now)
  }
  ensure(!h?.deadline,'Дочекайтеся кінця роздачі.')
  if (a.type==='stand') return removePokerPlayer(room,id)
  if (a.type==='sit') {
    ensure(!table.waiting.some(p=>p.id===id),'Ви вже за столом.')
    const minBuy = (room.arcadeRules?.pokerBlind ?? 1) * 2
    ensure(a.buy >= minBuy, `Мінімальна сума за столом — ${minBuy} ◎.`)
    ensure((room.cardGames?.[id]?.balance ?? 0)>=a.buy,'Недостатньо фішок.')
    table.waiting.push({id,buy:a.buy})
    return
  }
  const ready = table.waiting.filter(p=>online.has(p.id) && (room.cardGames?.[p.id]?.balance ?? 0)>=p.buy)
  ensure(ready.some(p=>p.id===id) || room.host===id,'Спершу сядьте за стіл.')
  ensure(ready.length>=2,'Потрібно щонайменше двоє гравців з фішками за столом.')
  checkTableCredit(room, ready)
  const cards = deck()
  const seats: PokerSeat[] = room.players.flatMap(player=>{
    const entry = ready.find(p=>p.id===player.id)
    if (!entry) return []
    room.cardGames![player.id].balance -= entry.buy
    return [{id:player.id,name:player.name,stack:entry.buy,street:0,total:0,folded:false,actedAt:null,action:'',payout:0,hand:cards.splice(-2)}]
  })
  const nextDealer = h && clockwise(h,h.button).find(p=>seats.some(s=>s.id===p.id))
  const button = nextDealer ? seats.findIndex(p=>p.id===nextDealer.id) : 0
  const small = (button + (seats.length===2 ? 0 : 1))%seats.length
  const big = (small+1)%seats.length
  const blind=room.arcadeRules?.pokerBlind ?? 1
  const bigBlind=blind*2
  put(seats[small], Math.min(seats[small].stack, blind))
  put(seats[big], Math.min(seats[big].stack, bigBlind))
  seats[small].action = 'Малий блайнд'
  seats[big].action = 'Великий блайнд'
  table.waiting = []
  const maxBlind = Math.max(seats[small].street, seats[big].street)
  table.hand = {seats,button,board:cards.splice(-5),revealed:0,turn:-1,deadline:null,revision:'',price:maxBlind,minRaise:bigBlind,
    message:`Блайнди ${blind} / ${bigBlind} ◎`,showdown:false}
  advance(room,table.hand,big,now)
}

export function pokerView(room: RoomState, you: string|null): PokerView|undefined {
  const table = room.poker
  if (!table) return
  const h = table.hand
  if (!h) return {waiting:table.waiting}
  const board = h.board.slice(0,h.revealed)
  const seats = h.seats.map(p=>{
    if (p.id!==you) return {...p,hand:[]}
    return {...p,rank:bestPoker([...p.hand,...board]).rank}
  })
  return {waiting:table.waiting,hand:{...h,board,seats,canRaise:h.turn>=0 && h.seats[h.turn].id===you && canRaise(h,h.seats[h.turn])}}
}

export const blackjackSchema = z.discriminatedUnion('type',[
  z.object({type:z.literal('sit'),buy:z.number().int().min(1).max(100000)}).strict(),
  z.object({type:z.literal('stand')}).strict(),
  z.object({type:z.literal('deal')}).strict(),
  z.object({type:z.literal('hit'),revision:z.uuid()}).strict(),
  z.object({type:z.literal('stop'),revision:z.uuid()}).strict(),
])
export type BlackjackAction = z.infer<typeof blackjackSchema>

function nextBlackjack(room:RoomState, h:PokerHand, now:number) {
  h.revision = randomUUID()
  const next = clockwise(h,h.turn).find(p=>p.actedAt===null)
  if (next) {
    h.turn = h.seats.indexOf(next)
    h.deadline = now+60000
    return
  }
  h.turn = -1
  h.showdown = true
  h.deadline = null
  const score = (p:PokerSeat)=>{
    const total = blackjackValue(p.hand)
    return total>21 ? 0 : total===21 && p.hand.length===2 ? 22 : total
  }
  const best = Math.max(...h.seats.map(score))
  const winners = clockwise(h,h.button).filter(p=>score(p)===best)
  const pot = h.seats.reduce((sum,p)=>sum+p.total,0)
  h.seats.forEach(p=>{p.won=winners.includes(p)})
  winners.forEach((p,i)=>{
    p.payout = Math.floor(pot/winners.length)+Number(i<pot%winners.length)
    room.cardGames![p.id].balance += p.payout
  })
  h.message = best ? 'Банк '+pot+' ◎ → '+winners.map(p=>p.name).join(', ') : 'Усі перебрали. Ставки повернуто.'
  h.board = []
}

export function blackjackTick(room:RoomState,now:number) {
  const h = room.blackjack?.hand
  if (!h?.deadline || h.deadline>now) return false
  const p = h.seats[h.turn]
  p.actedAt = 0
  p.action = 'Стоп'
  h.message = p.name+' · Стоп за таймером'
  nextBlackjack(room,h,now)
  return true
}

export function blackjackAction(room:RoomState,id:string,a:BlackjackAction,online:Set<string>,now:number) {
  ensure(room.players.some(p=>p.id===id),'Гравця не знайдено.')
  const t = room.blackjack ??= {waiting:[]} as NonNullable<RoomState['blackjack']>
  const h = t.hand
  if (a.type==='stop' || a.type==='hit') {
    ensure(h?.deadline && h.deadline>now && h.revision===a.revision && h.seats[h.turn].id===id,'Цей хід недоступний.')
    const p = h.seats[h.turn]
    if (a.type==='hit') {
      ensure(h.board.length > 0, 'У колоді закінчилися карти.')
      p.hand.push(h.board.pop()!)
    }
    const total = blackjackValue(p.hand)
    p.action = a.type==='stop' ? 'Стоп' : total>21 ? 'Перебір' : total===21 ? '21' : 'Взято карту'
    h.message = p.name+' · '+p.action
    if (a.type==='stop' || total>=21) p.actedAt=0
    if (p.actedAt===null) {h.revision=randomUUID();h.deadline=now+60000}
    else nextBlackjack(room,h,now)
    return
  }
  ensure(!h?.deadline,'Триває роздача.')
  if (a.type==='stand') return removePokerPlayer(room,id,'blackjack')
  if (a.type==='sit') {
    ensure(!t.waiting.some(p=>p.id===id),'Ви вже за столом.')
    ensure(!t.waiting.length || t.waiting[0].buy===a.buy,'Ставка столу змінилася.')
    ensure((room.cardGames?.[id]?.balance ?? 0)>=a.buy,'Недостатньо фішок.')
    t.waiting.push({id,buy:a.buy})
    return
  }
  const ready = t.waiting.filter(p=>online.has(p.id) && (room.cardGames?.[p.id]?.balance ?? 0)>=p.buy)
  ensure(ready.some(p=>p.id===id) || room.host===id,'Спершу сядьте за стіл.')
  ensure(ready.length>=2,'Потрібно двоє або більше гравців.')
  checkTableCredit(room, ready)
  const cards = Array.from({length:room.arcadeRules?.blackjackDecks ?? 1},()=>deck()).flat()
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  const seats:PokerSeat[] = ready.map(({id,buy})=>{
    room.cardGames![id].balance-=buy
    const hand = cards.splice(-2)
    const natural = blackjackValue(hand)===21
    return {id,hand,name:room.players.find(p=>p.id===id)!.name,stack:0,street:0,total:buy,payout:0,folded:false,
      actedAt:natural?0:null,action:natural?'Блекджек':'Очікує'}
  })
  t.waiting=[]
  const button = ((h?.button ?? -1)+1)%seats.length
  t.hand = {seats,turn:button,button,board:cards,price:ready[0].buy,minRaise:0,revealed:0,showdown:false,deadline:null,revision:'',message:'Карти роздано'}
  nextBlackjack(room,t.hand,now)
}

export function blackjackView(room:RoomState,you:string|null):PokerView|undefined {
  const t = room.blackjack
  if (!t) return
  const h = t.hand
  if (!h) return {waiting:t.waiting}
  const seats = h.seats.map(p=>p.id===you || h.showdown ? p : {...p,hand:p.hand.slice(1)})
  return {waiting:t.waiting,hand:{...h,board:[],seats,canRaise:false}}
}
