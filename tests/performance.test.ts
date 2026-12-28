import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoom, playerFor } from '../server/game.ts'
import { coversHistory, historyUpdate, restoreHistory, type RoomUpdate } from '../shared/history.ts'
import type { Session, Snapshot } from '../shared/protocol.ts'

test('записи транзакції покривають лише сумісний курсор обох каналів', () => {
  const log = { id: 81, kind: 'room' as const, at: 1, text: 'Подія' }
  const chat = { id: 82, name: 'Анна', at: 1, text: 'Вітаю', color: 0 }
  const delta = { sequence: 82, logs: [log], chat: [chat] }
  assert.equal(coversHistory(delta, 80), true)
  assert.equal(coversHistory(delta, 82), true)
  assert.equal(coversHistory(delta, undefined), false)
  assert.equal(coversHistory(delta, 79), false)
  assert.equal(coversHistory(delta, 83), false)
  assert.equal(coversHistory({ ...delta, logs: [] }, 80), false)
  assert.equal(coversHistory({ ...delta, logs: [{ ...log, id: 80 }] }, 80), false)
  const logs = Array.from({ length: 81 }, (_,i) => ({...log,id:i+1}))
  assert.equal(coversHistory({ ...delta, logs }, 0), false)
})

test('історія зберігає по 80 записів, перевіряє курсор і не змішує сесії', () => {
  const logs = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, kind: 'room' as const, at: 1, text: String(i) }))
  const room = createRoom('ABC23', playerFor('a', { name: 'Анна', color: 0 }), 1)
  const first: Snapshot = { you: 'a', serverTime: 1, room: {
    ...room, players: [], logs, chat: [], deckCounts: [0, 0], spectators: 0, viewers: [], passwordProtected: false,
  } }
  const next = { ...first, room: { ...first.room,
    logs: [...first.room.logs.slice(1), { ...first.room.logs[0], id: 82 }],
    chat: [{ id: 81, name: 'Анна', at: 1, text: 'Привіт', color: 0 }],
  } }
  const update = historyUpdate(next, 80, 82)
  assert.equal(update.room.logs.length, 1)
  assert.deepEqual(restoreHistory(first, update), next)
  assert.equal(restoreHistory(undefined, update), undefined)
  assert.equal(restoreHistory(next, update), undefined)
  assert.equal(restoreHistory({ ...first, you: null }, update), undefined)
  assert.equal(restoreHistory({ ...first, room: { ...first.room, code: 'ABCDE' } }, update), undefined)
  assert.equal(historyUpdate(next, 0, 82), next)
  assert.equal(historyUpdate(next, undefined, 82), next)
  const same = restoreHistory(next, historyUpdate(next, 82, 82))!
  assert.equal(same.room.logs, next.room.logs)
  assert.equal(same.room.chat, next.room.chat)
})

test('production assets and negotiated Socket.IO history', { timeout: 30000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-perf-'))
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert(address && typeof address !== 'string')
  await new Promise<void>(resolve => listener.close(() => resolve()))
  const url = 'http://127.0.0.1:' + address.port
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, PORT: String(address.port), RENDER: 'false', AUTH_DATABASE_URL: '',
      KVARTAL_GAME_STORAGE: 'sqlite', KVARTAL_IMPORT_SQLITE: '', KVARTAL_DB: join(dir, 'db.sqlite'),
      NODE_ENV: 'test', KVARTAL_TEST_GUEST_PLAYERS: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const clients: Socket[] = []
  t.after(async () => {
    for (const client of clients) client.disconnect()
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  await once(child.stdout, 'data')
  await t.test('gzip, identity, immutable hashes and revalidation', async () => {
    const html = await fetch(url)
    assert.equal(html.headers.get('cache-control'), 'no-store')
    const page = await html.text()
    const files = [...page.matchAll(/(?:href|src)="(\/assets\/[^"]+\.(?:js|css))"/g)]
    assert(files.length >= 2)
    for (const [, path] of files) {
      const compressed = await fetch(url + path, { headers: { 'accept-encoding': 'gzip' } })
      const plain = await fetch(url + path, { headers: { 'accept-encoding': 'gzip;q=0, identity' } })
      assert.equal(compressed.status, 200)
      assert.equal(compressed.headers.get('content-encoding'), 'gzip')
      assert.equal(plain.headers.get('content-encoding'), null)
      assert.match(compressed.headers.get('vary')!, /Accept-Encoding/i)
      for (const res of [compressed, plain]) assert.match(res.headers.get('cache-control')!, /immutable/)
      assert(Number(compressed.headers.get('content-length')) < Number(plain.headers.get('content-length')))
      assert.equal(await compressed.text(), await plain.text())
    }
    const image = await fetch(url + '/club/lviv.webp')
    assert.match(image.headers.get('cache-control')!, /no-cache/)
    await image.arrayBuffer()
    const validated = await fetch(url + '/club/lviv.webp', { headers: { 'if-none-match': image.headers.get('etag')!, 'cache-control': 'max-age=0' } })
    assert.equal(validated.status, 304)
    assert.equal((await fetch(url + '/api/info')).headers.get('cache-control'), 'no-store')
  })
  function nextRoom(socket: Socket) {
    return new Promise<RoomUpdate>(resolve => socket.once('room', resolve))
  }
  function connect(historyV1: boolean) {
    const client = io(url, { transports: ['websocket'], auth: { historyV1 }, reconnection: false })
    clients.push(client)
    return client
  }
  async function request(client: Socket, event: string, payload: unknown) {
    const result = await client.timeout(4000).emitWithAck(event, payload)
    assert.equal(result.ok, true, result.error)
    return result.data as Session
  }
  await t.test('legacy, incremental, detach and reconnect clients agree', async () => {
    const current = connect(true)
    const legacy = connect(false)
    const initial = nextRoom(current)
    const session = await request(current, 'create', { name: 'Анна', color: 0 })
    const first = await initial
    assert.equal(first.historyBase, undefined)
    const direct = nextRoom(current)
    await request(current, 'chat', 'До входу іншої вкладки')
    const delta = await direct
    assert.equal(typeof delta.historyBase, 'number')
    const updated = restoreHistory(first, delta)
    assert.equal(updated?.room.chat.at(-1)?.text, 'До входу іншої вкладки')
    await new Promise(resolve => setTimeout(resolve, 370))
    const bound = nextRoom(current)
    await request(legacy, 'resume', session.token)
    const previous = restoreHistory(updated, await bound)
    assert(previous)
    const a = nextRoom(current)
    const b = nextRoom(legacy)
    await request(current, 'chat', 'Привіт')
    const patch = await a
    const full = await b
    assert.equal(full.historyBase, undefined)
    assert.equal(typeof patch.historyBase, 'number')
    assert.equal(patch.room.logs.length, 0)
    assert.deepEqual(restoreHistory(previous, patch)?.room, full.room)
    const mode = nextRoom(current)
    await request(current, 'mode', 'poker')
    assert.deepEqual((await mode).room.chat, [])
    await request(current, 'detach', null)
    for (const client of [current, connect(true)]) {
      const resumed = nextRoom(client)
      await request(client, 'resume', session.token)
      const snapshot = await resumed
      assert.equal(snapshot.historyBase, undefined)
      assert.deepEqual(snapshot.room.chat, full.room.chat)
      assert.deepEqual(snapshot.room.logs, full.room.logs)
    }
  })
})
