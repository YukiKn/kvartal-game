// Run from the repository root with node economy/check-rooms.mjs.
// A turn limit is a diagnostic cutoff, never a production win condition.
// Bots take actions immediately. Use the deadline tests for timer behaviour.
import { simulate } from './match.mjs'
import { applyPreset, presetNames } from '../shared/roomSettings.ts'
import { defaultRules, maxLobbySalary } from '../shared/protocol.ts'

const draft = { ...defaultRules, startCash: 1650, auctions: false, turnSeconds: 70, trading: 'noDebt' }
const rows = []
function sample(name, rules, firstSeed) {
  const limit = 5000
  let total = 0, turns = 0, unfinished = 0
  for (let n = 2; n <= 6; n++) {
    for (let seed = firstSeed; seed < firstSeed + 100; seed++) {
      const match = simulate({ seed, n, rules, limit, check: true })
      total++
      if (match.winner < 0) {
        console.warn({ name, n, seed, limit })
        unfinished++
      } else turns += match.turns
    }
  }
  const finished = total - unfinished
  rows.push({ name, total, finished, unfinished, meanFinishedTurns: finished ? turns / finished : null })
  if (unfinished) process.exitCode = 1
}
for (const id of Object.keys(presetNames)) sample(presetNames[id], applyPreset(id, draft), 300000)
sample('Максимальні виплати та джекпот', {
  ...defaultRules, salary: maxLobbySalary, parkPot: true, startCash: 5000, auctions: false,
}, 340000)
console.table(rows)
