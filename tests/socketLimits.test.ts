import assert from 'node:assert/strict'
import test from 'node:test'
import { socketLimits } from '../server/socketLimits.ts'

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
