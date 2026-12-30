// Tests the start options of the packed program.
//   node tools/test-start-help.mjs <packed executable> <new test folder>
// No desktop launch, external traffic or default program ports. The isolated test cases stay
// in the named folder.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { openWindow } from '../src/node/window.mjs'
import { warning } from '../src/node/startup-words.mjs'
import { t, languages, localized } from '../src/viewer/words.js'

const [exe, root] = process.argv.slice(2)
assert(isAbsolute(root) && isAbsolute(exe))
mkdirSync(root)
const port = 17946,
  url = 'http://localhost:' + port + '/'
const env = {
  ...process.env,
  N0_ONLY: 'loopback',
  N0_CHANNEL: 'test-start-' + process.pid,
  N0_TEST_UDP: '17972',
  LOCALAPPDATA: root,
  TEMP: root,
  TMP: root,
  TMPDIR: root,
  HOME: root,
  XDG_DATA_HOME: root,
  N0_BROWSER: 'none',
}
const launch = (dir) =>
  spawnSync(exe, ['--test', '--port', String(port), '--dir', dir, '--no-open'], {
    env,
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15000,
  })
const file = join(root, 'read-only')
writeFileSync(file, 'A file cannot be used as a directory.')
const blocked = launch(file)
assert.equal(blocked.status, 1)
assert.ok(blocked.stderr.includes(warning('location')), blocked.stderr)
console.log('PASS unusable storage reported')
const owner = createServer((c) => c.end())
owner.listen(port, '127.0.0.1')
await once(owner, 'listening')
try {
  const result = launch(join(root, 'test-node'))
  assert.equal(result.status, 1)
  const lang = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
  const message = await localized(lang, () => t('serve.portIsInUseIs', { v0: port }))
  assert.ok(result.stderr.includes(message), result.stderr)
  assert(owner.listening)
  console.log('PASS occupied port reported, original listener intact')
} finally {
  owner.close()
}

process.env.N0_BROWSER = 'none'
for (const again of [false, true]) {
  const expected = url + '?start=' + (again ? 'both' : 'browser')
  assert.equal(await openWindow(url, again, async (_, args) => args.at(-1) === expected), true)
  assert.equal(await openWindow(url, again, async () => false), false)
}
await assert.rejects(openWindow('untrusted'))
console.log('PASS standard browser, repeated launch, failed opener, local URL only')
for (const lang of languages)
  await localized(lang, () => {
    assert(t('launch.address', { v0: url }).includes(url))
    assert(t('serve.portIsInUseIs', { v0: port }).includes(String(port)))
    for (const key of [
      'launch.again',
      'launch.browser',
      'launch.the3DViewCouldnT',
      'program.savedNoConnectionIsYour',
    ])
      assert(t(key))
  })
console.log('PASS start help in', languages.length, 'languages')
