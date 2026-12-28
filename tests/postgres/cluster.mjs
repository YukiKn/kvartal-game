import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Pool } from 'pg'

export async function freePort() {
  const listener = createServer().listen(0,'127.0.0.1')
  await once(listener,'listening')
  const port = listener.address().port
  await new Promise(resolve => listener.close(resolve))
  return port
}

// Never accept a target URL. Create a new private cluster for every run.
export async function cluster() {
  const dir = mkdtempSync(join(tmpdir(),'kvartal-pg-'))
  const data = join(dir,'db')
  const port = await freePort()
  const password = randomBytes(24).toString('hex')
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !/^(PG|AUTH_|ADMIN_|FIREBASE_|KVARTAL_|RENDER|DATABASE_URL)/i.test(k)))
  const bin = process.env.PG_BIN || ''
  function run(tool,args) {
    return execFileSync(join(bin,tool+(process.platform==='win32'?'.exe':'')),args,{
      env,windowsHide:true,encoding:'utf8',timeout:60000,cwd:dir,
      stdio:tool==='pg_ctl' ? 'ignore' : 'pipe',
    })
  }
  console.log(run('postgres',['--version']).trim())
  const pw=join(dir,'initial-password')
  writeFileSync(pw,password+'\n',{mode:0o600,flag:'wx'})
  try { run('initdb',['-D',data,'-U','kvtest','-A','scram-sha-256','--pwfile='+pw,'--locale=C','-E','UTF8']) }
  finally { unlinkSync(pw) }
  const log = join(dir,'server.log')
  const options = '-h 127.0.0.1 -p '+port+' -c shared_buffers=16MB -c max_connections=20'
    + (process.platform==='win32' ? '' : " -c unix_socket_directories=''")
  const start = () => run('pg_ctl',['-D',data,'-l',log,'-o',options,'-w','start'])
  try { start() }
  catch (error) {
    try { run('pg_ctl',['-D',data,'-m','fast','-w','stop']) } catch {}
    console.error(readFileSync(log,'utf8').slice(-600))
    throw error
  }
  Object.assign(env,{PGHOST:'127.0.0.1',PGPORT:String(port),PGUSER:'kvtest',PGPASSWORD:password,PGSSLMODE:'disable'})
  const pools=[]
  function pool(database) {
    const p=new Pool({database,host:'127.0.0.1',port,user:'kvtest',password,ssl:false,
      connectionTimeoutMillis:5000,max:5})
    pools.push(p)
    return p
  }
  const drain = () => Promise.all(pools.splice(0).map(p=>p.end()))
  async function restart() {
    await drain()
    // Only the new cluster above, after the app has exited. Force WAL recovery.
    run('pg_ctl',['-D',data,'-m','immediate','-w','stop'])
    start()
    return {db:pool('kvartal_test'),restore:pool('kvartal_restore')}
  }
  async function stop() {
    try { await drain() }
    finally { run('pg_ctl',['-D',data,'-m','fast','-w','stop']) }
    // Only this invocation's mkdtemp directory. No supplied data paths.
    rmSync(dir,{recursive:true,maxRetries:5})
  }
  try {
    const admin=pool('postgres')
    await admin.query('CREATE DATABASE kvartal_test')
    await admin.query('CREATE DATABASE kvartal_restore')
    await admin.query('CREATE DATABASE kvartal_conflict')
    const url='postgresql://kvtest@127.0.0.1:'+port+'/kvartal_test?sslmode=disable'
    return {dir,env,run,stop,restart,url,db:pool('kvartal_test'),restore:pool('kvartal_restore'),conflict:pool('kvartal_conflict')}
  } catch(e) { await stop(); throw e }
}
