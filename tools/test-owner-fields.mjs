// Tests forward-compatible local preferences, with an older reader before and after. No sockets
// are opened. Takes an absolute test directory on the command line.
import assert from 'node:assert/strict'
import { join, isAbsolute } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { Consent } from '../src/node/doors.mjs'
import { attachHome } from '../src/node/names/home.mjs'
import { wardrobe } from '../src/node/wardrobe.mjs'
import { changePoint } from '../src/node/points.mjs'

const base = process.argv[2]
assert.ok(base && isAbsolute(base))
mkdirSync(base, { recursive: true })
const root = mkdtempSync(join(base, 'fields-'))
const save = (file, data) => writeFileSync(file, JSON.stringify(data))
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const extra = { future: { nested: [0, 'owner only', true] }, flag: false }
const key = 'ed25519:' + Buffer.alloc(32, 23).toString('base64url')
function home(dir) {
  const ipc = Object.assign(new EventEmitter(), { connected: true })
  const sent = []
  ipc.send = (m) => {
    sent.push(m)
    ipc.emit('message', {
      type: 'home-state',
      id: m.id,
      state: { wanted: m.wanted, name: m.wanted, online: true, peers: [], conflict: false },
    })
  }
  const client = attachHome(ipc, { dir })
  ipc.emit('message', { type: 'home-ready' })
  return { ...client, sent }
}
function display(dir) {
  const serve = wardrobe({
    dir,
    owner: () => true,
    body: (req) => req.input,
    store: { list: () => ({}) },
    changed: (v) => assert.equal(v.future, undefined),
  })
  return async (input) => {
    const req = {
      method: input ? 'POST' : 'GET',
      input,
      headers: {
        host: '127.0.0.1:17480',
        origin: 'http://127.0.0.1:17480',
        'content-type': 'application/json',
      },
      socket: { remoteAddress: '127.0.0.1', localPort: 17480 },
    }
    return serve(req, (code, text) => ({ code, ...JSON.parse(text) }))
  }
}
for (const type of ['existing', 'presences/example']) {
  const dir = join(root, type)
  mkdirSync(dir, { recursive: true })
  const names = join(dir, 'home-name.json'),
    avatars = join(dir, 'avatar-view.json')
  save(names, { v: 1, wanted: 'previous', ...extra })
  const user = home(dir)
  assert.equal(user.state().wanted, 'previous')
  assert.equal((await user.set('Änderung')).wanted, 'aenderung')
  assert.equal((await user.set('Heimat')).wanted, 'heimat')
  assert.ok(!JSON.stringify(user.sent).includes('future'))
  assert.deepEqual(read(names), { v: 1, wanted: 'heimat', ...extra })
  assert.equal(home(dir).state().wanted, 'heimat')
  save(names, { v: 1, ...extra })
  assert.equal((await home(dir).set('Haus')).wanted, 'haus')
  assert.deepEqual(read(names), { v: 1, wanted: 'haus', ...extra })
  save(names, { v: 2, ...extra })
  assert.equal((await home(dir).set('Reset')).error, 'unavailable')
  assert.deepEqual(read(names), { v: 2, ...extra })

  save(avatars, { limit: 7, blocked: [key], ...extra })
  const change = display(dir)
  assert.deepEqual((await change()).view, { limit: 7, blocked: [key] })
  assert.equal((await change({ action: 'limit', limit: 2 })).code, 200)
  assert.deepEqual(read(avatars), { limit: 2, blocked: [key], ...extra })
  assert.equal((await change({ action: 'block', key, value: false })).code, 200)
  assert.deepEqual((await display(dir)()).view, { limit: 2, blocked: [] })
  assert.deepEqual(read(avatars), { limit: 2, blocked: [], ...extra })
  save(avatars, { blocked: [key], ...extra })
  assert.deepEqual((await display(dir)()).view, { limit: 12, blocked: [key] })
  save(avatars, { limit: 7, blocked: 'future format', ...extra })
  assert.equal((await display(dir)({ action: 'limit', limit: 5 })).code, 422)
  assert.deepEqual(read(avatars), { limit: 7, blocked: 'future format', ...extra })

  // Damaged is not the same as newer: the owner can choose again, and the old bytes are kept
  // next to the file.
  let copies = 0
  for (const bytes of [
    '{"v":1,"wan',
    'null',
    '[]',
    '{"wanted":"alt"}',
    '{"v":1,"wanted":7}',
    '{"v":1,"x":"' + 'x'.repeat(600) + '"}',
  ]) {
    writeFileSync(names, bytes)
    const again = home(dir)
    assert.equal(again.state().error, undefined)
    assert.equal(again.state().wanted, '')
    assert.equal(readFileSync(names, 'utf8'), bytes)
    assert.equal((await again.set('Neu')).wanted, 'neu')
    assert.deepEqual(read(names), { v: 1, wanted: 'neu' })
    assert.equal(
      readFileSync(names + '.damaged' + (++copies === 1 ? '' : '-' + copies), 'utf8'),
      bytes,
    )
    await again.set('Neuer')
    assert.ok(!existsSync(names + '.damaged-' + (copies + 1)))
    assert.equal(home(dir).state().wanted, 'neuer')
  }
  copies = 0
  for (const bytes of [
    '{"limit":7,"blo',
    'null',
    '[]',
    JSON.stringify({ x: 'x'.repeat(160001) }),
  ]) {
    writeFileSync(avatars, bytes)
    const again = display(dir)
    assert.deepEqual((await again()).view, { limit: 0, blocked: [] })
    assert.equal((await again({ action: 'limit', limit: 99 })).code, 422)
    assert.equal(readFileSync(avatars, 'utf8'), bytes)
    assert.equal((await again({ action: 'limit', limit: 5 })).code, 200)
    assert.deepEqual(read(avatars), { limit: 5, blocked: [] })
    assert.equal(
      readFileSync(avatars + '.damaged' + (++copies === 1 ? '' : '-' + copies), 'utf8'),
      bytes,
    )
    assert.equal((await again({ action: 'block', key, value: true })).code, 200)
    assert.ok(!existsSync(avatars + '.damaged-' + (copies + 1)))
    assert.deepEqual((await display(dir)()).view, { limit: 5, blocked: [key] })
  }

  const permissions = join(dir, 'network.json')
  save(permissions, { home: false, ...extra })
  const consent = new Consent(permissions, { asks: true, lan: false, before: () => false })
  assert.equal(consent.home, false)
  consent.set({ guests: true })
  assert.deepEqual(read(permissions), { home: false, guests: true, ...extra })
  const points = join(dir, 'points.json')
  save(points, [extra])
  assert.throws(() => changePoint(points, { action: 'remove', value: 'invalid' }))
  assert.deepEqual(read(points), [extra])
  console.log(
    'PASS ' +
      type +
      ' preferences preserved, new fields private, newer formats untouched, damaged ones set aside',
  )
}
