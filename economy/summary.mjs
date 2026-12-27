import { readFileSync,writeFileSync } from 'node:fs'
import { sets } from './match.mjs'
import { houseCost,rentRate } from '../shared/board.ts'
const read=name=>JSON.parse(readFileSync(new URL('./runs/'+name+'.json',import.meta.url),'utf8').replace(/^\uFEFF/,''))
const {count,keys,total,scenarios}=read('index')
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const mean=xs=>xs.length?sum(xs)/xs.length:null
function stats(xs){
  if(!xs.length)return null
  const sorted=xs.slice().sort((a,b)=>a-b),avg=mean(xs)
  const q=p=>sorted[Math.ceil(xs.length*p)-1]
  const sd=xs.length>1?Math.sqrt(sum(xs.map(x=>(x-avg)**2))/(xs.length-1)):0
  return {mean:avg,p10:q(.1),p50:q(.5),p90:q(.9),sd,half95:1.96*sd/Math.sqrt(xs.length)}
}
const frequency=(xs,f)=>xs.filter(f).length
const avgKeys='actions rolls direct draws casino auctions sold discount auctionValue trades builds mortgages expired redeems debts rent taxes salary spins spinNet bankrupt cash'.split(' ')
function aggregate(data){
  const n=data[0].n, done=data.filter(x=>x.winner>=0)
  const margin=stats(data.map(x=>Number(x.winner===0)-Number(x.winner===n-1)))
  const weak=data.flatMap(x=>x.weak.map(([i,t,k])=>({win:i===x.winner,left:x.turns-t,until:x.out[i]?x.out[i]-t:null,k,open:x.winner<0&&!x.out[i]})))
  const leader=[15,35,60].map(when=>{
    const obs=done.flatMap(x=>x.checkpoints.filter(([t,,i])=>t===when&&i>=0).map(([,k,i])=>[k,i===x.winner]))
    return {when,unique:obs.length,wins:frequency(obs,x=>x[1]),neutral:mean(obs.map(x=>1/x[0]))}
  })
  const first=done.filter(x=>x.firstGroup)
  const station=done.filter(x=>x.firstStation)
  return {
    size:data.length,complete:done.length,seatWins:Array.from({length:n},(_,i)=>frequency(data,x=>x.winner===i)),margin,
    turns:stats(data.map(x=>x.turns)),finishedTurns:stats(done.map(x=>x.turns)),
    firstOut:stats(done.map(x=>x.firstOut)),wait:stats(done.map(x=>x.turns-x.firstOut)),
    noGroup:frequency(data,x=>!x.firstGroup),noGroupOpen:frequency(data,x=>!x.firstGroup&&x.winner<0),
    bySeat:Array.from({length:n},(_,i)=>frequency(first,x=>x.firstGroup[1]===i)),
    stationCount:station.length,stationWins:frequency(station,x=>x.firstStation[1]===x.winner),
    firstGroupCount:first.length,firstGroupWins:frequency(first,x=>x.firstGroup[1]===x.winner),
    firstGroupTurn:stats(first.map(x=>x.firstFullTurn)),leader,
    weak:{count:weak.length,wins:frequency(weak,x=>x.win),open:frequency(weak,x=>x.open),
      neutral:mean(weak.map(x=>1/x.k)),left:stats(weak.map(x=>x.left)),
      until:stats(weak.flatMap(x=>x.until===null?[]:[x.until])),long:frequency(weak,x=>x.until>=50)},
    bankruptAny:frequency(data,x=>x.bankrupt>0),cash15:mean(data.flatMap(x=>x.cash15==null?[]:[x.cash15])),
    averages:Object.fromEntries(avgKeys.map(k=>[k,mean(data.map(x=>x[k]))]))
  }
}
const base=Array.from({length:5},(_,i)=>read('four-'+i)).flat()
const pair=base.slice(0,count)
const win=x=>Number(x.winner===x.seed%4)
const report={count,simulations:count*total,scenarios,main:{four:aggregate(base)},paired:{},mix:{},groups:{}}
report.control={wins:sum(pair.map(win)),...aggregate(pair)}
const mixed=[]
for(const k of keys){
  if(k==='four')continue
  const d=read(k+'-0')
  if(k.startsWith('mix')){mixed.push(d);continue}
  report.main[k]=aggregate(d)
  if(scenarios[k].n)continue
  if(d.some((x,i)=>x.seed!==pair[i].seed))throw Error('Seed mismatch')
  const delta=f=>stats(d.map((x,i)=>f(x)-f(pair[i])))
  const stillPlaying=pair.filter(x=>x.turns>(scenarios[k].reroll??0))
  report.paired[k]={eligible:stillPlaying.length,wins:sum(d.map(win)),winChange:delta(win),duration:delta(x=>x.turns),
    actions:delta(x=>x.actions),changed:frequency(d,(x,i)=>x.winner!==pair[i].winner)}
}
const all=mixed.flat()
for(const name of scenarios.mix0.policies){
  const victory=x=>Number(x.policies[x.winner]===name)
  const bySeed=pair.map((_,i)=>mean(mixed.map(row=>victory(row[i]))))
  report.mix[name]={rate:stats(bySeed),wins:sum(all.map(victory)),
    seats:Array.from({length:4},(_,j)=>frequency(all,x=>x.winner===j&&victory(x)))}
}
report.rotation={...aggregate(all),sameSeat:frequency(pair,(_,i)=>mixed[0][i].winner>=0&&mixed.every(row=>row[i].winner===mixed[0][i].winner))}
const rolls=sum(base.map(x=>x.rolls))
const visits=Array.from({length:40},(_,i)=>sum(base.map(x=>x.visits[i])))
report.exposure={visits,rolls}
for(const [key,cells] of Object.entries(sets)){
  const buy=sum(cells.map(c=>c.price))
  const step=sum(cells.map(c=>houseCost(c)))
  const hits=sum(cells.map(c=>visits[c.id]))
  const first=base.filter(x=>x.winner>=0&&x.firstGroup?.[0]===key)
  const levels=Array.from({length:step?6:1},(_,level)=>{
    const assets=Object.fromEntries(cells.map(c=>[c.id,{owner:'A',mortgaged:false,level}]))
    let gross=sum(cells.map(c=>rentRate(c,assets).rate*visits[c.id]))
    if(key==='station')gross+=sum(base.map(x=>x.premiumStation))*rentRate(cells[0],assets).rate
    if(key==='utility')gross=sum(base.map(x=>x.utilityDice*rentRate(cells[0],assets).rate+x.premiumUtility*7*rentRate(cells[0],assets,true).rate))
    const cost=buy+level*step
    return {cost,expected:gross/rolls,payback:cost*rolls/gross}
  })
  report.groups[key]={buy,step,hitsPer100:100*hits/rolls,levels,first:first.length,won:frequency(first,x=>x.firstGroup[1]===x.winner)}
}
writeFileSync(new URL('./balanced.json',import.meta.url),JSON.stringify(report,(_,v)=>typeof v==='number'?Number(v.toFixed(7)):v,2)+'\n')
console.log('Summarized',report.simulations)
