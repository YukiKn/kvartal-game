import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { board } from '../shared/board.ts'
import { mapBoard, mapIds, mapText } from '../src/boardMaps.ts'

test('Кожна мапа має 28 компаній з логотипами та незмінні умови гри', () => {
  const svg = readFileSync(new URL('../src/map-brands.svg',import.meta.url),'utf8')
  assert.equal(mapBoard('local'), board)
  for (const map of mapIds.filter(id => id !== 'local')) {
    const brands = new Set<string>()
    for (const cell of mapBoard(map)) {
      const original = board[cell.id]
      if (!('price' in original)) {
        assert.equal(cell,original)
        continue
      }
      assert.ok(cell.logo && cell.category && cell.name)
      assert.ok(svg.includes('<symbol id="'+cell.logo+'"'),cell.name)
      brands.add(cell.logo)
      const {logo, category, ...rest} = cell
      assert.deepEqual(rest,{...original,label:undefined,name:cell.name})
    }
    assert.equal(brands.size,28,map)
  }
})

test('Журнал і шанс показують компанії вибраної мапи',()=>{
  const cards=mapBoard('asia')
  assert.equal(mapText(cards,'Купівля · KSE. Олена сплачує 4000.'),'Купівля · Samsung. Олена сплачує 4000.')
  assert.equal(mapText(cards,'Перейдіть на клітинку «Дія».'),'Перейдіть на клітинку «LINE».')
  assert.equal(mapText(cards,'Хід · KSE.'),'Хід · KSE.')
  assert.equal(mapText(cards,'Оренда · KSE. Влад сплачує 10 · Bolt.'),'Оренда · Samsung. Влад сплачує 10 · Bolt.')
})
