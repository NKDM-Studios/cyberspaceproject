// Travel between two real programs, including a legacy main home and its independently signed
// traveller.
import assert from 'node:assert/strict'
import { lab, until } from './test-program.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'

await lab(process.argv[2], async ({ node }) => {
  const ports = [17580, 17582, 17593]
  const a = await node(17580, 'Main', ports),
    b = await node(17593, 'Friend', ports)
  async function post(host, path, action, options = {}, code = 200) {
    const res = await host.post(path, { action, ...options })
    const data = await res.json()
    assert.equal(res.status, code, action + ' ' + JSON.stringify(data.error))
    return data
  }
  const set = (action, options, code) => post(a, '/presences', action, options, code)
  const talk = (host, action, options, code) => post(host, '/talk', action, options, code)
  const read = (host) => host.get('/talk')
  const [main] = (await a.get('/presences')).entries
  assert(main.primary && main.enabled && main.running)
  assert.equal(main.id, 'main')
  const card = { v: 1, home: 'games', topic: 'action', shows: [] }
  await set('set', { id: 'main', scope: 'public', enabled: true, card }, 422)
  await set('set', { id: 'main', scope: 'home', enabled: true, card })
  const beacon = await fetch(a.url.replace('17580', '17581') + '/beacon.json').then((r) => r.json())
  assert.equal(beacon.key, main.key)
  assert.deepEqual(beacon.presence, card)
  const { created: id } = await set('create', { text: '<node name="Second"><ball/></node>' })
  await set('travel', { id }, 422)
  const model = '<avatar name="Second"><box/></avatar>'
  await set('avatar', { id, text: model })
  const second = (await set('set', { id, scope: 'home', enabled: true })).entries.find(
    (v) => v.id === id,
  )
  const hash = second.figure.items[0].hash
  assert.notEqual(second.key, main.key)
  await until(async () => (await read(b)).nodes.some((p) => p.key === second.key))
  const friend = (await read(b)).self
  const visit = async (host) =>
    talk(host, 'presence', {
      place: 'central/3-042',
      avatar: 'v' + host.port,
      position: [1, 2, 3],
      direction: [0, 0, -1],
    })
  async function pair(who, hidden) {
    await until(async () => (await read(a)).nodes.some((p) => p.key === friend))
    for (let i = 0; i < 6; i++) {
      await visit(a)
      await visit(b)
      await wait(250)
      const here = await read(a),
        there = await read(b)
      assert.equal(here.self, who.key)
      assert(!JSON.stringify(here).includes(hidden.key))
      if (
        here.visitors.some((p) => p.key === friend) &&
        there.visitors.length === 1 &&
        there.visitors[0].key === who.key
      ) {
        assert.equal(there.visitors[0].name, who.title)
        return there.visitors[0]
      }
      await wait(850)
    }
    assert.fail('Visitor did not change')
  }
  assert.equal((await pair(main, second)).model.hash, null)
  await talk(a, 'chat', { text: 'From main' })
  await until(async () =>
    (await read(b)).events.some((e) => e.from === main.key && e.text === 'From main'),
  )
  await talk(b, 'note', { to: main.key, text: 'Private to main' })
  assert.equal((await read(a)).notes.length, 1)
  assert.equal((await set('travel', { id })).travelling, id)
  assert.equal((await read(a)).notes.length, 0)
  assert.equal((await pair(second, main)).model.hash, hash)
  const response = await b.post('/avatars', { action: 'fetch', key: second.key, hash })
  assert.equal(response.status, 200)
  assert.equal(
    createHash('sha256')
      .update(Buffer.from(await response.arrayBuffer()))
      .digest('hex'),
    hash,
  )
  await talk(a, 'chat', { text: 'From second' })
  await until(async () =>
    (await read(b)).events.some((e) => e.from === second.key && e.text === 'From second'),
  )
  await talk(b, 'note', { to: second.key, text: 'Private to second' })
  assert.deepEqual(
    (await read(a)).notes.map((n) => n.text),
    ['Private to second'],
  )
  console.log(
    'PASS real LAN pair, changed signed traveller, visitor, chat, distinct inboxes and actual avatar bytes',
  )
  assert.equal((await set('set', { id, scope: 'closed', enabled: false })).travelling, 'anonymous')
  assert.equal((await read(a)).self, null)
  assert(!(await read(a)).online)
  await talk(a, 'chat', { text: 'Do not switch' }, 409)
  assert.equal((await set('travel', { id: null })).travelling, null)
  assert.equal((await read(a)).self, main.key)
  assert.deepEqual(
    (await read(a)).notes.map((n) => n.text),
    ['Private to main'],
  )
  assert.equal(
    (await set('set', { id: 'main', scope: 'closed', enabled: false })).travelling,
    'anonymous',
  )
  await set('travel', { id: null }, 422)
  await a.stop()
  const back = await node(17580, null, ports)
  assert.equal((await read(back)).self, null)
  assert.equal((await back.get('/presences')).entries.find((v) => v.primary).card.topic, 'action')
  console.log(
    'PASS close to anonymous, explicit main, no automatic fallback after restart, card retained',
  )
})
