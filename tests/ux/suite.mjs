import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { freePort } from '../postgres/cluster.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const click=(page,name)=>button(page,name).first().click()
const visible=(page,text)=>page.getByText(text,{exact:false}).first().waitFor()
export async function run(test,width,theme){
  const port=await freePort(), url='http://127.0.0.1:'+port
  const child=fork(new URL('./server.mjs',import.meta.url),[],{
    env:{...test.env,PORT:String(port),RENDER:'false',NODE_ENV:'production',AUTH_DATABASE_URL:test.url,
      KVARTAL_GAME_STORAGE:'postgres',KVARTAL_DB:join(test.dir,'unused.sqlite'),
      FIREBASE_API_KEY:'fixture',FIREBASE_PROJECT_ID:'local-fixture'},
    execArgv:['--experimental-test-module-mocks'],silent:true,windowsHide:true,
  })
  child.stderr.pipe(process.stderr)
  child.stdout.resume()
  const errors=[],pages=[]
  let browser
  const message=async()=> (await once(child,'message',{signal:AbortSignal.timeout(15000)}))[0]
  try{
    assert.equal(await message(),'started')
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
    console.log('Chromium',browser.version(),width,theme)
    // Only measure text on solid backgrounds. Do not guess the contrast on artwork.
    async function contrast(locator,label){
      const ratio=await locator.evaluate(el=>{
        const parse=color=>color.match(/[\d.]+/g).map(Number)
        const luminance=rgb=>rgb.slice(0,3).map(n=>n/255).map(c=>c<=0.04045?c/12.92:((c+.055)/1.055)**2.4)
          .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0)
        let parent=el,bg
        while(parent){
          const style=getComputedStyle(parent)
          if(style.backgroundImage!=='none') return null
          bg=parse(style.backgroundColor)
          if(bg.length===3||bg[3]===1) break
          if(bg[3]!==0)return null
          parent=parent.parentElement
        }
        if(!parent) return null
        const a=luminance(parse(getComputedStyle(el).color)),b=luminance(bg)
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
      })
      console.log('contrast',label,ratio?.toFixed(2))
      if(ratio===null||ratio<4.5) errors.push({label,ratio})
    }
    const shot=async(p,name)=>{
      if(process.env.UX_SHOTS) await p.screenshot({path:join(process.env.UX_SHOTS,width+'-'+theme+'-'+name+'.png')})
    }
    async function check(p,stage){
      await p.waitForTimeout(320)
      await p.evaluate(()=>document.fonts.ready)
      await shot(p,stage)
      const info=await p.evaluate(()=>({
        width:innerWidth,scroll:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme,
        animations:matchMedia('(prefers-reduced-motion: reduce)').matches ? [...new Set(document.getAnimations().filter(a=>a.playState==='running'&&a.effect.getTiming().duration>100).map(a=>a.animationName||a.transitionProperty||a.effect.target?.className))]:[]
      }))
      assert.equal(info.theme,theme)
      assert.equal(info.width,width)
      if(info.scroll>width||info.animations.length) {console.log(stage,JSON.stringify(info));errors.push({stage,info})}
      console.log('check',stage)
    }
    async function login(){
      const name='Tester'+randomUUID().slice(0,6), email=name.toLowerCase()+'@example.test'
      const password=randomUUID()
      const ctx=await browser.newContext({viewport:{width,height:width===390?844:width===768?1024:900},
        hasTouch:width<1000,isMobile:width<1000,reducedMotion:theme==='light'?'reduce':'no-preference',colorScheme:theme})
      await ctx.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue():route.abort())
      const p=await ctx.newPage()
      pages.push(p)
      p.on('pageerror',e=>errors.push(e.message))
      p.on('response',r=>{if(r.status()>=400&&!(r.status()===403&&r.url().endsWith('/login'))) errors.push(r.status()+' '+new URL(r.url()).pathname)})
      p.setDefaultTimeout(9000)
      await p.addInitScript(theme=>localStorage.setItem('kvartal-theme',theme),theme)
      await p.goto(url)
      await p.waitForSelector('.home-mode-card')
      if(pages.length===1){
        await check(p,'home')
        await click(p,'Налаштування сайту')
        for(const value of [theme==='dark'?'light':'dark',theme]){
          await click(p,value==='dark'?'Темна тема':'Світла тема')
          await p.waitForFunction(expected=>document.documentElement.dataset.theme===expected,value)
        }
        await p.keyboard.press('Escape')
        await p.keyboard.press('Tab')
      }
      const account=p.locator('.account-trigger')
      for(let i=0;i<32 && !await account.evaluate(el=>el===document.activeElement);i++) await p.keyboard.press('Tab')
      assert.ok(await account.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')&&parseFloat(getComputedStyle(el).outlineWidth)>=2))
      await p.keyboard.press('Enter')
      await click(p,'Реєстрація')
      const auth=p.locator('dialog.auth-dialog[open]')
      await auth.locator('[type=email]').fill(email)
      await auth.locator('[autocomplete=nickname]').fill(name)
      await auth.locator('[type=password]').fill(password)
      if(pages.length===1) {
        await check(p,'register')
        await contrast(auth.locator('.auth-submit'),'submit')
        if(width===1440){
          await auth.locator('.auth-submit').hover()
          await p.waitForTimeout(350)
          await contrast(auth.locator('.auth-submit'),'hover')
        }
        await p.keyboard.press('Shift+Tab')
        await p.keyboard.press('Tab')
        assert.ok(await auth.locator('[type=password]').evaluate(el=>el===document.activeElement && parseFloat(getComputedStyle(el).outlineWidth)>=2))
      }
      await click(p,'Створити акаунт')
      await visible(p,'Надіслали лист')
      assert.equal(await button(p,'Вхід').getAttribute('aria-pressed'),'true')
      const signIn=async()=>{
        await auth.locator('[type=email]').fill(email)
        await auth.locator('[type=password]').fill(password)
        await click(auth,'Увійти')
      }
      await signIn()
      await visible(p,'Пошта ще не підтверджена')
      const ticket=message()
      child.send(email)
      const link=await ticket
      assert.equal(link,url+'/?verified=1')
      await p.goto(link)
      await visible(p,'Після підтвердження пошти')
      await signIn()
      await p.waitForFunction(()=>document.querySelector('.account-trigger')?.getAttribute('aria-label')!=='Увійти або зареєструватися' && !document.querySelector('.auth-dialog [type=password]'))
      await p.keyboard.press('Escape')
      await auth.waitFor({state:'hidden'})
      return p
    }
    const a=await login(), b=await login()
    await a.locator('.home-mode-card[data-mode=board]').click()
    await click(a,'Створити кімнату')
    await check(a,'create')
    await a.locator('button.entry-submit').filter({hasText:'Створити кімнату'}).first().click()
    await visible(a,'Запросити друзів')
    await check(a,'lobby')
    assert.equal(await a.locator('.connection-warning.recovered').count(),0)
    assert.ok(await button(a,'Позначити готовність').evaluate(el=>el.getBoundingClientRect().top<innerHeight))
    await click(a,'Налаштування кімнати')
    await a.getByLabel('На дію, с').fill('120')
    await check(a,'settings')
    await click(a,'Зберегти налаштування')
    await click(a,'Запросити друзів')
    const invite=a.locator('.invite-row input').first()
    const link=new URL(await invite.inputValue())
    assert.equal(link.searchParams.get('game'),'board')
    await check(a,'invite')
    await a.keyboard.press('Escape')
    await b.goto(url+'/'+link.search)
    await b.locator('button.entry-submit').filter({hasText:'Увійти до кімнати'}).click()
    for(const p of [a,b]) await click(p,'Позначити готовність')
    await click(a,'Почати партію')
    const turn=await Promise.race([a,b].map(async p=>{await button(p,'Кинути кубики').waitFor();return p}))
    const peer=turn===a?b:a
    await check(turn,'turn')
    if(width===768){
      const fits=()=>turn.evaluate(()=>{
        const box=document.querySelector('.board').getBoundingClientRect()
        const panel=document.querySelector('.board-console').getBoundingClientRect()
        const inset=box.height*0.16
        return panel.top>=box.top+inset-2 && panel.bottom<=box.bottom-inset+2
      })
      assert.ok(await fits(),'console covers outer ring')
      await click(turn,'Збільшити поле')
      await turn.locator('.board-zoom').waitFor()
      assert.ok(await turn.evaluate(()=>document.querySelector('.board-console').getBoundingClientRect().top>=
        document.querySelector('.board-viewport').getBoundingClientRect().bottom))
      await click(turn,'Показати все поле')
      assert.ok(await fits(),'console did not return to center')
    }
    await contrast(turn.locator('.turn-info p'),'turn')
    await visible(turn,'гра кине їх за вас')
    await turn.getByRole('timer',{name:'Час на поточну дію'}).first().waitFor()
    await click(turn,'Налаштування сайту')
    await click(turn,'Правила гри')
    await visible(turn,'Перший хід і таймер')
    await visible(turn,'На кожну дію є 120 с')
    await turn.keyboard.press('Escape')
    await click(turn,'Кинути кубики')
    await click(turn,'На аукціон')
    await check(turn,'auction')
    const bid=turn.getByLabel('Ставка в кронах')
    await bid.fill(await bid.getAttribute('min'))
    await click(turn,'Ставка')
    await visible(peer,'лідирує')
    await click(peer,'Пас')
    await click(turn,'Обмін')
    await check(turn,'trade')
    await turn.locator('.trade-form .swap-company input').check()
    await turn.locator('.trade-form .bundle').last().locator('input[type=number]').first().fill('400')
    await click(turn.locator('.trade-form'),'Запропонувати обмін')
    await click(peer,'Прийняти')
    await button(peer,'Прийняти').waitFor({state:'hidden'})
    await click(turn,'Завершити хід')
    await button(peer,'Кинути кубики').waitFor()
    await peer.reload()
    await button(peer,'Кинути кубики').waitFor()
    await check(peer,'resume')
    const count=message()
    child.send('disconnect')
    assert.equal(await count,2)
    await Promise.all([a,b].map(async p=>{
      await p.locator('.connection-warning.recovered').waitFor()
      assert.equal(new URL(p.url()).searchParams.get('room'),link.searchParams.get('room'))
    }))
    await button(peer,'Кинути кубики').waitFor()
    async function switchMode(p,mode){
      await p.locator('.game-mode-trigger').click()
      await p.locator('.game-mode-menu [data-mode='+mode+']').click()
      await p.locator(mode==='board'?'.control-bar':'.club-play').waitFor()
    }
    await a.locator('.game-mode-trigger').focus()
    await a.keyboard.press('Enter')
    await a.locator('[role=menuitemradio]:focus').waitFor()
    await a.keyboard.press('ArrowDown')
    assert.equal(await a.locator('[role=menuitemradio]:focus').getAttribute('data-mode'),'durak')
    await a.keyboard.press('Escape')
    await a.locator('.game-mode-trigger:focus').waitFor()
    for(const mode of ['poker','blackjack','durak','roulette','board']){
      for(const p of [a,b]) await switchMode(p,mode)
      if(mode==='poker'){
        await click(a,'Видати фішки')
        const wallet=a.locator('.club-wallet')
        for(let index=0;index<2;index++){
          await wallet.locator('select').selectOption({index})
          await wallet.locator('input').fill('500')
          await wallet.locator('button').click()
          await wallet.locator('[role=status]').waitFor()
        }
        await a.keyboard.press('Escape')
      }
      if(['poker','blackjack','durak'].includes(mode)){
        for(const p of [a,b]){
          await click(p,'Сісти за стіл')
          await button(p,'Встати зі столу').waitFor()
        }
        await click(a,'Почати роздачу')
        await a.locator('.club-status').first().waitFor()
      }
      await check(a,mode)
      if(mode==='poker'){
        const first=await Promise.race([a,b].map(async p=>{await button(p,'Пас').waitFor();return p}))
        await click(first,'Пас')
        await visible(a,'Наступна роздача')
      }
      if(mode==='blackjack'){
        for(let i=0;i<2;i++){
          const p=await Promise.race([a,b].map(async page=>{
            await page.locator('.club-actions button,.waiting').filter({hasText:/Зупинитися|Наступна роздача/}).first().waitFor()
            return page
          }))
          if(await p.locator('.waiting').isVisible()) break
          await click(p,'Зупинитися')
          await button(p,'Зупинитися').waitFor({state:'hidden'})
        }
        await visible(a,'Наступна роздача')
      }
      if(mode==='durak'){
        const first=await Promise.race([a,b].map(async p=>{await p.locator('.playable button:enabled').first().waitFor();return p}))
        await first.locator('.playable button:enabled').first().click()
        await click(first===a?b:a,'Забрати карти')
        await click(first,'Пас')
      }
      if(mode==='roulette'){
        await a.locator('.casino-cloth button').first().click()
        await a.locator('.casino-spin-btn').click()
        await a.locator('.casino-pending-bets li').first().waitFor()
      }
    }
    await click(b,'Вийти з гри')
    await click(b,'Залишити кімнату')
    await click(b,'Вийти остаточно')
    await visible(a,'Переміг гравець')
    await check(a,'finished')
    await a.locator('.victory-overlay button:focus').waitFor()
    await a.keyboard.press(theme==='light'?'Escape':'Enter')
    await a.locator('.victory-overlay').waitFor({state:'hidden'})
    await click(a,'Повторний матч')
    await visible(a,'Очікування гравців')
    for(const mode of ['miner','cups']){
      await b.goto(url)
      await b.locator('.home-mode-card[data-mode='+mode+']').click()
      await b.waitForTimeout(650)
      await check(b,mode)
      if(mode==='miner'){
        await b.locator('.miner-start-btn').click()
        await b.locator('.miner-grid button').first().click()
        await b.locator('.miner-start-btn,.miner-cash-btn:enabled').first().waitFor()
        if(await b.locator('.miner-cash-btn').isVisible()) await b.locator('.miner-cash-btn').click()
        await b.locator('.miner-start-btn').waitFor()
      }else{
        await b.locator('.cups-start-btn').click()
        await b.locator('.cups-cup-btn:enabled').first().click({timeout:12000})
        await b.locator('.cups-history li').first().waitFor()
      }
    }
    assert.deepEqual(errors,[])
  }catch(e){
    for(const [i,p] of pages.entries()){
      if(process.env.UX_SHOTS) await p.screenshot({path:join(process.env.UX_SHOTS,'debug'+i+'.png')})
      console.error(i,(await p.locator('body').innerText()).slice(-420))
    }
    console.error(errors)
    throw e
  } finally {
    await browser?.close()
    if(child.exitCode===null && !child.signalCode){
      const done=once(child,'exit')
      child.kill('SIGKILL')
      await done
    }
  }
}
