import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const dist = resolve(process.cwd(), 'dist')
const version = `jarvis-${Date.now()}`
const builtAt = new Date().toISOString()

try {
  const swPath = resolve(dist, 'sw.js')
  const src = readFileSync(swPath, 'utf8')
  writeFileSync(swPath, src.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`))
} catch (err) {
  console.warn('Could not stamp sw.js:', err.message)
}

writeFileSync(resolve(dist, 'version.json'), JSON.stringify({ version, built_at: builtAt }, null, 2))
console.log(`Stamped build ${version}`)
