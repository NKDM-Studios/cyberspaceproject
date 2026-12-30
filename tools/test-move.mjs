// Tests backup, restore and move of a node, including its files and settings.
//   node tools/test-move.mjs <absolute test folder>
import { lab } from './test-program.mjs'
import { transfer } from '../src/node/move.mjs'
import { randomBytes } from 'node:crypto'
import { writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import assert from 'node:assert/strict'
await lab(process.argv[2], async ({ node }) => {
  const a = await node(17606, 'Move test'),
    base = dirname(a.dir)
  const fake = randomBytes(24)
  const password = () => Buffer.from(fake)
  const backup = join(base, 'move.csp'),
    target = join(base, '17608')
  const text = '<avatar name="Transit"><ball color="#76bacc"/></avatar>'
  const { saved } = await (await a.post('/avatars', { action: 'save', text })).json()
  assert.equal((await a.post('/avatars', { action: 'activate', id: saved.id })).status, 200)
  await a.post('/avatars', { action: 'limit', limit: 3 })
  await a.post('/talk', { action: 'guest', value: true })
  const address = a.address
  const draft = '<node name="Unreleased"/>'
  assert.equal((await a.post('/draft', { text: draft })).status, 200)
  await a.stop()
  const preferences = JSON.stringify({ language: 'de', best: 42 })
  writeFileSync(join(a.dir, 'settings.json'), preferences)
  const example = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  writeFileSync(join(a.dir, 'files', 'probe.png'), example)
  writeFileSync(join(a.dir, 'made', 'Studio_A.js'), '// only an inert fixture')
  const owners = [
    'operator.json',
    'upload.json',
    'traveller.json',
    'feedback-outbox/11111111-2222-4333-8444-555555555555.json',
  ]
  mkdirSync(join(a.dir, 'feedback-outbox'), { recursive: true })
  for (const name of owners) writeFileSync(join(a.dir, name), '{}')
  const p = password()
  await transfer('backup', a.dir, backup, p)
  assert(p.every((n) => n === 0))
  const bytes = readFileSync(backup)
  assert(!bytes.includes(text) && !bytes.includes(draft) && !bytes.includes(preferences))
  await assert.rejects(transfer('backup', a.dir, backup, password()))
  await assert.rejects(transfer('restore', target, backup, randomBytes(20)))
  assert(!existsSync(target))
  bytes[104] ^= 1
  const damaged = join(base, 'bad.csp')
  writeFileSync(damaged, bytes)
  await assert.rejects(transfer('restore', target, damaged, password()))
  assert(!existsSync(target))
  await transfer('restore', target, backup, password())
  assert.equal(readFileSync(join(target, 'settings.json'), 'utf8'), preferences)
  assert.equal(readFileSync(join(target, 'draft.xml'), 'utf8'), draft)
  assert.deepEqual(readFileSync(join(target, 'files', 'probe.png')), example)
  assert.equal(
    readFileSync(join(target, 'made', 'Studio_A.js'), 'utf8'),
    '// only an inert fixture',
  )
  assert(existsSync(join(target, 'versions', 'index.json')))
  for (const name of owners) assert.equal(readFileSync(join(target, name), 'utf8'), '{}', name)
  // The files checked above were only placeholders. Remove them so that the restored node creates
  // its real settings.
  for (const name of owners) rmSync(join(target, name))
  assert(!existsSync(join(target, 'cache')) && !existsSync(join(target, 'workshop.token')))
  await assert.rejects(transfer('restore', target, backup, password()))
  const b = await node(17608)
  assert.equal(b.address, address)
  assert.equal((await b.get('/avatars')).active, saved.id)
  assert.equal((await b.get('/avatars')).view.limit, 3)
  assert.equal((await b.get('/talk')).settings.guest, true)
  fake.fill(0)
  console.log(
    'PASS moved stopped node to new folder, same address, drafts, versions, file,' +
      ' avatar and preferences, no cache/token, wrong password and tamper left no ' +
      'files, no overwrite',
  )
})
