import sharp from 'sharp'
import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { claimRoomInvite, releaseRoomInvite, createAuthRouter, initializeAuthDatabase, type AuthDatabase } from '../server/auth.ts'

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
  await initializeAuthDatabase(db, 'Olena', 'Synthetic-test-password-42')
  await initializeAuthDatabase(db, 'oLeNa', 'Synthetic-test-password-42')
  const unchanged = await db.query('SELECT role, password_hash,username FROM kvartal_auth_users WHERE id=$1',['uid-Olena'])
  assert.deepEqual(unchanged.rows,[{role:'user',password_hash:null,username:'Olena'}])
  await db.query("INSERT INTO kvartal_auth_game_stats VALUES ('uid-Olena','poker',8,3)")
  const events:string[]=[]
  const directEvents:string[]=[]
  const directKinds:string[]=[]
  const canInviteToRoom=(id:string,code:string)=>id==='uid-Olena'&&code==='K7M4Q'
  const app=express()
  app.use(express.json())
  app.use('/api/auth',createAuthRouter({db,ready:()=>true,notifyCommunity:k=>events.push(k),onlineIds:()=>['uid-Olena'],canInviteToRoom,
    notifyDirect:(id,kind)=>{directEvents.push(id);directKinds.push(id+':'+kind)}}))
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
  const dm='community/direct'
  const recipient=dm+'/uid-Bohdan', sender=dm+'/uid-Olena'
  await call('Guest',recipient,'GET',undefined,401)
  await call('Olena',sender,'POST',{body:'Собі'},400)
  await call('Olena',recipient,'POST',{body:'Приватне',sender:'uid-Stepan'},400)
  const sent=await call('Olena',recipient,'POST',{body:'Приватне'},201)
  assert.deepEqual(directEvents,['uid-Olena','uid-Bohdan'])
  assert.deepEqual(directKinds,['uid-Olena:direct','uid-Bohdan:direct-new'])
  assert.equal((await call('Bohdan',dm+'/unread')).unread,1)
  assert.equal((await call('Bohdan',dm)).conversations[0].peer.online,true)
  assert.equal((await call('Bohdan',dm)).conversations[0].unread,1)
  assert.equal((await call('Olena',recipient)).messages[0].mine,true)
  assert.equal((await call('Bohdan',sender)).messages[0].body,'Приватне')
  assert.equal((await call('Bohdan',sender+'?before='+sent.id)).messages.length,0)
  for(const third of ['Stepan','Owner']){
    assert.deepEqual((await call(third,dm)).conversations,[])
    assert.deepEqual((await call(third,recipient)).messages,[])
    assert.deepEqual((await call(third,sender)).messages,[])
    await call(third,sender+'/read','PUT',{through:sent.id})
  }
  assert.equal((await call('Bohdan',dm+'/unread')).unread,1)
  await call('Bohdan',sender+'/read','PUT',{through:sent.id})
  assert.equal((await call('Bohdan',dm+'/unread')).unread,0)
  assert.deepEqual(directKinds.slice(-2),['uid-Bohdan:direct','uid-Olena:direct-read'])

  await call('Bohdan',sender,'POST',{sticker:'unknown'},400)
  await call('Bohdan',sender,'POST',{sticker:'cat',body:'test'},400)
  const reply=await call('Bohdan',sender,'POST',{sticker:'cat'},201)
  assert.deepEqual(directKinds.slice(-2),['uid-Bohdan:direct','uid-Olena:direct-new'])
  assert.equal((await call('Olena',dm+'/unread')).unread,1)
  const latest=(await call('Olena',dm)).conversations[0].latest
  assert.equal(latest.sticker,'cat')
  assert.equal(latest.body,'Наліпка · Ой!')
  assert.equal((await call('Olena',recipient)).messages.at(-1).sticker,'cat')
  assert.equal((await call('Bohdan',sender)).messages.at(-1).mine,true)
  assert.deepEqual((await call('Stepan',sender)).messages,[])
  await call('Olena',recipient+'/read','PUT',{through:reply.id})
  assert.equal((await call('Olena',dm+'/unread')).unread,0)

  const gameInvite='community/players/uid-Bohdan/invite'
  await call('Bohdan',gameInvite,'POST',{code:'K7M4Q',game:'poker'},403)
  await call('Olena','community/players/uid-Olena/invite','POST',{code:'K7M4Q',game:'poker'},403)
  await call('Olena',gameInvite,'POST',{code:'wrong',game:'poker'},403)
  await call('Olena',gameInvite,'POST',{code:'K7M4Q',game:'poker'},201)
  await call('Olena',gameInvite,'POST',{code:'K7M4Q',game:'durak'},201)
  const invite=await db.query("SELECT inviter_id,invitee_id,game FROM kvartal_auth_invites WHERE room_code='K7M4Q'")
  assert.deepEqual(invite.rows,[{inviter_id:'uid-Olena',invitee_id:'uid-Bohdan',game:'durak'}])

  const inviteId = (await db.query("SELECT id FROM kvartal_auth_invites WHERE room_code='K7M4Q'")).rows[0].id
  const claim = () => claimRoomInvite(db,'uid-Bohdan',inviteId,'K7M4Q')
  assert.equal(await claim(),null)
  await call('Bohdan','invites/'+inviteId+'/accept','POST')
  assert.equal(await claimRoomInvite(db,'uid-Stepan',inviteId,'K7M4Q'),null)
  const claims = (await Promise.all([claim(),claim()])).filter((stamp): stamp is string => stamp !== null)
  assert.equal(claims.length,1)
  await releaseRoomInvite(db,'uid-Bohdan',inviteId,'K7M4Q','2000-01-01T00:00:00Z')
  assert.equal(await claim(),null)
  await releaseRoomInvite(db,'uid-Bohdan',inviteId,'K7M4Q',claims[0])
  assert.ok(await claim())
  assert.equal(await claim(),null)

  const chat='community/chat', players='community/players', olena=players+'/uid-Olena', bohdan=players+'/uid-Bohdan'
  await call('Guest',chat,'GET',undefined,401)
  await call('Guest',players,'GET',undefined,401)
  const style={avatar:'gem',tone:'brick',bio:'Люблю покер'}
  await call('Olena','community/appearance','PUT',{...style,delegated:true},400)
  await call('Olena','community/appearance','PUT',style)
  const savePhoto=async (bytes:Uint8Array)=>{
    const form=new FormData()
    form.set('style',JSON.stringify(style))
    form.set('image',new Blob([new Uint8Array(bytes)],{type:'image/png'}),'user.png')
    return fetch('http://127.0.0.1:'+address.port+'/api/auth/community/appearance',{method:'PUT',headers:{Cookie:'kvartal_auth=Olena'},body:form})
  }
  assert.equal((await savePhoto(Buffer.from('invalid'))).status,400)
  const original=await sharp({create:{width:380,height:250,channels:3,background:'red'}}).png().toBuffer()
  assert.equal((await savePhoto(original)).status,200)
  const file=(await db.query("SELECT photo_bytes FROM kvartal_auth_users WHERE id='uid-Olena'")).rows[0]
  const meta=await sharp(file.photo_bytes).metadata()
  assert.deepEqual([meta.width,meta.height,meta.format],[256,256,'webp'])
  const online=await call('Bohdan',players+'?online=1')
  assert.equal(online.players.length,1)
  assert.equal(online.players[0].online,true)
  assert(online.players[0].photo && !online.players[0].photo_bytes)
  await call('Olena','community/appearance','PUT',{...style,removePhoto:true})
  assert.equal((await call('Bohdan',olena)).photo,null)
  assert.equal((await call('Bohdan',olena)).avatar,'gem')
  const portraitStyle={avatar:'portrait-fox',tone:'indigo',bio:'Люблю покер'}
  await call('Olena','community/appearance','PUT',portraitStyle)
  const portraitProfile=await call('Bohdan',olena)
  assert.equal(portraitProfile.avatar,'portrait-fox')
  assert.equal(portraitProfile.tone,'indigo')
  assert.ok(Array.isArray(portraitProfile.achievements))
  assert.ok(portraitProfile.achievements.some((a:{id:string})=>a.id==='poker_shark'))
  assert.ok((await call('Olena','social')).achievements.some((a:{id:string})=>a.id==='poker_shark'))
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
  await call('Olena',chat,'POST',{sticker:'dice'},429)
  await call('Stepan',chat,'POST',{sticker:'https://example.com/image.svg'},400)
  await call('Stepan',chat,'POST',{sticker:'dice',body:'test'},400)
  const sticker=await call('Stepan',chat,'POST',{sticker:'dice'},201)
  const feed=await call('Bohdan',chat)
  assert.equal(feed.messages[0].sticker,null)
  assert.equal(feed.messages[1].sticker,'dice')
  assert.equal(feed.messages[1].body,'Наліпка · Зіграємо?')
  assert.equal(feed.messages[1].author.username,'Stepan')
  await call('Bohdan',chat+'/'+sticker.id,'DELETE')
  assert.deepEqual(feed.messages[0].author.tags,tags)
  assert.equal(feed.messages[0].author.email,undefined)
  assert.equal(feed.admin,true)
  await call('Stepan',chat+'/'+post.id,'DELETE',undefined,403)
  await call('Bohdan',chat+'/'+post.id,'DELETE')
  await call('Bohdan',olena,'PUT',{action:'mute',enabled:true})
  await call('Olena',chat,'POST',{body:'Привіт'},403)
  await call('Olena',chat,'POST',{sticker:'tram'},403)
  await call('Bohdan',olena,'PUT',{action:'mute',enabled:false})
  await call('Bohdan',players+'/uid-Stepan','PUT',grant)
  await call('Stepan',bohdan,'PUT',{action:'admin',enabled:false},403)
  await call('Owner',bohdan,'PUT',{action:'admin',enabled:false})
  await call('Bohdan',olena,'PUT',{action:'tags',tags:[]},403)
  assert.equal((await call('Bohdan',chat)).messages.length,0)
  assert(events.includes('chat') && events.includes('profiles'))
})

test('соціальна платформа · статуси у грі, блокування, вимкнення повідомлень, історія та рейтинг', async t => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const db: AuthDatabase = { query: async (sql, args) => args ? pg.query(sql, args) : (await pg.exec(sql)).at(-1)! }
  await initializeAuthDatabase(db)
  await initializeAuthDatabase(db)
  for (const name of ['Owner', 'Olena', 'Bohdan', 'Stepan']) {
    await db.query(`INSERT INTO kvartal_auth_users (id,email,username,role,email_verified_at)
      VALUES ($1,$2,$3,$4,NOW())`, ['uid-' + name, name + '@example.org', name, name === 'Owner' ? 'admin' : 'user'])
    await db.query(`INSERT INTO kvartal_auth_sessions(token_hash,user_id,expires_at)
      VALUES ($1,$2,NOW()+INTERVAL '1 day')`, [createHash('sha256').update(name).digest('hex'), 'uid-' + name])
  }
  await db.query(`INSERT INTO kvartal_auth_game_stats VALUES
    ('uid-Olena','board',10,7),('uid-Olena','poker',4,2),
    ('uid-Bohdan','board',5,2),('uid-Stepan','poker',6,5)`)
  await db.query(`INSERT INTO kvartal_match_history(event_id,user_id,game,won,opponents) VALUES
    ('e1','uid-Olena','board',true,3),
    ('e2','uid-Olena','board',true,2),
    ('e3','uid-Olena','poker',false,1)`)

  const activity = new Map<string, { game?: string }>([['uid-Olena', { game: 'poker' }]])
  const app = express()
  app.use(express.json())
  app.use('/api/auth', createAuthRouter({
    db,
    ready: () => true,
    onlineIds: () => ['uid-Olena', 'uid-Bohdan'],
    onlineActivity: () => activity,
    canInviteToRoom: (id, code) => id === 'uid-Olena' && code === 'ROOM9',
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const port = (server.address() as { port: number }).port
  async function call(user: string, path: string, method = 'GET', body?: unknown, status = 200) {
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/${path}`, {
      method,
      headers: { Cookie: 'kvartal_auth=' + user, 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const result = await response.json() as any
    assert.equal(response.status, status, `${path} ${JSON.stringify(result)}`)
    return result
  }

  // Статуси: Olena в грі, Bohdan онлайн, Stepan офлайн
  const olenaProfile = await call('Bohdan', 'community/players/uid-Olena')
  assert.deepEqual(olenaProfile.activity, { state: 'in-game', game: 'poker' })
  assert.equal(olenaProfile.recentMatches.length, 3)
  assert.equal(olenaProfile.winStreak.best, 2)
  assert.equal((await call('Bohdan', 'community/players/uid-Stepan')).activity.state, 'offline')

  // Дружба + рейтинг (усі vs друзі vs фільтр режиму)
  await call('Olena', 'friends/request', 'POST', { username: 'Bohdan' })
  await call('Bohdan', 'friends/respond', 'POST', { friendId: 'uid-Olena', accept: true })
  const lbAll = await call('Olena', 'community/leaderboard?game=all&scope=all')
  assert.deepEqual(lbAll.leaders.map((l: { username: string }) => l.username), ['Olena', 'Stepan', 'Bohdan'])
  assert.equal(lbAll.leaders[0].email, undefined)
  const lbFriends = await call('Olena', 'community/leaderboard?game=all&scope=friends')
  assert.deepEqual(lbFriends.leaders.map((l: { username: string }) => l.username), ['Olena', 'Bohdan'])
  const lbPoker = await call('Olena', 'community/leaderboard?game=poker&scope=all')
  assert.equal(lbPoker.leaders[0].username, 'Stepan')

  // Вимкнення повідомлень (mute): зберігає дружбу, ховає чат і непрочитані
  await call('Stepan', 'community/chat', 'POST', { body: 'Повідомлення від Степана' }, 201)
  await call('Stepan', 'community/direct/uid-Olena', 'POST', { body: 'Привіт у приват' }, 201)
  assert.equal((await call('Olena', 'community/direct/unread')).unread, 1)
  await call('Olena', 'community/mutes/uid-Stepan', 'POST')
  assert.equal((await call('Olena', 'community/direct/unread')).unread, 0)
  assert.equal((await call('Olena', 'community/chat')).messages.length, 0)
  assert.equal((await call('Olena', 'social')).muted.length, 1)
  await call('Olena', 'community/mutes/uid-Stepan', 'DELETE')
  assert.equal((await call('Olena', 'community/direct/unread')).unread, 1)
  assert.equal((await call('Olena', 'community/chat')).messages.length, 1)

  // Блокування: не можна блокувати себе або власника; розриває дружбу й блокує DM/дружбу/інвайти
  await call('Olena', 'community/blocks/uid-Olena', 'POST', undefined, 400)
  await call('Olena', 'community/blocks/uid-Owner', 'POST', undefined, 403)
  await call('Olena', 'community/blocks/uid-Bohdan', 'POST')
  assert.equal((await call('Olena', 'social')).friends.length, 0)
  assert.equal((await call('Olena', 'social')).blocked[0].username, 'Bohdan')
  await call('Bohdan', 'friends/request', 'POST', { username: 'Olena' }, 403)
  await call('Bohdan', 'community/direct/uid-Olena', 'POST', { body: 'Спроба' }, 403)
  await call('Olena', 'community/players/uid-Bohdan/invite', 'POST', { code: 'ROOM9', game: 'board' }, 403)
  // Розблокування повертає доступ
  await call('Olena', 'community/blocks/uid-Bohdan', 'DELETE')
  await call('Olena', 'community/players/uid-Bohdan/invite', 'POST', { code: 'ROOM9', game: 'board' }, 201)
})
