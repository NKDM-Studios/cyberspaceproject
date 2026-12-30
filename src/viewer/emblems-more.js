// Six keepsakes among the emblems: book of stars, harp, bridge, moth, shell and hourglass.
// Units, axes and light controls are shared with the eight small worlds in emblems.js.
import * as THREE from 'three'
import {
  V,
  TAU,
  random,
  at,
  Parts,
  glow,
  lights,
  skin,
  tube,
  rock,
  sign,
  dim,
  lamp,
  windowLight,
} from './emblem-kit.js'

const { sin, cos, pow, PI } = Math
const ink = { color: '#102d40', rough: 0.32, metal: 0.36, grain: 0.32 }
const pearl = { color: '#accfdb', rough: 0.36, metal: 0.24, grain: 0.2 }
const wire = { color: '#a2e8fa', glow: 0.55, metal: 0.4, rough: 0.28 }
const dark = { color: '#081927', rough: 0.42, grain: 0.6 }
const tint = (color, k) => ({
  color: new THREE.Color(color).multiplyScalar(k),
  rough: 0.34,
  metal: 0.35,
})
const point = (p, x, y, z, r, look, scale = [1, 1, 1]) =>
  p.add(
    new THREE.SphereGeometry(r, dim(p.level, 20, 10, 6), dim(p.level, 12, 6, 4)),
    look,
    at(x, y, z, 0, 0, 0, scale),
  )
function strand(p, path, r, end, look, n = 30) {
  const fine = r >= 0.018
  tube(
    path,
    r,
    end,
    p,
    look,
    dim(p.level, fine ? 12 : 6, fine ? 8 : 4, fine ? 4 : 3),
    dim(p.level, n, Math.ceil(n * 0.56), Math.ceil(n * 0.26)),
  )
}
// A curved sheet between two edges. Keep endpoints and seams identical at each distance.
function surface(cols, rows, position) {
  const vertices = [],
    uv = [],
    indices = []
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows,
        a = j * (cols + 1) + i,
        b = a + cols + 1
      vertices.push(...position(u, v).toArray())
      uv.push(u, v)
      if (i < cols && j < rows) indices.push(a, a + 1, b, b, a + 1, b + 1)
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}
const steps = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n))
function finish(p, color, color2, where, power = 0.18) {
  const g = new THREE.Group()
  g.add(
    p.mesh({
      side: THREE.DoubleSide,
      lamps: [[...where, power]],
      lamp: color2,
      rim: color,
      rimPower: 0.46,
    }),
  )
  g.add(lamp(glow(color2, 0.92, 0.46, ...where)))
  return g
}

// An atlas open at the same constellation on both sides. A loose leaf lifts off the gutter.
function book({ color, color2, level, px }) {
  const p = new Parts(level),
    n = dim(level, 44, 24, 11),
    dots = []
  const page = (side, u, v, lift = 0) =>
    V(
      side * (0.012 + u * 0.821),
      -0.22 + 0.28 * u + 0.102 * sin(u * PI) + lift + 0.022 * u * sin(v * 4),
      (v - 0.5) * 1.04,
    )
  for (const side of [-1, 1]) {
    const edge = (u, v, h) => page(side, u, v, h)
    p.add(
      surface(n, 6, (u, v) => edge(u * 1.045, 1.07 * v - 0.035, -0.13)),
      ink,
    )
    p.add(
      surface(n, 7, (u, v) => edge(u, v, 0)),
      { ...pearl, metal: 0.02, rough: 0.68 },
    )
    for (const v of [0, 1]) {
      p.add(
        surface(n, 2, (u, t) => edge(u, v, -0.115 * t)),
        pearl,
      )
      strand(
        p,
        steps(12, (u) => edge(u * 1.04, v * 1.07 - 0.035, -0.13)),
        0.019,
        0.019,
        ink,
        22,
      )
      for (let k = 1; k < dim(level, 7, 4, 1); k++) {
        strand(
          p,
          steps(9, (u) => edge(u, v, -0.016 * k)),
          0.002,
          0.002,
          tint(color, 0.24),
          22,
        )
      }
    }
    p.add(
      surface(6, 1, (u, t) => edge(1, u, -0.115 * t)),
      pearl,
    )
    strand(
      p,
      steps(5, (v) => edge(1.04, v * 1.07 - 0.035, -0.13)),
      0.02,
      0.02,
      ink,
      14,
    )
    // Fine engraved rules and an inset star chart.
    for (let j = 0; j < 11; j++) {
      const row = 0.11 + 0.073 * j
      const len = j < 5 && side === -1 ? 0.29 : j % 4 === 3 ? 0.61 : 0.79
      p.add(
        surface(10, 1, (u, v) => edge(0.1 + len * u, row + 0.012 * v, 0.005)),
        tint(color, 0.18),
      )
    }
    for (const u of [0.065, 0.94])
      strand(p, [edge(u, 0.055, 0.006), edge(u, 0.945, 0.006)], 0.004, 0.004, ink, 2)
  }
  const map = (a, r) => page(-1, 0.66 + r * cos(a), 0.267 + 0.82 * r * sin(a), 0.008)
  for (const r of [0.17, 0.202])
    strand(
      p,
      steps(24, (t) => map(t * TAU, r)),
      0.005,
      0.005,
      ink,
      36,
    )
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8
    strand(p, [map(a, 0.006), map(a, i % 2 ? 0.1 : 0.172)], 0.017, 0.001, tint(color, 0.14), 3)
  }
  const leaf = new Parts(level)
  leaf.add(
    surface(n, 7, (u, v) => page(1, 0.91 * u, v, 0.37 * u + 0.02 * sin(6 * u))),
    { ...pearl, color: '#76a6b8' },
  )
  for (let i = 0; i < 10; i++)
    leaf.add(
      surface(10, 1, (u, v) => {
        const s = 0.095 + u * (i % 3 === 0 ? 0.51 : 0.69)
        return page(1, 0.91 * s, 0.12 + i * 0.08 + v * 0.011, 0.37 * s + 0.02 * sin(6 * s) + 0.006)
      }),
      ink,
    )
  const cord = [V(0, -0.2, -0.51), V(0, -0.19, 0.47), V(-0.02, -0.26, 0.56), V(-0.11, -0.47, 0.62)]
  strand(p, cord, 0.024, 0.016, tint(color, 0.65))
  const seal = cord.at(-1).toArray()
  point(p, ...seal, 0.058, windowLight(color2), [1, 1, 0.6])
  const moving = leaf.mesh({ side: THREE.DoubleSide, rim: color })
  const stars = [
    [-0.64, 0.43],
    [-0.46, 0.61],
    [-0.22, 0.49],
    [-0.07, 0.82],
    [0.11, 0.69],
    [0.35, 0.78],
  ]
  stars.forEach(([x, y], i) => {
    point(p, x, y, -0.21, 0.012, wire)
    dots.push([x, y, -0.21, 0.055, 1.6])
    if (i)
      dots.push(
        ...steps(15, (t) => [
          x + t * (stars[i - 1][0] - x),
          y + t * (stars[i - 1][1] - y),
          -0.21,
          0.012,
          0.58,
        ]),
      )
  })
  const g = finish(p, color, color2, seal, 0.075)
  g.add(moving, lights(dots, color, '#fff', px))
  g.rotation.set(0.58, -0.24, -0.1)
  g.motion = (t) => {
    moving.rotation.z = 0.055 * sin(t * 0.73)
  }
  return g
}

// Tensioned strings, tapered sound box and a scroll that curls back over the neck.
function harp({ color, color2, level }) {
  const p = new Parts(level)
  const neck = (t) => V(-0.54 + 1.08 * t, 0.73 - 0.6 * t - 0.165 * sin(2 * PI * t), 0)
  const foot = (t) => V(-0.54 + 1.08 * t, -0.74 + 0.87 * t, 0)
  const scroll = steps(25, (t) =>
    V(-0.512 - (0.157 - t * 0.128) * cos(7.3 * t), 0.767 + (0.157 - 0.128 * t) * sin(7.3 * t), 0),
  )
  strand(p, scroll, 0.062, 0.016, pearl, 52)
  point(p, ...scroll.at(-1).toArray(), 0.023, wire)
  point(p, ...neck(0).toArray(), 0.096, tint(color, 0.52))
  point(p, ...neck(1).toArray(), 0.063, pearl)
  point(p, -0.61, -0.82, 0, 0.17, ink, [1, 0.82, 1])
  strand(
    p,
    [foot(0), V(-0.64, -0.12, 0), V(-0.645, 0.46, 0), scroll[0]],
    0.085,
    0.065,
    tint(color, 0.38),
    44,
  )
  strand(p, [V(-0.665, 0.685, 0), neck(0)], 0.067, 0.08, tint(color, 0.46), 4)
  strand(p, steps(18, neck), 0.095, 0.057, tint(color, 0.52), 48)
  strand(
    p,
    steps(18, (t) => neck(t).add(V(0, 0.025, 0.077 - 0.04 * t))),
    0.011,
    0.009,
    wire,
    44,
  )
  strand(p, [V(-0.61, -0.82, 0), foot(0.4), foot(1)], 0.17, 0.055, ink, 38)
  strand(
    p,
    steps(10, (t) => foot(t).add(V(0, -0.015, 0.153 - 0.1 * t))),
    0.018,
    0.01,
    pearl,
    18,
  )
  const strings = dim(level, 16, 16, 6)
  for (let i = 1; i <= strings; i++) {
    const t = i / (strings + 2),
      a = foot(t),
      b = neck(t)
    strand(
      p,
      [a, b],
      level === 2 ? 0.013 : i % 4 ? 0.005 : 0.011,
      level === 2 ? 0.01 : 0.005,
      i % 4 ? wire : pearl,
      2,
    )
    if (level < 2) point(p, b.x, b.y, 0.084 - 0.033 * t, 0.018, wire)
  }
  for (const sign of [-1, 1]) {
    const path = [foot(0), V(-0.64, -0.12, 0), V(-0.63, 0.46, 0), scroll[0]]
    strand(
      p,
      path.map((q, i) => q.add(V(0, 0, sign * (0.084 - i * 0.007)))),
      0.012,
      0.008,
      wire,
      44,
    )
    strand(
      p,
      steps(25, (t) => foot(t).add(V(0, -0.072, sign * (0.131 - 0.109 * t)))),
      0.009,
      0.005,
      wire,
      30,
    )
  }
  for (let j = 0; j < 5; j++) {
    point(p, -0.44 + j * 0.086, -0.648 + j * 0.068, 0.156 - j * 0.009, 0.018, pearl)
  }
  const pin = [-0.28, -0.53, 0.13]
  point(p, ...pin, 0.059, windowLight(color2))
  const g = finish(p, color, color2, pin)
  const glint = glow(color, 0.72, 0.13, -0.06, 0, 0.036)
  g.add(glint)
  g.rotation.set(0.06, -0.26, -0.08)
  g.position.x = 0.08
  g.motion = (t) => {
    glint.position.y = -0.03 + 0.22 * sin(t * 0.94)
  }
  return g
}

// A single, unbroken span across the gap. Cables and the track share the same anchors.
function bridge({ color, color2, level, px }) {
  const p = new Parts(level),
    lightsAt = []
  const deck = (x) => -0.18 + 0.09 * (1 - x * x)
  const cable = (x) =>
    Math.abs(x) <= 0.55 ? 0.045 + 0.56 * (x / 0.55) ** 2 : 0.605 - (Math.abs(x) - 0.55) * 1.9
  for (const s of [-1, 1]) {
    p.add(
      rock(18 + s, dim(level, 15, 7, 2), 0.33),
      dark,
      at(s * 0.72, -0.39, 0, 0, 0, 0, [0.315, 0.26, 0.28]),
    )
    for (const z of [-0.12, 0.12]) {
      strand(p, [V(s * 0.56, -0.36, z), V(s * 0.55, 0.72, z)], 0.051, 0.024, tint(color, 0.53), 5)
      strand(
        p,
        steps(12, (t) => V(s * 0.55 * t, cable(0.55 * t), z)),
        0.014,
        0.018,
        wire,
        24,
      )
      strand(p, [V(s * 0.55, 0.605, z), V(s * 0.95, -0.155, z)], 0.018, 0.014, wire, 3)
      for (let i = 1; i <= 11; i++) {
        const x = s * i * 0.078
        strand(p, [V(x, deck(x), z), V(x, cable(x), z)], 0.005, 0.005, pearl, 2)
      }
    }
    p.add(new THREE.BoxGeometry(0.18, 0.104, 0.32), ink, at(s * 0.56, -0.34, 0))
    for (const y of [0.42, 0.6, -0.19])
      p.add(new THREE.BoxGeometry(0.066, 0.052, 0.26), ink, at(s * 0.55, y, 0))
    point(p, s * 0.55, 0.715, 0.12, 0.028, wire)
    strand(
      p,
      steps(12, (t) => V(1.86 * t - 0.93, deck(1.86 * t - 0.93), s * 0.116)),
      0.02,
      0.02,
      pearl,
      28,
    )
  }
  p.add(
    surface(36, 1, (u, v) => V(1.9 * u - 0.95, deck(1.9 * u - 0.95), 0.23 * (v - 0.5))),
    ink,
  )
  for (let i = -22; i <= 22; i++) lightsAt.push([i * 0.04, deck(i * 0.04) + 0.03, 0.08, 0.024, 1])
  const lampAt = [0, -0.21, 0.12]
  strand(p, [V(0, -0.08, 0.12), V(...lampAt)], 0.008, 0.008, ink, 2)
  point(p, ...lampAt, 0.042, windowLight(color2))
  const g = finish(p, color, color2, lampAt)
  const mist = lights(lightsAt, color, '#fff', px)
  g.add(mist)
  g.rotation.set(0.05, 0.32, 0.045)
  g.motion = (t) => {
    mist.position.x = 0.016 * sin(t * 0.67)
  }
  return g
}

// Night moth. Its lacquered wings are radial fans with a scalloped edge and raised veins.
function moth({ color, color2, level, px }) {
  const p = new Parts(level)
  const pin = [0, 0.12, 0.065]
  point(p, 0, -0.07, 0, 0.071, ink, [1, 5.2, 1])
  point(p, 0, 0.25, 0, 0.074, pearl)
  point(p, ...pin, 0.048, windowLight(color2))
  for (const s of [-1, 1])
    strand(
      p,
      [V(0, 0.26, 0), V(0.085 * s, 0.425, 0.04), V(0.23 * s, 0.55, 0.035)],
      0.014,
      0.004,
      wire,
      14,
    )
  const g = finish(p, color, color2, pin, 0.1)
  const wings = []
  for (const s of [-1, 1]) {
    const w = new Parts(level),
      flecks = [],
      rand = random('moth')
    for (const upper of [true, false]) {
      const curve = new THREE.CatmullRomCurve3(
        (upper
          ? [
              [0.08, 0.24],
              [0.4, 0.51],
              [0.92, 0.69],
              [0.855, 0.36],
              [0.73, 0.085],
              [0.57, -0.035],
              [0.12, -0.14],
            ]
          : [
              [0.06, -0.01],
              [0.64, -0.02],
              [0.68, -0.23],
              [0.5, -0.45],
              [0.29, -0.76],
              [0.2, -0.42],
              [0.06, -0.24],
            ]
        ).map(([x, y]) => V(x * s, y, -0.19 * x * x + (upper ? 0.05 : -0.01))),
      )
      function wing(u, v) {
        const a = curve.getPoint(u)
        a.x += s * 0.014 * sin(18 * PI * u)
        const q = V(0.036 * s, upper ? 0.11 : -0.125, 0).lerp(a, v)
        q.z += 0.09 * sin(PI * v) * (1 - 0.16 * cos(PI * 18 * u))
        return q
      }
      const cols = dim(level, 90, 54, 27),
        rows = dim(level, 22, 12, 4)
      const geo = surface(cols, rows, wing)
      const dye = new THREE.Color(color),
        base = new THREE.Color('#10263c')
      w.add(geo, {
        rough: 0.42,
        grain: 0.3,
        glow: 0.21,
        paint(c, x, y) {
          const radius = Math.hypot(x, y),
            k = 0.45 - 0.29 * cos(9 * radius + (upper ? 0 : 1.8))
          return c.copy(base).lerp(dye, k * (0.72 + 0.22 * cos(11 * x + 5 * y)))
        },
      })
      strand(
        w,
        steps(27, (t) => wing(t, 1)),
        0.011,
        0.008,
        wire,
        64,
      )
      for (let j = 1; j <= 8; j++) {
        const u = j / 9
        strand(
          w,
          steps(8, (t) => wing(u, t)),
          0.009,
          0.003,
          ink,
          12,
        )
        for (let k = 0; k < 15; k++)
          flecks.push([
            ...wing(u + rand() * 0.06, 0.81 + rand() * 0.14)
              .add(V(0, 0, 0.008))
              .toArray(),
            0.015,
            0.75,
          ])
      }
      const eye = wing(upper ? 0.45 : 0.51, 0.68)
      const radius = upper ? 0.105 : 0.069
      point(w, eye.x, eye.y, eye.z, radius, ink, [1, 1, 0.43])
      point(w, eye.x, eye.y, eye.z + 0.018, radius * 0.58, wire, [1, 1, 0.58])
    }
    const half = w.mesh({ side: THREE.DoubleSide, rim: color, rimPower: 0.35 })
    half.add(lights(flecks, color, '#fff', px))
    g.add(half)
    wings.push(half)
  }
  g.rotation.set(-0.02, 0.18, 0.12)
  g.motion = (t) => {
    wings[0].rotation.y = -0.095 * sin(1.05 * t)
    wings[1].rotation.y = -wings[0].rotation.y
  }
  return g
}

// A cut shell. Chambers widen logarithmically and end in a deep open lip around the pearl.
function shell({ color, color2, level }) {
  const p = new Parts(level),
    turns = 2.34 * TAU,
    n = dim(level, 210, 126, 60)
  const shellPoint = (u, v) => {
    const a = (u - 1) * turns - 0.86,
      r = 1.02 * Math.exp((u - 1) * 2.87)
    const w = r * (0.305 + 0.695 * v)
    return V(cos(a) * w, sin(a) * w + 0.09, r * 0.28 * sin(PI * v))
  }
  const shade = new THREE.Color(color)
  const shellLook = {
    rough: 0.23,
    metal: 0.43,
    grain: 0.18,
    paint: (c, x, y, z) => c.copy(shade).multiplyScalar(0.09 + 2.8 * Math.abs(z)),
  }
  for (const side of [-1, 1])
    p.add(
      surface(n, dim(level, 35, 14, 5), (u, v) => {
        const pt = shellPoint(u, v)
        pt.z *= side
        return pt
      }),
      shellLook,
    )
  strand(
    p,
    steps(130, (t) => shellPoint(t, 1)),
    0.004,
    0.023,
    wire,
    180,
  )
  for (let i = 0; i <= 33; i++) {
    const u = 1 - i / 34
    const radius = i ? 0.013 * pow(u, 1.5) : 0.032
    strand(
      p,
      steps(12, (t) => shellPoint(u - 0.012 * sin(t * PI), t)),
      radius,
      radius * 0.66,
      i % 4 ? pearl : wire,
      15,
    )
  }
  const core = shellPoint(0.965, 0.6).toArray()
  core[2] += 0.024
  point(p, ...core, 0.112, windowLight(color2, 1.4))
  const g = finish(p, color, color2, core)
  g.rotation.set(0.08, -0.22, 0.37)
  g.position.x = -0.12
  g.motion = (t) => {
    g.rotation.y = -0.22 + 0.08 * sin(t * 0.54)
  }
  return g
}

// The glass rests on three bowed stays. Cool grains pass through a lit collar.
function hourglass({ color, color2, level, px }) {
  const p = new Parts(level),
    rand = random('sand')
  const n = dim(level, 88, 52, 24),
    rows = dim(level, 34, 16, 8)
  const bowl = (t) => 0.035 + 0.442 * (0.5 - 0.5 * cos(PI * pow(t, 0.75)))
  const panes = []
  for (const s of [-1, 1]) {
    const vessel = surface(n, rows, (u, v) =>
      V(bowl(v) * cos(u * TAU), s * v * 0.75, bowl(v) * sin(u * TAU)),
    )
    panes.push(skin(vessel, color, { power: 0.68, base: 0.04, sharp: 2.5, lines: 18 }))
    p.add(new THREE.CylinderGeometry(0.568, 0.568, 0.097, n), ink, at(0, s * 0.795, 0))
    p.add(
      new THREE.TorusGeometry(0.56, 0.015, dim(level, 10, 5, 3), n),
      wire,
      at(0, s * 0.8, 0, PI / 2),
    )
    p.add(new THREE.CylinderGeometry(0.45, 0.45, 0.05, n), tint(color, 0.28), at(0, s * 0.865, 0))
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + 0.44
    strand(
      p,
      steps(18, (t) =>
        V(
          0.514 * cos(a + 0.28 * sin(PI * t)),
          1.56 * t - 0.78,
          0.514 * sin(a + 0.28 * sin(PI * t)),
        ),
      ),
      0.025,
      0.025,
      pearl,
      28,
    )
  }
  const sand = { ...tint(color, 0.53), glow: 0.48, grain: 0.84 }
  p.add(
    surface(n, rows, (u, v) =>
      V(bowl(0.63 * v) * 0.98 * cos(TAU * u), v * 0.472, bowl(0.63 * v) * 0.98 * sin(TAU * u)),
    ),
    sand,
  )
  p.add(new THREE.CircleGeometry(bowl(0.63) * 0.98, n), sand, at(0, 0.472, 0, -PI / 2))
  p.add(new THREE.ConeGeometry(0.43, 0.28, n), sand, at(0, -0.61, 0))
  const collar = [0, 0, 0.047]
  p.add(
    new THREE.TorusGeometry(0.058, 0.025, 5, dim(level, 48, 28, 12)),
    windowLight(color2),
    at(0, 0, 0, PI / 2),
  )
  const g = finish(p, color, color2, collar, 0.1)
  const stream = lights(
    steps(120, (t) => [
      (rand() - 0.5) * 0.022,
      -0.485 * t,
      (rand() - 0.5) * 0.022,
      0.012,
      0.38 + rand(),
    ]),
    color,
    '#fff',
    px,
    'sand',
  )
  g.add(...panes, stream)
  g.rotation.set(-0.11, 0, -0.14)
  g.motion = (t) => {
    g.rotation.y = 0.085 * sin(0.64 * t)
  }
  return g
}

export const MORE = Object.fromEntries(
  Object.entries({ book, harp, bridge, moth, shell, hourglass }).map(([name, build]) => [
    name,
    sign(build),
  ]),
)
