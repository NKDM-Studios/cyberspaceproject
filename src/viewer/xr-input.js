// Input in WebXR's local reference space. The rig carries yaw only. Head
// movement stays with WebXR, including during an explicitly approved ride.
import * as T from './vendor/three/three.module.js'

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  UP = V(0, 1, 0)
const SPEED = [1.5, 5, 20, 90],
  SNAP = Math.PI / 6
const forward = (q) => V(0, 0, -1).applyQuaternion(q)
const heading = (v) => Math.atan2(-v.x, -v.z)
const axis = (a) => (Number.isFinite(a) ? T.MathUtils.clamp(a, -1, 1) : 0)
const button = (b) => !!b?.pressed || axis(b?.value) > 0.65
const vector = (p) => (p && [p.x, p.y, p.z].every(Number.isFinite) ? V(p.x, p.y, p.z) : null)
function pose(transform) {
  const pos = vector(transform?.position),
    o = transform?.orientation
  if (!pos || !o || ![o.x, o.y, o.z, o.w].every(Number.isFinite)) return null
  const quat = new T.Quaternion(o.x, o.y, o.z, o.w)
  if (quat.lengthSq() < 0.5 || quat.lengthSq() > 1.5) return null
  return { pos, quat: quat.normalize() }
}
function read(get) {
  try {
    return get()
  } catch {
    return null
  } // Lost space or disconnected source.
}

export function createXRInput(
  stage,
  flight,
  {
    pick = () => {},
    comfort = () => {},
    referenceSpace = () => stage.renderer.xr.getReferenceSpace(),
    scene = () => stage.scene,
    unitsPerMeter = 1,
  } = {},
) {
  if (!Number.isFinite(unitsPerMeter) || unitsPerMeter <= 0) throw RangeError('XR scale')
  let session = null,
    last = null,
    head = null,
    speed = 0,
    aim = false,
    shade = 0
  let approved = null,
    path = null
  const controls = new Map()
  const at = (v) =>
    v.clone().applyQuaternion(flight.quat).multiplyScalar(unitsPerMeter).add(flight.pos)
  const rayOf = (p) => new T.Ray(at(p.pos), forward(p.quat).applyQuaternion(flight.quat))
  function state(source) {
    if (!controls.has(source)) controls.set(source, {})
    return controls.get(source)
  }
  function forget(source) {
    const line = controls.get(source)?.line
    if (line) {
      line.removeFromParent()
      line.geometry.dispose()
      line.material.dispose()
    }
    controls.delete(source)
  }
  function release() {
    for (const source of controls.keys()) forget(source)
    last = null
    flight.speed = 0
  }
  function point(s, ray) {
    const parent = scene()
    if (!ray || !parent) {
      if (s.line) s.line.visible = false
      return
    }
    if (!s.line) {
      const geometry = new T.BufferGeometry().setFromPoints([V(0, 0, -0.045), V(0, 0, -2.8)])
      const material = new T.LineBasicMaterial({
        color: 0xa9edff,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
      s.line = new T.Line(geometry, material)
      s.line.scale.setScalar(unitsPerMeter)
      s.line.name = 'XR pointer'
    }
    if (s.line.parent !== parent) parent.add(s.line)
    s.line.position.copy(ray.origin)
    s.line.quaternion.setFromUnitVectors(V(0, 0, -1), ray.direction)
    s.line.visible = true
  }
  // Support devices with only select/squeeze events as well as gamepads.
  // Read hand pinches from joints so that a pull cannot also activate a target.
  function event(e) {
    const source = e.inputSource
    if (!source || source.hand || session?.visibilityState === 'hidden') return
    const s = state(source)
    if (e.type === 'selectstart') s.tap = true
    else s.grip = e.type === 'squeezestart'
  }
  const events = ['selectstart', 'squeezestart', 'squeezeend']
  function clearMotion() {
    flight.vel?.set(0, 0, 0)
    flight.push?.set(0, 0, 0)
    flight.tilt?.identity()
    flight.keys?.clear()
    if (flight.look) flight.look.x = flight.look.y = 0
    flight.stick = null
    flight.rolling = 0
    flight.orbit = null
    flight.speed = 0
  }
  function cancel() {
    const ride = flight.ride
    flight.ride = flight.trip = null
    path = approved = null
    ride?.then?.(false)
  }
  function allowRide(kind) {
    if (!session) return false
    if (kind === null) {
      cancel()
      return true
    }
    if (kind !== 'tour' && kind !== 'race') return false
    path = kind === 'tour' ? flight.ride : flight.trip
    if (kind === 'tour' && !path) return false
    approved = kind
    return true
  }
  function start(next) {
    if (session) end()
    session = next
    speed = 0
    aim = false
    head = null
    cancel()
    clearMotion()
    flight.quat.setFromAxisAngle(UP, heading(forward(flight.quat)))
    for (const type of events) session.addEventListener?.(type, event)
    comfort((shade = 0))
  }
  function end() {
    if (!session) return
    for (const type of events) session.removeEventListener?.(type, event)
    session = null
    release()
    cancel()
    clearMotion()
    if (head) {
      // Resume at the eye position, including head turn and lean while seated.
      const gaze = forward(head.quat).applyQuaternion(flight.quat)
      flight.pos.copy(at(head.pos))
      const pitch = Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z))
      flight.quat.setFromEuler(new T.Euler(pitch, heading(gaze), 0, 'YXZ'))
    }
    head = null
    comfort((shade = 0))
  }
  function turn(sign) {
    const eye = at(head.pos)
    flight.quat.premultiply(new T.Quaternion().setFromAxisAngle(UP, -sign * SNAP))
    flight.pos.add(eye.sub(at(head.pos)))
  }
  function advance(dt) {
    if (!path) return
    const p = path
    if (approved === 'tour') {
      // The desktop tour also computes a camera rotation. Keep it separate.
      if (p.step({ pos: flight.pos, quat: flight.quat.clone() }, dt)) {
        flight.ride = path = approved = null
        p.then?.(true)
      }
    } else {
      p.t = Math.min(1, p.t + dt / Math.max(0.1, p.seconds))
      flight.pos.copy(p.curve.getPoint(p.t * p.t * (3 - 2 * p.t)))
      if (p.t === 1) {
        flight.trip = path = null
        p.then?.()
      }
    }
  }

  function sample(frame, space, source, time) {
    const s = state(source),
      pad = source.gamepad
    const get = (ref) => ref && pose(read(() => frame.getPose(ref, space)?.transform))
    let target = get(source.targetRaySpace)
    const b = (i) => button(pad?.buttons?.[i])
    const axes = pad?.axes,
      offset = axes?.length >= 4 ? 2 : 0
    const x = axis(axes?.[offset]),
      y = axis(axes?.[offset + 1])
    let handPoint,
      click = false,
      pinch = false
    if (source.hand) {
      const joint = (name) =>
        vector(read(() => frame.getJointPose(source.hand.get(name), space)?.transform.position))
      const index = joint('index-finger-tip'),
        thumb = joint('thumb-tip')
      if (index && thumb) {
        const gap = index.distanceTo(thumb)
        pinch = gap < (s.pinch ? 0.036 : 0.022)
        handPoint = index.clone().lerp(thumb, 0.5)
        if (!target) {
          const base = joint('index-finger-phalanx-distal')
          if (base && index.distanceToSquared(base) > 1e-8) {
            target = {
              pos: index,
              quat: new T.Quaternion().setFromUnitVectors(
                V(0, 0, -1),
                index.clone().sub(base).normalize(),
              ),
            }
          }
        }
        // Tap selects. Pulling by more than 25 mm turns it into a grip.
        if (pinch && !s.pinch) s.pinch = { at: time, start: handPoint, drag: false }
        if (s.pinch && s.pinch.start.distanceTo(handPoint) > 0.025) s.pinch.drag = true
        if (!pinch && s.pinch) {
          click = !s.pinch.drag && time - s.pinch.at < 600
          s.pinch = null
        }
      } else s.pinch = null
    } else {
      if (!target && source.targetRayMode === 'gaze') target = head
      click = (b(0) || s.tap) && !s.pressed
      s.pressed = b(0)
      s.tap = false
      if (b(1) || s.grip) handPoint = get(source.gripSpace)?.pos ?? target?.pos
    }
    const held = !!handPoint && (!source.hand || pinch)
    let pull = null
    if (held && s.anchor && (!source.hand || s.pinch.drag)) {
      const delta = s.anchor.clone().sub(handPoint)
      // A large step is a tracking discontinuity and is ignored.
      if (delta.length() < 0.4) pull = delta
    }
    s.anchor = held ? handPoint : null
    return { s, source, target, click, pull, x, y, stick: b(3) }
  }

  function frame(time, xr) {
    if (!session) return
    const space = read(referenceSpace)
    const viewer = space && pose(read(() => xr.getViewerPose(space)?.transform))
    if (
      !viewer ||
      !Number.isFinite(time) ||
      (session.visibilityState && session.visibilityState !== 'visible')
    ) {
      release()
      return
    }
    if (last !== null && (time < last || time - last > 200)) release()
    const dt = last === null ? 0 : Math.min(0.05, (time - last) / 1000)
    head = viewer
    last = time
    // Arriving in a room can replace the desktop camera orientation.
    // Never inherit its elevation or bank into the headset's parent.
    if (Math.abs(flight.quat.x) + Math.abs(flight.quat.z) > 1e-8)
      flight.quat.setFromAxisAngle(UP, heading(forward(flight.quat)))
    const sources = Array.from(session.inputSources ?? [])
    for (const source of controls.keys()) if (!sources.includes(source)) forget(source)
    const samples = sources.map((source) => sample(xr, space, source, time))
    const left = samples.find((p) => p.source.handedness === 'left')
    const right = samples.find((p) => p.source.handedness === 'right')
    let manual = false
    if (left) {
      if (left.stick && !left.s.stick) aim = !aim
      left.s.stick = left.stick
    }
    if (right) {
      const { x, y, s } = right,
        magnitude = Math.max(Math.abs(x), Math.abs(y))
      if (magnitude < 0.32) s.stepped = false
      if (magnitude > 0.72 && !s.stepped) {
        s.stepped = true
        if (Math.abs(x) >= Math.abs(y)) turn(Math.sign(x))
        else speed = T.MathUtils.clamp(speed - Math.sign(y), 0, SPEED.length - 1)
        manual = true
      }
    }
    const move = V(),
      grip = samples.find((p) => p.pull)
    if (grip) {
      move
        .copy(grip.pull)
        .clampLength(0, 4 * dt)
        .applyQuaternion(flight.quat)
        .multiplyScalar(unitsPerMeter)
      manual = true
    } else if (left) {
      const { x, y } = left,
        r = Math.hypot(x, y)
      if (r > 0.18) {
        const gaze = forward(aim && left.target ? left.target.quat : head.quat)
        const side = V().crossVectors(gaze, UP)
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0)
        const power = (Math.min(1, r) - 0.18) / 0.82
        move
          .copy(gaze)
          .multiplyScalar(-y / r)
          .addScaledVector(side.normalize(), x / r)
          .applyQuaternion(flight.quat)
          .multiplyScalar(power * SPEED[speed] * dt * unitsPerMeter)
        manual = true
      }
    }

    // Only the particular route approved by an explicit action may run.
    // Replacing a route never inherits consent for its predecessor.
    if (
      flight.orbit ||
      (flight.ride && flight.ride !== path) ||
      (flight.trip && flight.trip !== path) ||
      (path && path !== flight.ride && path !== flight.trip)
    ) {
      flight.orbit = null
      cancel()
    }
    if (manual) {
      flight.onUser?.()
      if (approved === 'tour') cancel()
      else if (path) flight.trip = path = null
    }
    const before = flight.pos.clone()
    if (dt > 0 && path) advance(dt)
    else flight.pos.add(move)
    flight.speed = dt > 0 ? flight.pos.distanceTo(before) / dt : 0
    const amount = Math.max(approved ? 0.68 : 0, Math.min(1, flight.speed / (unitsPerMeter * 9)))
    shade += (amount - shade) * (1 - Math.exp(-dt * (amount > shade ? 9 : 4)))
    comfort(shade)
    for (const p of samples) {
      const ray = p.target && rayOf(p.target)
      point(p.s, ray)
      if (p.click && ray && session) {
        flight.onUser?.()
        if (approved === 'tour') cancel()
        else pick(ray, p.source)
      }
    }
  }

  return {
    start,
    frame,
    end,
    allowRide,
    get activeRide() {
      return approved
    },
    get speed() {
      return SPEED[speed]
    },
    get pointing() {
      return aim
    },
  }
}
