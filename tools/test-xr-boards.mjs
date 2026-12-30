// XR boards with real three.js meshes, ray intersections, language files and themes. No node,
// browser, network or speech service is started. Drawing is verified separately.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
const vendor = new URL('../src/viewer/vendor/three/', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === 'three') name = new URL('three.module.js', vendor).href
    if (name.startsWith('three/addons/')) name = new URL('jsm/' + name.slice(13), vendor).href
    return next(name, context)
  },
})
const T = await import('three')
const { MOOD, setTheme } = await import('../src/viewer/dawn.js')
const { createXRBoards } = await import('../src/viewer/xr-boards.js')
const { languages, change, t } = await import('../src/viewer/words.js')
const { offices } = await import('../src/viewer/plan.js')
const { parse } = await import('../src/viewer/lang.mjs')
const v = (...a) => new T.Vector3(...a),
  tick = () => new Promise((r) => setImmediate(r))
function canvas() {
  const ink = []
  const context = {
    clearRect() {
      ink.length = 0
    },
    beginPath() {},
    roundRect() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    scale() {},
    moveTo() {},
    lineTo() {},
    ellipse() {},
    fillRect() {},
    strokeText() {},
    createRadialGradient() {
      return { addColorStop() {} }
    },
    createLinearGradient() {
      return { addColorStop() {} }
    },
    measureText(text) {
      return { width: Array.from(text).length * 19 }
    },
    fillText(text, x, y) {
      ink.push({ text, x, y, color: this.fillStyle })
    },
  }
  return { ink, getContext: () => context }
}
const world = new T.Scene(),
  camera = new T.PerspectiveCamera(65, 1.55, 12, 200000)
camera.position.set(33, 570, 2300)
camera.rotation.set(0.05, 0.4, 0)
camera.updateMatrixWorld()
const stage = { scene: world, camera, renderer: { xr: { getReferenceSpace: () => ({}) } } }
const own = {
  key: 'my-address',
  name: 'Prism',
  own: true,
  real: true,
  doc: parse('<node name="Prism"><place id="studio" name="Studio"/></node>'),
}
const other = { key: 'other', name: 'Harbor', real: true, doc: parse('<node name="Harbor"/>') }
const state = { selected: own }
const flight = { pos: v(30, 40, 50), quat: new T.Quaternion(), trip: null }
const actions = [],
  requests = []
let at = 'central',
  time = 0,
  updates = 0,
  reject = false
const previous = () => updates++
const live = {
  social: previous,
  authenticated: true,
  others: new Map(),
  xrPlace: () => ({ place: at }),
}
const office = offices()[0]
const town = {
  was: v(),
  byId: new Map([[office.id, office]]),
  free: () => office,
  card: (r) => ({ kind: 'office', room: r }),
  take: (r) => {
    actions.push(['take', r.id])
    r.tenant = { node: own, name: own.name }
  },
  leave: (r) => {
    actions.push(['leave', r.id])
    r.tenant = null
  },
  visit: () => actions.push('central'),
  go: (r) => actions.push(['go', r.id]),
}
const viewer = {
  state,
  flight,
  town,
  live,
  stage,
  mine: own,
  design: { me: { online: true }, doc: own.doc },
  real: new Map([
    [own.key, own],
    [other.key, other],
  ]),
  visit(n) {
    actions.push(['visit', n.key])
    flight.trip = { curve: { getPoint: () => v(11, 12, 13) } }
  },
  enter: (n, id) => actions.push(['enter', n.key, id]),
  leave: () => actions.push('exit'),
}
let speech,
  aborted = 0
const boards = createXRBoards(viewer, {
  canvas,
  theme: () => MOOD,
  select: (n) => {
    state.selected = n
  },
  choose: (p) => {
    state.place = p
  },
  now: () => time,
  request: async (url, opt) => {
    assert.equal(url, '/talk')
    assert.equal(opt.method, 'POST')
    assert.equal(opt.mode, 'same-origin')
    assert.equal(opt.redirect, 'error')
    requests.push(JSON.parse(opt.body))
    return { ok: !reject, json: async () => (reject ? { error: 'limit' } : { ok: true }) }
  },
  voiceSupport: async () => () =>
    (speech = {
      start() {},
      abort() {
        aborted++
      },
    }),
})
const mesh = (kind) => boards.root.children.find((o) => o.visible && o.userData.kind === kind)
const labels = (kind) => mesh(kind).material.map.image.ink.map((o) => o.text)
const session = Object.assign(new EventTarget(), { visibilityState: 'visible', inputSources: [] })
const pose = { position: v(0.08, 0.02, 0), orientation: new T.Quaternion() }
const frame = () =>
  boards.frame((time += 5), { session, getViewerPose: () => ({ transform: pose }) })
const eye = () => pose.position.clone().applyQuaternion(flight.quat).add(flight.pos)
function rayTo(board, x, y) {
  const pos = board.localToWorld(v(x / 1024 - 0.5, 0.5 - y / 664, 0))
  return new T.Ray(eye(), pos.sub(eye()).normalize())
}
function tap(kind, label) {
  const b = mesh(kind)
  assert.ok(b, 'board ' + kind + ' visible, current ' + boards.current)
  const ink = b.material.map.image.ink
  const p = ink.findLast((p) => p.text === label)
  assert.ok(p, label + ' missing on ' + kind + ': ' + JSON.stringify(labels(kind)))
  assert.ok(boards.pick(rayTo(b, p.x, p.y)), kind + ' ' + label + ' intersection')
  frame()
}
function open(kind) {
  boards.open(kind)
  frame()
}
const presses = (...keys) => keys.forEach((k) => tap('keys', k))
const visitor = { key: 'peer', address: 'peer-address', avatar: 'visitor', name: 'Visitor' }
const sendSnapshot = (changes = {}) =>
  live.social({
    place: 'central',
    online: true,
    self: 'self',
    visitors: [visitor],
    settings: { mode: 'all', known: [], ignored: [] },
    events: [],
    ...changes,
  })

const colors = new Set()
for (const name of ['blue', 'night', 'day']) {
  setTheme(name)
  assert.equal(new Set(boards.preview(10)).size, 10)
  assert.equal(boards.count, 10)
  colors.add(mesh('menu').material.map.image.ink[0].color)
  const eyes = [-0.032, 0.032].map((offset) => {
    const e = new T.PerspectiveCamera(camera.fov, 2064 / 2208, camera.near, camera.far)
    e.position.copy(camera.position)
    e.quaternion.copy(camera.quaternion)
    e.translateX(offset)
    e.updateMatrixWorld()
    return e
  })
  for (const b of boards.root.children.filter((o) => o.userData.kind)) {
    assert.equal(b.material.map.image.width, 1024)
    assert.equal(b.material.map.colorSpace, T.SRGBColorSpace)
    for (const eye of eyes)
      for (const x of [-0.5, 0.5])
        for (const y of [-0.5, 0.5]) {
          const p = b.localToWorld(v(x, y, 0)).project(eye)
          assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1)
        }
  }
  assert.equal(boards.pick(new T.Ray()), false)
}
assert.equal(colors.size, 3)
for (const name of languages) {
  await change(name, false)
  boards.preview(10)
}
await change('en', false)
boards.end()
assert.equal(world.children.length, 0)
console.log(
  'PASS 10 boards inside both eye frusta, three themes, 13 languages, inspection inactive',
)

boards.start(session)
await tick()
frame()
assert.equal(boards.current, 'menu')
assert.ok(boards.pick(rayTo(mesh('menu'), 15, 159)))
assert.equal(boards.current, 'menu')
tap('menu', '≡')
assert.equal(boards.count, 10)
tap('address', t('space.address'))
assert.equal(boards.count, 2)
presses('o', 't', 'h', 'e', 'r')
tap('address', t('main.enter'))
assert.equal(state.selected, other)
tap('card', t('main.flyThere'))
assert.deepEqual(flight.pos.toArray(), [11, 12, 13])
assert.equal(flight.trip, null)
state.selected = own
open('menu')
tap('menu', 'Prism')
tap('card', t('main.rooms'))
tap('rooms', 'Studio')
assert.deepEqual(actions.at(-1), ['enter', own.key, 'studio'])
session.inputSources = [{ gamepad: { buttons: [{}, {}, {}, {}, { pressed: true }] } }]
frame()
assert.equal(boards.current, 'menu')
session.inputSources = []
tap('menu', t('program.offices'))
tap('office', t('town.takeThisOffice'))
assert.equal(boards.current, 'confirm')
office.tenant = { name: 'taken meanwhile' }
tap('confirm', t('town.takeThisOffice'))
assert.equal(actions.length, 2)
office.tenant = null
open('office')
tap('office', t('town.takeThisOffice'))
tap('confirm', t('town.takeThisOffice'))
assert.deepEqual(actions.at(-1), ['take', office.id])
tap('office', t('town.giveUpOffice'))
tap('confirm', t('town.giveUpOffice'))
assert.deepEqual(actions.at(-1), ['leave', office.id])
console.log(
  'PASS tracked rays, keyboard, address, step to destination, room, menu button, guarded rent and release',
)

sendSnapshot()
assert.equal(updates, 1)
open('people')
tap('people', 'Visitor · peer-address')
tap('person', t('talk.hello'))
await tick()
frame()
tap('person', t('talk.hello'))
assert.deepEqual(requests, [{ action: 'hello', to: 'peer' }])
open('chat')
tap('chat', t('talk.message'))
presses('h', 'i', '⇧', 'A', '⌫', '123', '!')
tap('write', t('talk.send'))
await tick()
frame()
assert.deepEqual(requests.at(-1), { action: 'chat', text: 'hi!' })
const hostile = '<b>Hello\u202e!</b>'
sendSnapshot({
  events: [{ kind: 'chat', id: 'msg', from: 'peer', name: 'Visitor', text: hostile }],
})
frame()
assert.ok(labels('chat').includes('Visitor · <b>Hello !</b>'))
tap('chat', 'Visitor · <b>Hello !</b>')
assert.ok(labels('read').includes('<b>Hello !</b>'))
sendSnapshot({
  settings: { mode: 'known', known: [], ignored: [] },
  events: [{ id: 'msg', from: 'peer', text: 'hidden' }],
})
frame()
assert.ok(!labels('read').includes('hidden'))
open('people')
assert.ok(!labels('people').some((s) => s.includes('peer-address')))
sendSnapshot({ settings: { mode: 'all', known: [], ignored: [{ key: 'peer' }] } })
frame()
assert.ok(!labels('people').some((s) => s.includes('peer-address')))
sendSnapshot({ settings: { mode: 'quiet', known: [], ignored: [] } })
open('chat')
tap('chat', t('talk.message'))
assert.equal(boards.current, 'chat')
sendSnapshot({ online: false })
frame()
tap('chat', t('talk.message'))
assert.equal(boards.current, 'chat')
console.log(
  'PASS nearby greeting, cooldown, room chat, literal text, known-only, ignored, quiet and offline',
)

sendSnapshot()
open('write')
tap('keys', '●  EN')
assert.ok(speech)
speech.onresult({ results: [[{ transcript: '🙂'.repeat(296) }]] })
frame()
assert.equal(aborted, 1)
assert.ok(labels('write')[0].includes('280 / 280'))
assert.equal(requests.length, 2)
at = 'other'
tap('write', t('talk.send'))
assert.equal(requests.length, 2)
at = 'central'
reject = true
tap('write', t('talk.send'))
await tick()
frame()
assert.equal(Array.from(requests.at(-1).text).length, 280)
assert.ok(labels('write').includes(t('talk.youVeReachedTheLimit')))
reject = false
time += 5000
frame()
tap('write', t('talk.send'))
assert.equal(requests.length, 3)
sendSnapshot()
open('address')
tap('keys', '●  EN')
const late = speech.onresult
session.visibilityState = 'hidden'
session.dispatchEvent(new Event('visibilitychange'))
late({ results: [[{ transcript: 'do not send' }]] })
assert.equal(boards.count, 0)
assert.equal(boards.pick(new T.Ray()), false)
boards.end()
assert.equal(live.social, previous)
assert.equal(world.children.length, 0)
assert.equal(requests.length, 3)
console.log(
  'PASS speech stand-in never auto-sends, 280 code points, stale room and limit guards, lost focus, cleanup',
)

// Use the actual trigger and pinch adapter. All poses are synthetic.
const { createXRInput } = await import('../src/viewer/xr-input.js')
const controls = createXRInput(stage, flight, { pick: (ray) => assert.ok(boards.pick(ray)) })
const source = {
  handedness: 'right',
  targetRaySpace: {},
  gamepad: { buttons: [{ pressed: false }] },
}
session.visibilityState = 'visible'
session.inputSources = [source]
controls.start(session)
boards.start(session)
const xr = {
  session,
  getViewerPose: () => ({ transform: pose }),
  getPose: (p) => p,
  getJointPose: (p) => p,
}
function aim(kind, label) {
  const b = mesh(kind),
    p = b.material.map.image.ink.findLast((p) => p.text === label)
  const ray = rayTo(b, p.x, p.y)
  const orientation = new T.Quaternion().setFromUnitVectors(v(0, 0, -1), ray.direction)
  source.targetRaySpace.transform = { position: pose.position, orientation }
}
function sample() {
  controls.frame((time += 15), xr)
  boards.frame(time, xr)
}
frame()
aim('menu', t('space.address'))
sample()
assert.ok(boards.root.children.find((o) => o.name === 'XR cursor').visible)
source.gamepad.buttons[0].pressed = true
sample()
assert.equal(boards.current, 'address')
source.gamepad.buttons[0].pressed = false
sample()
aim('keys', 'r')
const index = { transform: { position: v(0.2, 0, -0.3) } },
  thumb = { transform: { position: v(0.21, 0, -0.3) } }
source.hand = new Map([
  ['index-finger-tip', index],
  ['thumb-tip', thumb],
])
sample()
thumb.transform.position.x = 0.245
sample()
assert.ok(labels('address').includes('r'))
source.hand = null
sendSnapshot()
open(null)
const body = new T.Group()
body.position.copy(eye()).add(v(0, 0, -20))
live.others.set(visitor.avatar, { key: visitor.key, body })
assert.ok(boards.pick(new T.Ray(eye(), v(0, 0, -1))))
frame()
assert.equal(boards.current, 'person')
assert.equal(requests.length, 3)
tap('person', t('talk.ignore'))
await tick()
frame()
assert.deepEqual(requests.at(-1), { action: 'ignore', to: 'peer', value: true })
assert.equal(boards.current, 'people')
assert.ok(!labels('people').some((s) => s.includes('peer-address')))
open('chat')
tap('chat', t('talk.message'))
assert.equal(boards.current, 'chat')
controls.end()
boards.end()
assert.equal(world.children.length, 0)
console.log(
  'PASS actual XR input adapter, cursor, trigger, hand pinch on keyboard, visitor ray and ignore',
)

// Exercise the product path with the shared model, one real three.js plane, unchanged frames,
// controller toggle and rays. No headset is emulated.
const { navigation } = await import('../src/viewer/holo-model.js')
const beforeRequests = requests.length
const local = Array.from({ length: 9 }, (_, i) => ({ address: 'local-' + i, name: 'Book ' + i }))
const menuActions = []
const adapter = {
  saved: () => local,
  current: () => ({ name: 'Prism', address: 'my-address' }),
  save: () => menuActions.push('save'),
  open: (b) => menuActions.push(b.address),
}
const trail = { canBack: () => true, back: () => menuActions.push('back') }
viewer.holo = {
  content: () => navigation(viewer, trail, adapter),
  search: (q) => (q === 'a' ? [other] : []),
}
state.selected = own
viewer.openSpace = (id) => menuActions.push(id)
town.inside = () => false
session.inputSources = []
pose.orientation.identity()
boards.start(session)
await tick()
frame()
assert.equal(boards.current, 'holo')
const pane = mesh('holo'),
  map = pane.material.map
assert.deepEqual([boards.count, map.image.width, map.image.height], [1, 1024, 664])
const centre = pane.getWorldPosition(v()).sub(eye())
assert.ok(centre.length() >= 0.8 && centre.length() <= 1.2 && centre.y < 0)
const version = map.version
for (let i = 0; i < 180; i++) {
  flight.pos.x += 0.01
  frame()
}
assert.deepEqual(pane.getWorldPosition(v()).sub(eye()).toArray(), centre.toArray())
assert.equal(map.version, version)
tap('holo', t('holo.save'))
tap('holo', '›')
tap('holo', '›')
tap('holo', '9   Book 8')
assert.equal(boards.count, 0)
const idle = map.version
for (let i = 0; i < 180; i++) frame()
assert.equal(map.version, idle)
open('holo')
tap('holo', t('program.back'))
open('holo')
tap('holo', t('holo.web'))
assert.deepEqual(menuActions, ['save', 'local-8', 'back', 'web'])
open('holo')
tap(
  'holo',
  labels('holo').find((s) => s.startsWith(t('holo.search').slice(0, 6))),
)
assert.equal(boards.current, 'find')
assert.equal(boards.count, 1)
assert.equal(mesh('find').material.map, map)
tap('find', 'a')
tap('find', other.name)
assert.equal(boards.current, 'card')
const toggle = { gamepad: { buttons: [{}, {}, {}, {}, { pressed: true }] } }
session.inputSources = [toggle]
frame()
assert.equal(boards.current, 'holo')
toggle.gamepad.buttons[4].pressed = false
frame()
toggle.gamepad.buttons[4].pressed = true
frame()
assert.equal(boards.count, 0)
session.inputSources = []
for (const name of languages) {
  await change(name, false)
  open('holo')
  assert.ok(labels('holo').includes(t('holo.name')))
}
assert.equal(requests.length, beforeRequests)
boards.end()
console.log(
  'PASS holo 13 languages, 180 moving + 180 closed frames without repaint, one ' +
    '1024x664 map incl. search, book 9, web, back, A, rays, local only, metres',
  centre.length(),
)

// Inspect the animation independently of the interaction run above, which has no browser
// MediaQueryList. It advances with the injected XR clock.
const media = { matches: true }
const original = globalThis.matchMedia
globalThis.matchMedia = () => media
const timed = createXRBoards(viewer, {
  canvas,
  theme: () => MOOD,
  now: () => time,
  voiceSupport: async () => null,
})
if (original) globalThis.matchMedia = original
else delete globalThis.matchMedia
const advanceXR = (ms) =>
  timed.frame((time += ms), { session, getViewerPose: () => ({ transform: pose }) })
timed.start(session)
advanceXR(30)
const projected = timed.root.children.find((o) => o.userData.kind === 'holo')
const material = projected.material,
  texture = material.map,
  revision = texture.version
// The head-up board fades in place: no cropping, tilting or movement.
const still = () => {
  assert.equal(texture.repeat.y, 1)
  assert.equal(projected.rotation.x, 0)
  return [...projected.position, ...projected.scale]
}
const pose0 = still()
assert.ok(material.transparent && material.opacity > 0 && material.opacity < 0.4)
advanceXR(70)
assert.ok(material.opacity > 0.5 && material.opacity < 1)
assert.deepEqual(still(), pose0)
advanceXR(60)
assert.equal(material.opacity, 1)
assert.deepEqual(still(), pose0)
timed.open(null)
advanceXR(70)
assert.ok(material.opacity > 0 && material.opacity < 1)
assert.deepEqual(still(), pose0)
advanceXR(90)
assert.equal(timed.count, 0)
assert.equal(texture.version, revision)
media.matches = false
timed.open('holo')
advanceXR(0)
assert.equal(material.opacity, 1)
assert.deepEqual(still(), pose0)
timed.open(null)
assert.equal(timed.count, 0)
timed.end()
console.log(
  'PASS one map, fade 150 ms in and out, fixed place without tilt, no repaint, reduced motion instant',
)
