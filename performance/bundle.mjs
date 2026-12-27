import { build } from 'vite'
import { gzipSync } from 'node:zlib'
import { readFileSync, readdirSync } from 'node:fs'

// Read real build output. Repeat the build in memory for Rollup module attribution.
const files = readdirSync('dist/assets').filter(name => /\.(js|css)$/.test(name))
for (const name of files) {
  const data = readFileSync('dist/assets/' + name)
  console.log(name, data.length, gzipSync(data).length)
}
const { output } = await build({ logLevel: 'error', build: { write: false } })
for (const chunk of output) {
  if (chunk.type !== 'chunk') continue
  const groups = new Map()
  for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
    const key = id.split('/node_modules/')[1]?.split('/')[0] ?? id.split('/').pop()
    groups.set(key, (groups.get(key) ?? 0) + renderedLength)
  }
  console.log(chunk.fileName, 'static imports', chunk.imports,
    Object.fromEntries([...groups].sort((a,b) => b[1]-a[1]).slice(0,18)))
}
