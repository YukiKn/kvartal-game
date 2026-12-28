import {cluster} from '../postgres/cluster.mjs'
import {run} from './suite.mjs'

const sizes=[768,390,1440]
const requested=process.argv.slice(2).map(Number)
if(requested.some(width=>!sizes.includes(width))) throw new Error('Expected 390, 768 or 1440')
const failures=[]
const db=await cluster()
try {
  for(const width of requested.length ? requested : sizes){
    for(const theme of ['dark','light']){
      try {
        await run(db,width,theme)
        console.log('PASS',width,theme)
      } catch(error){
        failures.push([width,theme])
        console.error(error)
      }
    }
  }
} finally { await db.stop() }
if(failures.length) throw new Error('Failed UX profiles: '+JSON.stringify(failures))
