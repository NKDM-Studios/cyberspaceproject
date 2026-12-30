// Starts a local test node on port 17310 from a checkout. All identity and settings files are
// disposable.
//   node tools/try-local.mjs
import { mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
const root = resolve(import.meta.dirname, '../_temp')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'visit-'))
Object.assign(process.env, {
  N0_CHANNEL: 'test-' + randomUUID(),
  N0_ONLY: 'loopback',
  N0_TEST_UDP: '17311',
  N0_BROWSER: 'none',
})
process.argv = [
  process.execPath,
  resolve(import.meta.dirname, '../src/node/serve.mjs'),
  '--test',
  '--ask',
  '--port',
  '17310',
  '--dir',
  dir,
]
await import('../src/node/serve.mjs')
