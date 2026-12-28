import assert from 'node:assert/strict'
import test from 'node:test'
import { commandLimits, protectedJoins, socketLimits } from '../server/socketLimits.ts'

test('кімнатні події мають спільну квоту акаунта та незалежну квоту іншого гравця', () => {
  const allow = socketLimits()
  assert.equal(allow('account:a','chat',350,100),true)
  assert.equal(allow('account:a','chat',350,101),false)
  assert.equal(allow('account:b','chat',350,101),true)
  assert.equal(allow('account:a','chat',350,450),true)
  for(let n=0;n<21;n++) assert.equal(allow('account:a','mode',0,500),true)
  assert.equal(allow('account:a','mode',0,500),false)
  assert.equal(allow('account:a','mode',0,1100),true)
})

test('підключення і акаунт мають незалежні обмеження, черга спільна між вкладками', () => {
  const take = commandLimits()
  const jobs = Array.from({ length: 8 }, (_, i) => take('tab'+i,'A','mode',0,100)!)
  for (const release of jobs) assert.equal(typeof release,'function')
  assert.equal(take('new','A','mode',0,110),undefined)
  jobs.forEach(release=>release())
  take('new','A','chat',350,120)!()
  assert.equal(take('other','A','chat',350,130),undefined)
  assert.equal(take('new','B','chat',350,130),undefined)
  take('another','B','chat',350,130)!()
  for (let i=0;i<24;i++) take(String(i),'shared','mode',0,200)!()
  assert.equal(take('fresh','shared','mode',0,201),undefined)
})

test('спроби входу обмежені на сокет, акаунт і кімнату з відновленням через хвилину', () => {
  const allow = protectedJoins()
  for (let i=0;i<6;i++) assert.ok(allow('AAAAA','tab'+i,'same',100+i))
  assert.ok(!allow('BBBBB','new','same',200))
  for (let i=0;i<6;i++) assert.ok(allow('AAAAA','guest',undefined,200))
  assert.ok(!allow('BBBBB','guest',undefined,300))
  for (let i=0;i<18;i++) assert.ok(allow('AAAAA','new'+i,undefined,350))
  assert.ok(!allow('AAAAA','last',undefined,400))
  assert.ok(allow('BBBBB','last',undefined,400))
  assert.ok(allow('AAAAA','tab0','same',60100))
})
