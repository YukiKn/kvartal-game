import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function runLocal(seed, run) {
  const dir = await mkdtemp(join(tmpdir(), 'kvartal-perf-'))
  const db = join(dir, 'test.sqlite')
  let child
  try {
    await seed(db)
    const listener = createServer().listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const port = listener.address().port
    await new Promise(resolve => listener.close(resolve))
    child = spawn(process.execPath, ['--import', './performance/memory.mjs', 'server/index.ts'], {
      env: { ...process.env, PORT: String(port), KVARTAL_DB: db, NODE_ENV: 'test',
        KVARTAL_TEST_GUEST_PLAYERS: '1', RENDER: 'false', AUTH_DATABASE_URL: '',
        KVARTAL_GAME_STORAGE: 'sqlite', KVARTAL_IMPORT_SQLITE: '' },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    const samples = []
    child.on('message', m => samples.push(m))
    await Promise.race([once(child.stdout,'data'), once(child,'exit').then(() => { throw Error('Server exited') })])
    await run('http://127.0.0.1:' + port, samples)
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await rm(dir, { force: true, recursive: true, maxRetries: 4 })
  }
}
