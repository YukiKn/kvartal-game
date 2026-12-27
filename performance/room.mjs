import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { runLocal } from './local.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const browser = await chromium.launch()
try {
  await runLocal(() => {}, async url => {
    const client = io(url, { transports: ['websocket'] })
    try {
      const result = await client.timeout(5000).emitWithAck('create', { name: 'Олена', color: 0 })
      assert.equal(result.ok, true, result.error)
      for (const width of [1440, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
        const errors = []
        page.on('pageerror', error => errors.push(String(error)))
        page.on('console', item => { if (item.type() === 'error') errors.push(item.text()) })
        page.setDefaultTimeout(10000)
        await page.addInitScript(session => {
          localStorage.setItem('kvartal-sessions', JSON.stringify({ [session.code]: session }))
          // Count commits with fresh props on the SVG wheel's root wrapper.
          // This hook is for the pinned React build only, never loaded by the app.
          let previous
          window.counts = { commits: 0, wheel: 0 }
          window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
            supportsFiber: true, inject: () => 1, onCommitFiberUnmount() {},
            onCommitFiberRoot(_, root) {
              let found = false
              function visit(node) {
                if (!node || found) return
                if (node.type === 'div' && node.memoizedProps?.className === 'roulette-wheel-wrap') {
                  found = true
                  window.counts.commits++
                  if (previous !== node.memoizedProps) window.counts.wheel++
                  previous = node.memoizedProps
                  return
                }
                visit(node.child)
                visit(node.sibling)
              }
              visit(root.current)
            },
          }
        }, result.data)
        await page.goto(url + '/?room=' + result.data.code + '&game=roulette')
        await page.waitForSelector('.casino-wheel-svg')
        await page.waitForTimeout(500)
        const start = await page.evaluate(() => ({ ...window.counts }))
        await page.waitForTimeout(3000)
        const end = await page.evaluate(() => window.counts)
        assert(start.wheel >= 1 && end.commits > start.commits)
        console.log({ width, commits: end.commits - start.commits, wheel: end.wheel - start.wheel })
        for (const mode of ['poker', 'blackjack', 'durak', 'board', 'roulette']) {
          await page.locator('.game-mode-trigger').click()
          await page.locator('[role=menuitemradio][data-mode="'+mode+'"]').click()
          await page.waitForSelector('main[data-game="'+mode+'"] ' + (mode === 'board' ? '.board' : mode === 'roulette' ? '.casino-wheel-svg' : '.club-layout'))
        }
        await page.reload()
        await page.waitForSelector('.game-mode-trigger')
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally { client.disconnect() }
  })
} finally { await browser.close() }
