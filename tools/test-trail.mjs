// Tests the trail controller with isolated inputs. No application folder, server, transport or
// browser.
import assert from 'node:assert/strict'
import { Vector3, Quaternion, Euler } from '../src/viewer/vendor/three/three.module.js'
import {
  bookmarks,
  currentBookmark,
  saveBookmark,
  openBookmark,
  saved,
  restore,
} from '../src/viewer/memory.js'
import { trail } from '../src/viewer/trail.js'

function element() {
  return {
    children: [],
    dataset: {},
    append(...nodes) {
      this.children.push(...nodes)
    },
    replaceChildren(...nodes) {
      this.children = nodes
    },
    setAttribute() {},
  }
}
const cache = new Map(),
  sample = element(),
  inputs = [],
  events = new EventTarget()
const form = {
  requestSubmit() {
    assert.equal(sample.dataset.typed, '1')
    inputs.push(sample.value)
  },
}
const display = {
  documentElement: { classList: { toggle() {} } },
  createElement: element,
  querySelector: (q) => (q === '#go' ? form : q === '#address' ? sample : null),
}
const location = { hostname: '', hash: '', pathname: '/', search: '' }
const history = {
  replaceState(state) {
    this.state = state
  },
}
let requests = 0
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, val) => cache.set(key, val),
    removeItem: (key) => cache.delete(key),
  },
})
Object.assign(globalThis, {
  document: display,
  window: globalThis,
  location,
  history,
  addEventListener: events.addEventListener.bind(events),
  fetch: () => {
    requests++
    throw Error('Network access forbidden')
  },
})
await restore()
const peer = { key: 'abcd-efgh-1234-stvw', id: 'local-peer-1', name: 'A' }
const example = { key: 'test', name: 'Example', example: true }
const state = { selected: null, place: null, order: 'address', example: true }
const space = {
  order: 'address',
  T: 1,
  examples: [example],
  nodes: [peer],
  arrange(order) {
    this.order = order
    this.T = 0
  },
  fill() {},
}
const flight = {
  pos: new Vector3(),
  quat: new Quaternion(),
  tilt: new Quaternion(),
  look: { x: 0, y: 0 },
  halt() {
    this.orbit = null
    this.tilt.identity()
    this.rolling = 0
  },
}
const viewer = (globalThis.viewer = {
  state,
  flight,
  space,
  real: new Map([[peer.key, peer]]),
  town: { was: new Vector3(), arrived() {} },
  settings: { close() {} },
  spaces: {
    capture() {
      return { id: viewer.activeSpace, order: space.order }
    },
    restore(g) {
      viewer.activeSpace = g.id
      state.order = g.order
      space.arrange(g.order)
    },
  },
})
assert.equal(currentBookmark(), null)
assert.equal(saveBookmark(), false)
state.selected = example
assert.equal(saveBookmark(), false)
state.selected = peer
assert.ok(saveBookmark())
assert.equal(saveBookmark(), false)
assert.equal(openBookmark({ address: 'https://example.invalid' }), false)
assert.equal(openBookmark({ address: 'central/../../etc' }), false)
viewer.inside = { n: peer, id: 'hall', room: { name: 'A · Hall' } }
assert.deepEqual(currentBookmark(), { name: 'A · Hall', address: peer.key + '/hall' })
const box = element()
bookmarks(box)
box.children.find((el) => el.id === 'bookmark-here').onclick()
assert.equal(saved('bookmarks').length, 2)
box.children.find((el) => el.id === 'bookmarks').children[0].children[0].onclick()
assert.ok(openBookmark(saved('bookmarks')[1]))
assert.deepEqual(inputs, ['cyber://' + peer.key, 'cyber://' + peer.key + '/hall'])
viewer.inside = null
state.selected = null
for (let i = 1; i <= 99; i++) {
  state.place = { name: 'Office ' + i, path: 'central/1-' + String(i).padStart(3, '0') }
  assert.equal(saveBookmark(), i <= 98)
}
assert.equal(saved('bookmarks').length, 100)
assert.deepEqual(JSON.parse(cache.get('cyberspace-bookmarks')), saved('bookmarks'))
assert.ok(openBookmark(saved('bookmarks')[8]))
assert.equal(inputs[2], 'cyber://central/1-007')
assert.equal(requests, 0)
console.log(
  'PASS H4 one list, settings + direct actions, room, #go, 100 places, duplicate/invalid/example rejected',
)

let enters = 0,
  exits = 0,
  cancels = 0
function select(n) {
  state.selected = n
  state.place = null
}
function choose(place) {
  state.selected = null
  state.place = place
}
const api = trail(viewer, {
  cancelTransition() {
    cancels++
  },
  exit() {
    exits++
    viewer.inside = null
    flight.pos.setScalar(-1)
  },
  enter(n, id, options) {
    assert.deepEqual(options, { push: false, immediate: true })
    if (id === 'missing') return
    enters++
    viewer.inside = { n, id }
    flight.pos.setScalar(1)
  },
  select,
  choose,
  line() {},
  card() {},
})
function pose(i) {
  flight.pos.set(32 * i, 9 * i, -62 * i)
  flight.quat.setFromEuler(new Euler(i * 0.053, i * 0.211, -i * 0.005))
  flight.tilt.setFromAxisAngle(new Vector3(0, 0, 1), i * 0.127)
}
function snapshot() {
  return {
    pos: flight.pos.toArray(),
    quaternion: flight.quat.toArray(),
    tilt: flight.tilt.toArray(),
    inside: viewer.inside?.id,
    selected: state.selected?.key,
    place: state.place?.path,
    order: space.order,
    gate: viewer.activeSpace,
  }
}
const points = []
for (let i = 0; i < 8; i++) {
  pose(i)
  if (i % 2) select(i === 7 ? example : peer)
  else choose({ path: 'central', kind: 'city' })
  viewer.inside = i === 3 ? { n: peer, id: 'hall' } : null
  viewer.activeSpace = i >= 5 ? 'earth' : 'central'
  state.order = space.order = i >= 5 ? 'earth' : 'address'
  points.push(snapshot())
  assert.equal(
    api.skip(() => api.mark()),
    false,
  )
  assert.ok(api.mark())
  assert.equal(api.mark(), false)
}
pose(8)
for (const expected of points.reverse()) {
  flight.trip = {}
  flight.orbit = {}
  flight.look.x = 80
  assert.ok(api.canBack())
  assert.ok(api.back())
  assert.deepEqual(snapshot(), expected)
  assert.equal(flight.trip, null)
  assert.equal(flight.orbit, null)
  assert.equal(flight.look.x, 0)
  assert.equal(space.T, 1)
  if (expected.inside) assert.equal(history.state.at, peer.key + '/hall')
}
assert.equal(api.canBack(), false)
assert.equal(api.back(), false)
assert.deepEqual([enters, exits, cancels], [1, 1, 8])
// Do not use room-local coordinates for a vanished room, and do not silently substitute a peer
// with a different public identity at the old address.
select(peer)
pose(11)
viewer.inside = { n: peer, id: 'missing' }
api.mark()
viewer.inside = null
pose(12)
assert.equal(api.back(), false)
assert.equal(flight.pos.x, 12 * 32)
api.mark()
viewer.real.set(peer.key, { ...peer, id: 'someone-else' })
assert.equal(api.canBack(), false)
assert.equal(api.back(), false)
viewer.real.set(peer.key, peer)
// The same controller also works before the gate module is installed.
delete viewer.spaces
space.order = state.order = 'address'
api.mark()
pose(13)
space.order = state.order = 'earth'
assert.ok(api.back())
assert.equal(space.order, 'address')
assert.equal(state.order, 'address')
assert.equal(flight.pos.x, 12 * 32)
for (let i = 0; i < 40; i++) {
  pose(i)
  api.mark()
}
let n = 0
while (api.back()) n++
assert.equal(n, 32)
assert.equal(requests, 0)
assert.deepEqual([...cache.keys()], ['cyberspace-bookmarks'])
console.log(
  'PASS H5 8 exact returns incl. room, place, gate, roll, interruption, ' +
    'optional gates, no stale identities, cap 32, no trail writes or requests',
)
