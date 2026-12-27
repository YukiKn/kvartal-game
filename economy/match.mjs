// All mutations of game state go through the real board engine. Only its output log is drained.
import { applyAction, createRoom, playerFor } from '../server/game.ts'
import { board, properties, groups, houseCost, rentRate, minimumBid, canMortgage } from '../shared/board.ts'
import { defaultRules } from '../shared/protocol.ts'

export const sets = Object.fromEntries([...Object.keys(groups),'station','utility'].map(g =>
  [g, properties.filter(c => (c.group ?? c.kind) === g)]))
const streets = Object.values(sets).slice(0,8)
const cost = board.map(c => 'price' in c ? houseCost(c) : 0)
const playable = properties.filter(c=>c.group)
const groupOf = c => sets[c.group ?? c.kind]
export const profiles = {
  base: {reserve:150, build:100, bid:1},
  fast: {reserve:0, build:0, bid:1.15},
  safe: {reserve:350, build:250, bid:0.9},
  bid: {reserve:150, build:100, bid:1, auction:true},
  rent: {reserve:150, build:100, bid:1, yield:true},
  idle: {reserve:150, build:100, bid:1, noBuild:true},
  hold: {reserve:150, build:100, bid:1, noSell:true},
  block: {reserve:150, build:100, bid:1, noSell:true, noBuyTrade:true},
  station: {reserve:150, build:100, bid:1, focus:'station'},
  amber: {reserve:150, build:100, bid:1, focus:'amber'},
  red: {reserve:150, build:100, bid:1, stake:50},
}
export function rng(seed) {
  let a = seed >>> 0
  return (min,max) => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t)
    return min + Math.floor(((t ^ t >>> 14) >>> 0) / 4294967296 * (max-min))
  }
}
const own = (r,p,c) => r.assets[c.id]?.owner === p.id
const complete = (r,p,g) => g.every(c=>own(r,p,c) && !r.assets[c.id].mortgaged)
const count = (r,p,c) => groupOf(c).reduce((k,x)=>k+Number(own(r,p,x)),0)
const last = (r,p,c) => count(r,p,c) === groupOf(c).length-1
const capPrice = (r,p,c,policy) => {
  const full = last(r,p,c) || policy.focus === (c.group ?? c.kind)
  const factor = full ? 1.4 : policy.yield && c.group && c.rents[0]/c.price < .12 ? .72 : policy.bid
  return Math.min(p.cash - (full ? 0 : policy.reserve), Math.floor(c.price*factor))
}
function liquid(r,p) {
  let sum=p.cash
  for (const c of properties) if (own(r,p,c) && !r.assets[c.id].mortgaged)
    sum+= Math.floor(c.price/2)+r.assets[c.id].level*Math.floor(cost[c.id]/2)
  return sum
}
const bundle = (cash,cells=[])=>({cash,cells,passes:0})
const playerId = i=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')

export function simulate({seed,n=4,policies=Array(n).fill('base'),rules={},trade=true,multiple=1.5,after=0,onlyPoor=false,altAuction=false,reroll=0,limit=1200,check=false}) {
  let random=rng(seed)
  const choices=rng(seed^(altAuction?0x941f5213:0x6eb90c27))
  const members=Array.from({length:n},(_,i)=>playerFor(playerId(i),{name:'P'+i,color:i}))
  const r=createRoom('SIM01',members[0],0)
  const online=new Set(members.map(p=>p.id))
  // Equivalent to server/index.ts joining the other seats in the lobby.
  r.players.push(...members.slice(1))
  const lobby=(p,a)=>applyAction(r,p.id,a,0,online,random)
  lobby(members[0],{type:'rules',rules:{...defaultRules,...rules}})
  for(const p of members) lobby(p,{type:'ready',ready:true})
  lobby(members[0],{type:'start'})
  const players=r.players
  const index=new Map(players.map((p,i)=>[p.id,i]))
  const profile=p=>profiles[policies[index.get(p.id)]]
  const visits=Array(40).fill(0),out=Array(n).fill(0)
  const m={seed,n,policies,visits,out,rolls:0,actions:0,auctions:0,sold:0,discount:0,auctionValue:0,
    direct:0,trades:0,builds:0,mortgages:0,expired:0,redeems:0,debts:0,rent:0,taxes:0,salary:0,
    draws:0,premiumStation:0,premiumUtility:0,utilityDice:0,casino:0,spins:0,spinNet:0,firstStation:null,firstGroup:null,weak:[],checkpoints:[],cash15:null,firstOut:null,firstFullTurn:null}
  let clock=1, lastTurn=0, nAlive=n
  const alive=()=>players.filter(p=>!p.bankrupt)
  function act(p,type,params={}) {
    const before=r.auction,oldDebt=r.debt,oldRent=r.rentCharge
    const pos=r.movement?.path.length??0
    applyAction(r,p.id,{type,...params},clock++,online,random)
    m.actions++
    if(m.actions>limit*100) throw Error('loop '+seed)
    if(type==='roll') m.rolls++
    if(type==='draw') m.draws++
    if(type==='roulette'){m.spins++;m.spinNet+=r.roulette.payout-params.stake}
    if(r.phase==='roulette')m.casino++
    if(type==='buy') m.direct++
    if(type==='build') m.builds++
    if(type==='mortgage') m.mortgages++
    if(type==='redeem') m.redeems++
    if(type==='accept') m.trades++
    if(r.debt && r.debt!==oldDebt) m.debts++
    if(r.rentCharge && r.rentCharge!==oldRent) m.rent+=r.rentCharge.amount
    if(type==='roll' || (r.movement?.path.length??0)>pos) {
      const move=r.movement?.path
      if(move?.length) {
        const c=board[move.at(-1)]
        visits[c.id]++
        if(c.kind==='utility'){
          if(type==='draw')m.premiumUtility++
          else m.utilityDice+=r.dice[0]+r.dice[1]
        }
        // Only "next station" doubles rent. Direct movement to cell 5 has no bonus.
        if(c.kind==='station' && type==='draw' && r.logs.some(e=>/Оновлення цифрових|Звернення до цифрового/.test(e.text)))m.premiumStation++
        if(c.kind==='tax') m.taxes+=c.amount
      }
    }
    for(const e of r.logs) {
      if(e.text.startsWith('Банк повертає')) m.expired++
      if(e.text.includes(' за коло ')) m.salary+=Number(e.text.split(' отримує ')[1].split(' ₡')[0].replace(/\s/g,''))
    }
    r.logs.length=0
    if(before && before!==r.auction && before.leader) {
      m.sold++
      m.auctionValue+=board[before.cell].price
      m.discount+=board[before.cell].price-before.price
    }
    if(!m.firstStation && (type==='buy'||type==='redeem'||type==='bankrupt'||(before && before!==r.auction))) {
      const a=r.assets[5]
      if(a && sets.station.every(c=>r.assets[c.id]?.owner===a.owner && !r.assets[c.id].mortgaged))m.firstStation=[r.turnNumber,index.get(a.owner)]
    }
    if(!m.firstGroup && (type==='buy'||type==='accept'||type==='redeem'||type==='bankrupt'||(before && before!==r.auction))) {
      for(const g of streets) {
        const asset=r.assets[g[0].id]
        if(asset && g.every(c=>r.assets[c.id]?.owner===asset.owner && !r.assets[c.id].mortgaged)) {
          m.firstGroup=[g[0].group,index.get(asset.owner)]
          m.firstFullTurn=r.turnNumber
          break
        }
      }
    }
    if(check) {
      if(players.some(x=>x.cash<0||!Number.isSafeInteger(x.cash))) throw Error('bad balance')
      if(Object.values(r.assets).some(a=>players[index.get(a.owner)].bankrupt || a.level<0 || a.level>5)) throw Error('bad asset')
      if((r.status==='finished') !== (alive().length===1)) throw Error('bad finish')
    }
  }
  function auction() {
    const lot=r.auction,c=board[lot.cell]
    m.auctions++
    let cursor=choices(0,n)
    while(r.auction===lot) {
      const p=players[cursor++%n]
      if(p.bankrupt||p.id===lot.leader||lot.passed.includes(p.id)) continue
      const max=capPrice(r,p,c,profile(p)), min=minimumBid(c,lot.price)
      if(max<min) act(p,'pass')
      else act(p,'bid',{amount: Math.min(max,Math.max(min,lot.price+Math.ceil(c.price/10)))})
    }
  }
  // A willing seller releases a lone street for 150% of list. No gifts or forced transfers.
  function deal(p) {
    if(!trade || r.turnNumber<=after || profile(p).noBuyTrade || p.cash<90+profile(p).reserve) return
    for(const g of streets) {
      if(g.filter(c=>own(r,p,c)&&!r.assets[c.id].mortgaged).length!==g.length-1) continue
      const c=g.find(c=>!own(r,p,c))
      if(!c || !r.assets[c.id] || r.assets[c.id].mortgaged) continue
      const seller=players[index.get(r.assets[c.id].owner)]
      if(profile(seller).noSell || (onlyPoor && seller.cash>=200)) continue
      const price=Math.ceil(c.price*multiple)
      if(p.cash<price+profile(p).reserve || count(r,seller,c)!==1) continue
      act(p,'trade',{to:seller.id,offer:bundle(price),want:bundle(0,[c.id])})
      act(seller,'accept',{id:r.trades[0].id})
      return
    }
  }
  function manage(p,policy) {
    for(const c of properties) if(own(r,p,c) && r.assets[c.id].mortgaged) {
      const principal=Math.floor(c.price/2)
      if(p.cash>=principal+Math.ceil(principal/10)+policy.reserve) act(p,'redeem',{cell:c.id})
    }
    deal(p)
    if(policy.noBuild||p.cash<50+policy.build) return
    let best=0,pick
    for(const g of streets) if(complete(r,p,g)) {
      const level=Math.min(...g.map(c=>r.assets[c.id].level))
      if(level>=5) continue
      for(const c of g) {
        if(r.assets[c.id].level!==level||p.cash<cost[c.id]+policy.build) continue
        const gain=(c.rents[level+1]-rentRate(c,r.assets).rate)/cost[c.id]
        if(gain>best){best=gain;pick=c}
      }
    }
    if(pick) {
      let houses=32,hotels=12
      for(const a of Object.values(r.assets)) {if(a.level===5)hotels--;else houses-=a.level}
      if(r.assets[pick.id].level===4?hotels>0:houses>0)act(p,'build',{cell:pick.id})
    }
  }
  function debt(p) {
    let candidate, score=Infinity
    for(const c of properties) if(own(r,p,c)&&canMortgage(c,r.assets)) {
      const rate=rentRate(c,r.assets)
      const value=(rate.basis==='dice'?7:1)*rate.rate/c.price+(complete(r,p,groupOf(c))?1:0)
      if(value<score){score=value;candidate=c}
    }
    if(candidate) return act(p,'mortgage',{cell:candidate.id})
    const built=playable.filter(c=>own(r,p,c)&&r.assets[c.id].level>0)
    if(built.length) {
      const c=built.sort((x,y)=>r.assets[y.id].level-r.assets[x.id].level || cost[y.id]-cost[x.id])[0]
      const shortage=r.assets[c.id].level===5 && Object.values(r.assets).reduce((s,a)=>s+(a.level<5?a.level:0),0)>28
      return act(p,shortage?'sellGroup':'sell',{cell:c.id})
    }
    m.firstOut??=r.turnNumber
    out[index.get(p.id)]=r.turnNumber
    nAlive--
    act(p,'bankrupt')
  }
  function observe() {
    const values=players.map(p=>p.bankrupt?0:liquid(r,p))
    const max=Math.max(...values)
    if(r.turnNumber===15*n+1)m.cash15=players.reduce((s,p)=>s+p.cash,0)
    for(let i=0;i<n;i++) {
      const p=players[i]
      if(!p.bankrupt && values[i]*4<=max && max>0 && !streets.some(g=>complete(r,p,g))
        && !m.weak.some(x=>x[0]===i)) m.weak.push([i,r.turnNumber,nAlive])
    }
    if([15,35,60].includes((r.turnNumber-1)/n)) {
      const leaders=values.flatMap((v,i)=>v===max?[i]:[])
      m.checkpoints.push([(r.turnNumber-1)/n,nAlive,leaders.length===1?leaders[0]:-1,values])
    }
  }
  while(r.status==='playing' && r.turnNumber<=limit) {
    if(r.phase==='auction'){auction();continue}
    const p=players[r.turn],policy=profile(p)
    if(p.bankrupt)throw Error('lost turn')
    if(lastTurn!==r.turnNumber) {
      lastTurn=r.turnNumber
      if(lastTurn===reroll+1 && reroll) random=rng(seed^0x35713c0d)
      if((lastTurn-1)%n===0)observe()
    }
    switch(r.phase) {
      case 'roll':
        if(!r.doubles && !r.builtThisTurn)manage(p,policy)
        if(p.jailed && p.passes.length) act(p,'jailCard')
        act(p,'roll'); break
      case 'draw':act(p,'draw',{deck:r.pendingDeck});break
      case 'buy':{
        const c=board[p.position]
        act(p,(!policy.auction || !r.rules.auctions) && capPrice(r,p,c,policy)>=c.price?'buy':'decline')
        break
      }
      case 'roulette':
        if(policy.stake && p.cash>=policy.stake)act(p,'roulette',{color:'red',stake:policy.stake})
        else act(p,'skipRoulette')
        break
      case 'manage':act(p,'end');break
      case 'debt':debt(p);break
      default:throw Error(r.phase)
    }
  }
  m.turns=Math.min(limit,r.turnNumber)
  m.winner=r.winner?index.get(r.winner):-1
  m.bankrupt=n-nAlive
  m.cash=players.reduce((s,p)=>s+p.cash,0)
  return m
}
