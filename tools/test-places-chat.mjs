// Chat at places: two local test programs with the same city plans and position code as the
// viewer. Takes an absolute scratch directory. No browser, profile or remote service.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { lab, until } from './test-program.mjs'
import { bookmarkOf } from '../src/viewer/prefs.js'

const vendor = new URL('../src/viewer/vendor/three/', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === 'three') name = new URL('three.module.js', vendor).href
    if (name.startsWith('three/addons/'))
      name = new URL('jsm/' + name.slice('three/addons/'.length), vendor).href
    return next(name, context)
  },
})
const { Vector3, Quaternion } = await import('three')
const { Town } = await import('../src/viewer/town.js')
const { Capitals } = await import('../src/viewer/capitals.js')
const { plan } = await import('../src/viewer/cities.js')
const { offices } = await import('../src/viewer/plan.js')
const { Live } = await import('../src/viewer/live.js')
const { trackPlaces } = await import('../src/viewer/near.js')
globalThis.document = {
  body: { classList: { contains: () => false } },
  createElement: () => ({ dataset: {} }),
  querySelector: () => ({ append() {} }),
}

function traveller(id) {
  const live = Object.assign(Object.create(Live.prototype), {
    id,
    others: new Map(),
    at: () => null,
    publicLights() {},
  })
  const flight = { pos: new Vector3(), quat: new Quaternion() }
  const city = { rooms: offices(), group: { visible: true, position: new Vector3(0, 0, 22000) } }
  const capitals = Object.create(Capitals.prototype)
  const town = Object.assign(Object.create(Town.prototype), { city, capitals })
  const place = trackPlaces({ live, flight, town, design: { active: false }, real: new Map() })
  function visit(code, x, office = false) {
    capitals.now = code
      ? {
          code,
          at: new Vector3(x, 0, 0),
          city: { group: { visible: true }, rooms: plan(code).rooms },
        }
      : null
    const target = capitals.now ?? town
    flight.pos.copy(target.at)
    if (office) {
      const r = target.city.rooms.at(-1)
      flight.pos.add(r.front).addScaledVector(r.normal, -20)
      flight.pos.y += 5
      assert.equal(place().place, (code ? 'city/' : 'central/') + r.id)
    } else {
      flight.pos.add(new Vector3(1, 10, 20))
      assert.deepEqual(place().position, [1, 10, 20])
      assert.equal(place().place, code ? 'city/' + code : 'central')
    }
    const p = place()
    assert.equal(bookmarkOf('cyber://' + p.place).address, p.place)
    return p
  }
  return { visit, live }
}

const east = traveller('veast'),
  west = traveller('vwest')
east.visit(null)
east.visit(null, 0, true)
assert.equal(east.visit('fr', 17000, true).place, 'city/fr/7-028')
assert.equal(east.visit('de', 18000, true).place, 'city/de/3-070')
assert.equal(east.live.at('city/fr'), null)
for (const bad of [null, {}, 'missing', [1, 2], [0, 0, 0, 0], [1, 2, Infinity]]) {
  east.live.pose({
    node: 'central',
    id: 'g-wrong',
    position: bad,
    direction: [0, 0, -1],
    guest: true,
  })
}
assert.equal(east.live.others.size, 0)
console.log(
  'PASS Cyber Central, two capital plans, offices on levels 3 and 7, bookmarks and malformed guest positions',
)

await lab(process.argv[2], async ({ node }) => {
  const ports = [17480, 17490]
  const a = await node(ports[0], 'East', ports),
    b = await node(ports[1], 'West', ports)
  await until(
    async () =>
      (await a.get('/talk')).nodes.length === 1 && (await b.get('/talk')).nodes.length === 1,
    18000,
  )
  const pulse = async (n, p, status = 200) => {
    const r = await n.post('/talk', { action: 'presence', ...p })
    assert.equal(r.status, status, p.place)
  }
  const text = '<avatar name="Wave"><ball color="#80bbef"/></avatar>'
  const { saved } = await (await b.post('/avatars', { action: 'save', text })).json()
  assert.equal((await b.post('/avatars', { action: 'activate', id: saved.id })).status, 200)
  const berlin = east.visit('de', 18000)
  for (const place of ['city/d', 'city/de/8-001', 'city/de/3-001/more', 'central/7-001']) {
    await pulse(a, { ...berlin, place }, 422)
  }
  await pulse(a, berlin)
  await pulse(b, west.visit('fr', 17000))
  assert.equal((await a.post('/talk', { action: 'chat', text: 'Different cities' })).status, 409)
  const neighbours = async () => (await a.get('/talk')).visitors[0]
  const other = west.visit('de', 25000)
  await pulse(b, other)
  await wait(1150)
  await pulse(a, berlin)
  await pulse(b, other)
  const v = await until(async () => {
    const p = await neighbours()
    return p?.position && p
  })
  assert.deepEqual(v.position, [1, 10, 20])
  assert.equal(v.model.hash, saved.hash)
  east.live.social(await a.get('/talk'))
  const body = east.live.others.get(v.avatar)
  assert.equal(body.tag.textContent, 'West')
  assert.equal(body.model.hash, saved.hash)
  assert.deepEqual(
    body.position.clone().add(east.live.at(body.node, body.place)).toArray(),
    [18001, 10, 20],
  )
  const fetchAvatar = () => a.post('/avatars', { action: 'fetch', key: v.key, hash: saved.hash })
  assert.equal(await (await fetchAvatar()).text(), text)
  assert.equal((await a.post('/talk', { action: 'chat', text: 'Same city' })).status, 200)
  assert.equal((await b.get('/talk')).events.at(-1).text, 'Same city')
  await pulse(a, east.visit('de', 18000, true))
  assert.equal(await neighbours(), undefined)
  assert.equal((await fetchAvatar()).status, 403)
  await pulse(b, west.visit('de', 25000, true))
  await until(neighbours)
  await pulse(a, east.visit('fr', 17000, true))
  assert.equal(await neighbours(), undefined)
  assert.equal(east.live.at(body.node, body.place), null)
  console.log(
    'PASS two programs, separate capitals, local visitor coordinates, signed avatar, room changes and cache isolation',
  )
})
