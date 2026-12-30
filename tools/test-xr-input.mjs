// Deterministic replay of synthetic desk and hand inputs in metres, not recorded on a headset.
// No browser, profile, real device or network.
import assert from 'node:assert/strict'
import * as T from '../src/viewer/vendor/three/three.module.js'
import { createXRInput } from '../src/viewer/xr-input.js'
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  Q = () => new T.Quaternion()
const yaw = (a) => Q().setFromAxisAngle(V(0, 1, 0), a)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b)
const same = (v, x, y, z) => {
  close(v.x, x)
  close(v.y, y)
  close(v.z, z)
}
const held = (pressed) => ({ pressed: !!pressed })
const pose = (position = V(), orientation = Q()) => ({ transform: { position, orientation } })
const controller = (handedness) => ({
  handedness,
  targetRaySpace: pose(),
  gripSpace: pose(),
  gamepad: { axes: [], buttons: [] },
})
const a = controller('left'),
  b = controller('right'),
  room = {},
  stage = {
    scene: new T.Scene(),
    renderer: { xr: { getReferenceSpace: () => room } },
  }
const session = Object.assign(new EventTarget(), {
  visibilityState: 'visible',
  inputSources: [a, b],
})
let head = pose(V(0.25, 0, 0)),
  time = 0,
  stop = 0
const xr = {
  session,
  getViewerPose: (r) => (r === room ? head : null),
  getPose: (s) => s,
  getJointPose: (s) => s,
}
const select = [],
  comfort = []
const flight = {
  pos: V(),
  quat: Q(),
  keys: new Set(['KeyW']),
  vel: V(9),
  push: V(6),
  tilt: yaw(0.8),
  rolling: 4,
  look: { x: 2, y: 4 },
  trip: {
    then() {
      assert.fail('automatic travel')
    },
  },
  orbit: {},
  ride: {
    then(ok) {
      assert.equal(ok, false)
      stop++
    },
  },
}
const run = createXRInput(stage, flight, {
  pick: (ray, source) => select.push({ ray, source }),
  comfort: (k) => comfort.push(k),
})
const tick = (ms = 50) => run.frame((time += ms), xr)
const eye = () => head.transform.position.clone().applyQuaternion(flight.quat).add(flight.pos)
const forward = () => V(0, 0, -1).applyQuaternion(flight.quat)
run.start(session)
assert.equal(stop, 1)
assert.ok(!flight.keys.size && !flight.trip && !flight.orbit && !flight.ride && !flight.rolling)
same(flight.vel, 0, 0, 0)
same(flight.push, 0, 0, 0)
a.targetRaySpace = pose(V(-0.2, 0, -0.2), yaw(-Math.PI / 2))
b.targetRaySpace = pose(V(0.2, 0, -0.2))
function replay(frames) {
  for (const [lx, ly, rx, ry, stick, trigger, grip, z] of frames) {
    a.gamepad = { axes: [0, 0, lx, ly], buttons: [{}, {}, {}, held(stick)] }
    b.gamepad = { axes: [rx, ry], buttons: [held(trigger), held(grip)] }
    b.gripSpace = pose(V(0.1, -0.2, z ?? 0))
    tick()
  }
}
// First fly looking ahead, then along a ray turned by 90 degrees. A held stick click does not
// repeat.
replay([
  [0, 0.08, 0, 0],
  [0, -1, 0, 0],
  [0, -1, 0, 0, 1],
  [0, -1, 0, 0, 1],
])
assert.equal(run.pointing, true)
same(flight.pos, 0.15, 0, -0.075)
assert.ok(comfort.at(-1) > 0)
const before = eye()
replay([
  [0, 0, 1, 0],
  [0, 0, 1, 0],
  [0, 0, 0.4, 0],
  [0, 0, 1, 0],
])
same(forward(), 0.5, 0, -Math.sqrt(0.75))
close(eye().distanceTo(before), 0)
replay([
  [0, 0, 0, 0],
  [0, 0, -1, 0],
  [0, 0, 0, 0],
  [0, 0, 0, -1],
  [0, 0, 0, -1],
])
same(forward(), 0, 0, -1)
assert.equal(run.speed, 5)
replay([
  [0, 0, 0, 0, 0, 1],
  [0, 0, 0, 0, 0, 1],
  [0, 0, 0, 0],
])
assert.equal(select.length, 1)
assert.equal(select[0].source, b)
same(select[0].ray.origin, 0.35, 0, -0.275)
same(select[0].ray.direction, 0, 0, -1)
const drag = flight.pos.clone()
replay([
  [0, 0, 0, 0, 0, 0, 1, -0.2],
  [0, 0, 0, 0, 0, 0, 1, -0.1],
  [0, 0, 0, 0],
])
same(flight.pos.clone().sub(drag), 0, 0, -0.1)
assert.equal(stage.scene.children.length, 2)

// Tracking loss, a focus change and a missing controller must never reuse a stale grip
// displacement. A disconnected pointer leaves no render objects.
session.visibilityState = 'hidden'
tick()
assert.equal(stage.scene.children.length, 0)
session.visibilityState = 'visible'
const stable = flight.pos.clone()
replay([[0, 0, 0, 0, 0, 0, 1, -0.4]])
tick(1000)
assert.ok(flight.pos.equals(stable))
session.inputSources = [b]
b.gamepad = { axes: [0, 0], buttons: [] }
session.dispatchEvent(Object.assign(new Event('selectstart'), { inputSource: b }))
tick()
tick()
assert.equal(select.length, 2)
assert.equal(stage.scene.children.length, 1)

const bare = { handedness: 'right', hand: new Map() }
session.inputSources = [bare]
const pinch = (z, gap) => {
  bare.hand.set('index-finger-tip', pose(V(0.1, 0, z)))
  bare.hand.set('index-finger-phalanx-distal', pose(V(0.1, 0, z + 0.02)))
  bare.hand.set('thumb-tip', pose(V(0.1 + gap, 0, z)))
  tick()
}
for (const gap of [0.05, 0.015, 0.029, 0.04]) pinch(-0.25, gap)
assert.equal(select.length, 3)
same(select.at(-1).ray.direction, 0, 0, -1)
const from = flight.pos.clone()
for (const [z, gap] of [
  [-0.25, 0.01],
  [-0.2, 0.01],
  [-0.16, 0.01],
  [-0.16, 0.06],
])
  pinch(z, gap)
same(flight.pos.clone().sub(from), 0, 0, -0.09)
assert.equal(select.length, 3)
console.log(
  'PASS seated gaze and pointer flight, speed steps, 30 degree turn about eyes, trigger, grip, pinch, pull and focus loss',
)

session.inputSources = []
flight.quat.setFromEuler(new T.Euler(0.3, 0, -0.8, 'YXZ'))
flight.trip = {
  curve: {
    getPoint() {
      assert.fail('uninvited travel')
    },
  },
}
tick()
assert.equal(flight.trip, null)
same(V(0, 1, 0).applyQuaternion(flight.quat), 0, 1, 0)
flight.ride = {
  step(to) {
    to.pos.x += 0.125
    to.quat.setFromAxisAngle(V(0, 0, 1), 2)
    return false
  },
  then(ok) {
    assert.equal(ok, false)
    stop++
  },
}
assert.ok(run.allowRide('tour'))
const x = flight.pos.x
tick()
close(flight.pos.x, x + 0.125)
same(forward(), 0, 0, -1)
same(V(0, 1, 0).applyQuaternion(flight.quat), 0, 1, 0)
assert.equal(run.activeRide, 'tour')
assert.ok(comfort.at(-1) > 0.1)
run.allowRide(null)
assert.equal(stop, 2)
flight.trip = { curve: { getPoint: (t) => V(t, 0, 0) }, seconds: 0.1, t: 0 }
assert.ok(run.allowRide('race'))
tick()
tick()
assert.equal(run.activeRide, 'race')
same(flight.pos, 1, 0, 0)
assert.equal(flight.trip, null)
run.allowRide(null)
assert.equal(run.activeRide, null)
assert.ok(comfort.every((k) => k >= 0 && k <= 1))
head = pose(V(0.1, 0.2, -0.25), Q().setFromEuler(new T.Euler(0.2, -0.55, 0.4, 'YXZ')))
tick()
const final = eye(),
  gaze = V(0, 0, -1).applyQuaternion(head.transform.orientation).applyQuaternion(flight.quat)
run.end()
run.end()
close(flight.pos.distanceTo(final), 0)
close(forward().distanceTo(gaze), 0)
close(V(1, 0, 0).applyQuaternion(flight.quat).y, 0)
assert.equal(comfort.at(-1), 0)
assert.equal(stage.scene.children.length, 0)
assert.equal(run.allowRide('tour'), false)
console.log('PASS opt-in tour and race, calm edge, no roll, resume at final head pose, cleanup')
