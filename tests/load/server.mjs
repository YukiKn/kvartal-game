// Instrument the isolated application process only. Never load this from production.
import { Client, Pool } from 'pg'
import { Server } from 'node:http'
import { monitorEventLoopDelay, createHistogram } from 'node:perf_hooks'
import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import assert from 'node:assert/strict'

const target = new URL(process.env.AUTH_DATABASE_URL)
assert.ok(process.send && target.hostname === '127.0.0.1' && target.pathname === '/kvartal_test')
const listen = Server.prototype.listen
Server.prototype.listen = function(port) { return listen.call(this,port,'127.0.0.1') }
// Reproducibly reach the property at cell 3 for each auction.
let die = 0
const original = crypto.randomInt
crypto.randomInt = (...args) => args.length === 2 && args[0] === 1 && args[1] === 7
  ? 1 + die++ % 2 : original(...args)
syncBuiltinESMExports()

const lag = monitorEventLoopDelay({resolution:10})
const sql = createHistogram(), pool = createHistogram()
let start, cpu, peak, heap, queue, failures, reads, sample
function track(object,key,histogram) {
  const fn = object[key]
  object[key] = function(...args) {
    const before = process.hrtime.bigint()
    if (key === 'query' && /SELECT payload FROM kvartal_game_history/.test(args[0])) reads++
    const done = error => {
      histogram.record(process.hrtime.bigint()-before || 1n)
      if (error) failures++
    }
    const cb = args.at(-1)
    if (typeof cb === 'function') {
      args[args.length-1] = function(...out) {
        done(out[0])
        return cb.apply(this,out)
      }
    }
    const result = fn.apply(this,args)
    if (key === 'connect') queue = Math.max(queue,this.waitingCount)
    if (result?.then) return result.then(value=>{done(); return value},err=>{done(err); throw err})
    return result
  }
}
track(Pool.prototype,'connect',pool)
track(Client.prototype,'query',sql)
function memory() {
  const m=process.memoryUsage()
  peak=Math.max(peak,m.rss)
  heap=Math.max(heap,m.heapUsed)
  return {rss:m.rss,heap:m.heapUsed}
}
function stats(h) {
  return {n:h.count,p50:h.percentile(50)/1e6,p95:h.percentile(95)/1e6,p99:h.percentile(99)/1e6,max:h.max/1e6}
}
await import('../../server/index.ts')
process.on('message',action=>{
  if (action === 'reset') {
    peak=heap=queue=reads=failures=0
    for(const h of [lag,sql,pool]) h.reset()
    lag.enable()
    start=performance.now()
    cpu=process.cpuUsage()
    memory()
    clearInterval(sample)
    sample=setInterval(memory,100)
    process.send('ready')
  } else {
    const usage=process.cpuUsage(cpu)
    const seconds=(performance.now()-start)/1000
    process.send({seconds,cpu:(usage.user+usage.system)/10000/seconds,...memory(),peak,heapPeak:heap,
      lag:stats(lag),sql:stats(sql),pool:stats(pool),queue,reads,failures})
  }
})
process.send('started')
