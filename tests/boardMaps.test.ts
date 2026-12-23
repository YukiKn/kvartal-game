import assert from 'node:assert/strict'
import test from 'node:test'
import { properties } from '../shared/board.ts'
import { destinations, landmarks, mapIds } from '../src/boardMaps.ts'

test('Кожна мапа має окреме місто для кожної картки власності', () => {
  const ids = properties.map(p => p.id)
  assert.deepEqual(destinations.local, {})
  for (const map of mapIds.filter(id => id !== 'local')) {
    const cards = destinations[map]
    assert.deepEqual(Object.keys(cards).map(Number), ids, map)
    const names = ids.map(id => {
      const [name, art] = cards[id]!
      assert.ok(name.trim() && landmarks[art])
      return name
    })
    assert.equal(new Set(names).size, ids.length, map)
  }
})
