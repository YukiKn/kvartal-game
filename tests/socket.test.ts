import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { appendFile, copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'
import { promisify } from 'node:util'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { defaultArcadeRules, defaultRules, type LobbyInfo, type Result, type Session, type Snapshot, type SoloView } from '../shared/protocol.ts'
import { rouletteColor } from '../shared/city.ts'
import { randomBytes, randomUUID } from 'node:crypto'

// Child servers always use disposable stores, even in a shell configured for Render.
const testEnvironment = {
  ...process.env, RENDER:'false', AUTH_DATABASE_URL:'', KVARTAL_GAME_STORAGE:'sqlite', KVARTAL_IMPORT_SQLITE:'',
}

async function registerPort() {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  if (!address || typeof address === 'string') throw new Error('TCP недоступний')
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()))
  return address.port
}
async function until<T>(check: () => T | undefined | false, timeout = 6000) {
  const deadline = Date.now() + timeout
  do {
    const outcome = check()
    if (outcome !== undefined && outcome !== false) return outcome
    await pause(30)
  } while (Date.now() < deadline)
  throw new Error('Клієнт не отримав очікуваний стан')
}
type Client = { socket: Socket; state?: Snapshot }
async function request<T>(client: Client, event: string, payload: unknown) {
  return client.socket.timeout(3500).emitWithAck(event, payload) as Promise<Result<T>>
}
async function value<T>(client: Client, event: string, payload: unknown) {
  const result = await request<T>(client, event, payload)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

for (const host of ['0.0.0.0', '127.0.0.1']) test(`запуск оновленої гри не відкриває попередню версію на ${host}`, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-old-server-'))
  const previous = createHttpServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ game: 'kvartal', local: [] }))
  }).listen(0, host)
  t.after(async () => {
    await new Promise<void>(resolve => previous.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })
  await once(previous, 'listening')
  const address = previous.address()
  assert(address && typeof address !== 'string')
  await assert.rejects(promisify(execFile)(process.execPath, ['server/index.ts'], {
    env: { ...testEnvironment, PORT: String(address.port), KVARTAL_DB: join(dir, 'game.sqlite') },
    timeout: 16000,
  }), { code: 1, stderr: /працює інша версія «Кварталу»/ })
})

test('меню показує активні лобі, зберігає приватність і підтримує перехід між кімнатами', { timeout: 55000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-lobbies-'))
  const port = await registerPort()
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: { ...testEnvironment, NODE_ENV:'test', KVARTAL_TEST_GUEST_PLAYERS:'1', PORT: String(port), KVARTAL_DB: join(dir, 'test.sqlite') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const clients: Client[] = []
  t.after(async () => {
    for (const client of clients) client.socket.disconnect()
    if (server.exitCode === null) {
      const closed = once(server, 'exit')
      server.kill()
      await closed
    }
    await rm(dir, { recursive: true, force: true })
  })
  await once(server.stdout, 'data')
  for (const path of ['live','ready']) {
    const response = await fetch('http://127.0.0.1:'+port+'/health/'+path)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.deepEqual(await response.json(),{status:path})
  }
  async function connect() {
    const socket = io('http://127.0.0.1:' + port, { autoConnect: false, transports: ['websocket'] })
    const client: Client & { list?: LobbyInfo[] } = { socket }
    clients.push(client)
    socket.on('lobbies', list => { client.list = list })
    socket.on('room', snapshot => { client.state = snapshot })
    socket.connect()
    await until(() => client.list)
    return client
  }
  const first = await connect()
  const second = await connect()
  const menu = await connect()
  const visitor = await connect()
  const a = await value<Session>(first, 'create', { name: 'Анна', color: 0, listed: true })
  const b = await value<Session>(second, 'create', { name: 'Богдан', color: 1, listed: false })
  await value(first, 'mode', 'blackjack')
  await until(() => menu.list?.[0]?.modes[0] === 'blackjack')
  await until(() => first.state?.room.players.length === 1)
  assert.deepEqual(menu.list, [{
    code: a.code, host: 'Анна', seats: 1, modes: ['blackjack'], playing: false,
    passwordProtected: false, registeredOnly: false,
    players: [{ name: 'Анна', color: 0, token: first.state!.room.players[0].token, online: true, host: true, ready: false, modes: ['blackjack'] }],
    rules: first.state!.room.rules, arcadeRules: defaultArcadeRules,
  }])
  function assertLobbyPrivacy(lobby: LobbyInfo) {
    const forbidden = ['accountId', 'passwordHash', 'id', 'cash', 'passes', 'email']
    for (const field of forbidden) assert.equal(field in lobby, false, `LobbyInfo exposed ${field}`)
    for (const player of lobby.players ?? []) {
      for (const field of forbidden) assert.equal(field in player, false, `LobbyInfo.players exposed ${field}`)
    }
  }
  assertLobbyPrivacy(menu.list![0])
  const profile = { name: 'Ірина', color: 0 }
  const lobbyJoin = (code: string, spectator = false) => ({ code, profile, spectator, fromList: true })
  assert.equal((await request(visitor, 'join', lobbyJoin(b.code))).ok, false)
  await value(second, 'listing', true)
  await until(() => menu.list?.length === 2)
  await pause(510)
  const seat = await value<Session>(visitor, 'join', lobbyJoin(a.code))
  await until(() => menu.list?.find(item => item.code === a.code)?.seats === 2)
  assert.deepEqual(first.state?.room.players.map(p => p.color), [0, 1])
  const joinedLobby = menu.list!.find(item => item.code === a.code)!
  const joinedPlayers = first.state!.room.players
  assert.deepEqual(joinedLobby.players, [
    { name: joinedPlayers[0].name, color: joinedPlayers[0].color, token: joinedPlayers[0].token, online: true, host: true, ready: joinedPlayers[0].ready, modes: joinedPlayers[0].modes },
    { name: joinedPlayers[1].name, color: joinedPlayers[1].color, token: joinedPlayers[1].token, online: true, host: false, ready: joinedPlayers[1].ready, modes: joinedPlayers[1].modes },
  ])
  assertLobbyPrivacy(joinedLobby)
  await value(first,'cardAction',{type:'grant',revision:0,to:seat.playerId,amount:25})
  await value(first,'mode','roulette')
  await until(()=>Boolean(first.state?.room.rouletteGame?.pending && first.state.room.rouletteGame.pending.bets.length===0))
  await value(visitor,'roulette',{type:'confirm',round:1,bet:5,pick:{kind:'color',value:'red'}})
  await until(()=>Boolean(first.state?.room.rouletteGame?.pending?.bets.length===1))
  assert.deepEqual(first.state!.room.rouletteGame!.pending!.bets, [{player:seat.playerId}])
  assert.equal(first.state!.balances?.[seat.playerId!],25)
  await until(()=>visitor.state?.room.rouletteGame?.pending?.bets.length===1)
  assert.deepEqual(visitor.state!.room.rouletteGame!.pending!.bets, [
    { player: seat.playerId, pick: {kind:'color', value:'red'}, stake:5 },
  ])
  assert.equal((await request(visitor,'roulette',{type:'confirm',round:1,bet:5,pick:{kind:'color',value:'black'}})).ok,false)
  assert.equal((await request(visitor,'leave',null)).ok,false)
  await until(()=>first.state?.room.rouletteGame?.history.length===1,25000)
  assert.equal(Boolean(first.state?.room.rouletteGame?.pending),true)
  const spin=first.state!.room.rouletteGame!.history[0]
  assert.equal(spin.results[0].player,seat.playerId)
  assert.ok(spin.number>=0)
  assert.equal(spin.color,rouletteColor(spin.number))
  assert.equal(first.state?.balances?.[seat.playerId!],25-5+spin.results[0].payout)
  assert.equal((await request(visitor, 'listing', false)).ok, false)
  await value(visitor, 'detach', null)
  await until(() => visitor.list?.length === 2)
  await pause(510)
  await value(visitor, 'join', lobbyJoin(b.code))
  await value(visitor, 'detach', null)
  await value(visitor, 'resume', seat.token)
  await value(first, 'action', { type: 'ready', ready: true })
  await value(visitor, 'action', { type: 'ready', ready: true })
  await value(first, 'action', { type: 'start' })
  await until(() => menu.list?.find(item => item.code === a.code)?.playing)
  const viewer = await value<Session>(menu, 'join', lobbyJoin(a.code, true))
  assert.equal(viewer.playerId, null)
  await value(menu, 'detach', null)
  first.socket.disconnect()
  visitor.socket.disconnect()
  await until(() => menu.list?.length === 1 && menu.list[0].code === b.code)
  await value(second, 'listing', false)
  await until(() => menu.list?.length === 0)
  const listener = await connect()
  const initialRules = { ...defaultRules, startCash: 2500, auctions: false }
  const initialArcade = { ...defaultArcadeRules, durakDeck:52, durakMode:'transfer', pokerBlind:5, blackjackDecks:6, minerDefaultMines:1 }
  const options = { name:'Марта', color:2, listed:true, password:'RoomSecret7', mode:'durak', rules:initialRules, arcadeRules:initialArcade }
  assert.equal((await request(menu,'create',{...options,arcadeRules:{...initialArcade,durakDeck:42}})).ok,false)
  await pause(510)
  assert.equal((await request(menu,'create',{...options,rules:{...initialRules,turnSeconds:0}})).ok,false)
  await pause(510)
  const locked=await value<Session>(menu,'create',options)
  const published = await until(()=>listener.list?.find(item=>item.code===locked.code))
  assert.deepEqual(published.modes,['durak'])
  assert.deepEqual(published.rules,initialRules)
  assert.deepEqual(published.arcadeRules,initialArcade)
  await until(()=>menu.state?.room.code===locked.code)
  assert.equal(menu.state?.room.passwordProtected,true)
  assert.equal('passwordHash' in (menu.state?.room ?? {}),false)
  assert.deepEqual(await value(listener,'usedColors',locked.code),[])
  const protectedJoin={code:locked.code,profile:{name:'Інна',color:options.color},spectator:false,autoColor:true}
  assert.equal((await request(second,'join',{...protectedJoin,password:'wrong'})).ok,false)
  await pause(510)
  const strictColor=await request(second,'join',{...protectedJoin,password:'RoomSecret7',autoColor:false})
  assert.ok(!strictColor.ok && strictColor.error.includes('колір зайнятий'))
  await pause(510)
  const entered=await value<Session>(second,'join',{...protectedJoin,password:'RoomSecret7'})
  assert.equal(entered.code,locked.code)
  const players=await until(()=>second.state?.room.players.length===2 && second.state.room.players)
  assert.equal(new Set(players.map(p=>p.color)).size,2)
  const rules={durakDeck:24,durakMode:'transfer',durakCheaters:true,pokerBlind:2,blackjackDecks:4,minerDefaultMines:5}
  await value(menu,'arcadeRules',rules)
  await until(()=>menu.state?.room.arcadeRules?.durakDeck===24)
  assert.equal(menu.state?.room.arcadeRules?.durakMode,'transfer')
  await until(() => listener.list?.find(item => item.code === locked.code)?.arcadeRules?.durakDeck === 24)
  const savedLobby = listener.list!.find(item => item.code === locked.code)!
  assert.deepEqual(savedLobby.arcadeRules, { ...defaultArcadeRules, ...rules })
  assertLobbyPrivacy(savedLobby)
  const boardRules = { ...defaultRules, auctions: false, parkPot: true, turnSeconds: 60 }
  await value(menu, 'action', { type: 'rules', rules: boardRules })
  await until(() => listener.list?.find(item => item.code === locked.code)?.rules?.turnSeconds === 60)
  const updatedLobby = listener.list!.find(item => item.code === locked.code)!
  assert.deepEqual(updatedLobby.rules, boardRules)
  assert.deepEqual(updatedLobby.arcadeRules, { ...defaultArcadeRules, ...rules })
  assert.equal(updatedLobby.players?.length, 2)
  assertLobbyPrivacy(updatedLobby)
  await t.test('Налаштування кімнати оновлюються для всіх сесій, права перевіряє сервер', async () => {
    const [owner, left, right, viewer, other] = await Promise.all(Array.from({length:5}, () => connect()))
    const config = { ...defaultRules, maxPlayers:2 }
    const { code } = await value<Session>(owner, 'create', { name:'Організатор', color:0, listed:true, rules:config })
    const join = (name:string, spectator=false) => ({ code, profile:{name,color:1}, spectator, fromList:true })
    const results = await Promise.all([request<Session>(left,'join',join('Олег')), request<Session>(right,'join',join('Роман'))])
    assert.equal(results.filter(r=>r.ok).length,1)
    const peer = results[0].ok ? left : right
    const view = await value<Session>(viewer,'join',join('Глядач',true))
    await until(()=>owner.state?.room.spectators===1)
    const next = {...config, turnSeconds:40, miniGames:false, trading:'turn' as const}
    const change = {type:'rules', rules:next, revision:0, access:{listed:true,registeredOnly:false,password:'RoomPass8'}}
    assert.equal((await request(peer,'action',change)).ok,false)
    assert.equal((await request(viewer,'action',change)).ok,false)
    assert.equal((await request(owner,'action',{...change,rules:{...next,allowSpectators:false}})).ok,false)
    await value(peer,'action',{type:'ready',ready:true,revision:0})
    let removed: string | undefined
    viewer.socket.once('left', (value: string) => { removed = value })
    await value(owner,'action',change)
    assert.equal(await until(() => removed), code)
    assert.equal((await request(viewer,'resume',view.token)).ok,false)
    assert.equal((await request(viewer,'history',{channel:'chat',before:10})).ok,false)
    await pause(520) // Wait out the join cooldown before testing the new credential.
    const rejoined = await value<Session>(viewer,'join',{...join('Глядач',true),password:'RoomPass8'})
    for(const client of [owner,peer,viewer]){
      const updated = await until(()=>client.state?.room.settingsRevision===1 && client.state.room)
      assert.deepEqual(updated.rules,next)
      assert.ok(updated.passwordProtected)
      assert.ok(updated.settingsNotice?.includes('пароль'))
      assert.ok(updated.players.every(p=>!p.ready))
      assert.equal(JSON.stringify(updated).includes('RoomPass8'),false)
      assert.equal('passwordHash' in updated,false)
    }
    const item=await until(()=>other.list?.find(x=>x.code===code && x.passwordProtected))
    assert.deepEqual(item.rules,next)
    assertLobbyPrivacy(item)
    assert.equal((await request(peer,'action',{type:'ready',ready:true,revision:0})).ok,false)
    assert.equal((await request(other,'join',join('Новий глядач',true))).ok,false)
    const guest = await connect()
    const invalid = await request(guest,'create',{name:'Іван',color:0,mode:'poker',rules:next})
    assert.ok(!invalid.ok && invalid.error.includes('мініігри'))
    await value(guest,'join',{...join('Новий глядач',true),password:'RoomPass8'})
    await until(()=>guest.state?.room.settingsRevision===1)
    await value(guest,'detach',null)
    for (const mode of ['durak','poker','blackjack','roulette','miner','cups']){
      const switched=await request(peer,'mode',mode)
      assert.ok(!switched.ok && switched.error.includes('вимкнено'))
    }
    for (const [event,payload] of [
      ['durak',{type:'sit',buy:10}], ['poker',{type:'sit',buy:10}], ['blackjack',{type:'sit',buy:10}],
      ['roulette',{type:'confirm',round:1,bet:1,pick:{kind:'number',value:1}}],
      ['cups',{type:'start',bet:1}], ['cardAction',{type:'grant',revision:0,to:peer.state!.you,amount:10}],
    ] as const){
      const res=await request(peer,event,payload)
      assert.ok(!res.ok && res.error.includes('вимкнено'),event)
    }
    await value(viewer,'detach',null)
    await until(()=>owner.state?.room.spectators===0)
    await value(owner,'action',{type:'rules',revision:1,rules:{...next,allowSpectators:false},
      access:{listed:false,registeredOnly:false}})
    await until(()=>other.list?.every(x=>x.code!==code))
    await pause(520)
    assert.equal((await request(viewer,'resume',view.token)).ok,false)
    assert.equal((await request(viewer,'join',{...join('Глядач',true),fromList:false,password:'RoomPass8'})).ok,false)
    await value(owner,'action',{type:'rules',revision:2,rules:next,access:{listed:false,registeredOnly:false,password:null}})
    await until(()=>peer.state?.room.settingsRevision===3 && !peer.state.room.passwordProtected)
    assert.equal((await request(viewer,'resume',rejoined.token)).ok,false)
    await value(owner,'action',{type:'ready',ready:true,revision:3})
    await value(peer,'action',{type:'ready',ready:true,revision:3})
    await value(owner,'action',{type:'start'})
    assert.equal((await request(owner,'listing',true)).ok,false)
    assert.equal((await request(owner,'action',{type:'rules',revision:3,rules:defaultRules})).ok,false)
    assert.equal((await request(owner,'arcadeRules',defaultArcadeRules)).ok,false)
  })
})

test('шість гравців і глядач синхронізують партію та відновлюють її після рестарту', { timeout: 60000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-test-'))
  const server = resolve('server/index.ts')
  const page = join(dir, 'dist', 'index.html')
  const port = await registerPort()
  const url = `http://127.0.0.1:${port}`
  const clients: Client[] = []
  let child: ChildProcess | undefined
  async function stop() {
    if (child?.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit')
      child.kill()
      await ended
    }
  }
  t.after(async () => {
    for (const client of clients) client.socket.disconnect()
    await stop()
    await rm(dir, { recursive: true, force: true })
  })
  async function run() {
    let output = ''
    child = spawn(process.execPath, [server], {
      cwd: dir,
      env: { ...testEnvironment, NODE_ENV:'test', KVARTAL_TEST_GUEST_PLAYERS:'1', PORT: String(port), KVARTAL_DB: join(dir, 'game.sqlite') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout!.on('data', (chunk: Buffer) => { output += chunk.toString() })
    child.stderr!.on('data', (chunk: Buffer) => { output += chunk.toString() })
    await until(() => {
      if (child?.exitCode !== null) throw new Error(output)
      return output.includes('Збереження')
    }, 12000)
  }
  async function connect() {
    const socket = io(url, { autoConnect: false, reconnection: false, transports: ['websocket'] })
    const client: Client = { socket }
    clients.push(client)
    socket.on('room', (snapshot: Snapshot) => { client.state = snapshot })

    socket.connect()
    await until(() => socket.connected)
    return client
  }
  await mkdir(join(dir, 'dist'))
  await copyFile('dist/index.html', page)
  await run()
  const startPage = await fetch(url)
  assert.equal(startPage.status, 200)
  assert.match(await startPage.text(), /Квартал/)
  const host = await connect()
  const recoveryToken = randomBytes(32).toString('base64url')
  // Ignore the acknowledgement, like a tab closed just after the server commits the seat.
  host.socket.emit('create', {name:'Організатор',color:0,recoveryToken}, () => {})
  const originalSeat = await until(() => host.state?.you)
  const first = await value<Session>(host, 'resume', recoveryToken)
  assert.equal(first.playerId, originalSeat)
  assert.equal(host.state?.room.players.length,1)
  assert.equal(first.token,recoveryToken)
  // A new client build on disk must not cause a false port conflict.
  const build = async () => (await (await fetch(url + '/api/info')).json()).build
  const before = await build()
  await appendFile(page, '\n<!-- updated client -->')
  assert.notEqual(await build(), before)
  const duplicate = await promisify(execFile)(process.execPath, [server], {
    cwd: dir,
    env: { ...testEnvironment, PORT: String(port), KVARTAL_DB: join(dir, 'game.sqlite') },
    timeout: 16000,
  })
  assert.match(duplicate.stdout, /КВАРТАЛ уже працює/)
  assert.equal(duplicate.stderr, '')
  assert.equal((await fetch(url + '/api/info')).status, 200)
  const code = first.code
  const seats = [first]
  for (let color = 1; color < 6; color++) {
    const client = await connect()
    assert.deepEqual(await value(client, 'usedColors', code), Array.from({ length: color }, (_, i) => i))
    const session = await value<Session>(client, 'join', {
      code, profile: { name: 'Гравець ' + color, color }, spectator: false,
    })
    seats.push(session)
  }
  const observer = await connect()
  assert.deepEqual(await value(observer, 'usedColors', code), [0, 1, 2, 3, 4, 5])
  const watcher = await value<Session>(observer, 'join', {
    code, profile: { name: 'Спостерігач', color: 0 }, spectator: true,
  })
  assert.equal(watcher.playerId, null)
  const grant = { type: 'grant', revision:0, to: seats[1].playerId!, amount: 140 }
  assert.equal((await request(observer, 'cardAction', grant)).ok, false)
  assert.equal((await request(clients[1], 'cardAction', grant)).ok, false)
  await value(host, 'cardAction', grant)
  assert.equal((await request(host,'cardAction',grant)).ok,false)
  assert.equal((await request(observer,'action',{type:'roll'})).ok,false)
  await until(() => host.state?.balances?.[seats[1].playerId!] === 140)
  await value(host, 'mode', 'cups')
  await value(observer, 'mode', 'cups')
  await value(clients[1], 'mode', 'cups')
  assert.equal((await request(observer, 'cups', { type: 'start', bet: 10 })).ok, false)
  const initialCupsBalance = 140
  await value(clients[1], 'cups', { type: 'start', bet: 10 })
  const cupsRound = await until(() => clients[1].state?.cardGame?.cups?.status === 'playing' && clients[1].state.cardGame.cups)
  assert.equal(clients[1].state?.room.players.find(player => player.id === seats[1].playerId)?.modes.includes('cups'), true)
  assert.equal('coinCup' in cupsRound, false)
  await until(()=>host.state?.room.version === clients[1].state?.room.version)
  assert.equal(host.state?.balances?.[seats[1].playerId!], initialCupsBalance)
  assert.equal('cardGames' in clients[1].state!.room, false)
  await value(clients[1], 'cups', { type: 'pick', cup: 0, revision: cupsRound.revision })
  const cupsTurn = await until(() => clients[1].state?.room.cupsGame?.history[0])
  assert.equal(clients[1].state?.room.cupsGame?.history.length, 1)
  assert.equal(clients[1].state?.balances?.[seats[1].playerId!], undefined)
  assert.equal(clients[1].state?.cardGame?.balance, initialCupsBalance - 10 + cupsTurn.payout)
  assert.equal(cupsTurn.payout, cupsTurn.pickedCup === cupsTurn.coinCup ? 30 : 0)
  const afterCupsBalance = initialCupsBalance - 10 + cupsTurn.payout
  await value(host,'cardAction',{...grant,revision:1,to:first.playerId})
  await value(host,'poker',{type:'sit',buy:40})
  assert.equal((await request(host,'poker',{type:'deal'})).ok,false)
  await value(clients[1],'poker',{type:'sit',buy:40})
  await value(host,'poker',{type:'deal'})
  const hand = await until(()=>clients[1].state?.poker?.hand?.seats[1].hand)
  assert.equal(hand.length, 2)
  await until(()=>host.state?.balances?.[grant.to] === afterCupsBalance - 40)
  assert.equal(clients[1].state?.balances, undefined)
  assert.equal(observer.state?.cardGame, undefined)
  assert.equal(host.state?.poker?.hand?.seats[1].hand.length,0)
  const watchedPoker = await until(()=>observer.state?.poker?.hand)
  assert.equal(watchedPoker.seats.flatMap(p=>p.hand).length,0)
  assert.equal('poker' in observer.state!.room,false)
  for(const c of [host,clients[1]]) await value(c,'blackjack',{type:'sit',buy:10})
  await value(host,'blackjack',{type:'deal'})
  await until(()=>observer.state?.blackjack?.hand)
  assert.equal('blackjack' in observer.state!.room,false)
  assert.equal(observer.state?.blackjack?.hand?.board.length,0)
  if (observer.state?.blackjack?.hand?.deadline) assert.equal(observer.state.blackjack.hand.seats[0].hand.length,1)
  await until(()=>clients[1].state?.blackjack?.hand)
  await value(observer,'mode','miner')
  await value(clients[1],'mode','durak')
  await until(()=>host.state?.room.players[1].modes.includes('durak'))
  assert.deepEqual(host.state!.room.viewers,[{name:'Спостерігач',mode:'miner'}])
  assert.equal((await request(observer,'durak',{type:'sit',buy:10})).ok,false)
  for(const c of [host,clients[1]]) await value(c,'durak',{type:'sit',buy:10})
  await value(host,'durak',{type:'deal'})
  const watchedDurak=await until(()=>observer.state?.durak?.hand)
  assert.equal('durak' in observer.state!.room,false)
  assert.equal(watchedDurak.seats.flatMap(p=>p.hand).length,0)
  const myCards=await until(()=>clients[1].state?.durak?.hand?.seats[1].hand)
  assert.equal(myCards.length,6)
  await value(clients[1],'mode','board')
  await until(()=>host.state?.room.players[1].modes.includes('board'))
  const savedBalance = clients[1].state?.cardGame?.balance
  assert.equal('cardGames' in observer.state!.room, false)
  assert.equal((await request(observer, 'join', { code, profile: { name: 'Сьомий', color: 1 }, spectator: false })).ok, false)
  const state = await until(() => host.state?.room.players.length === 6 && host.state.room.spectators === 1 && host.state.room)
  assert.equal(state.players.length, 6)
  assert.equal((await request(host, 'action', { type: 'start' })).ok, false)
  const rules = { ...state.rules, startCash: 1600, turnSeconds: 45 }
  await value(host, 'action', { type: 'rules', rules })
  assert.equal((await request(clients[1], 'action', { type: 'rules', rules })).ok, false)
  for (const client of clients.slice(0, 6)) await value(client, 'action', { type: 'ready', ready: true })
  await value(host, 'action', { type: 'start' })
  const started = await until(() => observer.state?.room.status === 'playing' && observer.state.room)
  assert.equal(started.players.every(player => player.cash === 1600), true)
  assert.equal('decks' in started, false)
  const activeId = started.players[started.turn].id
  const active = clients[seats.findIndex(session => session.playerId === activeId)]
  const offTurn = clients.find((client, i) => i < 6 && client !== active)!
  assert.equal((await request(offTurn, 'action', { type: 'roll' })).ok, false)
  assert.equal((await request(observer, 'action', { type: 'roll' })).ok, false)
  assert.equal((await request(observer, 'action', { type: 'roulette', color: 'red', stake: 10 })).ok, false)
  assert.equal((await request(active, 'action', { type: 'roulette', color: 'red', stake: 10 })).ok, false)
  const trading = seats.find(session => session.playerId !== activeId)!
  const trade = {type:'trade',to:trading.playerId,offer:{cash:10,cells:[],passes:0},want:{cash:0,cells:[],passes:0}}
  await value(active,'action',trade)
  const version = active.state!.commandVersion!
  const roll = {code, player:activeId, version, payload:{type:'roll'}}
  const parallel = await connect()
  await value(parallel,'resume',seats.find(session=>session.playerId===activeId)!.token)
  const attempts = await Promise.all([request(active,'action',roll),request(parallel,'action',roll)])
  assert.equal(attempts.filter(result=>result.ok).length,1)
  assert.equal((await request(offTurn,'chat',{sticker:'unknown'})).ok,false)
  await value(active,'chat',{sticker:'clover'})
  await value(observer, 'chat', 'Гарної гри!')
  const played = await until(() => host.state?.room.rollNumber === 1 && host.state.room.chat.length >= 2 && host.state.room)
  assert.equal(played.dice!.every(die => Number.isInteger(die) && die >= 1 && die <= 6), true)
  for (const client of clients) {
    const view = await until(() => client.state?.room.rollNumber === 1 && client.state.room.chat.length >= 2 && client.state.room)
    assert.deepEqual(view.dice, played.dice)
    assert.deepEqual(view.players, played.players)
    assert.equal(view.chat.at(-2)?.sticker,'clover')
    assert.equal(view.chat.at(-2)?.text,'Наліпка · Удачі!')
    assert.equal(view.chat.at(-1)?.text, 'Гарної гри!')
  }
  parallel.socket.disconnect()
  const original = clients[1]
  original.socket.disconnect()
  await until(() => host.state?.room.players.find(member => member.id === seats[1].playerId)?.online === false)
  const reopened = await connect()
  await value(reopened, 'resume', seats[1].token)
  await until(() => reopened.state?.you === seats[1].playerId)
  const badToken = (seats[1].token[0] === 'A' ? 'B' : 'A') + seats[1].token.slice(1)
  assert.equal((await request(await connect(), 'resume', badToken)).ok, false)
  await stop()
  await run()
  const restoredHost = await connect()
  const restoredObserver = await connect()
  await value(restoredHost, 'resume', first.token)
  await value(restoredObserver, 'resume', watcher.token)
  const restoredGuest = await connect()
  await value(restoredGuest, 'resume', seats[1].token)
  assert.deepEqual(await until(()=>restoredGuest.state?.poker?.hand?.seats[1].hand), hand)
  assert.deepEqual(restoredGuest.state?.durak?.hand?.seats[1].hand,myCards)
  assert.equal(restoredGuest.state?.cardGame?.balance, savedBalance)
  const restored = await until(() => restoredHost.state?.room)
  assert.deepEqual(restored.trades,played.trades)
  assert.equal(restored.trades.length,1)
  assert.equal(restored.turn,played.turn)
  assert.equal(restored.turnNumber,played.turnNumber)
  assert.equal(restored.deadline,played.deadline)
  assert.equal(restored.phase,played.phase)
  assert.equal('commandVersions' in restored,false)
  assert.equal(restored.status, 'playing')
  assert.equal(restored.rollNumber, 1)
  assert.deepEqual(restored.dice, played.dice)
  assert.equal(restored.roulette, null)
  assert.deepEqual(restored.assets, played.assets)
  assert.deepEqual(restored.players.map(({ online: _online, modes: _modes, ...player }) => player), played.players.map(({ online: _online, modes: _modes, ...player }) => player))
  assert.deepEqual(restored.logs, played.logs)
  assert.deepEqual(restored.chat, played.chat)
  assert.equal(await until(() => restoredObserver.state?.room.spectators), 1)
  const repeat = await connect()
  await value(repeat,'resume',seats.find(session=>session.playerId===activeId)!.token)
  assert.equal((await request(repeat,'action',roll)).ok,false)
  assert.equal(repeat.state!.room.rollNumber,1)
  const message = {code,player:activeId,version:repeat.state!.commandVersion!,payload:'Один раз'}
  await value(repeat,'chat',message)
  await pause(360)
  assert.equal((await request(repeat,'chat',message)).ok,false)
  assert.equal(repeat.state!.room.chat.filter(entry=>entry.text==='Один раз').length,1)
  repeat.socket.disconnect()
  await value(restoredHost, 'leave', null)
  const remaining = await until(() => restoredGuest.state?.room.host === seats[1].playerId && restoredGuest.state)
  assert.equal(remaining.room.players.find(p => p.id === first.playerId)?.withdrawn, true)
  assert.equal(remaining.room.status, 'playing')
  for (const table of [remaining.poker, remaining.blackjack, remaining.durak]) {
    assert.ok(!table?.waiting.some(seat => seat.id === first.playerId))
    const h = table?.hand
    if (h?.deadline) assert.notEqual(h.seats[h.turn]?.id, first.playerId)
  }
  assert.equal((await request(restoredHost, 'resume', first.token)).ok, false)
  await value(restoredGuest, 'leave', null)
  await until(() => restoredObserver.state?.room.players.filter(p => p.withdrawn).length === 2)
})

test('соло-режим Мінера та Стаканчиків працює без лобі', { timeout: 25000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-solo-'))
  const port = await registerPort()
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: { ...testEnvironment, NODE_ENV:'test', KVARTAL_TEST_GUEST_PLAYERS:'1', PORT: String(port), KVARTAL_DB: join(dir, 'solo.sqlite') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const clients: Client[] = []
  t.after(async () => {
    for (const client of clients) client.socket.disconnect()
    if (server.exitCode === null) {
      const closed = once(server, 'exit')
      server.kill()
      await closed
    }
    await rm(dir, { recursive: true, force: true })
  })
  await once(server.stdout, 'data')
  const socket = io('http://127.0.0.1:' + port, { autoConnect: false, transports: ['websocket'] })
  const client: Client & { list?: LobbyInfo[] } = { socket }
  clients.push(client)
  socket.on('lobbies', list => { client.list = list })
  socket.connect()
  await until(() => client.list)
  const key = randomUUID()
  const loaded = await value<SoloView>(client, 'solo', { key, action: { type: 'load' } })
  assert.equal(loaded.game.balance, 1000)
  assert.equal((await request(client, 'solo', { key, action: { type: 'refill' } })).ok, false)
  const started = await value<SoloView>(client, 'solo', { key, action: { type: 'minerStart', bet: 20, count: 3 } })
  assert.equal(started.game.balance, 980)
  assert.equal(started.game.miner?.status, 'playing')
  assert.equal(client.list?.length, 0)
  const cupStarted = await value<SoloView>(client, 'solo', { key, action: { type: 'start', bet: 10 } })
  assert.equal(cupStarted.game.balance, 970)
  assert.equal(cupStarted.game.cups?.status, 'playing')
  const cupDone = await value<SoloView>(client, 'solo', { key, action: { type: 'pick', cup: 0, revision: cupStarted.game.cups!.revision } })
  assert.equal(cupDone.cupsGame?.history.length, 1)
  assert.equal(cupDone.commandVersion,3)
  assert.equal((await request(client,'solo',{key,version:1,action:{type:'start',bet:10}})).ok,false)
  const reloaded = await value<SoloView>(client,'solo',{key,action:{type:'load'}})
  assert.equal(reloaded.commandVersion,3)
  assert.equal(reloaded.game.balance,cupDone.game.balance)
  assert.equal(client.list?.length, 0)
})

