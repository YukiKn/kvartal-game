// Node 24+. No server, sockets, database or production environment required.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { writeFileSync, mkdirSync } from 'node:fs'
import { simulate } from './match.mjs'

const mix=['base','safe','bid','fast']
const scenarios = {
  two:{n:2},three:{n:3},four:{n:4},five:{n:5},six:{n:6},
  late:{after:120},poor:{onlyPoor:true},alt:{altAuction:true},
  reroll60:{reroll:60},reroll140:{reroll:140},reroll240:{reroll:240},
  noTrade:{trade:false},dearTrade:{multiple:2},noAuction:{rules:{auctions:false}},
  start1250:{rules:{startCash:1250}},salary150:{rules:{salary:150}},pot:{rules:{parkPot:true}},
  ...Object.fromEntries(['safe','bid','fast','rent','idle','red','hold','block','station','amber'].map(key=>[key,{challenger:key}])),
  ...Object.fromEntries(mix.map((_,i)=>['mix'+i,{policies:mix.slice(i).concat(mix.slice(0,i))}]))
}
if(isMainThread){
  const count=Number(process.argv[2]??2000)
  const workers=Number(process.argv[3]??Math.min(6,availableParallelism()))
  if(!Number.isSafeInteger(count)||count<2||!Number.isSafeInteger(workers)||workers<1)throw Error('Expected count >= 2 and workers >= 1')
  const dir=new URL('./runs/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  const keys=Object.keys(scenarios)
  const jobs=keys.flatMap(key=>Array.from({length:key==='four'?5:1},(_,part)=>({key,part})))
  const total=jobs.length
  async function schedule(){
    const w=new Worker(new URL(import.meta.url),{workerData:count})
    try{
      while(jobs.length){
        const job=jobs.shift()
        const data=await new Promise((resolve,reject)=>{
          function failure(err){reject(err)}
          w.once('error',failure)
          w.once('message',result=>{w.off('error',failure);resolve(result)})
          w.postMessage(job)
        })
        writeFileSync(new URL(job.key+'-'+job.part+'.json',dir),data)
        console.log(job.key,job.part,count)
      }
    } finally {await w.terminate()}
  }
  await Promise.all(Array.from({length:Math.min(workers,total)},schedule))
  writeFileSync(new URL('index.json',dir),JSON.stringify({count,keys,scenarios,total}))
  await import('./summary.mjs')
}else{
  parentPort.on('message',({key,part})=>{
    const config=scenarios[key]
    const batch=[]
    for(let i=0;i<workerData;i++){
      const seed=100000+part*workerData+i
      const options={...config,seed}
      if(config.challenger){
        options.policies=Array(4).fill('base')
        options.policies[seed%4]=config.challenger
      }
      try{batch.push(simulate(options))}catch(e){throw Error(key+' seed '+seed+' '+e.stack)}
    }
    parentPort.postMessage(JSON.stringify(batch))
  })
}
