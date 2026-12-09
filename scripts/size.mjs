// Prints the gzipped size of each built entry and fails above 3 KB.
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const limit = 3 * 1024
let ok = true
for (const name of readdirSync('dist').filter((n) => /\.[cm]?js$/.test(n))) {
  const raw = readFileSync(`dist/${name}`)
  const gz = gzipSync(raw, { level: 9 }).length
  console.log(`dist/${name}: ${raw.length} bytes, ${gz} bytes gzipped`)
  if (gz >= limit) ok = false
}
if (!ok) {
  console.error(`over the ${limit} byte limit`)
  process.exit(1)
}
