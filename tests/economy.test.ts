import test from 'node:test'
import assert from 'node:assert/strict'
const { simulate,profiles } = await import(new URL('../economy/match.mjs',import.meta.url).href)

test('economy replay is deterministic across UUIDs and defers random changes to the selected turn',()=>{
  const opts={seed:100037,check:true}
  const result=simulate(opts)
  assert.deepEqual(result,simulate(opts))
  assert.ok(result.trades>0 && result.auctions>0 && result.salary>0)
  assert.equal(result.bankrupt,3)
  assert.equal(result.out[result.winner],0)
  assert.deepEqual(simulate({...opts,limit:60}),simulate({...opts,limit:60,reroll:60}))
})
test('economy truncation does not manufacture a winner',()=>{
  const r=simulate({seed:42,limit:1})
  assert.equal(r.turns,1)
  assert.equal(r.bankrupt,0)
  assert.equal(r.winner,-1)
})
test('economy runs all seats, profiles and real lobby options with state checks',()=>{
  for(const n of [2,3,4,5,6]){
    const r=simulate({seed:700+n,n,rules:{auctions:false,salary:0},trade:false,check:true})
    assert.equal(r.auctions+r.salary+r.trades,0)
    assert.equal(r.out.filter(Boolean).length,r.bankrupt)
    assert.equal(r.winner>=0,r.bankrupt===n-1)
  }
  for(const key of Object.keys(profiles)){
    const r=simulate({seed:411,policies:Array(4).fill(key),check:true})
    if(key==='idle')assert.equal(r.builds,0)
    if(key==='bid')assert.equal(r.direct,0)
    if(key==='block'||key==='hold')assert.equal(r.trades,0)
    if(key!=='red')assert.equal(r.spins,0)
  }
})

await import(new URL('../economy/probes.mjs', import.meta.url).href)
