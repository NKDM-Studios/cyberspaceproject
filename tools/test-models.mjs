// Tests of the models, run with Node. Uses the same vendored three.js modules as the import
// map of the browser. The synthetic visitors and responses never enter the product.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

const root = new URL('../src/viewer/vendor/three/', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === 'three') name = new URL('three.module.js', root).href
    if (name.startsWith('three/addons/'))
      name = new URL('jsm/' + name.slice('three/addons/'.length), root).href
    return next(name, context)
  },
})
const T = await import('three')
const { Models, buildAvatar } = await import('../src/viewer/models.js')
const { Travellers } = await import('../src/viewer/avatar.js')
const { Live } = await import('../src/viewer/live.js')

const model = (text) => ({
  size: Buffer.byteLength(text),
  hash: createHash('sha256').update(text).digest('hex'),
})
const key = (i) =>
  'ed25519:' +
  createHash('sha256')
    .update('test-' + i)
    .digest('base64url')
const eye = new T.Vector3(),
  scene = new T.Scene()
const sample = (n) =>
  '<avatar name="Möwe ' +
  n +
  '"><define id="wing"><shape points="0 0 1 1 0 2" depth=".1"/></define>' +
  '<group color="#ffffff" material="light"><tube height=".8"/><ball at="0 .6 0" r=".3"/></group>' +
  '<repeat count="4" r=".5" material="metal" color="#24c4dc"><use of="wing" scale=".4"/></repeat>' +
  '<ring r=".9" material="glass"/><box at="0 -.6 0"/><line end="0 0 1" bend=".12"/></avatar>'
function visitor(i, d, text = sample(i)) {
  const body = new T.Object3D()
  body.position.z = -d
  return { body, model: model(text), key: key(i), guest: false }
}
async function settle(m) {
  const start = performance.now()
  while (m.stats.loading || m.stats.waiting) {
    if (performance.now() - start > 3000) throw Error('Loader did not settle')
    await wait(1)
  }
}
function hull(mesh) {
  const { position, color, normal } = mesh.geometry.attributes
  assert.ok(mesh.isMesh && mesh.geometry.boundingSphere.radius <= 1.55001)
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.hypot(position.getX(i), position.getY(i), position.getZ(i)) <= 1.55001)
    assert.ok(color.getX(i) <= color.getY(i) && color.getX(i) <= color.getZ(i))
    assert.ok(Math.max(color.getX(i), color.getY(i), color.getZ(i)) <= 0.86)
  }
  assert.ok(normal.array.every(Number.isFinite))
  assert.equal(mesh.children.length, 0)
}
for (const text of [
  sample(1),
  '<avatar name="Box"><group at="78 -52 63" scale="20"><box size="1 3 2"/></group></avatar>',
  '<avatar name="Many"><repeat count="200"><box/><ball/></repeat></avatar>',
]) {
  const mesh = buildAvatar(text)
  hull(mesh)
  mesh.geometry.dispose()
  mesh.material.dispose()
}
for (const body of [
  '<ball color="#ffc441"/>',
  '<service/>',
  '<on event="touch"/>',
  '<text value="no"/>',
  '<box to="https://invalid.example"/>',
  '<repeat count="200"><box/><box/><box/></repeat>',
]) {
  assert.throws(() => buildAvatar('<avatar name="Unsafe">' + body + '</avatar>'))
}
console.log(
  'PASS all allowed shapes, 400 parts, transformed 1.55 hull, colour bounds, unsafe content refused',
)

const people = Array.from({ length: 40 }, (_, i) => visitor(i, 7 + i * 3))
const data = new Map(people.map((p, i) => [p.key, sample(i)]))
const calls = []
let active = 0,
  peak = 0
async function request(url, options) {
  assert.equal(url, '/avatars')
  assert.equal(options.method, 'POST')
  const { action, key, hash } = JSON.parse(options.body),
    text = data.get(key)
  assert.equal(action, 'fetch')
  assert.equal(hash, model(text).hash)
  calls.push(key)
  peak = Math.max(peak, ++active)
  try {
    await wait(3, undefined, { signal: options.signal })
    return new Response(text)
  } finally {
    active--
  }
}
const models = new Models(scene, { request })
const order = people.slice().reverse()
const step = (dt = 0.016) => models.update(dt, eye, order)
step()
assert.equal(models.stats.loading, 2)
assert.equal(models.stats.waiting, 10)
assert.equal(models.placeholder(people[0]), people[0].body)
assert.equal(scene.children.length, 0)
await settle(models)
step(0.14)
const half = models.placeholder(people[0])
assert.ok(Math.abs(half.scale.x - 0.5) < 0.00001)
assert.equal(people[0].body.scale.x, 1)
assert.ok(
  scene.children.every((mesh) => Math.abs(mesh.material.uniforms.fade.value - 0.5) < 0.00001),
)
step(0.14)
assert.equal(models.stats.shown, 12)
assert.equal(scene.children.length, 12)
assert.deepEqual(
  calls,
  people.slice(0, 12).map((p) => p.key),
)
assert.equal(peak, 2)
assert.equal(models.stats.peak, 2)
assert.equal(
  models.stats.bytes,
  people.slice(0, 12).reduce((sum, p) => sum + p.model.size, 0),
)
for (const mesh of scene.children) hull(mesh)
const lights = new Travellers(scene, 500)
lights.begin()
for (const o of people) {
  const body = models.placeholder(o)
  if (body) lights.put(body, '', 0)
}
assert.equal(lights.end(), 28)
lights.dispose()
for (let i = 0; i < 300; i++) step()
assert.equal(models.stats.requested, 12)
console.log(
  'PASS 40 simulated visitors, 12 nearest models + 28 instanced placeholders, peak',
  peak,
  'requests,',
  models.stats.bytes,
  'avatar bytes, no repeat over 300 frames',
)

const first = people[0]
first.body.position.z = -300
step()
await settle(models)
step(0.3)
assert.equal(models.placeholder(first), first.body)
assert.equal(calls.at(-1), people[12].key)
assert.equal(models.stats.shown, 12)
const old = models.slots.get(people[1].key).mesh
let freed = 0
old.geometry.addEventListener('dispose', () => freed++)
old.material.addEventListener('dispose', () => freed++)
models.configure({ limit: 3, blocked: [people[1].key] })
assert.equal(freed, 2)
assert.equal(models.stats.shown, 3)
assert.equal(models.placeholder(people[1]), people[1].body)
models.configure({ limit: 0 })
assert.equal(scene.children.length, 0)
step()
assert.equal(models.stats.requested, 13)
const away = visitor(41, 190),
  close = visitor(42, 1),
  anon = { ...visitor(43, 10), guest: true }
const hidden = visitor(44, 20)
hidden.body.visible = false
models.configure({ limit: 100, blocked: [] })
models.update(0.2, eye, [
  away,
  close,
  anon,
  hidden,
  { ...visitor(45, 5), key: '' },
  { ...visitor(46, 8), model: null },
  { ...visitor(47, 4), model: { hash: 'f'.repeat(64), size: 1000001 } },
])
assert.equal(models.stats.requested, 13)
assert.equal(models.limit, 12)
models.dispose()
console.log(
  'PASS approach and departure, block and global stop, cleanup, no guest, distant or invalid requests',
)

const oversizedText = visitor(79, 10)
oversizedText.model = { hash: 'f'.repeat(64), size: 16385 }
const tooLong = new Models(scene, { request: async () => new Response(' '.repeat(16385)) })
tooLong.update(0.3, eye, [oversizedText])
await settle(tooLong)
assert.equal(tooLong.stats.failed, 1)
assert.equal(tooLong.stats.bytes, 0)
tooLong.dispose()
const good = visitor(80, 10)
const bad = [
  new Response(sample(81)),
  new Response('short'),
  new Response(sample(80) + 'extra'),
  new Response(sample(80), { headers: { 'Content-Type': 'text/html' } }),
  new Response('', { status: 404 }),
]
for (const response of bad) {
  const m = new Models(scene, { request: async () => response })
  m.update(0.3, eye, [good])
  await settle(m)
  m.update(0.3, eye, [good])
  assert.equal(m.stats.failed, 1)
  assert.equal(m.stats.requested, 1)
  assert.equal(m.placeholder(good), good.body)
  assert.equal(scene.children.length, 0)
  m.dispose()
}
let oldRequest
const race = new Models(scene, {
  request: async (_, opts) => {
    if (!oldRequest) {
      oldRequest = opts.signal
      await wait(20) // A stale completion from a transport that ignored cancellation.
      return new Response(sample(80))
    }
    return new Response(sample(81))
  },
})
race.update(0.01, eye, [good])
good.model = model(sample(81))
race.update(0.01, eye, [good])
assert.equal(oldRequest.aborted, true)
await settle(race)
race.update(0.3, eye, [good])
assert.equal(scene.children.length, 1)
assert.equal(race.slots.get(good.key).hash, good.model.hash)
assert.equal(race.stats.failed, 0)
race.into(new T.Scene())
assert.equal(scene.children.length, 0)
race.dispose()
console.log(
  'PASS response hash, size, content type, stale result cancellation, fallback and room cleanup',
)

// A storage or configuration failure must never allow a remote model by default.
globalThis.EventSource = class {
  addEventListener() {}
  close() {}
}
try {
  const live = new Live(scene, { onNodes() {} })
  assert.equal(live.models.limit, 0)
  live.at = () => new T.Vector3()
  live.models.request = request
  for (const [i, p] of people.entries()) {
    live.others.set(i, {
      ...p,
      tag: { style: {} },
      seen: performance.now(),
      first: true,
      position: p.body.position.clone(),
      direction: new T.Vector3(0, 0, -1),
    })
  }
  live.update(0.1, eye, () => {})
  assert.equal(live.lights.mesh.count, 40)
  live.models.configure({ limit: 12, blocked: [] })
  live.update(0.1, eye, () => {})
  await settle(live.models)
  live.update(0.3, eye, () => {})
  assert.equal(live.models.stats.shown, 12)
  assert.equal(live.lights.mesh.count, 28)
  live.close()
  live.lights.dispose()
  live.models.dispose()
} finally {
  delete globalThis.EventSource
}
console.log(
  'PASS actual Live integration with synthetic state, safe default, 40 lights then 28 lights + 12 models',
)

{
  const request = globalThis.fetch,
    savedClock = globalThis.performance
  let pending,
    calls = 0,
    time = 1000
  globalThis.performance = { now: () => time }
  globalThis.fetch = () => {
    ++calls
    return new Promise((resolve) => {
      pending = resolve
    })
  }
  try {
    const visitor = { sent: 0, last: new T.Vector3(), guest: true }
    const emit = () =>
      Live.prototype.send.call(
        visitor,
        'test',
        new T.Vector3(),
        new T.Vector3(calls + 1, 0, 0),
        new T.Quaternion(),
      )
    emit()
    time += 400
    emit()
    assert.equal(calls, 1)
    pending({ status: 429 })
    await wait(0)
    time += 1499
    emit()
    assert.equal(calls, 1)
    time += 1
    emit()
    assert.equal(calls, 2)
    pending({ status: 200 })
    await wait(0)
    time += 150
    emit()
    assert.equal(calls, 3)
    pending({ status: 200 })
    await wait(0)
    visitor.guest = false
    visitor.authenticated = true
    time += 3000
    emit()
    assert.equal(calls, 3)
  } finally {
    globalThis.fetch = request
    globalThis.performance = savedClock
  }
  console.log(
    'PASS slow guest pose, no overlap, 429 cooldown and retry, owner remains off this route',
  )
}
