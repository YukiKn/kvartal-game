import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createAuthRouter, initializeAuthDatabase, type AuthDatabase } from '../server/auth.ts'

test('спільнота · пошук, приватність, чат, дружба, права й теги на чинних сесіях PostgreSQL', async t => {
  const pg = new PGlite()
  t.after(()=>pg.close())
  const db:AuthDatabase = {query:async (sql,args)=>args ? pg.query(sql,args) : (await pg.exec(sql)).at(-1)!}
  await initializeAuthDatabase(db)
  await initializeAuthDatabase(db)
  for(const name of ['Owner','Olena','Bohdan','Pending','Stepan']) {
    await db.query(`INSERT INTO kvartal_auth_users (id,email,username,role,email_verified_at)
      VALUES ($1,$2,$3,$4,CASE WHEN $3='Pending' THEN NULL ELSE NOW() END)`,
      ['uid-'+name,name+'@example.org',name,name==='Owner'?'admin':'user'])
    if(name!=='Pending') await db.query(`INSERT INTO kvartal_auth_sessions(token_hash,user_id,expires_at)
      VALUES ($1,$2,NOW()+INTERVAL '1 day')`,[createHash('sha256').update(name).digest('hex'),'uid-'+name])
  }
  await db.query("INSERT INTO kvartal_auth_game_stats VALUES ('uid-Olena','poker',8,3)")
  const events:string[]=[]
  const app=express()
  app.use(express.json())
  app.use('/api/auth',createAuthRouter({db,ready:()=>true,notifyCommunity:k=>events.push(k)}))
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close()})
  const address=server.address()
  assert(address && typeof address==='object')
  async function call(user:string,path:string,method='GET',body?:unknown,status=200) {
    const response=await fetch('http://127.0.0.1:'+ (address as {port:number}).port +'/api/auth/'+path,{
      method,headers:{Cookie:'kvartal_auth='+user,'Content-Type':'application/json'},body:JSON.stringify(body)})
    const result=await response.json() as any
    assert.equal(response.status,status,path+' '+JSON.stringify(result))
    return result
  }
  const chat='community/chat', players='community/players', olena=players+'/uid-Olena', bohdan=players+'/uid-Bohdan'
  await call('Guest',chat,'GET',undefined,401)
  await call('Guest',players,'GET',undefined,401)
  const style={avatar:'gem',tone:'brick',bio:'Люблю покер'}
  await call('Olena','community/appearance','PUT',{...style,delegated:true},400)
  await call('Olena','community/appearance','PUT',style)
  const search=await call('Bohdan',players+'?q=lEN')
  assert.equal(search.players.length,1)
  assert.equal(search.players[0].bio,style.bio)
  assert.equal((await call('Bohdan',players+'?q=Pending')).players.length,0)
  const profile=await call('Bohdan',olena)
  assert.deepEqual(profile.stats,[{game:'poker',played:8,wins:3}])
  assert.equal(profile.email,undefined)
  assert.equal(profile.password_hash,undefined)
  await call('Bohdan','friends/request','POST',{username:'Olena'})
  await call('Olena','friends/respond','POST',{friendId:'uid-Bohdan',accept:true})
  assert.equal((await call('Olena',bohdan)).relationship,'accepted')
  const tags=[{name:'Чемпіон',tone:'ocean'}]
  const grant={action:'admin',enabled:true}
  await call('Bohdan',bohdan,'PUT',grant,403)
  await call('Bohdan',olena,'PUT',grant,403)
  await call('Owner',bohdan,'PUT',grant)
  assert.equal((await call('Bohdan','me')).user.role,'user')
  assert.deepEqual((await call('Owner',players+'?admins=1')).players.map((p:{username:string})=>p.username),['Bohdan'])
  await call('Bohdan',olena,'PUT',{action:'tags',tags:[{name:'Адмін',tone:'pine'}]},400)
  await call('Bohdan',players+'/uid-Owner','PUT',{action:'mute',enabled:true},403)
  await call('Bohdan',olena,'PUT',{action:'tags',tags})
  await call('Olena',chat,'POST',{body:' ',author:'Owner'},400)
  const post=await call('Olena',chat,'POST',{body:'Вітаю!'},201)
  await call('Olena',chat,'POST',{body:'Ще раз'},429)
  const feed=await call('Bohdan',chat)
  assert.deepEqual(feed.messages[0].author.tags,tags)
  assert.equal(feed.messages[0].author.email,undefined)
  assert.equal(feed.admin,true)
  await call('Stepan',chat+'/'+post.id,'DELETE',undefined,403)
  await call('Bohdan',chat+'/'+post.id,'DELETE')
  await call('Bohdan',olena,'PUT',{action:'mute',enabled:true})
  await call('Olena',chat,'POST',{body:'Привіт'},403)
  await call('Bohdan',olena,'PUT',{action:'mute',enabled:false})
  await call('Bohdan',players+'/uid-Stepan','PUT',grant)
  await call('Stepan',bohdan,'PUT',{action:'admin',enabled:false},403)
  await call('Owner',bohdan,'PUT',{action:'admin',enabled:false})
  await call('Bohdan',olena,'PUT',{action:'tags',tags:[]},403)
  assert.equal((await call('Bohdan',chat)).messages.length,0)
  assert(events.includes('chat') && events.includes('profiles'))
})
