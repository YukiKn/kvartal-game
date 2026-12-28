// Test-only boundary in a disposable child. All SQL goes to a real pg.Client.
import { Client } from 'pg'
import { Server } from 'node:http'
import assert from 'node:assert/strict'

assert.ok(process.send)
const target = new URL(process.env.AUTH_DATABASE_URL)
assert.equal(target.hostname,'127.0.0.1')
assert.equal(target.pathname,'/kvartal_test')
const listen = Server.prototype.listen
Server.prototype.listen = function(port) { return listen.call(this,port,'127.0.0.1') }

const query = Client.prototype.query
const payouts = new WeakSet()
const point = process.env.CRASH_POINT
function pauseAtCommit(pid) {
  process.send({point,pid})
  return new Promise(()=>{}) // Parent must kill this process, never send the ACK.
}
Client.prototype.query = function(sql,...args) {
  if (typeof sql === 'string' && sql.includes('INSERT INTO kvartal_auth_stat_events') && args[0]?.[2]==='cups')
    payouts.add(this)
  if (sql==='COMMIT' && payouts.delete(this)) {
    if (point==='before') return pauseAtCommit(this.processID)
    if (point==='after') return query.call(this,sql,...args).then(()=>pauseAtCommit(this.processID))
  }
  return query.call(this,sql,...args)
}
await import('../../server/index.ts')
process.send({point:'started'})
