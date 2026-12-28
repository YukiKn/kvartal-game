import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import express from 'express'
import type { Pool } from 'pg'
import { checkPostgres, healthRoutes, readiness } from '../server/health.ts'

test('HTTP · помилка сховища не зупиняє liveness та не потрапляє до відповіді', async t => {
  const app = express()
  let down = true
  let calls = 0
  healthRoutes(app,readiness(async () => {
    calls++
    if (down) throw new Error('private fixture')
  },100,0))
  const server = app.listen(0,'127.0.0.1')
  t.after(() => { server.close() })
  await once(server,'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:'+address.port+'/health/'
  assert.equal((await fetch(url+'live')).status,200)
  assert.equal(calls,0)
  const failed = await fetch(url+'ready')
  assert.equal(failed.status,503)
  assert.deepEqual(await failed.json(),{status:'unavailable'})
  assert.equal(failed.headers.get('cache-control'),'no-store')
  down = false
  assert.equal((await fetch(url+'ready')).status,200)
})

test('Прострочене очікування пулу не накопичує запити й повертає пізнє з’єднання', async () => {
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish=resolve })
  let connections=0, queries=0, releases=0
  const pool = {connect:async () => {
    connections++
    await pending
    return Object.assign(new EventEmitter(),{query:async () => { queries++; return {rows:[{readonly:'off'}]} },release:()=>releases++})
  }} as unknown as Pool
  const ready=readiness(signal=>checkPostgres(pool,signal),40,0)
  assert.deepEqual(await Promise.all([ready(),ready()]),[false,false])
  assert.equal(await ready(),false)
  assert.equal(connections,1)
  finish()
  await wait(0)
  assert.equal(releases,1)
  assert.equal(queries,0)
  assert.ok(await ready())
  assert.equal(releases,2)
})

test('Завислий SQL відкидає клієнта один раз, режим лише читання дає відмову', async () => {
  const released:unknown[]=[]
  let finish!:()=>void
  const pending = new Promise<void>(resolve => { finish=resolve })
  const pool = {connect:async () => Object.assign(new EventEmitter(),{
    query:async () => { await pending; return {rows:[{readonly:'on'}]} },
    release:(destroy?:boolean)=>released.push(destroy),
  })} as unknown as Pool
  const ready=readiness(signal=>checkPostgres(pool,signal),40,0)
  assert.equal(await ready(),false)
  assert.deepEqual(released,[true])
  finish()
  await wait(0)
  assert.equal(await ready(),false)
  assert.deepEqual(released,[true,undefined])
})
