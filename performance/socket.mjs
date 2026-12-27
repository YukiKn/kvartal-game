import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { openStore } from '../server/store.ts'
import { createRoom, playerFor, log } from '../server/game.ts'
import { runLocal } from './local.mjs'

for (let iteration = 0; iteration < 3; iteration++) {
  const tokens = []
  await runLocal(db => {
    const store = openStore(db)
    const players = ['Анна','Петро','Іван','Леся'].map((name,color) => playerFor(randomUUID(), { name, color }))
    const now = Date.now()
    const room = createRoom('ABC23', players[0], now)
    room.players = players
    for (let i=0; i<80; i++) {
      log(room, 'Подія тестового матчу №' + i, 'game', now)
      room.chat.push({ id: ++room.sequence, at: now, name: 'Анна', color: 0, text: 'Повідомлення №' + i })
    }
    store.save(room)
    for (const p of players) {
      const token = randomBytes(32).toString('base64url')
      tokens.push(token)
      store.addSession(createHash('sha256').update(token).digest('hex'), room.code, p.id, p.name)
    }
    store.close()
  }, async (url, samples) => {
    const clients = []
    let frames = 0, bytes = 0
    try {
      for (const token of tokens) {
        const socket = io(url, { transports: ['websocket'], auth: { historyV1: true }, reconnection: false })
        clients.push(socket)
        await once(socket, 'connect')
        socket.io.engine.on('packet', packet => {
          if (packet.type === 'message' && packet.data.startsWith('2["room",')) {
            frames++
            bytes += Buffer.byteLength('4' + packet.data)
          }
        })
        const first = once(socket,'room')
        const result = await socket.timeout(5000).emitWithAck('resume',token)
        assert.equal(result.ok, true, result.error)
        assert.equal((await first)[0].room.chat.length,80)
      }
      await wait(250)
      frames = bytes = samples.length = 0
      for (let i=0; i<40; i++) {
        const updates = clients.map(c => once(c,'room'))
        const result = await clients[i%4].timeout(5000).emitWithAck('mode', Math.floor(i/4)%2 ? 'board' : 'poker')
        assert.equal(result.ok, true, result.error)
        await Promise.all(updates)
        await wait(50)
      }
      assert.equal(frames, 160)
      console.log({ iteration, frames, bytes, peakRss: Math.max(...samples.map(m=>m.rss)),
        peakHeap: Math.max(...samples.map(m=>m.heapUsed)) })
    } finally {
      for (const c of clients) c.disconnect()
    }
  })
}
