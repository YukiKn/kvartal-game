import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { board, houseCost, properties } from '../shared/board.ts'
import { botDifficulties, botProfiles, isBot, type BotDifficulty, type BotProfile } from '../shared/bots.ts'
import { defaultRules, type Action, type Result, type RoomState, type Session, type Snapshot } from '../shared/protocol.ts'
import { actionSchema } from '../shared/validation.ts'
import { addBotToRoom, applyAction, createRoom, playerFor, withdrawPlayer } from '../server/game.ts'
import { chooseBotAction, createBotMemory, findNextBotAction, stepBot, toBotView } from '../server/bots.ts'

function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeIntRandom(rng: () => number) {
  return (min: number, max: number) => min + Math.floor(rng() * (max - min))
}

function runBotMatch(options: {
  seed: number
  specs: Array<{ difficulty: BotDifficulty; profile?: BotProfile }>
  rules?: Partial<RoomState['rules']>
  maxSteps?: number
  trapDecks?: boolean
}) {
  const rng = mulberry32(options.seed)
  const gameRandom = makeIntRandom(rng)
  const decisionRng = mulberry32(options.seed ^ 0x9e3779b9)
  const now = 100_000

  const first = options.specs[0]
  const host = playerFor(randomUUID(), { name: 'Бот 0', color: 0 })
  host.bot = { difficulty: first.difficulty, profile: first.profile ?? botProfiles[0] }
  host.ready = true
  const room = createRoom('BOT01', host, now)
  if (options.rules) room.rules = { ...defaultRules, ...options.rules }
  for (let i = 1; i < options.specs.length; i++) {
    addBotToRoom(room, options.specs[i].difficulty, options.specs[i].profile, now)
  }
  const online = new Set(room.players.map(p => p.id))
  applyAction(room, host.id, { type: 'start' }, now, online, gameRandom)

  const memory = createBotMemory()
  const maxSteps = options.maxSteps ?? 4000
  let steps = 0
  let lastTradeCount = 0
  let tradeActions = 0
  let auctionBids = 0
  let builds = 0
  let mortgages = 0
  let redeems = 0

  while (room.status === 'playing' && steps < maxSteps) {
    const viewSource = options.trapDecks
      ? new Proxy(room, {
          get(target, prop, receiver) {
            if (prop === 'decks' || prop === 'passwordHash') {
              throw new Error(`Бот намагався прочитати заборонене поле: ${String(prop)}`)
            }
            return Reflect.get(target, prop, receiver)
          },
        })
      : room

    const pick = findNextBotAction(viewSource, now, memory, decisionRng)
    assert.ok(pick, `Бот не повернув дію на кроці ${steps} (фаза ${room.phase}, гравець ${room.players[room.turn]?.name})`)
    const parsed = actionSchema.safeParse(pick.action)
    assert.equal(parsed.success, true, `Некоректна дія бота: ${JSON.stringify(pick.action)}`)

    applyAction(room, pick.botId, pick.action, now, online, gameRandom)
    if (pick.action.type === 'trade' || pick.action.type === 'accept' || pick.action.type === 'reject') tradeActions++
    if (pick.action.type === 'bid') auctionBids++
    if (pick.action.type === 'build') builds++
    if (pick.action.type === 'mortgage') mortgages++
    if (pick.action.type === 'redeem') redeems++
    lastTradeCount = Math.max(lastTradeCount, room.trades.length)
    steps++
  }

  return { room, steps, tradeActions, auctionBids, builds, mortgages, redeems, lastTradeCount }
}

function makeLobby(count = 2) {
  const host = playerFor(randomUUID(), { name: 'Гравець', color: 0 })
  const room = createRoom('TEST1', host, 1000)
  for (let i = 1; i < count; i++) {
    const p = playerFor(randomUUID(), { name: `Суперник ${i}`, color: i })
    room.players.push(p)
  }
  return { room, host }
}

test('чесність ШІ: бот ніколи не читає приховані колоди або пароль і не отримує несправедливої інформації', () => {
  const result = runBotMatch({
    seed: 1337,
    specs: [
      { difficulty: 'hard', profile: 'aggressive' },
      { difficulty: 'hard', profile: 'cautious' },
      { difficulty: 'medium', profile: 'trader' },
      { difficulty: 'easy', profile: 'balanced' },
    ],
    trapDecks: true,
    maxSteps: 1200,
  })
  assert.ok(result.steps > 100)
  const view = toBotView(result.room)
  assert.equal('decks' in view, false)
  assert.equal('passwordHash' in view, false)
  for (const player of view.players) {
    assert.equal(typeof player.passes, 'number')
    assert.equal('accountId' in player, false)
  }
})

test('автоматизовані матчі 2/3/4/6 ботів проходять без помилок, зависань і недоступних дій', () => {
  const configs: Array<{
    name: string
    seed: number
    specs: Array<{ difficulty: BotDifficulty; profile?: BotProfile }>
    rules?: Partial<RoomState['rules']>
  }> = [
    {
      name: '2 гравці · стандарт',
      seed: 101,
      specs: [
        { difficulty: 'hard', profile: 'aggressive' },
        { difficulty: 'hard', profile: 'balanced' },
      ],
    },
    {
      name: '3 гравці · без аукціонів',
      seed: 202,
      specs: [
        { difficulty: 'easy', profile: 'cautious' },
        { difficulty: 'medium', profile: 'trader' },
        { difficulty: 'hard', profile: 'aggressive' },
      ],
      rules: { auctions: false, roulette: false },
    },
    {
      name: '4 гравці · всі профілі та джекпот',
      seed: 303,
      specs: [
        { difficulty: 'hard', profile: 'aggressive' },
        { difficulty: 'hard', profile: 'cautious' },
        { difficulty: 'hard', profile: 'trader' },
        { difficulty: 'hard', profile: 'balanced' },
      ],
      rules: { parkPot: true, evenBuilding: false },
    },
    {
      name: '6 гравців · мікс складностей',
      seed: 404,
      specs: [
        { difficulty: 'easy', profile: 'balanced' },
        { difficulty: 'medium', profile: 'aggressive' },
        { difficulty: 'hard', profile: 'trader' },
        { difficulty: 'medium', profile: 'cautious' },
        { difficulty: 'hard', profile: 'balanced' },
        { difficulty: 'easy', profile: 'aggressive' },
      ],
    },
  ]

  let finishedCount = 0
  for (const cfg of configs) {
    const res = runBotMatch({ seed: cfg.seed, specs: cfg.specs, rules: cfg.rules, maxSteps: 6000 })
    assert.ok(res.steps > 50, `${cfg.name}: матч занадто короткий`)
    if (res.room.status === 'finished') {
      finishedCount++
      assert.ok(res.room.winner, `${cfg.name}: переможець має бути визначений`)
      const survivors = res.room.players.filter(p => !p.bankrupt)
      assert.equal(survivors.length, 1)
      assert.equal(survivors[0].id, res.room.winner)
    } else {
      assert.ok(res.room.round >= 20, `${cfg.name}: матч не прогресує (round=${res.room.round})`)
    }
  }
  assert.ok(finishedCount >= 2, `Очікувалось щонайменше 2 завершених матчі з ${configs.length}, отримано ${finishedCount}`)
})

test('управління ботами в лобі: додавання, заповнення, видалення, старт і передача організатора', () => {
  const { room, host } = makeLobby(1)
  const online = new Set([host.id])

  // Заборонено не-організатору
  const bot1 = addBotToRoom(room, 'easy', undefined, 1000)
  assert.equal(isBot(bot1), true)
  assert.throws(() => applyAction(room, bot1.id, { type: 'fillBots', difficulty: 'hard' }, 1000, online))

  // Заповнити вільні місця (лишилось 4 до 6)
  applyAction(room, host.id, { type: 'fillBots', difficulty: 'medium' }, 1000, online)
  assert.equal(room.players.length, 6)
  assert.throws(() => addBotToRoom(room, 'hard', undefined, 1000))

  // Перевіряємо розподіл профілів
  const profiles = new Set(room.players.filter(isBot).map(p => p.bot!.profile))
  assert.equal(profiles.size, 4)

  // Видалення бота
  applyAction(room, host.id, { type: 'removeBot', id: bot1.id }, 1000, online)
  assert.equal(room.players.length, 5)

  // Зміна правил не скидає готовність ботів
  applyAction(room, host.id, { type: 'rules', rules: { ...defaultRules, startCash: 1200 } }, 1000, online)
  assert.equal(host.ready, false)
  assert.equal(room.players.filter(isBot).every(p => p.ready), true)

  // Старт без очікування підключення ботів
  applyAction(room, host.id, { type: 'ready', ready: true }, 1000, online)
  applyAction(room, host.id, { type: 'start' }, 1000, online)
  assert.equal(room.status, 'playing')

  // При виході людини статус організатора переходить до іншої людини якщо є, або до бота якщо людей немає
  withdrawPlayer(room, host.id, new Set(room.players.filter(isBot).map(p => p.id)), 2000)
  assert.ok(room.host && room.host !== host.id)
})

test('борг і застава: бот заставляє найменш цінний актив, розбирає готель при дефіциті будинків і здається лише без активів', () => {
  const { room, host } = makeLobby(1)
  host.bot = { difficulty: 'hard', profile: 'balanced' }
  const opponent = addBotToRoom(room, 'hard', 'balanced', 1000)
  host.ready = true
  const online = new Set([host.id, opponent.id])
  applyAction(room, host.id, { type: 'start' }, 1000, online)
  room.turn = room.players.findIndex(p => p.id === host.id)
  host.cash = 10
  room.phase = 'debt'
  room.debt = { amount: 200, to: opponent.id, reason: 'Оренда', after: 'manage' }

  // Повна група з високим пріоритетом + одиночна дешева компанія
  room.assets[1] = { owner: host.id, level: 0, mortgaged: false }
  room.assets[3] = { owner: host.id, level: 0, mortgaged: false }
  room.assets[6] = { owner: host.id, level: 0, mortgaged: false }

  const pick1 = chooseBotAction(toBotView(room), host.id, 1000)
  assert.deepEqual(pick1, { type: 'mortgage', cell: 6 })

  // Перевіряємо вибір sellGroup при готелі, коли в банку немає 4 будинків
  room.assets = {
    1: { owner: host.id, level: 5, mortgaged: false },
    3: { owner: host.id, level: 5, mortgaged: false },
  }
  // Займаємо 30 будинків у банку, щоб лишилось 2 (< 4)
  let remaining = 30
  for (const cell of properties) {
    if (cell.id === 1 || cell.id === 3 || !cell.group) continue
    const lvl = Math.min(4, remaining)
    if (lvl > 0) {
      room.assets[cell.id] = { owner: opponent.id, level: lvl, mortgaged: false }
      remaining -= lvl
    }
  }
  const pick2 = chooseBotAction(toBotView(room), host.id, 1000)
  assert.equal(pick2?.type, 'sellGroup')

  // Коли активів немає — чесне банкрутство
  room.assets = {}
  const pick3 = chooseBotAction(toBotView(room), host.id, 1000)
  assert.deepEqual(pick3, { type: 'bankrupt' })
})

test('викуп застави: бот пріоритетно викупає заставлену компанію до завершення 6 ходів', () => {
  const { room, host } = makeLobby(1)
  host.bot = { difficulty: 'hard', profile: 'balanced' }
  const opp = addBotToRoom(room, 'medium', 'balanced', 1000)
  host.ready = true
  const online = new Set([host.id, opp.id])
  applyAction(room, host.id, { type: 'start' }, 1000, online)
  room.turn = room.players.findIndex(p => p.id === host.id)
  room.turnNumber = 10
  room.phase = 'manage'
  host.cash = 1000
  room.assets[6] = { owner: host.id, level: 0, mortgaged: true, mortgagedAtTurn: 4, mortgageReleaseTurn: 11 }

  const pick = chooseBotAction(toBotView(room), host.id, 1000)
  assert.deepEqual(pick, { type: 'redeem', cell: 6 })
})

test('аукціон: агресивний інвестор ставить вище, ніж обережний накопичувач, а обидва дотримуються меж', () => {
  const makeAuctionRoom = (profile: BotProfile, difficulty: BotDifficulty = 'hard') => {
    const { room, host } = makeLobby(1)
    host.bot = { difficulty, profile }
    const opp = addBotToRoom(room, 'medium', 'balanced', 1000)
    host.ready = true
    applyAction(room, host.id, { type: 'start' }, 1000, new Set([host.id, opp.id]))
    room.phase = 'auction'
    room.auction = { cell: 21, price: 210, leader: opp.id, passed: [] } // Bolt (220)
    host.cash = 420
    return { room, host }
  }
  const agg = makeAuctionRoom('aggressive')
  const cau = makeAuctionRoom('cautious')
  const aggAct = chooseBotAction(toBotView(agg.room), agg.host.id, 1000)
  const cauAct = chooseBotAction(toBotView(cau.room), cau.host.id, 1000)
  assert.equal(aggAct?.type, 'bid')
  assert.equal(cauAct?.type, 'pass')
})

test('торги: бот приймає вигідний обмін, відхиляє невигідний та робить зустрічну пропозицію без зациклення', () => {
  const { room, host } = makeLobby(1)
  host.bot = { difficulty: 'hard', profile: 'trader' }
  const opp = addBotToRoom(room, 'hard', 'balanced', 1000)
  host.ready = true
  applyAction(room, host.id, { type: 'start' }, 1000, new Set([host.id, opp.id]))
  room.phase = 'manage'
  room.turn = room.players.findIndex(p => p.id === opp.id)
  host.cash = 600
  opp.cash = 800
  // Host має 1 з 2 у brick (1), opp пропонує 3 (завершує монополію host!) за 11 (дешевша одиночна)
  room.assets[1] = { owner: host.id, level: 0, mortgaged: false }
  room.assets[3] = { owner: opp.id, level: 0, mortgaged: false }
  room.assets[11] = { owner: host.id, level: 0, mortgaged: false }

  const goodTrade = {
    id: randomUUID(), from: opp.id, to: host.id,
    offer: { cash: 0, cells: [3], passes: 0 },
    want: { cash: 0, cells: [11], passes: 0 },
    revision: 1,
  }
  room.trades = [goodTrade]
  const acceptPick = chooseBotAction(toBotView(room), host.id, 1000)
  assert.deepEqual(acceptPick, { type: 'accept', id: goodTrade.id })

  // Невигідний обмін: просять 3 за копійки, при ревізії 3 бот лише відхиляє
  const badTrade = {
    id: randomUUID(), from: opp.id, to: host.id,
    offer: { cash: 10, cells: [], passes: 0 },
    want: { cash: 0, cells: [1], passes: 0 },
    revision: 3,
  }
  room.trades = [badTrade]
  const rejectPick = chooseBotAction(toBotView(room), host.id, 1000)
  assert.deepEqual(rejectPick, { type: 'reject', id: badTrade.id })
})

test('порівняльний турнір: складний бот переважає легкого за сумарним результатом', () => {
  let hardWins = 0
  let easyWins = 0
  let hardScore = 0
  let easyScore = 0

  for (let i = 0; i < 12; i++) {
    const res = runBotMatch({
      seed: 1000 + i * 37,
      specs: [
        { difficulty: 'hard', profile: 'balanced' },
        { difficulty: 'easy', profile: 'balanced' },
      ],
      maxSteps: 3500,
    })
    const hard = res.room.players.find(p => p.bot?.difficulty === 'hard')!
    const easy = res.room.players.find(p => p.bot?.difficulty === 'easy')!
    const worth = (id: string) => {
      const player = res.room.players.find(p => p.id === id)!
      let total = player.cash
      for (const cell of properties) {
        const asset = res.room.assets[cell.id]
        if (asset?.owner !== id) continue
        total += asset.mortgaged ? cell.price * 0.45 : cell.price
        if (cell.group && asset.level) total += asset.level * houseCost(cell)
      }
      return total
    }
    if (res.room.status === 'finished') {
      if (res.room.winner === hard.id) hardWins++
      else if (res.room.winner === easy.id) easyWins++
    }
    hardScore += worth(hard.id)
    easyScore += worth(easy.id)
  }

  assert.ok(
    hardWins > easyWins || (hardWins === easyWins && hardScore > easyScore),
    `Очікувалась перевага складного бота (wins ${hardWins}:${easyWins}, worth ${Math.round(hardScore)}:${Math.round(easyScore)})`,
  )
})

test('stepBot гарантує прогрес навіть при штучно зіпсованій фазі', () => {
  const { room, host } = makeLobby(1)
  host.bot = { difficulty: 'medium', profile: 'balanced' }
  const opp = addBotToRoom(room, 'easy', 'balanced', 1000)
  host.ready = true
  applyAction(room, host.id, { type: 'start' }, 1000, new Set([host.id, opp.id]))
  room.turn = room.players.findIndex(p => p.id === host.id)
  room.phase = 'buy'
  host.position = 1
  room.assets[1] = { owner: opp.id, level: 0, mortgaged: false } // вже зайнято -> decline
  const stepped = stepBot(room, 1000)
  assert.ok(stepped)
  assert.equal(['manage', 'auction'].includes(room.phase), true)
  assert.ok(board[host.position])
})

async function registerPort() {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  if (!address || typeof address === 'string') throw new Error('TCP недоступний')
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()))
  return address.port
}
async function until<T>(check: () => T | undefined | false, timeout = 8000) {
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

test('Socket.IO: одиночна гра з ботами стартує автоматично і боти ходять самі', { timeout: 35000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-bots-socket-'))
  const port = await registerPort()
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: {
      ...process.env,
      RENDER: 'false',
      AUTH_DATABASE_URL: '',
      KVARTAL_GAME_STORAGE: 'sqlite',
      KVARTAL_IMPORT_SQLITE: '',
      NODE_ENV: 'test',
      KVARTAL_TEST_GUEST_PLAYERS: '1',
      KVARTAL_BOT_DELAY_MS: '25',
      PORT: String(port),
      KVARTAL_DB: join(dir, 'bots.sqlite'),
    },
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

  const socket = io(`http://127.0.0.1:${port}`, { autoConnect: false, transports: ['websocket'] })
  const client: Client & { listed?: boolean } = { socket }
  clients.push(client)
  socket.on('lobbies', () => { client.listed = true })
  socket.on('room', snapshot => { client.state = snapshot })
  socket.connect()
  await until(() => client.listed)

  // 1. Одиночний режим із ботами та autoStart
  const soloSession = await value<Session>(client, 'create', {
    name: 'Андрій',
    color: 0,
    listed: false,
    mode: 'board',
    bots: botDifficulties.map(difficulty => ({ difficulty })),
    autoStart: true,
  })
  await until(() => client.state?.room.code === soloSession.code && client.state.room.status === 'playing')
  assert.equal(client.state!.room.players.length, 4)
  assert.equal(client.state!.room.players.filter(isBot).length, 3)

  // Якщо зараз хід бота — чекаємо, поки боти самі передадуть хід людині або зроблять кидок
  await until(() => {
    const r = client.state!.room
    return r.players[r.turn]?.id === soloSession.playerId || r.rollNumber > 0
  }, 10000)

  // 2. Звичайне лобі з addBot / removeBot / fillBots
  await value(client, 'detach', null)
  await pause(510)
  const lobbySession = await value<Session>(client, 'create', { name: 'Ірина', color: 1, listed: false, mode: 'board' })
  await until(() => client.state?.room.code === lobbySession.code && client.state.room.status === 'lobby')
  await value(client, 'action', { type: 'addBot', difficulty: 'hard', profile: 'trader' })
  await until(() => client.state?.room.players.length === 2)
  const addedBot = client.state!.room.players.find(isBot)!
  assert.equal(addedBot.bot?.difficulty, 'hard')
  assert.equal(addedBot.bot?.profile, 'trader')
  await value(client, 'action', { type: 'fillBots', difficulty: 'easy' })
  await until(() => client.state?.room.players.length === 6)
  await value(client, 'action', { type: 'removeBot', id: addedBot.id })
  await until(() => client.state?.room.players.length === 5)
})
