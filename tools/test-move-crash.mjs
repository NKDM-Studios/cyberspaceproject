// Interrupts a move at every step by ending the process that performs it. No ports, no node.
//   node tools/test-move-crash.mjs <absolute folder under _temp>
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { isAbsolute, join, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { roster } from '../src/node/presences.mjs'
import { transfer } from '../src/node/move.mjs'

const [base, step, id] = process.argv.slice(2)
assert(base && isAbsolute(base) && base.split(sep).includes('_temp'))
const host = (n) => 'ed25519:' + Buffer.alloc(32, n).toString('base64url')
const open = (dir, n = 1) =>
  roster({
    dir,
    primary: {},
    allowHome: () => false,
    testing: true,
    port: 17590,
    hostKey: () => host(n),
  })
const ticket = 't'.repeat(32),
  marker = (dir) => JSON.parse(fs.readFileSync(join(dir, 'presences', id ?? '', 'presence.json')))

if (step) {
  // Exits without clean-up directly before or after one write of the move.
  const { writeFileSync, renameSync } = fs,
    end = () => process.exit(9)
  fs.writeFileSync = (file, data, ...more) => {
    if (step === 'half' && String(file).endsWith('.part')) {
      writeFileSync(file, data.subarray(0, 40), ...more)
      end()
    }
    writeFileSync(file, data, ...more)
    if (step === 'complete' && String(file).endsWith('.part')) end()
  }
  fs.renameSync = (from, to) => {
    if (step === 'unnamed' && String(to).endsWith('.csp')) end()
    renameSync(from, to)
    if (step === 'marked' && String(to).endsWith('presence.json') && marker(base).moving) end()
    if (step === 'named' && String(to).endsWith('.csp')) end()
  }
  await open(base).execute({ action: 'move', id, recipient: host(2), ticket })
  process.exit(0)
}

fs.mkdirSync(base, { recursive: true })
const root = fs.mkdtempSync(join(base, 'crash-')),
  text = '<node name="Orbit"/>'
for (const [at, stays] of [
  ['marked', true],
  ['half', true],
  ['complete', true],
  ['unnamed', false],
  ['named', false],
]) {
  const dir = join(root, at)
  fs.mkdirSync(dir)
  const first = open(dir),
    made = await first.execute({ action: 'create', text }),
    {
      created,
      entries: [{ key }],
    } = made
  await first.execute({ action: 'draft', id: created, text: text.replace('Orbit', 'Draft') })
  // Mark as shown at home before the move, written directly to disk: without a home network 'set'
  // refuses to show a presence.
  const shown = join(dir, 'presences', created, 'presence.json')
  fs.writeFileSync(
    shown,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(shown)), scope: 'home', enabled: true }),
  )
  const child = spawnSync(
    process.execPath,
    ['--no-warnings', import.meta.filename, dir, at, created],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 9, at + ' ' + child.stderr)
  const file = join(dir, 'moves', created + '.csp')
  if (at === 'complete') {
    // A backup taken before the next start must not lose it either.
    const pem = join(dir, '.n0-public', 'identity.pem'),
      saved = join(root, 'saved.csp'),
      back = join(root, 'back')
    fs.mkdirSync(join(dir, '.n0-public'))
    fs.writeFileSync(
      pem,
      generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }),
    )
    await transfer('backup', dir, saved, Buffer.from('a password for the test'))
    await transfer('restore', back, saved, Buffer.from('a password for the test'))
    assert.deepEqual(
      open(back)
        .view()
        .entries.map((r) => [r.key, r.enabled, r.scope]),
      [[key, false, 'closed']],
    )
  }
  const again = open(dir),
    rows = again.view().entries
  assert.equal(rows.length, stays ? 1 : 0, at)
  assert.equal(fs.existsSync(file), !stays, at)
  assert(!fs.existsSync(file + '.part'), at)
  if (stays) {
    const [r] = rows
    assert(
      r.key === key && r.title === 'Orbit' && !r.enabled && !r.running && r.scope === 'closed',
      at,
    )
    assert.match((await again.execute({ action: 'read', id: created })).draft, /Draft/)
    await again.execute({ action: 'move', id: created, recipient: host(2), ticket })
    assert(fs.existsSync(file))
    assert.equal(again.view().entries.length, 0)
  }
  // The file is moved away manually: the empty place must not restore the old presence.
  const target = join(root, at + '-target')
  fs.mkdirSync(target)
  const other = open(target, 2),
    { ticket: own } = await other.execute({ action: 'receive' })
  assert(own)
  fs.renameSync(file, join(target, 'moves', created + '.csp'))
  assert.equal(open(dir).view().entries.length, 0, at)
  await transfer(
    'restore',
    join(root, at + '-read'),
    join(target, 'moves', created + '.csp'),
    Buffer.from(host(2) + ':' + ticket),
  )
  assert.equal(
    JSON.parse(fs.readFileSync(join(root, at + '-read', 'presence.json'))).moved,
    created,
  )
  console.log(
    'PASS cut off when ' +
      at +
      ': ' +
      (stays ? 'back in the list, closed, movable again' : 'gone from here, one complete file'),
  )
}
{
  const dir = join(root, 'refused')
  fs.mkdirSync(dir)
  const r = open(dir),
    { created } = await r.execute({ action: 'create', text }),
    foreign = join(dir, 'presences', created, 'files', 'foreign.txt')
  fs.writeFileSync(foreign, 'x')
  await assert.rejects(r.execute({ action: 'move', id: created, recipient: host(2), ticket }))
  assert.equal(r.view().entries.length, 1)
  assert.deepEqual(fs.readdirSync(join(dir, 'moves')), [])
  assert.equal(
    JSON.parse(fs.readFileSync(join(dir, 'presences', created, 'presence.json'))).moved,
    undefined,
  )
  console.log('PASS a refused move leaves nothing behind')
}
