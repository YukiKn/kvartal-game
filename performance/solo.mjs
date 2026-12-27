import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { runLocal } from './local.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const browser = await chromium.launch()
try {
  await runLocal(() => {}, async url => {
    const host = io(url, { transports: ['websocket'] })
    try {
      const created = await host.timeout(5000).emitWithAck('create', { name: 'Анна', color: 1, listed: true })
      assert.equal(created.ok, true, created.error)
      const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' })
      const errors = []
      page.on('pageerror', error => errors.push(String(error)))
      page.on('console', item => { if (item.type() === 'error') errors.push(item.text()) })
      // Mock the profile UI only. Real, disposable guest Socket.IO sessions.
      await page.route('**/api/auth/**', route => route.fulfill({json: {
        user: { id: 'test', username: 'Олена', role: 'user' }, unread: 0, invites: [], friendRequests: [],
      }}))
      let loads = 0, events = 0
      page.on('websocket', socket => {
        socket.on('framesent', ({payload}) => {
          if (String(payload).includes('["solo",') && String(payload).includes('"type":"load"')) loads++
        })
        socket.on('framereceived', ({payload}) => {
          if (String(payload).includes('["lobbies",')) events++
        })
      })
      await page.goto(url + '/?game=miner')
      await page.waitForSelector('.miner-start-btn:enabled', {timeout:10000})
      await page.waitForTimeout(750)
      events = loads = 0
      for (let i=0; i<8; i++) {
        const result = await host.timeout(5000).emitWithAck('mode', i%2 ? 'board' : 'poker')
        assert.equal(result.ok, true, result.error)
        await page.waitForTimeout(200)
      }
      console.log({events, loads})
      assert.equal(events, 8)
      await page.locator('.solo-mode-switch button').nth(1).click()
      await page.waitForSelector('.cups-table')
      await page.locator('.solo-mode-switch button').first().click()
      await page.waitForSelector('.miner-start-btn:enabled')
      assert.deepEqual(errors, [])
      await page.close()
    } finally { host.disconnect() }
  })
} finally { await browser.close() }
