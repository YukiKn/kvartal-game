// Isolated test process. No external identity provider or outgoing mail.
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { randomUUID } from 'node:crypto'
import { Server } from 'node:http'
import * as auth from '../../server/auth.ts'
import * as game from '../../server/game.ts'

const target = new URL(process.env.AUTH_DATABASE_URL)
assert.ok(process.send && target.hostname==='127.0.0.1' && target.pathname==='/kvartal_test')
const listen=Server.prototype.listen
const transports=new Set()
Server.prototype.listen=function(port){
  this.on('upgrade',(_,socket)=>{
    transports.add(socket)
    socket.once('close',()=>transports.delete(socket))
  })
  return listen.call(this,port,'127.0.0.1')
}

const accounts=new Map(), tickets=new Map()
async function firebaseRequest(method,body){
  if(method==='signUp'){
    const account={localId:randomUUID(),email:body.email,emailVerified:false,idToken:randomUUID(),password:body.password}
    accounts.set(body.email,account)
    return account
  }
  if(method==='signInWithPassword'){
    const account=accounts.get(body.email)
    assert.equal(body.password,account?.password)
    return account
  }
  const account=[...accounts.values()].find(a=>a.idToken===body.idToken)
  assert.ok(account)
  if(method==='lookup') return {users:[account]}
  assert.equal(method,'sendOobCode')
  assert.equal(body.requestType,'VERIFY_EMAIL')
  tickets.set(account.email,body.continueUrl)
  return {}
}
async function verifyFirebaseIdToken(token){
  const a=[...accounts.values()].find(user=>user.idToken===token)
  return {uid:a.localId,email:a.email,emailVerified:a.emailVerified}
}
mock.module('../../server/auth.ts',{exports:{...auth,
  createAuthRouter:options=>auth.createAuthRouter({...options,firebaseRequest,verifyFirebaseIdToken})}})
mock.module('../../server/game.ts',{exports:{...game,
  applyAction(room,id,action,now,online){
    const dice=[1,2]
    return game.applyAction(room,id,action,now,online,action.type==='roll'?()=>dice.shift():undefined)
  }}})
await import('../../server/index.ts')
process.on('message',email=>{
  if(email==='disconnect'){
    const count=transports.size
    for(const socket of transports) socket.destroy()
    process.send(count)
    return
  }
  assert.ok(tickets.has(email))
  accounts.get(email).emailVerified=true
  process.send(tickets.get(email))
  tickets.delete(email)
})
process.send('started')
