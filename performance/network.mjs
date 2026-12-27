import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { runLocal } from './local.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const browser = await chromium.launch()
try {
  await runLocal(() => {}, async url => {
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency: 80, downloadThroughput: 1_000_000, uploadThroughput: 250_000,
      })
      await page.addInitScript(() => {
        new PerformanceObserver(list => {
          window.lcp = list.getEntries().at(-1).startTime
        }).observe({ type: 'largest-contentful-paint', buffered: true })
        const observer = new MutationObserver(() => {
          if (document.querySelector('.home-mode-card')) {
            window.ready = performance.now()
            observer.disconnect()
          }
        })
        observer.observe(document, { childList: true, subtree: true })
      })
      await page.goto(url)
      await page.waitForSelector('.home-mode-card')
      await page.waitForTimeout(1500)
      const result = await page.evaluate(() => ({
        ready: Math.round(window.ready), lcp: Math.round(window.lcp),
        cards: document.querySelectorAll('.home-mode-card').length,
      }))
      assert.equal(result.cards, 7)
      assert(result.lcp > 0)
      console.log(JSON.stringify(result))
      await page.close()
    }
  })
} finally { await browser.close() }
