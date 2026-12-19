import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

test('запуск відрізняє свіжу збірку від застарілої чи неповної за вмістом файлів', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'kvartal-launch-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const run = (arg: string) => promisify(execFile)(process.execPath, [resolve('server/client-build.mjs'), arg], { cwd })
  for (const dir of ['src', 'shared', 'public', 'dist/assets']) await mkdir(join(cwd, dir), { recursive: true })
  for (const file of ['index.html', 'tsconfig.json', 'package.json', 'package-lock.json', 'src/App.tsx',
    'shared/board.ts', 'public/theme.js', 'dist/index.html', 'dist/assets/game.js']) {
    await writeFile(join(cwd, file), 'original')
  }
  await assert.rejects(run('--check'), { code: 1 })
  await run('--stamp')
  await utimes(join(cwd, 'src/App.tsx'), 1, 1)
  await run('--check')
  for (const file of ['src/App.tsx', 'shared/board.ts', 'public/theme.js', 'dist/index.html']) {
    await writeFile(join(cwd, file), 'modified')
    await assert.rejects(run('--check'), { code: 1 })
    await writeFile(join(cwd, file), 'original')
    await run('--check')
  }
  await rm(join(cwd, 'dist/assets/game.js'))
  await assert.rejects(run('--check'), { code: 1 })
})
