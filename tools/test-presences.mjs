// Tests additional presences of one program: creation, settings and their descriptions.
//   node tools/test-presences.mjs [absolute test folder]
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import fs from 'node:fs'
import { lab, until } from './test-program.mjs'
import { linked } from '../src/node/presences.mjs'
import { presenceCard } from '../src/viewer/presence-card.mjs'
import { checkBeacon } from '../src/node/net/protocol.mjs'
const card = {
  v: 1,
  home: 'games',
  topic: 'strategy',
  shows: [{ space: 'me', topic: 'art', room: 'chess' }],
  future: { version: 9 },
}
const oldCard = { v: 0 }
assert.equal(presenceCard(oldCard), null)
assert.equal(presenceCard({ ...card, topic: 'invalid' }), null)
assert.equal(presenceCard({ ...card, shows: Array(4).fill(card.shows[0]) }), null)
assert.equal(presenceCard(card).future, undefined)
assert.equal(card.future.version, 9)
const base = resolve(process.argv[2] || join(import.meta.dirname, '../_temp/presences'))
await lab(base, async ({ node }) => {
  const ports = [17510, 17512, 17514, 17540, 17542, 17544]
  let a = await node(17510, 'Machine A', ports)
  const b = await node(17540, 'Machine B', ports)
  const call = async (client, action, options = {}, code = 200) => {
    const res = await client.post('/presences', { action, ...options })
    assert.equal(res.status, code, action + ' ' + res.status)
    return res.json()
  }
  assert.equal((await a.get('/presences')).entries.filter((p) => p.primary).length, 1)
  assert.equal(
    (await a.post('/presences', { action: 'create' }, 'https://example.invalid')).status,
    403,
  )
  const text = '<node name="Orbit"><ball r="2"/></node>'
  const one = await call(a, 'create', { card, text }),
    id = one.created,
    first = one.entries.find((p) => p.id === id)
  assert(!first.running && !first.enabled && first.scope === 'closed')
  assert.notEqual(a.address, first.address)
  const other = (await call(a, 'create', { text: text.replace('Orbit', 'Second') })).created
  await call(a, 'draft', { id, text: text.replace('Orbit', 'Hidden') })
  assert.match((await call(a, 'read', { id })).draft, /Hidden/)
  assert.equal((await call(a, 'read', { id: other })).draft, null)
  {
    // A description written by a newer program must not remove the whole list.
    const file = join(a.dir, 'presences', id, 'node.xml'),
      saved = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, saved.replace('<node ', '<node later="yes" '))
    await a.stop()
    a = await node(17510, null, ports)
    assert((await a.get('/presences')).entries.some((v) => v.id === id))
    await a.stop()
    fs.writeFileSync(file, saved)
    a = await node(17510, null, ports)
  }
  await call(a, 'set', { id, enabled: true, scope: 'home' })
  await call(a, 'set', { id: other, enabled: true, scope: 'home' })
  const beacon = async (port) =>
    fetch('http://127.0.0.1:' + port + '/beacon.json').then((r) => r.json())
  const legacy = await beacon(17511),
    signed = await beacon(17513)
  assert(!legacy.presence)
  assert.equal(checkBeacon(signed, new Map()), null)
  assert.deepEqual(signed.presence, presenceCard(card))
  assert(!JSON.stringify(signed).includes(legacy.key))
  assert(!JSON.stringify(signed).includes('future'))
  assert(!linked(signed, await beacon(17515)))
  await until(async () =>
    (await b.get('/world.json')).nodes.find(
      (n) => n.key === first.key && n.presence?.home === 'games',
    ),
  )
  console.log(
    'PASS two real programs, legacy machine and two separate signed presences, local drafts and discovery',
  )
  const paired = await call(a, 'link', { id, other })
  assert.equal(paired.entries.find((p) => p.id === id).links[0], other)
  const x = await beacon(17513),
    y = await beacon(17515)
  assert(linked(x, y))
  const damaged = structuredClone(x)
  damaged.presence.links[0][0].sig = 'bad'
  assert(!linked(damaged, y))
  assert(!linked(x, x))
  await call(a, 'unlink', { id, other })
  assert(!linked(x, await beacon(17515)))
  await call(a, 'travel', { id })
  assert.equal((await a.get('/presences')).travelling, id)
  console.log(
    'PASS opt-in, two signatures, tampering, one-sided replay after withdrawal, travelling identity',
  )
  for (let i = 0; i < 5; i++) await call(a, 'create', { text })
  await call(a, 'create', { text }, 422)
  assert.equal((await a.get('/presences')).entries.length, 8)
  const receive = await call(b, 'receive'),
    { recipient, ticket } = receive
  const exported = await call(a, 'move', { id, recipient, ticket })
  assert(!exported.entries.find((v) => v.id === id))
  await call(a, 'set', { id, enabled: true }, 422)
  assert.equal(
    await fetch('http://127.0.0.1:17513/beacon.json').then(
      () => true,
      () => false,
    ),
    false,
  )
  const file = join(receive.folder, id + '.csp')
  fs.copyFileSync(exported.file, file, fs.constants.COPYFILE_EXCL)
  assert.equal(fs.readFileSync(file).includes('Orbit'), false)
  await call(b, 'import', { id, ticket: 'incorrect' }, 422)
  const incoming = await call(b, 'import', { id, ticket })
  assert.equal(incoming.entries.find((p) => p.id === id).address, first.address)
  assert.equal(incoming.entries.find((p) => p.id === id).enabled, false)
  assert.match((await call(b, 'read', { id })).text, /Orbit/)
  assert.match((await call(b, 'read', { id })).draft, /Hidden/)
  assert.equal(
    JSON.parse(fs.readFileSync(join(b.dir, 'presences', id, 'presence.json'))).card.future.version,
    9,
  )
  await call(b, 'import', { id, ticket }, 422)
  const online = await call(b, 'set', { id, scope: 'home', enabled: true })
  assert.equal(online.entries.find((p) => p.id === id).running, true)
  const moved = await beacon(17543)
  assert.equal(moved.key, first.key)
  assert.equal(moved.title, 'Orbit')
  await a.stop()
  const back = await node(17510, null, ports)
  assert.equal(back.address, a.address)
  assert(!(await back.get('/presences')).entries.some((v) => v.id === id))
  console.log(
    'PASS 8 accepted, ninth refused, protected move with address, title, source stopped before import and after restart',
  )
})
