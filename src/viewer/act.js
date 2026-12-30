// Runs what a description defines: it waits for events and changes parts smoothly. Only the listed
// actions exist, rate limited to human speed. It runs locally for each visitor and sends nothing.
import * as THREE from 'three'

const ease = (t) => t * t * (3 - 2 * t),
  PER_SECOND = 40,
  SAYS = 1.5

export class Act {
  // unit: size of one language unit in the world. on: { say(text), go(to) }.
  constructor(built, unit, on) {
    Object.assign(this, {
      built,
      unit,
      on,
      time: 0,
      changes: new Map(),
      running: new Set(),
      quota: PER_SECOND,
      spoke: -9,
      check: 0,
    })
    this.waits = [built.root, ...built.parts].flatMap((part) =>
      part.ons.map((o) => ({ ...o, part, near: null, next: null })),
    )
    this.begun = false
  }
  fire(list) {
    // All conditions are read first, so that one event has one result.
    for (const w of list.filter((w) => this.meets(w))) {
      if (this.running.has(w) || this.quota < 1) continue
      this.quota--
      this.running.add(w)
      w.step = 0
      w.at = this.time
    }
  }
  meets({ el, scope }) {
    const m = /^([a-z0-9-]+)(!?)=(.+)$/.exec(el.attrs.if ?? '')
    return !m || (String(scope.get(m[1]) ?? '') === m[3]) !== !!m[2]
  }
  touch(part) {
    for (let p = part; p; p = p.up)
      if (p.touchable) {
        this.fire(this.waits.filter((w) => w.part === p && w.el.attrs.event === 'touch'))
        if (p.to) this.on.go(p.to)
        return true
      }
    return false
  }
  set(w, a) {
    const time = a.time ?? 0.6
    for (const p of a.part ? w.scope.find(a.part) : [w.part]) {
      if (!p.el) continue // The whole scene cannot be moved.
      const change = (key, from, to, use) =>
        this.changes.set(p.o.uuid + key, { from, to, use, start: this.time, time })
      if (a.at) {
        const f = p.at.clone(),
          t = new THREE.Vector3(...a.at)
        change('at', 0, 1, (k) => {
          p.at.lerpVectors(f, t, k)
          p.place()
        })
      }
      if (a.turn) {
        const f = p.turn.clone(),
          t = new THREE.Vector3(...a.turn)
        change('turn', 0, 1, (k) => {
          p.turn.lerpVectors(f, t, k)
          p.place()
        })
      }
      if (a.scale !== undefined)
        change('scale', p.scale, a.scale, (k) => {
          p.scale = k
          p.place()
        })
      if (a.spin !== undefined)
        change('spin', p.spin, a.spin, (k) => {
          p.spin = k
        })
      if (a.color) {
        const f = new THREE.Color(p.color),
          t = new THREE.Color(a.color)
        change('color', 0, 1, (k) => p.tint(f.clone().lerp(t, k)))
      }
      if (a.visible) {
        const goal = a.visible === 'toggle' ? !(p.wanted ?? p.shown > 0.5) : a.visible === 'yes'
        p.wanted = goal
        change('seen', p.shown, goal ? 1 : 0, (k) => {
          p.shown = k
          p.fade()
        })
      }
    }
  }
  play(dt, eye) {
    this.time += dt
    this.quota = Math.min(PER_SECOND, this.quota + dt * PER_SECOND)
    if (!this.begun) {
      this.begun = true
      this.fire(this.waits.filter((w) => w.el.attrs.event === 'start'))
    }
    if ((this.check -= dt) <= 0 && this.waits.length) {
      this.check = 0.1
      const p = new THREE.Vector3(),
        now = []
      for (const w of this.waits) {
        const { event, r = 6, time = 5 } = w.el.attrs
        if (event === 'every') {
          w.next ??= this.time + time
          if (this.time >= w.next) {
            w.next = this.time + time
            now.push(w)
          }
        }
        if (event === 'near' || event === 'away') {
          const near =
              p.setFromMatrixPosition(w.part.o.matrixWorld).distanceTo(eye) / this.unit <
              r * (w.near ? 1.06 : 1),
            was = w.near
          w.near = near
          if (event === 'near' ? near && !was : !near && was) now.push(w)
        }
      }
      if (now.length) this.fire(now)
    }
    for (const w of this.running) {
      for (let n = 0; this.time >= w.at && n < 60; n++) {
        const el = w.el.children[w.step++]
        if (!el) {
          this.running.delete(w)
          break
        }
        const a = el.attrs
        if (el.tag === 'wait') w.at = this.time + a.time
        if (el.tag === 'state') w.scope.state.set(a.name, a.value)
        if (el.tag === 'set') this.set(w, a)
        if (el.tag === 'say' && this.time - this.spoke > SAYS) {
          this.spoke = this.time
          this.on.say(a.value)
        }
        if (el.tag === 'go' && w.el.attrs.event === 'touch') this.on.go(a.to)
      }
    }
    for (const [id, c] of this.changes) {
      const k = c.time ? Math.min(1, (this.time - c.start) / c.time) : 1
      c.use(c.from + (c.to - c.from) * ease(k))
      if (k >= 1) this.changes.delete(id)
    }
  }
  get busy() {
    return this.running.size + this.changes.size > 0
  }
}
