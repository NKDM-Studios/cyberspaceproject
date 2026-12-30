// Open space: every point of light is a node, placed by one of several orders (free, address
// range, domain, region); nodes move smoothly when the order changes. Most nodes are a generated
// example network that shows the scale; real nodes go through the same code.
import * as THREE from 'three'
import { Ribbons, strand, thread, arch } from './links.js'
import { seeded, UNIT, PX, DPR, DAY, INK, LIT } from './base.js'
import { FORMS, MATERIALS } from './lang.mjs'
import { Moon, MOON_R } from './moon.js'
import { Earth, onEarth, heightAt, RADIUS, SEA, FLOOR } from './earth.js'
import { onLand } from './geo/land.js'

// The centre belongs to Cyber Central; all other nodes keep an even distance from it.
const KEEP = 4700
const TAU = Math.PI * 2,
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  clamp = THREE.MathUtils.clamp
// Nodes without a domain are grouped here, to one side of the city.
const PLAIN = V(-8000, 14500, -15000)
export const ORDERS = { free: 'Frei', address: 'Adresse', domain: 'Domain', earth: 'Erde' }
export const VIEWS = {
  free: [V(9000, 12000, 60000), V(0, 0, 0)],
  address: [V(15000, 14000, 63000), V(0, -2600, 0)],
  domain: [V(-6000, 21000, 47000), V(0, -2600, 0)],
  earth: [
    onEarth(26, clamp(-new Date().getTimezoneOffset() / 4, -170, 170) - 4, 33000),
    V(0, -300, 0),
  ],
}

// Generated nodes are grey blue to turquoise white; gold is reserved for occupied places.
const TONES = [
  '#8fb2c4',
  '#b4ccd6',
  '#6d9cb8',
  '#d3e2e8',
  '#7fb8c9',
  '#a9d2dc',
  '#86b8bc',
  '#5b88ad',
  '#9aaebf',
  '#6f9fd0',
]
const TLDS = [
  ['.com', 15],
  ['.de', 13],
  ['.org', 5],
  ['.net', 5],
  ['.at', 2.2],
  ['.ch', 2.2],
  ['.eu', 2],
  ['.fr', 2],
  ['.nl', 2],
  ['.io', 2],
  ['.uk', 2.4],
  ['.jp', 1.8],
  ['.br', 1.8],
  ['.dev', 1.4],
]
const CITIES = [
  52.5, 13.4, 48.1, 11.6, 53.6, 10, 50.9, 6.9, 48.9, 2.3, 51.5, -0.1, 40.4, -3.7, 41.9, 12.5, 52.4,
  4.9, 48.2, 16.4, 47.4, 8.5, 50.1, 14.4, 52.2, 21, 59.3, 18.1, 60.2, 24.9, 55.7, 12.6, 55.7, 37.6,
  50.4, 30.5, 41, 29, 38, 23.7, 40.7, -74, 34, -118.2, 41.9, -87.6, 29.8, -95.4, 37.8, -122.4, 47.6,
  -122.3, 43.7, -79.4, 25.8, -80.2, 39.7, -105, 33.7, -84.4, 45.5, -73.6, 19.4, -99.1, -23.5, -46.6,
  -34.6, -58.4, -12, -77, 4.7, -74.1, -33.4, -70.7, 35.7, 139.7, 34.7, 135.5, 37.6, 127, 31.2,
  121.5, 39.9, 116.4, 22.3, 114.2, 25, 121.5, 1.35, 103.8, 13.8, 100.5, -6.2, 106.8, 28.6, 77.2,
  19.1, 72.9, 13, 77.6, 25.2, 55.3, 32.1, 34.8, 30, 31.2, 6.5, 3.4, -1.3, 36.8, -26.2, 28, -33.9,
  18.4, -33.9, 151.2, -37.8, 145, -36.8, 174.8, 33.6, -7.6, 14.7, -17.4, 14.6, 121,
]

const SEAS = [
  [59, -4],
  [18, 111],
  [56, 7],
  [36, -123],
  [43, 5],
  [-34, 153],
  [35, 141],
  [25, -79],
  [1, 105],
  [60, 21],
]

// Position on a three-dimensional Hilbert curve: neighbouring indices stay close in space.
function hilbert(i, bits) {
  const X = [0, 0, 0]
  for (let b = 0; b < bits * 3; b++)
    X[b % 3] |= ((i >> (bits * 3 - 1 - b)) & 1) << (bits - 1 - Math.floor(b / 3))
  let t = X[2] >> 1
  X[2] ^= X[1]
  X[1] ^= X[0]
  X[0] ^= t
  for (let Q = 2; Q !== 2 << (bits - 1); Q <<= 1)
    for (let k = 2; k >= 0; k--)
      if (X[k] & Q) X[0] ^= Q - 1
      else {
        t = (X[0] ^ X[k]) & (Q - 1)
        X[0] ^= t
        X[k] ^= t
      }
  return V(X[0], X[1], X[2]).subScalar((2 ** bits - 1) / 2)
}
const clear = (p) => {
  const d = p.length()
  return d < 1 ? p.set(0, -KEEP, 0) : p.multiplyScalar(Math.cbrt(KEEP ** 3 + d ** 3) / d)
}
const CITY = 2300,
  // A link bends around the city; its end points do not move.
  clear2 = (p) => {
    const d = p.length()
    return d < CITY * 2
      ? p.multiplyScalar(Math.cbrt(CITY ** 3 + d ** 3 * 0.875) / Math.max(d, 1))
      : p
  }
// Centre of the moon in the two orders that show it: opposite Cyber Central beside the earth, and
// within the free space.
export const MOONS = {
  free: V(17000, -3500, 24000),
  earth: (() => {
    const d = VIEWS.earth[0].clone().normalize(),
      right = V(0, 1, 0).cross(d).normalize()
    return d
      .clone()
      .multiplyScalar(1500)
      .addScaledVector(right, 17800)
      .addScaledVector(d.clone().cross(right), -7600)
  })(),
}
// Whether the earth view has a place for a node: a region, the moon or an orbit of its own.
export const placed = (n) => !!n.region || n.near === 'moon' || n.height >= 1
const RIGHT = V(0, 1, 0).cross(VIEWS.earth[0]).normalize(),
  // Band for nodes that give no region.
  BELT = (w) => V(Math.cos(w), 0, Math.sin(w)).applyEuler(new THREE.Euler(0.2, 0, -0.16))
const shore = new Map(),
  water = ([lat, lon]) => {
    // Nearest sea to a location on land, so that an underwater node is not placed inside a
    // mountain.
    const k = lat + ',' + lon
    if (shore.has(k)) return shore.get(k)
    let out = [lat, lon]
    search: for (let d = 0; d < 40; d++)
      for (let i = 0; i < Math.max(1, d * 8); i++) {
        const w = (i / Math.max(1, d * 8)) * TAU,
          p = [
            clamp(lat + Math.sin(w) * d, -78, 88),
            lon + (Math.cos(w) * d) / Math.max(0.2, Math.cos(lat / 57.3)),
          ]
        if (
          [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1.4],
            [0, -1.4],
            [0.8, 1],
            [0.8, -1],
            [-0.8, 1],
            [-0.8, -1],
          ].every(([a, b]) => !onLand(p[0] + a, ((p[1] + b + 540) % 360) - 180))
        ) {
          out = p
          break search
        }
      }
    shore.set(k, out)
    return out
  }
const gauss = (r) => (r() + r() + r() + r() - 2) * 0.95
const inBall = (r, k) => {
  const y = r() * 2 - 1,
    t = r() * TAU,
    q = Math.sqrt(1 - y * y),
    d = k * Math.cbrt(r())
  return V(Math.cos(t) * q * d, y * d, Math.sin(t) * q * d)
}

function example(count) {
  // The generated example network.
  const r = seeded('example net 7'),
    out = [],
    syl = [
      'ba',
      'ko',
      'mi',
      'ra',
      'su',
      'tel',
      'no',
      'vi',
      'lan',
      'dor',
      'ze',
      'fi',
      'gar',
      'hel',
      'io',
      'jun',
      'kas',
      'lu',
      'mer',
      'ost',
      'pa',
      'quo',
      'ri',
      'sen',
    ],
    firsts = [
      2, 5, 31, 37, 46, 62, 77, 79, 80, 84, 87, 91, 93, 95, 109, 118, 134, 145, 151, 178, 185, 188,
      194, 203, 212, 217,
    ]
  const pick = (a, k) => a[Math.min(a.length - 1, (r() ** k * a.length) | 0)],
    total = 45
  for (let i = 0; i < count; i++) {
    const a = pick(firsts, 1.7),
      b = (seeded(a + '/' + ((r() ** 1.8 * 9) | 0))() * 256) | 0,
      c = (r() * 256) | 0
    let tld = null,
      q = r() * 100
    if (q > total)
      for (const [t, w] of TLDS)
        if ((q -= w) < total) {
          tld = t
          break
        }
    let region = null
    if (r() < 0.86) {
      if (r() < 0.62) {
        const k = (((r() ** 1.25 * CITIES.length) / 2) | 0) * 2,
          s = r() < 0.5 ? 1 : 3.2
        region = [CITIES[k] + gauss(r) * s, CITIES[k + 1] + gauss(r) * s * 1.3]
      } else
        for (let n = 0; n < 40; n++) {
          const lat = Math.asin(r() * 1.86 - 0.86) * 57.3,
            lon = r() * 360 - 180
          if (onLand(lat, lon)) {
            region = [lat, lon]
            break
          }
        }
    }
    if (region && !onLand(...region)) {
      const s = seeded('shore ' + i)
      for (let n = 1, a; n < 60; n++) {
        a = [clamp(region[0] + gauss(s) * n * 0.12, -84, 84), region[1] + gauss(s) * n * 0.16]
        if (onLand(...a)) {
          region = a
          break
        }
      }
    }
    const name =
      syl[(r() * syl.length) | 0] +
      syl[(r() * syl.length) | 0] +
      (r() < 0.4 ? syl[(r() * syl.length) | 0] : '')
    let height = null
    const q2 = i % 401
    // A few nodes are in orbit and a few on the sea floor.
    if (q2 === 7) {
      height = [550, 560, 780, 1200, 20200, 35786][((i / 401) | 0) % 6]
      if (height < 9000) region = null
    } else if (q2 === 208) {
      height = -0.04 * (1 + (i % 5))
      const k = (i / 401) | 0,
        t = (k / SEAS.length) | 0
      region = SEAS[k % SEAS.length].map(
        (v, j) => v + (t ? 1.4 * (j ? Math.sin(t * 2.4) : Math.cos(t * 2.4)) : 0),
      )
    }
    out.push({
      height,
      key: 'x' + i,
      name: name[0].toUpperCase() + name.slice(1),
      block: [a, b, c],
      tld,
      region,
      color: pick(TONES, 1.3),
      size: 0.7 + r() ** 3 * 1.1,
      example: true,
    })
  }
  return out
}
// Generated nodes get a generated description, built from the settings every node has.
export function exampleDoc(n, all) {
  const r = seeded('doc/' + n.key),
    el = (tag, attrs, children = []) => ({ tag, attrs, children }),
    pick = (a) => a[(r() * a.length) | 0],
    c = []
  for (let i = (r() * 6) | 0; i > 0; i--)
    c.push(
      el(
        'service',
        r() < 0.7
          ? {
              name: pick([
                'Bilder',
                'Texte',
                'Musik',
                'Werkstatt',
                'Laden',
                'Kurse',
                'Messwerte',
                'Fahrplan',
                'Rezepte',
                'Quelltext',
                'Karten',
                'Termine',
              ]),
            }
          : { show: 'hint' },
      ),
    )
  if (r() < 0.32)
    c.push(
      pick([
        () =>
          el(
            'repeat',
            { count: 8 + ((r() * 28) | 0), on: 'ring', r: 3 + r() * 2.5, spin: 0.05 + r() * 0.1 },
            [el(pick(['ball', 'box']), r() < 0.5 ? { r: 0.1 + r() * 0.14 } : { r: 0.12 })],
          ),
        () =>
          el('swarm', { count: 160 + ((r() * 500) | 0), r: 3 + r() * 5, size: 0.16 + r() * 0.2 }),
        () =>
          el('repeat', { count: 24 + ((r() * 60) | 0), on: 'ball', r: 3 + r() * 1.6, spin: 0.06 }, [
            el('line', { end: [0.4 + r() * 1.6, 0, 0] }),
          ]),
        () =>
          el('group', { turn: [r() * 90, 0, r() * 60], spin: 0.05 }, [
            el('ring', { r: 3.2, width: 0.05 }),
            el('ring', { r: 3.7, width: 0.03, arc: 120 + r() * 200 }),
          ]),
      ])(),
    )
  for (let i = 1 + ((r() * 4) | 0); i > 0; i--) {
    const near = all.filter((m) => m.block[0] === n.block[0] && m !== n),
      m = r() < 0.7 && near.length ? pick(near) : pick(all)
    if (m === n || c.some((l) => l.attrs.to === 'cyber://' + m.key)) continue
    c.push(el('link', { name: m.name, to: 'cyber://' + m.key }))
  }
  for (let i = c.length - 1; i > 0; i--)
    if (
      c[i].tag === 'service' &&
      c[i].attrs.name &&
      c.findIndex((x) => x.tag === 'service' && x.attrs.name === c[i].attrs.name) < i
    )
      c.splice(i, 1) // No offer appears twice.
  for (const x of c)
    if (x.tag === 'repeat')
      for (const y of x.children) if (y.tag === 'box') y.attrs = { size: [0.14, 0.14, 0.5] }
  return el(
    'node',
    {
      name: n.name,
      form: pick(FORMS),
      material: pick(MATERIALS),
      color: n.color,
      color2: pick(TONES),
      size: n.size,
      detail: r() < 0.3 ? 0 : r(),
      spin: 0.1 + r() * 0.5,
      ...(n.height ? { height: n.height } : {}),
    },
    c,
  )
}

const VERT = `
  attribute vec3 goal;
  attribute vec3 tint;
  attribute vec3 info;
  uniform float px;
  uniform float T;
  uniform float time;
  uniform float shown;
  uniform float dpr;
  uniform float lone;
  varying vec3 vT;
  varying float vP;
  varying float vS;
  varying float vR;
  void main() {
    // info.z below 0 is a real node; its whole eighths give how far a star has replaced the ring.
    float a = abs(info.z), glow = 0.0;
    if (info.z < 0.0) {
      glow = floor(a) / 8.0;
      a = fract(a);
    }
    float t = clamp(T * 1.5 - info.y * 0.5, 0.0, 1.0);
    t = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    vec3 p = mix(position, goal, t);
    vec3 d = goal - position;
    p += cross(d, vec3(0.23, 0.91, 0.34)) * sin(t * 3.14159) * 0.16 * (info.y - 0.3);
    vec4 v = modelViewMatrix * vec4(p, 1.0);
    float z = max(-v.z, 1.0), real = info.x * ${(UNIT * 2.45 * 2).toFixed(1)} * px / z,
      least = (info.z < 0.0 ? 17.0
      : 1.25 + pow(clamp(info.y, 0.0, 1.0), 5.0) * 3.4 + lone * (4.6 + 2.6 * info.y)) * dpr;
    gl_PointSize = min(max(real, least), 90.0);
    vP = real;
    vS = gl_PointSize;
    vR = info.z < 0.0 ? smoothstep(26.0, 15.0, real / dpr) * a * (1.0 - glow) : 0.0;
    float far = clamp(1.25 - z / 130000.0, 0.25, 1.0),
      tw = 0.86 + 0.14 * sin(time * (0.4 + info.y) + info.y * 90.0);
    float away = smoothstep(16.0, 5.0, real);
    vT = mix(tint, vec3(0.44, 0.68, 0.86) * (0.5 + 0.45 * dot(tint, vec3(0.4))), 0.8 * away)
      * (info.z < 0.0 ? 1.0 : mix(1.0, mix(0.2, 0.42, lone), away))
      * mix(far, 1.0, max(vR, lone * 0.8)) * tw * mix(0.45 + info.y * 0.75, 1.0, lone * 0.7) * a
      * (info.z < 0.0 ? 1.0 - glow * smoothstep(26.0, 15.0, real / dpr) : shown);
    gl_Position = projectionMatrix * vec4(v.xyz * mix(1.0, 0.985, vR), 1.0);
  }
`
const FRAG =
  LIT +
  `
    varying vec3 vT;
    varying float vP;
    varying float vS;
    varying float vR;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float star = exp(-r * r * 4.0) + 0.16 * (1.0 - r), w = 2.4 / max(vP, 2.4);
      float core = smoothstep(0.41 + w, 0.41 - w, r) * (0.5 + 0.7 * smoothstep(0.1, 0.42, r)),
        ring = smoothstep(w, 0.0, abs(r - 0.86)) * 0.55, halo = exp(-r * 4.0) * 0.4;
      // A real node: a light in a ring, with a minimum size.
      float edge = 2.0 / max(vS, 4.0),
        mark = exp(-r * r * 26.0) * 1.3 + smoothstep(edge * 1.5, edge * 0.5, abs(r - 0.8)) * 0.85;
      gl_FragColor =
        vec4(mix(vT * mix(star, core + ring + halo, smoothstep(6.0, 16.0, vP)),
        (vT * 0.1 + vec3(0.29, 0.43, 0.46)) * mark, clamp(vR, 0.0, 1.0)), 1.0);
      gl_FragColor = lit(gl_FragColor.rgb * mix(1.0, 0.17, day * smoothstep(8.0, 30.0, vP)));
    }
  ` // Near points are faint in the light theme.

export class Space {
  constructor(scene, count) {
    this.scene = scene
    this.examples = this.all = example(count)
    this.real = []
    this.order = 'address'
    this.T = 1
    this.shown = 1
    this.wantShown = 1
    this.strands = {}
    this.clusters = {}
    this.max = count + 300
    this.n = 0
    this.nodes = []
    const g = (this.geometry = new THREE.BufferGeometry())
    for (const [k, s] of [
      ['position', 3],
      ['goal', 3],
      ['tint', 3],
      ['info', 3],
    ])
      g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(this.max * s), s))
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        ...INK,
        uniforms: {
          px: PX,
          dpr: DPR,
          day: DAY,
          T: { value: 1 },
          time: { value: 0 },
          shown: { value: 1 },
          lone: { value: 0 },
        },
      }),
    )
    this.points.frustumCulled = false
    scene.add(this.points)
    for (const o of Object.keys(ORDERS)) this.clusters[o] = this.survey(o)
    for (const n of this.examples) {
      n.goal = this.spot(n, this.order)
      n.stood = this.order
    }
    this.earth = new Earth(scene)
    this.moon = new Moon(scene)
    this.moonK = 0
    this.setReal([])
    this.weave(this.order)
  }
  survey(order) {
    // Centres and sizes of the clusters of one order.
    const c = new Map(),
      add = (id, name, n) => {
        const x = c.get(id) ?? { id, name, count: 0 }
        x.count++
        c.set(id, x)
      }
    for (const n of this.examples) {
      if (order === 'address') add(n.block[0], n.block[0] + '.x', n)
      if (order === 'domain') add(n.tld ?? '', n.tld ?? 'ohne Domain', n)
    }
    if (order === 'address') c.set(192, { id: 192, name: 'Heimnetze', count: 30 })
    let i = 0
    for (const x of c.values()) {
      const r = seeded(order + x.id)
      if (order === 'address') {
        x.at = hilbert(x.id * 2, 3)
          .multiply(V(8600, 5200, 7600))
          .add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(5200))
        x.r = 900 + 330 * Math.cbrt(x.count)
        if (x.id === 192) x.at.set(5200, -3400, 28500)
      } else if (!x.id) {
        x.at = PLAIN.clone()
        x.r = 5200
      } else {
        const t = i++ * 2.39996 + 0.6,
          d = 17000 + r() * 11000
        x.at = V(Math.cos(t) * d, (r() - 0.5) * 13000, Math.sin(t) * d)
        x.r = 900 + 330 * Math.cbrt(x.count)
        const tilt = new THREE.Euler((r() - 0.5) * 1.3, r() * 6, (r() - 0.5) * 1.3)
        x.turn = new THREE.Quaternion().setFromEuler(tilt)
      }
    }
    if (order !== 'earth') for (const x of c.values()) clear(x.at)
    if (order === 'earth') {
      c.set('earth', { id: 'earth', name: '', at: V(), r: 12000 })
      c.set('none', {
        id: 'none',
        name: 'ohne Ortsangabe',
        at: Array.from({ length: 64 }, (_, i) => BELT((i / 64) * TAU))
          .sort((a, b) => a.dot(RIGHT) - b.dot(RIGHT))[0]
          .multiplyScalar(20500),
        r: 900,
      })
    }
    if (order === 'free') c.set('all', { id: 'all', name: '', at: V(), r: 40000 })
    return c
  }
  // Sets the number of generated nodes. It is always the first ones, and each keeps its position,
  // so a small network grows into the large one.
  populate(count) {
    const list = count >= this.all.length ? this.all : this.all.slice(0, Math.max(1, count))
    if (list.length === this.examples.length) return false
    this.examples = list
    // A node's contacts depend on which nodes exist.
    for (const n of this.all) n.doc = n.load = undefined
    if (this.T < 1) {
      this.T = 1
      for (const n of this.nodes) n.from = null
    }
    for (const n of list)
      if (n.stood !== this.order) {
        n.goal = this.spot(n, this.order)
        n.stood = this.order
      }
    for (const [o, id] of [
      ['address', (n) => n.block[0]],
      ['domain', (n) => n.tld ?? ''],
    ]) {
      const c = this.clusters[o]
      for (const x of c.values()) if (x.id !== 192) x.count = 0
      for (const n of list) c.get(id(n)).count++
    }
    if (this.states) this.settle()
    for (const s of Object.values(this.strands)) {
      this.scene.remove(s.mesh)
      s.mesh.geometry.dispose()
      s.material.dispose()
    }
    this.strands = {}
    this.weave(this.order)
    this.points.material.uniforms.lone.value = clamp(1 - Math.log10(list.length / 10) / 2.6, 0, 1)
    this.shown = Math.min(this.shown, 0.1)
    this.setReal(this.real)
    return true
  }
  settle() {
    // Countries become locations of the region order, with the nodes inside them.
    this.states = new Map()
    const cells = new Map(),
      of = ([lat, lon]) => {
        const k = Math.round(lat) + ',' + Math.round(lon)
        if (!cells.has(k)) cells.set(k, this.earth.countryAt(lat, lon))
        return cells.get(k)
      }
    for (const c of this.earth.countries) {
      c.count = 0
      const s = {
        id: c.code,
        name: c.name,
        at: c.at,
        r: clamp(Math.sqrt(c.size) * 105, 90, 3200),
        get count() {
          return c.count
        },
        country: c,
      }
      this.states.set(c.code, s)
      this.clusters.earth.set(c.code, s)
    }
    for (const n of this.examples)
      if (n.region && n.near !== 'moon') {
        const c = of(n.region)
        if (c) c.count++
      }
    // The lines between the countries need their places.
    if (this.strands.earth) {
      this.unweave('earth')
      this.weave('earth')
    }
  }
  unweave(order) {
    const s = this.strands[order]
    this.scene.remove(s.mesh)
    s.mesh.geometry.dispose()
    s.material.dispose()
    delete this.strands[order]
  }
  // Lines over the globe: every busy country to its nearest neighbours and to a far one, as flight
  // routes above the ground.
  routes(ribbons) {
    const least = (12 * this.examples.length) / this.all.length,
      list = [...(this.states?.values() ?? [])]
        .filter((c) => c.count > Math.max(3, least))
        .sort((a, b) => b.count - a.count)
        .slice(0, 44),
      done = new Set(),
      join = (a, b, seed) => {
        const id = [a.id, b.id].sort().join('|')
        if (a === b || done.has(id)) return
        done.add(id)
        const r = seeded('route/' + id),
          count = clamp(Math.round(Math.log2(Math.min(a.count, b.count)) - 1), 2, 6),
          end = (c) =>
            c.at
              .clone()
              .add(inBall(r, c.r * 0.4))
              .setLength(RADIUS + 20)
        for (let i = 0; i < count; i++)
          ribbons.add(arch(end(a), end(b), 72), {
            id,
            color: ['#9fc6d4', '#7fb0c6', '#bcd6da', '#d5e4ea'][(i + seed) % 4],
            width: 2.6,
            px: 0.5,
            rate: i % 3 ? 0 : 0.03 + (i % 4) * 0.008,
            repeat: 2,
            bright: 0.26 + (i % 3) * 0.06,
          })
      }
    list.forEach((a, i) => {
      const near = list
        .filter((b) => b !== a)
        .sort((p, q) => p.at.distanceTo(a.at) - q.at.distanceTo(a.at))
      for (const b of near.slice(0, 2)) join(a, b, i)
      if (i < 24) join(a, list[(i * 7 + 5) % Math.min(list.length, 24)], i)
    })
  }
  spot(n, order) {
    const p = this.stand(n, order)
    return order === 'earth' ? p : clear(p)
  }
  // Position of a node in an order; depends only on what the node states about itself.
  stand(n, order) {
    const r = seeded(order + '/' + n.key),
      c = this.clusters[order]
    // Near the moon: a loose belt around it. The key sets the spot, so nobody can take one.
    if (n.near === 'moon' && MOONS[order]) {
      const w = r() * TAU,
        d = MOON_R * (1.35 + 0.75 * r())
      return V(Math.cos(w) * d, gauss(r) * 260, Math.sin(w) * d)
        .applyEuler(new THREE.Euler(0.42, 0, -0.3))
        .add(MOONS[order])
    }
    if (order === 'address') {
      const [a, b, d] = n.block,
        home = c.get(a) ?? { at: hilbert(a * 2, 3).multiply(V(8600, 5200, 7600)), r: 1500 }
      // Known only through a meeting point: the network is unknown, so the key alone sets the
      // position.
      if (!a) return c.get(192).at.clone().add(inBall(r, 3200))
      if (a === 192 || a === 10)
        return c
          .get(192)
          .at.clone()
          .add(seedBall(b + '.' + d, 700))
          .add(inBall(r, 420))
      return home.at
        .clone()
        .add(hilbert(b * 2, 3).multiplyScalar(home.r / 3.8))
        .add(seedBall(a + '.' + b, home.r * 0.2))
        .add(seedBall(a + '.' + b + '.' + d, home.r * 0.16))
        .add(V(gauss(r), gauss(r), gauss(r)).multiplyScalar(home.r * 0.1))
    }
    if (order === 'domain') {
      const x = c.get(n.tld ?? '') ?? c.get('')
      if (!x.turn)
        return V(gauss(r), gauss(r) * 0.55, gauss(r))
          .multiplyScalar(x.r)
          .add(x.at)
      const t = Math.sqrt(r()),
        arm = (r() * 3) | 0,
        w = t * 6.5 + (arm * TAU) / 3 + gauss(r) * 0.5 * (1.25 - t)
      return V(Math.cos(w) * t, gauss(r) * 0.09 * (1.3 - t), Math.sin(w) * t)
        .multiplyScalar(x.r * (1 + gauss(r) * 0.07))
        .applyQuaternion(x.turn)
        .add(x.at)
    }
    if (order === 'earth') {
      const h = heightAt(n.height ?? 0)
      // A separate orbit.
      if (!n.region && h > RADIUS) {
        const w = r() * TAU,
          a = r() * TAU,
          i = r() * 1.5
        return V(Math.cos(w), 0, Math.sin(w))
          .applyEuler(new THREE.Euler(i, a, 0, 'YXZ'))
          .multiplyScalar(h)
      }
      if (!n.region) {
        const w = r() * TAU,
          d = 19500 + gauss(r) * 1700
        return V(Math.cos(w) * d, gauss(r) * 330, Math.sin(w) * d).applyEuler(
          new THREE.Euler(0.2, 0, -0.16),
        )
      }
      const at = n.height < 0 ? water(n.region) : n.region,
        // Real nodes give whole degrees only, so they are offset to keep them from overlapping.
        side = n.example && !(n.height < 0) ? [0, 0] : [r() - 0.5, r() - 0.5].map((v) => v * 0.8)
      return onEarth(at[0] + side[0], at[1] + side[1], h || RADIUS + r() ** 3 * 260)
    }
    const p = inBall(r, 40000),
      k = 0.00016 // Free order: spread evenly, then pulled into a loose web.
    for (let i = 0; i < 3; i++)
      p.add(
        V(
          Math.sin(p.y * k + i) + Math.sin(p.z * k * 1.7),
          Math.sin(p.z * k + i * 2) + Math.sin(p.x * k * 1.6),
          Math.sin(p.x * k + i * 3) + Math.sin(p.y * k * 1.8),
        ).multiplyScalar(1900),
      )
    return p
  }
  at(n, out = V()) {
    // Current position, using the same formula as the shader.
    if (this.T >= 1 || !n.from) return out.copy(n.goal)
    const s = n.seed
    let t = clamp(this.T * 1.5 - s * 0.5, 0, 1)
    t = t * t * t * (t * (t * 6 - 15) + 10)
    return out
      .copy(n.from)
      .lerp(n.goal, t)
      .add(
        n.goal
          .clone()
          .sub(n.from)
          .cross(V(0.23, 0.91, 0.34))
          .multiplyScalar(Math.sin(t * Math.PI) * 0.16 * (s - 0.3)),
      )
  }
  setReal(list) {
    // Real nodes come first and are never dropped.
    for (const n of list) {
      n.goal ??= this.spot(n, this.order)
    }
    this.real = list
    this.nodes = [...list, ...this.examples].slice(0, this.max)
    this.n = this.nodes.length
    this.nodes.forEach((n, i) => {
      n.index = i
      n.seed ??= n.example ? seeded('s' + n.key)() : 1
    })
    this.fill()
  }
  fill() {
    const { position: p, goal: g, tint, info } = this.geometry.attributes,
      c = new THREE.Color()
    this.nodes.forEach((n, i) => {
      const f = n.from ?? n.goal
      p.setXYZ(i, f.x, f.y, f.z)
      g.setXYZ(i, n.goal.x, n.goal.y, n.goal.z)
      c.set(n.color)
      tint.setXYZ(i, c.r, c.g, c.b)
      info.setXYZ(i, n.size ?? 1, n.seed, this.light(n, n.body ? 0.0001 : 1))
    })
    for (const a of [p, g, tint, info]) a.needsUpdate = true
    this.geometry.setDrawRange(0, this.n)
  }
  // Brightness of the point, see the shader above.
  light(n, k) {
    n.k = k
    if (this.order === 'earth' && n.real && !n.own && !placed(n)) return 0
    if (n.away) k *= 0.42
    return n.example ? k : -(Math.floor((n.glow ?? 0) * 8) + clamp(k, 1e-4, 0.999))
  }
  // The point is dimmed while the 3D body is shown.
  hide(n, k = n.k ?? 1) {
    if (n.index === undefined) return
    const a = this.geometry.attributes.info
    a.setZ(n.index, this.light(n, k))
    a.needsUpdate = true
  }
  arrange(order) {
    if (order === this.order) return
    for (const n of this.nodes) {
      n.from = this.at(n)
      n.goal = this.spot(n, order)
      n.stood = order
    }
    this.old = this.strands[this.order]
    this.order = order
    this.T = 0
    this.fill()
    this.weave(order)
  }
  weave(order) {
    // Relations between distant clusters, bundled into a few strands.
    if (this.strands[order]) return
    const ribbons = new Ribbons(),
      list =
        this.examples.length <= 100
          ? []
          : [...this.clusters[order].values()]
              .filter(
                (c) =>
                  c.count > Math.max(3, (60 * this.examples.length) / this.all.length) &&
                  !c.country,
              )
              .sort((a, b) => b.count - a.count)
              .slice(0, 26),
      done = new Set()
    list.forEach((a, i) =>
      list
        .filter((b) => b !== a)
        .sort(
          (p, q) =>
            p.at.distanceTo(a.at) / Math.cbrt(p.count) - q.at.distanceTo(a.at) / Math.cbrt(q.count),
        )
        .slice(0, 2)
        .forEach((b, j) => {
          const id = [a.id, b.id].sort().join('|'),
            n = Math.max(3, Math.round(Math.log2(Math.min(a.count, b.count)) - 3))
          if (done.has(id)) return
          done.add(id)
          strand(a.at, b.at, n, {
            spread: Math.min(a.r, b.r) * 0.75,
            core: 130 + n * 22,
            bend: 0.13,
            seed: i * 7 + j + 3,
            n: 110,
          }).wires.forEach((w, q) =>
            ribbons.add(w.map(clear), {
              id,
              color: ['#9fc6d4', '#7fb0c6', '#bcd6da', '#d5e4ea'][q % 4],
              width: 2.6,
              px: 0.45,
              rate: q % 3 ? 0 : 0.02 + (q % 4) * 0.008,
              repeat: 2,
              bright: 0.2 + (q % 3) * 0.05,
            }),
          )
        }),
    )
    if (order === 'earth' && this.examples.length > 100) this.routes(ribbons)
    if (ribbons.items.length) ribbons.build()
    ribbons.k = 0
    this.scene.add(ribbons.mesh)
    this.strands[order] = ribbons
  }
  // Path of a link between two nodes: around the city, and on the globe like a flight route.
  way(a, b, from = a, to = b, n = 90) {
    const free = thread(a, from, b, to, 0.12, n)
    if (this.order !== 'earth')
      return this.T < 1 ? free : free.map((p, i) => (i && i < n ? clear2(p) : p))
    const k = THREE.MathUtils.smoothstep(this.T, 0, 1),
      over = arch(a, b, n)
    return free.map((p, i) => p.lerp(over[i], k))
  }
  // Shows the height of the selected node: its orbit, or a vertical line up to the sea surface.
  tether(n) {
    if (
      n.near === 'moon' ||
      this.order !== 'earth' ||
      this.T < 1 ||
      !n.height ||
      Math.abs(n.goal.length() - RADIUS) < 270
    )
      return []
    const p = n.goal,
      up = p.clone().normalize(),
      out = 28 * (n.size ?? 1),
      start = (k) => p.clone().addScaledVector(up, k * out)
    if (n.height < 0) return [[start(1), up.clone().multiplyScalar(SEA + 1)]]
    const north = onEarth(90, 0, 1),
      axis = north.addScaledVector(up, -north.dot(up)).normalize(),
      a = out / p.length()
    return [
      Array.from({ length: 241 }, (_, i) =>
        p.clone().applyAxisAngle(axis, a + (i / 240) * (TAU - 2 * a)),
      ),
      [start(-1), up.clone().multiplyScalar(RADIUS - 50)],
    ]
  }
  // Viewing direction for a node: on the globe from outside, so that the globe is behind it.
  side(n) {
    if (this.order !== 'earth' || !(n.region || n.height) || n.near === 'moon') return null
    const up = n.goal.clone().normalize(),
      north = onEarth(90, 0, 1),
      south = north.addScaledVector(up, -north.dot(up)).negate().normalize()
    return up
      .clone()
      .multiplyScalar(0.62)
      .addScaledVector(south, 0.72)
      .addScaledVector(south.cross(up), 0.3)
      .normalize()
  }
  behind(p, eye) {
    // Whether the globe or the moon hides the point.
    if (this.moon.covers(eye, p)) return true
    if (this.earth.k < 0.5) return false
    const d = p.clone().sub(eye),
      t = -eye.dot(d) / d.lengthSq()
    return (
      t > 0 &&
      t < 1 &&
      eye.clone().addScaledVector(d, t).length() < (eye.length() < SEA ? FLOOR : SEA)
    )
  }
  // Nearest node on screen to a pixel position.
  pick(x, y, camera, w, h, reach = 16) {
    let best = null,
      d0 = reach
    const v = V()
    for (const n of this.nodes) {
      if (n.example && this.shown < 0.5) continue
      const d = this.at(n, v).distanceTo(camera.position)
      v.project(camera)
      if (v.z > 1) continue
      const px =
        Math.hypot(((v.x + 1) / 2) * w - x, ((1 - v.y) / 2) * h - y) -
        Math.min(260, ((n.size ?? 1) * UNIT * 1.7 * PX.value) / d)
      if (px < d0) {
        d0 = px
        best = n
      }
    }
    return best
  }
  near(eye, count, max, look = null) {
    // Nearest nodes with their distance; with look, nodes in that direction are preferred.
    const out = []
    let far = max
    const v = V()
    for (const n of this.nodes) {
      if (n.example && this.shown < 0.5) continue
      const d = this.at(n, v).distanceTo(eye),
        k = look && d < far && v.sub(eye).dot(look) < d * 0.35 ? d * 3 : d
      if (k < far) {
        out.push({ n, d, k })
        if (out.length > count * 4) {
          out.sort((a, b) => a.k - b.k)
          out.length = count
          far = out.at(-1).k
        }
      }
    }
    return out.sort((a, b) => a.k - b.k).slice(0, count)
  }
  update(dt, time, camera, height, links = true) {
    const u = this.points.material.uniforms
    if (this.T < 1) {
      this.T = Math.min(1, this.T + dt / 3.4)
      if (this.T >= 1) {
        for (const n of this.nodes) n.from = null
        this.fill()
      }
    }
    this.shown += (this.wantShown - this.shown) * Math.min(1, dt * 3)
    u.T.value = this.T
    u.time.value = time
    u.shown.value = this.shown
    this.earth.update(
      this.order === 'earth' ? clamp(this.T * 3 - 2, 0, 1) : 0,
      dt,
      time,
      camera,
      height,
    )
    if (this.earth.ready && !this.states) this.settle()
    const moon = MOONS[this.order]
    // It fades out before it changes its place with the order.
    if (this.moonK <= 0 && moon) this.moon.group.position.copy(moon)
    const there = !!moon && this.moon.group.position.equals(moon)
    this.moonK = clamp(this.moonK + (there ? dt : -dt) * 1.2, 0, 1)
    this.moon.update(this.moonK, dt, time, camera, this.earth.u.sun.value, this.level)
    for (const [k, s] of Object.entries(this.strands)) {
      const want = links && k === this.order ? this.shown * clamp(this.T * 3 - 2, 0, 1) : 0
      s.k += (want - s.k) * Math.min(1, dt * 4)
      s.mesh.visible = s.k > 0.01
      if (s.mesh.visible) {
        if (Math.abs(s.k - (s.was ?? -1)) > 0.004) {
          s.light(() => s.k)
          s.was = s.k
        }
        s.update(time, camera, height)
      }
    }
  }
}
const balls = new Map()
function seedBall(id, k) {
  if (!balls.has(id)) balls.set(id, inBall(seeded('ball' + id), 1))
  return balls.get(id).clone().multiplyScalar(k)
}
