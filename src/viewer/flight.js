// Free flight in all directions. Input devices only feed the actions move, look and push (see
// docs/PROTOCOL.md, "Input"). Right button held: look, with pointer lock; left button: choose.
// W A S D and arrows move, Space up, C down, Shift faster, wheel zooms; keys and speeds come from
// prefs.js. Q and E roll. Speed scales with the distance to the nearest node.

import * as THREE from 'three'
import { prefs, actionOf, keysFor } from './prefs.js'

const UP = new THREE.Vector3(0, 1, 0),
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  clamp = THREE.MathUtils.clamp,
  smooth = THREE.MathUtils.smoothstep
const lookAt = (from, to) =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(from, to, UP))

const along = (stops) => {
  const c = new THREE.CatmullRomCurve3(stops, false, 'centripetal')
  c.arcLengthDivisions = 400
  return { getPoint: (s) => c.getPointAt(s), getTangent: (s) => c.getTangentAt(s) }
}

const FLYING = new Set(['forward', 'back', 'left', 'right', 'rollLeft', 'rollRight', 'up', 'fast'])

export class Flight {
  constructor(canvas) {
    Object.assign(this, {
      pos: V(),
      quat: new THREE.Quaternion(),
      tilt: new THREE.Quaternion(),
      rolling: 0,
      vel: V(),
      reach: 100,
      keys: new Set(),
      look: { x: 0, y: 0 },
      turning: null,
      aim: null,
      push: V(),
      stick: null,
      trip: null,
      orbit: null,
      speed: 0,
      onPick: () => {},
      onUser: () => {},
    })
    const typing = (e) => e.target.closest?.('input, textarea, select')
    // Left Ctrl descends. While it is held, flight keys keep working; all other shortcuts (copy,
    // reload) stay with the browser.
    const sinking = (e) =>
      e.code === 'ControlLeft' || (this.keys.has('ControlLeft') && FLYING.has(actionOf(e.code)))
    // A page cannot prevent Ctrl + W from closing the window; this asks the browser to confirm
    // first.
    const stay = (e) => e.preventDefault()
    const sink = (on) =>
      window[on ? 'addEventListener' : 'removeEventListener']('beforeunload', stay)
    // A clicked button keeps the focus, so Space is used for flight. A button focused with Tab
    // still receives Space.
    const pressed = (e) => {
      const b = e.code === 'Space' && e.target.closest?.('button, a, summary')
      if (b && !b.matches(':focus-visible')) {
        b.blur()
        return null
      }
      return b
    }
    addEventListener('keydown', (e) => {
      // AltGr is reported as Ctrl and Alt.
      if (e.code === 'AltRight') this.keys.delete('ControlLeft')
      if (typing(e) || e.metaKey || (e.ctrlKey && !sinking(e)) || e.altKey) return
      if (e.target.closest?.('dialog, #settings, [contenteditable]') || pressed(e)) return
      this.keys.add(e.code)
      if (e.code === 'ControlLeft') sink(true)
      const action = actionOf(e.code)
      if (!e.repeat && action === 'level') this.level()
      const flying =
        (action || e.code.startsWith('Arrow')) &&
        !(e.code === 'Enter' && e.target.closest?.('button, a'))
      if (flying || e.key === 'Alt') e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'ControlLeft') sink(false)
    })
    // Mouse: right button turns. The pointer is locked so that it does not stop at the screen edge;
    // if the lock is refused, dragging works too.
    const ghost = document.querySelector('#ghost'),
      stop = () => {
        if (!this.turning) return
        this.turning = null
        canvas.classList.remove('turning')
        ghost.hidden = true
        if (document.pointerLockElement) document.exitPointerLock()
      }
    canvas.addEventListener('mousedown', (e) => {
      document.activeElement?.blur?.()
      if (e.button === 2) {
        this.turning = { x: e.clientX, y: e.clientY, locked: false }
        canvas.classList.add('turning')
      }
      if (e.button === 0) this.press = { x: e.clientX, y: e.clientY, t: performance.now() }
    })
    addEventListener('mousemove', (e) => {
      const t = this.turning
      if (!t) return
      if (!(e.buttons & 2)) return stop()
      this.look.x += e.movementX
      this.look.y += e.movementY
      if (!t.locked && canvas.requestPointerLock) {
        t.locked = true
        Promise.resolve(canvas.requestPointerLock())
          .then(() => {
            if (!this.turning) document.exitPointerLock()
            else {
              ghost.hidden = false
              ghost.style.translate = `${t.x}px ${t.y}px`
            }
          })
          .catch(() => {})
      }
    })
    addEventListener('mouseup', (e) => {
      if (e.button === 2) stop()
      const p = this.press
      if (e.button === 0 && p) {
        this.press = null
        if (e.target === canvas && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7)
          this.onPick(e.clientX, e.clientY)
      }
    })
    addEventListener('blur', () => {
      this.keys.clear()
      sink(false)
      stop()
    })
    // Touch: lower left is the stick, elsewhere looks, two fingers zoom.
    const pointers = new Map(),
      spread = () => {
        const [a, b] = [...pointers.values()].filter((p) => !p.move)
        return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
      }
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return
      canvas.setPointerCapture(e.pointerId)
      document.activeElement?.blur?.()
      const move = !this.orbit && e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.45
      pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        x0: e.clientX,
        y0: e.clientY,
        t: performance.now(),
        way: 0,
        move,
      })
    })
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y,
        before = spread()
      p.way += Math.abs(dx) + Math.abs(dy)
      p.x = e.clientX
      p.y = e.clientY
      if (p.move)
        this.stick = { x: clamp((p.x - p.x0) / 70, -1, 1), y: clamp((p.y - p.y0) / 70, -1, 1) }
      else if (before) this.zoom((spread() - before) * 0.006)
      else {
        this.look.x += dx
        this.look.y += dy
      }
    })
    const end = (e) => {
      const p = pointers.get(e.pointerId)
      pointers.delete(e.pointerId)
      if (!p) return
      if (p.move) this.stick = null
      if (e.type === 'pointerup' && p.way < 7 && performance.now() - p.t < 450)
        this.onPick(e.clientX, e.clientY)
    }
    canvas.addEventListener('pointerup', end)
    canvas.addEventListener('pointercancel', end)
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (e.deltaY)
          this.zoom(
            (-Math.sign(e.deltaY) *
              (e.deltaMode ? 1 : Math.min(1, Math.abs(e.deltaY) / 80)) *
              (prefs.wheelBack ? -1 : 1) *
              prefs.wheel) /
              100,
          )
      },
      { passive: false },
    )
  }
  level() {
    this.tilt.identity()
    this.rolling = 0
    this.righting = true
  }
  // Zooms in steps of 15 % of the distance to the selection, else to the nearest node, always
  // towards the screen centre.
  zoom(k) {
    this.onUser()
    if (this.orbit)
      this.orbit.want = clamp(this.orbit.want * Math.exp(-k * 1.4), this.orbit.min, this.orbit.max)
    else {
      this.trip = null
      const goal = this.aim?.()
      if (goal) {
        const way = goal.at.clone().sub(this.pos).sub(this.push),
          d = way.length()
        this.push.addScaledVector(
          way.normalize(),
          k > 0
            ? Math.max(0, Math.min(d * (1 - Math.exp(-k)), d - goal.min))
            : d * (1 - Math.exp(-k)),
        )
      } else this.push.addScaledVector(this.forward, k * Math.max(this.reach, 12) * 2.5)
    }
  }
  get forward() {
    return V(0, 0, -1).applyQuaternion(this.quat)
  }
  pads() {
    // Some browsers deny access.
    try {
      return Array.from(navigator.getGamepads?.() ?? []).filter((p) => p && p.connected !== false)
    } catch {
      return []
    }
  }
  gamepad() {
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, boost: 0 },
      dead = prefs.dead / 100
    for (const p of this.pads()) {
      if (!p) continue
      const a = (i) => {
          const v = p.axes[i] ?? 0
          return Math.abs(v) < dead ? 0 : v
        },
        b = (i) => p.buttons[i]?.value ?? 0
      // Joystick with throttle.
      if (p.mapping === 'standard') {
        out.x += a(0)
        out.z += a(1)
        out.yaw -= a(2)
        out.pitch -= a(3)
        out.y += b(7) - b(6)
        out.roll += b(5) - b(4)
        out.boost = Math.max(out.boost, b(0))
      } else {
        out.yaw -= a(0)
        out.pitch += a(1)
        out.yaw -= a(5) * 0.7
        if (p.axes.length > 2) {
          if (p.axes[2] > 0.94) this.throttle = p.id
          out.z -=
            this.throttle === p.id && this.throttle != null
              ? clamp((1 - p.axes[2]) / 2, 0, 1)
              : Math.max(0, -a(2))
        }
        out.boost = Math.max(out.boost, b(0))
      }
    }
    out.yaw *= prefs.stick
    out.pitch *= prefs.stick * (prefs.stickInvert ? -1 : 1)
    return out
  }
  // Flies a smooth curve to a point and ends looking at the target, with slow start and end and a
  // fast middle. via: intermediate points, for streets and gates; the path then follows them.
  go(to, target, seconds, then, via = []) {
    const start = this.pos.clone(),
      stops = [start, ...via, to.clone()].filter((p, i, l) => !i || p.distanceTo(l[i - 1]) > 1),
      d = via.length
        ? stops.reduce((s, p, i) => s + (i ? p.distanceTo(stops[i - 1]) : 0), 0)
        : this.pos.distanceTo(to),
      dir = V().subVectors(to, start)
    const lift = dir
      .clone()
      .cross(UP)
      .normalize()
      .multiplyScalar(d * 0.09)
      .add(V(0, d * 0.045, 0))
    this.trip = {
      curve:
        via.length && stops.length > 2
          ? along(stops)
          : new THREE.CubicBezierCurve3(
              start,
              start.clone().lerp(to, 0.32).add(lift),
              start.clone().lerp(to, 0.7).add(lift.clone().multiplyScalar(0.5)),
              to.clone(),
            ),
      t: 0,
      seconds: seconds ?? clamp(1.5 + Math.log2(1 + d / 60) * 0.42, 1.5, 6),
      k: clamp(Math.log(d / 60), 0.01, 7),
      q0: this.quat.clone(),
      q1: lookAt(to, target),
      d,
      then,
    }
    this.trip.pushed = true
    this.halt()
  }
  // Stops a ride. The ride hid the menu; this restores it.
  halt() {
    const ride = this.ride
    this.orbit = this.ride = null
    this.rolling = 0
    this.vel.set(0, 0, 0)
    this.push.set(0, 0, 0)
    this.tilt.identity()
    ride?.then?.(false)
  }
  around(centre, dist, min, max) {
    const v = this.pos.clone().sub(centre)
    this.orbit = {
      centre,
      dist: v.length(),
      want: dist,
      min,
      max,
      yaw: Math.atan2(v.x, v.z),
      pitch: Math.asin(clamp(v.y / v.length(), -1, 1)),
    }
  }
  update(dt, speedUp = 1) {
    const k = (action) => (keysFor(action).some((c) => this.keys.has(c)) ? 1 : 0),
      pad = this.gamepad(),
      before = this.pos.clone()
    const x = k('right') - k('left') + pad.x + (this.stick?.x ?? 0),
      y = k('up') - k('down') + pad.y,
      z = k('back') - k('forward') + pad.z + (this.stick?.y ?? 0),
      roll = clamp(k('rollLeft') - k('rollRight') - pad.roll, -1, 1)
    const turn = pad.yaw,
      boost = Math.max(k('fast'), pad.boost)
    const yaw = -this.look.x * 0.0036 * prefs.look + turn * dt * 1.4,
      pitch = -this.look.y * 0.003 * prefs.look * (prefs.invert ? -1 : 1) + pad.pitch * dt * 1.3
    this.look.x = this.look.y = 0
    const moving = Math.abs(x) + Math.abs(y) + Math.abs(z) > 0.05,
      active = moving || (roll && !this.orbit) || (Math.abs(yaw) + Math.abs(pitch)) * 40 > 0.05
    if (active) this.onUser()
    // A key that was already held, for example when flying through a gate, does not cancel the
    // trip; only a new input does.
    if (this.trip && !active) this.trip.pushed = false
    if (this.trip && active && !this.trip.pushed) {
      this.trip.then?.()
      this.trip = null
    }
    if (this.ride) {
      const r = this.ride
      if (active) {
        this.ride = null
        r.then?.(false)
      } else {
        if (r.step(this, dt)) {
          this.ride = null
          r.then?.(true)
        }
        return
      }
    }
    if (this.trip) {
      const t = this.trip
      t.t = Math.min(1, t.t + dt / t.seconds)
      const e = t.t * t.t * (3 - 2 * t.t),
        half = (s) => Math.expm1(t.k * 2 * s) / Math.expm1(t.k) / 2,
        s = e < 0.5 ? half(e) : 1 - half(1 - e)
      this.pos.copy(t.curve.getPoint(s))
      const ahead = t.curve.getTangent(clamp(s, 0.001, 0.999)),
        swing = clamp(t.d / 700, 0, 1)
      this.quat
        .copy(t.q0)
        .slerp(lookAt(V(), ahead), smooth(t.t, 0, 0.4) * swing)
        .slerp(t.q1, swing < 1 ? smooth(t.t, 0, 0.9) : smooth(t.t, 0.4, 0.85))
      this.speed = before.distanceTo(this.pos) / Math.max(dt, 1e-3)
      if (t.t >= 1) {
        this.trip = null
        t.then?.()
      }
      return
    }
    if (this.orbit && moving) this.orbit = null
    if (this.orbit) {
      const o = this.orbit,
        ease = 1 - Math.exp(-dt * 7)
      o.yaw += yaw * 1.6
      o.pitch = clamp(o.pitch - pitch * 1.6, -1.45, 1.45)
      o.dist += (o.want - o.dist) * ease
      const at = V(
        Math.sin(o.yaw) * Math.cos(o.pitch),
        Math.sin(o.pitch),
        Math.cos(o.yaw) * Math.cos(o.pitch),
      )
        .multiplyScalar(o.dist)
        .add(o.centre)
      this.pos.copy(at)
      this.quat.slerp(lookAt(at, o.centre), 1 - Math.exp(-dt * 14))
      this.speed = 0
      return
    }
    // Roll turns view and frame about the line of sight; "upright" returns the frame once rolling
    // stops.
    this.rolling +=
      (roll * THREE.MathUtils.degToRad(prefs.roll) - this.rolling) *
      (1 - Math.exp((-dt * 9) / prefs.glide))
    if (Math.abs(this.rolling) > 0.002) {
      const r = new THREE.Quaternion().setFromAxisAngle(this.forward, -this.rolling * dt)
      this.quat.premultiply(r)
      this.tilt.premultiply(r)
      this.righting = false
    } else this.rolling = 0
    if (prefs.upright && !roll && Math.abs(this.rolling) < 0.05 && 1 - Math.abs(this.tilt.w) > 1e-7)
      this.level()
    // Within that frame yaw turns about its up axis and pitch stops short of it.
    const back = this.tilt.clone().invert()
    this.quat.premultiply(back)
    const f = this.forward,
      flat = Math.hypot(f.x, f.z),
      was = Math.atan2(f.y, flat),
      up = V(0, 1, 0).applyQuaternion(this.quat),
      side = V(1, 0, 0).applyQuaternion(this.quat)
    const dir =
        flat > 1e-3
          ? Math.atan2(-f.x, -f.z)
          : Math.atan2(up.x * Math.sign(f.y || 1), up.z * Math.sign(f.y || 1)),
      goalView = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(clamp(was + pitch, -1.52, 1.52), dir + yaw, 0, 'YXZ'),
      )
    if (Math.abs(side.y) > 0.002)
      this.quat.slerp(goalView, 1 - Math.exp(-dt * (this.righting ? 4 : 10)))
    else {
      this.quat.copy(goalView)
      this.righting = false
    }
    this.quat.premultiply(this.tilt).normalize()
    const goal = V(x, y, z)
    if (goal.lengthSq() > 1) goal.normalize()
    goal
      .multiplyScalar(
        clamp(this.reach * 0.85, 18, 14000) *
          prefs.speed *
          (1 + boost * (prefs.boost - 1)) *
          speedUp,
      )
      .applyQuaternion(this.quat)
    this.vel.lerp(goal, 1 - Math.exp((-dt * (moving ? 3 : 2.4)) / prefs.glide))
    this.pos.addScaledVector(this.vel, dt)
    const part = 1 - Math.exp(-dt * 6)
    this.pos.addScaledVector(this.push, part)
    this.push.multiplyScalar(1 - part)
    this.speed = before.distanceTo(this.pos) / Math.max(dt, 1e-3)
  }
}
