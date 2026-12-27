import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { runLocal } from './local.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const browser = await chromium.launch()
console.log('Chromium', browser.version())
try {
  await runLocal(() => {}, async url => {
    for (const width of [1440,390]) {
      for (let i=0;i<3;i++) {
        const page = await browser.newPage({viewport:{width,height:900}, reducedMotion:width===390?'reduce':'no-preference'})
        page.setDefaultTimeout(10000)
        const errors = []
        page.on('pageerror', error => errors.push(String(error)))
        page.on('console', item => { if(item.type()==='error') errors.push(item.text()) })
        await page.addInitScript(() => {
          const observer = new MutationObserver(() => {
            if (document.querySelector('.home-mode-card')) {
              window.homeReady = performance.now()
              observer.disconnect()
            }
          })
          observer.observe(document,{childList:true,subtree:true})
        })
        for (const cache of ['cold','warm']) {
          await page.goto(url)
          await page.waitForSelector('.home-mode-card')
          await page.evaluate(() => document.fonts.ready)
          await page.waitForTimeout(650)
          const metrics = await page.evaluate(() => {
            const assets = performance.getEntriesByType('resource').filter(e=>!/(\/api\/|socket\.io)/.test(e.name))
            return { ready:Math.round(window.homeReady), count:assets.length,
              encoded:assets.reduce((sum,e)=>sum+e.encodedBodySize,0),
              transfer:assets.reduce((sum,e)=>sum+e.transferSize,0),
              requests:assets.map(e=>[e.name.split('/').pop(),e.transferSize]) }
          })
          if(i!==0) delete metrics.requests
          console.log(JSON.stringify({width,i,cache,...metrics}))
          assert.equal(await page.locator('.home-mode-card').count(),7)
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        }
        if (!i) {
          await page.locator('.account-trigger').click()
          await page.waitForSelector('dialog.auth-dialog[open]')
          await page.keyboard.press('Escape')
          await page.waitForSelector('dialog.auth-dialog[open]',{state:'hidden'})
          for (const mode of ['board','poker','durak','blackjack','miner','roulette','cups']) {
            await page.locator('.home-mode-card[data-mode="'+mode+'"]').click()
            await page.waitForSelector(mode==='board'?'.board':'.preview-copy',{state:'attached'})
            await page.waitForTimeout(350)
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),mode)
            if (mode==='board') console.log('board', width, await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('lviv-tram')).map(e=>[e.name,e.encodedBodySize])))
            await page.goto(url)
            await page.waitForSelector('.home-mode-card')
          }
        }
        assert.deepEqual(errors,[])
        await page.close()
      }
    }
  })
} finally { await browser.close() }
