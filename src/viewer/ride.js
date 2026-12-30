// Two tours of the city: a camera ride and a timed flight through 24 rings. courses() returns
// only numbers, relative to the city centre, so tools can check that no path goes through a wall.
import * as THREE from 'three'
import { HULL, LEVELS, HEART, AVENUES, dir } from './plan.js'
import { V, TAU } from './base.js'
import { t as trText } from './words.js'

const deg = Math.PI / 180,
  clamp = THREE.MathUtils.clamp,
  RINGS = 24,
  WIDE = 34,
  KEY = 'cyberspace-rings'

// [angle in degrees, radius, height]; for the ride also the look target and speed in units per
// second.
const RIDE = [
  [14, 6900, 1700, [0, 0, 100], 1500],
  [4, 4300, 620, [0, 0, 60], 1100],
  [0, 3050, 150, [0, 0, 80], 760],
  [0, 2392, 112, [0, 0, 80], 520],
  [0, 1800, 96, [0, 0, 90], 420],
  [0, 1150, 104, [0, 0, 120], 330],
  [12, 800, 130, [0, 0, 130], 300],
  [70, 760, 170, [0, 0, 110], 330],
  [140, 770, 330, [215, 700, 330], 330],
  [200, 800, 560, [262, 1200, 620], 330],
  [250, 810, 770, [275, 1500, 760], 330],
  [270, 960, 800, [272, 1900, 660], 330],
  [270, 1320, 790, [262, 2000, 260], 340],
  [270, 1720, 610, [262, 2150, 120], 360],
  [268, 2150, 330, [300, 2050, 60], 380],
  [285, 2205, 170, [318, 1980, 60], 390],
  [318, 2205, 130, [350, 1990, 70], 390],
  [347, 2210, 125, [366, 2100, 110], 390],
  [360, 2392, 118, [364, 3400, 60], 500],
  [368, 3100, -260, [330, 900, -420], 760],
  [350, 3150, -1250, [330, 200, -500], 800],
  [318, 3500, -1500, [300, 0, -350], 900],
  [285, 5200, -500, [280, 0, 0], 1300],
  [262, 7600, 1500, [262, 0, 0], 1700],
]
const RACE = [
  [8, 1520, 62],
  [28, 1520, 58],
  [52, 1520, 62],
  [74, 1520, 64],
  [86, 1490, 70],
  [90, 1400, 74],
  [90, 1180, 70],
  [97, 1120, 62],
  [103, 1120, 60],
  [110, 1000, 66],
  [117, 878, 116],
  [126, 862, 236],
  [136, 862, 386],
  [146, 872, 516],
  [154, 920, 582],
  [163, 995, 586],
  [178, 1000, 584],
  [205, 1000, 584],
  [221, 1010, 586],
  [225, 1090, 590],
  [225, 1310, 590],
  [229, 1405, 586],
  [246, 1405, 582],
  [268, 1405, 584],
  [290, 1405, 584],
  [310, 1400, 584],
  [315, 1300, 590],
  [315, 1060, 592],
  [318, 830, 560],
  [330, 700, 330],
  [352, 640, 150],
  [380, 560, 96],
  [420, 440, 86],
  [470, 430, 86],
  [515, 470, 90],
  [536, 640, 92],
  [540, 830, 90],
  [540, 1180, 84],
  [540, 1700, 78],
  [540, 2080, 84],
]
const at = ([a, r, y]) => dir(a * deg, r, y)
function courses() {
  return {
    ride: new THREE.CatmullRomCurve3(RIDE.map(at), false, 'centripetal'),
    race: new THREE.CatmullRomCurve3(RACE.map(at), false, 'centripetal'),
  }
}

// Ride: the speed profile is computed along the path in advance, so it is smooth.
export class Ride {
  constructor(origin, from, then) {
    const keys = [...RIDE],
      c = (this.curve = new THREE.CatmullRomCurve3(
        [from.clone().sub(origin()), ...keys.map(at)],
        false,
        'centripetal',
      )),
      n = 1500,
      look = new THREE.CatmullRomCurve3(
        [at(keys[0][3]), ...keys.map((k) => at(k[3]))],
        false,
        'centripetal',
      )
    Object.assign(this, { origin, then, t: 0, P: [], L: [], time: [0] })
    const pace = [keys[0][4] * 2, ...keys.map((k) => k[4])],
      p = V(),
      m = keys.length
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        k = Math.min(m - 1, Math.floor(u * m)),
        f = u * m - k
      this.P.push(c.getPoint(u))
      this.L.push(look.getPoint(u))
      if (i)
        this.time.push(
          this.time[i - 1] +
            this.P[i].distanceTo(this.P[i - 1]) / (pace[k] + (pace[k + 1] - pace[k]) * f),
        )
    }
    this.seconds = this.time[n]
    this.q = null
    this.p = p
  }
  step(flight, dt) {
    const soft = Math.min(1, this.t / 1.6 + 0.15, (this.seconds - this.t) / 1.6 + 0.08)
    this.t = Math.min(this.seconds, this.t + dt * soft)
    let i = this.i ?? 1
    while (i < this.time.length - 1 && this.time[i] < this.t) i++
    while (i > 1 && this.time[i - 1] > this.t) i--
    this.i = i
    const f = clamp(
        (this.t - this.time[i - 1]) / Math.max(1e-6, this.time[i] - this.time[i - 1]),
        0,
        1,
      ),
      was = this.p.copy(flight.pos),
      o = this.origin(),
      pos = this.P[i - 1].clone().lerp(this.P[i], f).add(o),
      eye = this.L[i - 1].clone().lerp(this.L[i], f).add(o)
    flight.speed = was.distanceTo(pos) / Math.max(dt, 1e-3)
    flight.pos.copy(pos)
    const q = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().lookAt(pos, eye, V(0, 1, 0)),
    )
    flight.quat.slerp(q, 1 - Math.exp(-dt * 2.6))
    return this.t >= this.seconds - 0.02
  }
}

// Any key, click or touch ends the ride. Returns a function that removes the listeners.
export function untilTouched(end) {
  const touched = (e) => {
    if (e.repeat || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    end()
  }
  for (const type of ['keydown', 'pointerdown']) addEventListener(type, touched, true)
  return () => {
    for (const type of ['keydown', 'pointerdown']) removeEventListener(type, touched, true)
  }
}

// Rings: the user flies; the clock starts at the first ring.
export const clock = (s) =>
  `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`
export class Rings {
  // on: { origin(), show(text or null), done(seconds, previous best) }
  constructor(scene, on) {
    Object.assign(this, { on, next: 0, time: 0, was: null })
    const c = courses().race
    c.arcLengthDivisions = 900
    const g = (this.group = new THREE.Group())
    scene.add(g)
    this.rings = Array.from({ length: RINGS }, (_, i) => {
      const u = i / (RINGS - 1),
        p = c.getPointAt(u),
        n = c.getTangentAt(clamp(u, 0.001, 0.999))
      return { p, n }
    })
    this.u = { time: { value: 0 }, next: { value: 0 } }
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
    const ring = (this.mesh = new THREE.InstancedMesh(
      new THREE.TorusGeometry(WIDE, 1.5, 10, 72),
      new THREE.ShaderMaterial({
        ...add,
        uniforms: this.u,
        vertexShader: `
            attribute float no;
            varying float vNo;
            varying float vA;
            void main() {
              vNo = no;
              vA = atan(position.y, position.x);
              gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix
                * vec4(position, 1.0);
            }
          `,
        fragmentShader: `
          uniform float time;
          uniform float next;
          varying float vNo;
          varying float vA;
          void main() {
            float k = floor(vNo + 0.5) - next;
            if (k < -0.5) discard;
            float now = step(k, 0.5), run = pow(0.5 + 0.5 * sin(vA * 3.0 - time * 5.0), 3.0);
            gl_FragColor =
              vec4(mix(vec3(0.45, 0.72, 0.85) * 0.75 / (1.0 + k * 0.5),
              vec3(1.0, 0.52, 0.18) * (1.1 + 1.6 * run), now), 1.0);
          }
        `,
      }),
      RINGS,
    ))
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion()
    this.rings.forEach((r, i) =>
      ring.setMatrixAt(i, m.compose(r.p, q.setFromUnitVectors(V(0, 0, 1), r.n), V(1, 1, 1))),
    )
    ring.geometry.setAttribute(
      'no',
      new THREE.InstancedBufferAttribute(
        new Float32Array(RINGS).map((_, i) => i),
        1,
      ),
    )
    ring.frustumCulled = false
    ring.renderOrder = 7
    g.add(ring)
    // Small lights running along the course to the next ring.
    const dots = [],
      no = []
    for (let i = 0; i < 420; i++) {
      const u = i / 419
      dots.push(c.getPointAt(u))
      no.push(u * (RINGS - 1))
    }
    const pg = new THREE.BufferGeometry()
      .setFromPoints(dots)
      .setAttribute('no', new THREE.BufferAttribute(new Float32Array(no), 1))
    const pts = new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        ...add,
        uniforms: this.u,
        vertexShader: `
            attribute float no;
            uniform float next;
            uniform float time;
            varying float a;
            void main() {
              float d = no - next;
              vec4 v = modelViewMatrix * vec4(position, 1.0);
              a = step(-1.0, d) * smoothstep(2.2, 0.0, d)
                * (0.25 + 0.9 * pow(0.5 + 0.5 * sin(no * 9.0 - time * 7.0), 4.0));
              gl_PointSize = clamp(2600.0 / max(1.0, -v.z), 1.5, 9.0);
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader: `
            varying float a;
            void main() {
              float r = length(gl_PointCoord * 2.0 - 1.0);
              gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * a * max(0.0, 1.0 - r), 1.0);
            }
          `,
      }),
    )
    pts.frustumCulled = false
    pts.renderOrder = 7
    g.add(pts)
  }
  get best() {
    return +(localStorage.getItem(KEY) ?? 0) || null
  }
  // The waiting position before the first ring.
  start() {
    const a = this.rings[0]
    return {
      from: a.p.clone().addScaledVector(a.n, -190).add(this.on.origin()),
      to: a.p.clone().add(this.on.origin()),
    }
  }
  update(dt, pos) {
    const o = this.on.origin(),
      r = this.rings[this.next]
    this.group.position.copy(o)
    this.u.time.value += dt
    if (this.next > 0) this.time += dt
    const p = pos.clone().sub(o)
    if (this.was && r) {
      const a = this.was.clone().sub(r.p).dot(r.n),
        b = p.clone().sub(r.p).dot(r.n)
      if (a < 0 && b >= 0) {
        const x = this.was.clone().lerp(p, a / (a - b))
        if (x.distanceTo(r.p) < WIDE + 3) this.u.next.value = ++this.next
      }
    }
    this.was = p
    if (this.next === RINGS) {
      const best = this.best
      if (!best || this.time < best) localStorage.setItem(KEY, this.time.toFixed(2))
      this.on.done(this.time, best)
      return this.end()
    }
    this.on.show(
      this.next
        ? trText('ride.ringOf', { v0: this.next + 1, v1: RINGS, v2: clock(this.time) })
        : trText('ride.flyThroughTheFirstRing', {
            v0: this.best ? trText('ride.bestTime') + clock(this.best) : '',
          }),
    )
  }
  end() {
    this.group.removeFromParent()
    this.group.traverse((x) => {
      x.geometry?.dispose()
      x.material?.dispose()
    })
    this.on.show(null)
    this.over = true
  }
}
