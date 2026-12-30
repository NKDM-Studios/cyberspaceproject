// XR session and renderer stand-in with real three.js transforms. Verifies the life cycle and
// view routing, not headset frame rates.
//   node tools/test-xr.mjs
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import {
  Group,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from '../src/viewer/vendor/three/three.module.js'
import { setupXR } from '../src/viewer/xr.js'

class Session extends EventTarget {
  visibilityState = 'visible'
  ends = 0
  async end() {
    this.ends++
    this.dispatchEvent(new Event('end'))
  }
}
class System extends EventTarget {
  connected = false
  requests = 0
  async isSessionSupported(mode) {
    assert.equal(mode, 'immersive-vr')
    return this.connected
  }
  async requestSession(mode, options) {
    this.requests++
    assert.equal(mode, 'immersive-vr')
    assert.ok(options.optionalFeatures.includes('hand-tracking'))
    if (this.deny) throw Error('denied')
    return this.pending ?? new Session()
  }
  async plug(value) {
    this.connected = value
    this.dispatchEvent(new Event('devicechange'))
    await tick()
  }
}
const sys = new System(),
  old = Object.getOwnPropertyDescriptor(navigator, 'xr')
Object.defineProperty(navigator, 'xr', { value: sys, configurable: true })
const button = new EventTarget()
button.setAttribute = (key, val) => (button[key] = val)
const camera = new PerspectiveCamera(50, 1, 7, 220000),
  original = new Group()
original.add(camera)
const flight = { pos: new Vector3(130, 20, 900), quat: new Quaternion() }
const manager = {
  enabled: false,
  session: null,
  setReferenceSpaceType(type) {
    this.reference = type
  },
  getReferenceSpace() {
    return this.reference
  },
  async setSession(session) {
    this.session = session
    session.addEventListener('end', () => {
      this.session = null
    })
    if (this.fail) throw Error('bind')
  },
}
const renderer = {
  xr: manager,
  domElement: new EventTarget(),
  setAnimationLoop(fn) {
    this.loop = fn
  },
}
const events = [],
  errors = [],
  eyes = []
const input = {
  start() {
    events.push('input start')
  },
  frame() {
    events.push('input')
    flight.pos.x += 1
  },
  end() {
    events.push('input end')
  },
  allowRide(type) {
    this.activeRide = type
    return true
  },
}
const draw = {
  start() {
    events.push('draw start')
  },
  frame(time, frame) {
    if (this.fail) throw Error('draw')
    events.push('draw')
    assert.equal(camera.near, 0.05)
    for (const view of frame.getViewerPose('local').views) {
      eyes.push([view.eye, camera.localToWorld(view.transform.position.clone()).x])
    }
  },
  end() {
    events.push('draw end')
  },
}
const frame = (session) => ({
  session,
  getViewerPose: (space) => {
    assert.equal(space, 'local')
    return {
      views: ['left', 'right'].map((eye, i) => ({
        eye,
        transform: { position: new Vector3(i ? 0.032 : -0.032, 0, 0) },
      })),
    }
  },
})
function update(now, xrFrame) {
  events.push(xrFrame ? 'step' : 'screen')
  camera.position.copy(flight.pos)
  camera.quaternion.copy(flight.quat)
  camera.near = 7
}
const options = {
  flight,
  button,
  input,
  draw,
  label: (on) => (on ? 'End' : 'View'),
  update,
  onError: (e) => errors.push(e.message),
}
const view = setupXR({ renderer, camera }, options)
try {
  assert.equal(await view.ready, false)
  assert.ok(button.hidden)
  assert.equal(await view.start(), false)
  renderer.loop(0)
  assert.deepEqual(events, ['screen'])
  await sys.plug(true)
  assert.equal(view.available, true)
  assert.equal(button.hidden, false)
  assert.equal(sys.requests, 0)
  button.dispatchEvent(new Event('click'))
  assert.equal(sys.requests, 1)
  assert.equal(await view.start(), false)
  await tick()
  assert.equal(view.active, true)
  assert.equal(button.textContent, 'End')
  assert.equal(manager.enabled, true)
  assert.equal(manager.reference, 'local')
  const session = manager.session,
    first = frame(session)
  renderer.loop(8)
  renderer.loop(9, { session, getViewerPose: () => null })
  session.visibilityState = 'hidden'
  renderer.loop(10, first)
  session.visibilityState = 'visible'
  renderer.loop(11, first)
  assert.deepEqual(events, ['screen', 'draw start', 'input start', 'input', 'step', 'draw'])
  assert.deepEqual(eyes, [
    ['left', 130.968],
    ['right', 131.032],
  ])
  assert.equal(view.allowRide('tour'), true)
  assert.equal(view.activeRide, 'tour')
  await Promise.all([view.end(), view.end()])
  assert.equal(session.ends, 1)
  assert.equal(view.activeRide, null)
  assert.equal(manager.enabled, false)
  assert.equal(camera.parent, original)
  assert.equal(camera.near, 7)
  assert.deepEqual(camera.position.toArray(), [131, 20, 900])
  assert.equal(button.textContent, 'View')
  renderer.loop(12, first)
  renderer.loop(13)
  assert.deepEqual(events.slice(-3), ['input end', 'draw end', 'screen'])

  // End by the headset, disconnection, permission denial and context loss.
  assert.ok(await view.start())
  await manager.session.end()
  await tick()
  assert.equal(view.active, false)
  assert.equal(camera.parent, original)
  assert.ok(await view.start())
  await sys.plug(false)
  assert.equal(view.active, false)
  assert.ok(button.hidden)
  assert.equal(manager.session, null)
  await sys.plug(true)
  sys.deny = true
  assert.equal(await view.start(), false)
  sys.deny = false
  manager.fail = true
  assert.equal(await view.start(), false)
  manager.fail = false
  assert.equal(manager.enabled, false)
  assert.ok(await view.start())
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
  await tick()
  assert.equal(view.active, false)
  assert.ok(await view.start())
  draw.fail = true
  renderer.loop(20, frame(manager.session))
  await tick()
  assert.equal(view.active, false)
  assert.deepEqual(errors, ['denied', 'bind', 'draw'])

  // The tab closes while the user is still responding to the browser prompt.
  const deferred = Promise.withResolvers(),
    late = new Session()
  sys.pending = deferred.promise
  const starting = view.start()
  await view.dispose()
  deferred.resolve(late)
  assert.equal(await starting, false)
  assert.equal(late.ends, 1)
  assert.equal(renderer.loop, null)
  assert.ok(button.hidden)
  assert.equal(view.available, false)
  assert.equal(camera.parent, original)
  assert.deepEqual(camera.position.toArray(), flight.pos.toArray())
  assert.equal(
    events.filter((x) => x === 'draw start').length,
    events.filter((x) => x === 'draw end').length,
  )
  assert.equal(
    events.filter((x) => x === 'input start').length,
    events.filter((x) => x === 'input end').length,
  )
  console.log(
    'PASS XR stand-in: 2 eyes, 64 mm apart, 0.05 near, same place, device loss, denial, context loss, failed frame, late session',
  )
} finally {
  await view.dispose()
  if (old) Object.defineProperty(navigator, 'xr', old)
  else delete navigator.xr
}
