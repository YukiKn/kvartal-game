import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// ZIP extraction changes file times. Compare the actual files, including the
// generated bundles, so a complete offline copy does not need npm to start.
const stamp = 'dist/.kvartal-build'
function fingerprint() {
  const files = ['index.html', 'package.json', 'package-lock.json', 'tsconfig.json']
  for (const dir of ['src', 'shared', 'public', 'dist']) {
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = relative('.', join(entry.parentPath, entry.name)).split(sep).join('/')
      if (file !== stamp && !['.DS_Store', 'Thumbs.db', 'desktop.ini'].includes(entry.name)) files.push(file)
    }
  }
  const hash = createHash('sha256')
  for (const name of files.sort()) {
    const data = readFileSync(name)
    hash.update(name).update('\0' + data.length + '\0').update(data)
  }
  return hash.digest('hex')
}

if (process.argv[2] === '--stamp') {
  if (!existsSync('dist/index.html')) throw new Error('Збірка гри відсутня.')
  // Precompress once during the build, never on the live game event loop.
  for (const name of readdirSync('dist/assets')) {
    if (!/\.(js|css|svg)$/.test(name)) continue
    const file = join('dist/assets', name)
    writeFileSync(file + '.gz', gzipSync(readFileSync(file)))
  }
  writeFileSync(stamp, fingerprint() + '\n')
} else if (process.argv[2] === '--check') {
  if (!existsSync('dist/index.html') || !existsSync(stamp) || readFileSync(stamp, 'utf8').trim() !== fingerprint()) {
    console.log('Файли гри змінилися. Готую актуальну збірку…')
    process.exitCode = 1
  }
} else {
  throw new Error('Використайте --check або --stamp.')
}
