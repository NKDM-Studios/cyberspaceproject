// Builds the geometry of plan.js: levels, houses, towers, streets, ramps, spire and gardens.
// One merged mesh with one material; "kind" tells the shader what a surface is. Trees are a second,
// instanced mesh.
import * as THREE from 'three'
import { seeded, V, TAU } from './base.js'
import {
  LEVELS,
  HULL,
  HALF,
  PLINTH,
  SLAB,
  ROOM,
  HEART,
  AVENUES,
  dir,
  gap,
  roof,
  faces,
  sectors,
} from './plan.js'

const IVORY = 0,
  GOLD = 1,
  LIGHT = 2,
  TOWER = 3,
  CRYSTAL = 4,
  ROAD = 5,
  DECK = 6,
  UNDER = 7,
  GARDEN = 8,
  WATER = 9,
  clamp = THREE.MathUtils.clamp,
  TURN = TAU / AVENUES

export class Builder {
  constructor() {
    this.p = []
    this.n = []
    this.u = []
    this.i = []
    this.index = []
  }
  at(p, n, u, v, info) {
    this.p.push(p.x, p.y, p.z)
    this.n.push(n.x, n.y, n.z)
    this.u.push(u, v)
    this.i.push(...info)
    return this.p.length / 3 - 1
  }
  // A surface over a grid of points; normals come from the grid and are turned towards "out".
  grid(nu, nv, point, info, { uv = (u, v) => [u, v], out, flat = false } = {}) {
    const P = []
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(point(i / nu, j / nv))
    const w = nu + 1,
      get = (i, j) => P[j * w + i],
      a = V(),
      b = V(),
      n = V()
    if (flat) {
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const q = [get(i, j), get(i + 1, j), get(i + 1, j + 1), get(i, j + 1)]
          n.crossVectors(a.subVectors(q[2], q[0]), b.subVectors(q[3], q[1])).normalize()
          if (out && n.dot(out(q[0].clone().add(q[2]).multiplyScalar(0.5))) < 0) n.negate()
          const k = [
            [i, j],
            [i + 1, j],
            [i + 1, j + 1],
            [i, j + 1],
          ].map(([x, y], c) => this.at(q[c], n, ...uv(x / nu, y / nv), info))
          this.index.push(k[0], k[1], k[2], k[0], k[2], k[3])
        }
      return this
    }
    const base = this.p.length / 3,
      loop =
        get(0, 0).distanceTo(get(nu, 0)) < 1e-3 &&
        get(0, nv >> 1).distanceTo(get(nu, nv >> 1)) < 1e-3
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const p = get(i, j),
          l = i ? get(i - 1, j) : loop ? get(nu - 1, j) : p,
          r = i < nu ? get(i + 1, j) : loop ? get(1, j) : p
        a.subVectors(r, l)
        b.subVectors(get(i, Math.min(nv, j + 1)), get(i, Math.max(0, j - 1)))
        n.crossVectors(a, b)
        if (n.lengthSq() < 1e-9) n.set(0, 1, 0)
        n.normalize()
        if (out && n.dot(out(p)) < 0) n.negate()
        this.at(p, n, ...uv(i / nu, j / nv), info)
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = base + j * w + i
        this.index.push(k, k + 1, k + w + 1, k, k + w + 1, k + w)
      }
    return this
  }
  // A profile [radius, height] swept around the axis from angle a to angle b.
  sweep(profile, a, b, info, { steps, out, scale = 1 } = {}) {
    const len = [0]
    for (let i = 1; i < profile.length; i++)
      len.push(
        len[i - 1] +
          Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]),
      )
    const mid = profile.reduce((s, p) => s + p[0], 0) / profile.length,
      n = profile.length - 1
    return this.grid(
      steps ?? Math.max(2, Math.round(((b - a) * mid) / 34)),
      n,
      (u, v) => {
        const [r, y] = profile[Math.round(v * n)]
        return dir(a + (b - a) * u, r, y)
      },
      info,
      {
        flat: false,
        uv: (u, v) => [(a + (b - a) * u) * mid * scale, len[Math.round(v * n)] * scale],
        out: out ?? ((p) => V(0, 1, 0)),
      },
    )
  }
  // A ribbon along points; half is half of its width.
  ribbon(points, half, info, { up = V(0, 1, 0), closed = false } = {}) {
    let s = 0
    const n = points.length - 1,
      S = points.map((p, i) => (i ? (s += p.distanceTo(points[i - 1])) : 0)),
      side = (i) => {
        const t = V().subVectors(points[Math.min(n, i + 1)], points[Math.max(0, i - 1)])
        if (closed && (i === 0 || i === n)) t.subVectors(points[1], points[n - 1])
        return t.cross(up).normalize()
      }
    return this.grid(
      n,
      1,
      (u, v) => {
        const i = Math.round(u * n)
        return points[i].clone().addScaledVector(side(i), (v * 2 - 1) * half)
      },
      info,
      { uv: (u, v) => [S[Math.round(u * n)], v * 2 - 1], out: () => up },
    )
  }
  add(g, info, m) {
    const q = g.index ? g.toNonIndexed() : g
    if (m) q.applyMatrix4(m)
    const p = q.attributes.position,
      n = q.attributes.normal,
      u = q.attributes.uv,
      base = this.p.length / 3
    for (let i = 0; i < p.count; i++) {
      this.at(
        { x: p.getX(i), y: p.getY(i), z: p.getZ(i) },
        { x: n.getX(i), y: n.getY(i), z: n.getZ(i) },
        u.getX(i),
        u.getY(i),
        info,
      )
      this.index.push(base + i)
    }
    return this
  }
  geometry() {
    const g = new THREE.BufferGeometry(),
      f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n)
    return g
      .setAttribute('position', f(this.p, 3))
      .setAttribute('normal', f(this.n, 3))
      .setAttribute('uv', f(this.u, 2))
      .setAttribute('info', f(this.i, 4))
      .setIndex(this.index)
  }
}

// Towers: four shapes with variations.
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
function tower(B, t) {
  const c = dir(t.a, t.r, t.y),
    up = Math.sign(t.h),
    H = Math.abs(t.h),
    R = t.wide,
    r = seeded('tower' + t.seed),
    ribs = 6 + Math.floor(r() * 4),
    turn = r() * TAU,
    top = V(c.x, c.y + t.h, c.z),
    side = (p) => V(p.x - c.x, up * R * 0.15, p.z - c.z),
    info = [TOWER, t.seed, H, ribs]
  const skin = (
    radius,
    y0,
    y1,
    { twist = 0, section = () => 1, rows = 22, cols = 40, i = info } = {},
  ) =>
    B.grid(
      cols,
      rows,
      (u, v) => {
        const y = y0 + (y1 - y0) * v,
          a = u * TAU,
          f = y / H,
          q = radius(f) * section(a, f)
        return V(
          c.x + Math.sin(a + turn + twist * f) * q,
          c.y + up * y,
          c.z + Math.cos(a + turn + twist * f) * q,
        )
      },
      i,
      { uv: (u, v) => [u, y0 + (y1 - y0) * v], out: side },
    )
  const ring = (y, rad, tube, i = [GOLD, 0, 0, 0]) =>
    B.add(
      new THREE.TorusGeometry(rad, tube, 6, 36)
        .rotateX(Math.PI / 2)
        .translate(c.x, c.y + up * y, c.z),
      i,
    )
  const needle = (y, len, w = 3.2) => {
    B.add(
      new THREE.CylinderGeometry(0.4, w, len, 8, 1)
        .applyMatrix4(new THREE.Matrix4().makeScale(1, up, 1))
        .translate(c.x, c.y + up * (y + len / 2), c.z),
      [GOLD, 0, 0, 0],
    )
    B.add(new THREE.SphereGeometry(w * 1.1, 10, 8).translate(c.x, c.y + up * (y + len), c.z), [
      LIGHT,
      t.seed,
      1.6,
      0,
    ])
  }
  const crystal = (y, rad, len) =>
    B.grid(
      8,
      3,
      (u, v) => {
        const k = [1, 1.16, 0.62, 0.0][Math.round(v * 3)],
          h = [0, 0.2, 0.62, 1][Math.round(v * 3)],
          a = u * TAU
        return V(
          c.x + Math.sin(a + turn) * rad * k,
          c.y + up * (y + h * len),
          c.z + Math.cos(a + turn) * rad * k,
        )
      },
      [CRYSTAL, t.seed, len, 0],
      { flat: true, out: side },
    )
  if (t.style === 0) {
    // Petal: narrow base, wider middle, closed tip.
    const flatness = 0.16 + r() * 0.16
    skin(
      (f) =>
        R *
          (0.78 + 0.34 * Math.sin(Math.PI * Math.min(1, f * 1.25))) *
          Math.pow(Math.max(0, 1 - smooth(0.42, 1.0, f)), 0.72) +
        0.6,
      0,
      H,
      { rows: 30, section: (a) => 1 + flatness * Math.cos(2 * a) },
    )
    needle(H * 0.985, H * 0.1)
  } else if (t.style === 1) {
    // Crystal on a stepped shaft.
    const s = 0.62 + r() * 0.12
    skin(() => R * 0.98, 0, H * s, { rows: 10, section: (a) => 0.93 + 0.07 * Math.cos(8 * a) })
    ring(H * s, R * 0.99, 2.4)
    skin(() => R * 0.8, H * s, H * 0.8, { rows: 4 })
    ring(H * 0.8, R * 0.82, 2)
    crystal(H * 0.8, R * 0.7, H * 0.2)
  } else if (t.style === 2) {
    // Twisted like a rope.
    const twist = (r() < 0.5 ? -1 : 1) * (1.3 + r() * 1.5),
      k = 3 + Math.floor(r() * 2)
    skin((f) => R * (1.04 - 0.44 * f), 0, H * 0.94, {
      twist,
      rows: 36,
      cols: 48,
      section: (a) => 1 - 0.13 + 0.13 * Math.cos(k * a),
    })
    ring(H * 0.94, R * 0.5, 2.2)
    crystal(H * 0.94, R * 0.42, H * 0.12)
  } else {
    // Shaft with round terraces.
    skin((f) => R * (0.56 - 0.16 * f), 0, H * 0.9, { rows: 16 })
    const n = 3 + Math.floor(r() * 2)
    for (let i = 0; i < n; i++) {
      const y = H * (0.3 + (0.56 * (i + r() * 0.35)) / n),
        w = R * (1.42 - 0.62 * (i / n)) * (0.85 + r() * 0.3),
        h = 9 + r() * 8
      B.grid(
        40,
        6,
        (u, v) => {
          const a = u * TAU,
            [k, q] = [
              [0.42, -1.5],
              [0.86, -0.5],
              [1, 0],
              [1, 0.55],
              [0.93, 0.62],
              [0.9, 0.5],
              [0.3, 0.5],
            ][Math.round(v * 6)]
          return V(
            c.x + Math.sin(a) * w * k,
            c.y + up * (y + q * h * 1.4),
            c.z + Math.cos(a) * w * k,
          )
        },
        [IVORY, t.seed, 0, 0],
        {
          uv: (u, v) => [u * TAU * w, v * 40],
          out: (p) => V(p.x - c.x, (p.y - c.y - up * y) * 4, p.z - c.z),
        },
      )
      ring(y + h * 0.4, w * 1.005, 1.7, [LIGHT, t.seed < 0.45 ? 2 : 0, 1.15, 0])
    }
    needle(H * 0.9, H * 0.2, 5)
  }
  for (const q of [
    [1.12, 9],
    [1.3, 3],
  ])
    B.add(
      new THREE.CylinderGeometry(R * q[0], R * (q[0] + 0.1), q[1], 40).translate(
        c.x,
        c.y + (up * q[1]) / 2,
        c.z,
      ),
      [IVORY, t.seed, 0, 0],
    )
  return top
}

export function skyline(plan, ramps) {
  const B = new Builder(),
    spots = [],
    rnd = seeded('gardens'),
    circle = (r, y, n = 200) => Array.from({ length: n + 1 }, (_, i) => dir((TAU * i) / n, r, y))
  // Levels.
  for (const l of LEVELS) {
    const y = l.y,
      [a, b] = [l.inner, l.outer]
    B.sweep(
      [
        [a, y],
        [(a * 2 + b) / 3, y],
        [(a + b * 2) / 3, y],
        [b, y],
      ],
      0,
      TAU,
      [DECK, l.no, a, b],
      { steps: 200 },
    )
    B.sweep(
      [
        [a, y - SLAB],
        [(a + b) / 2, y - SLAB - 5],
        [b, y - SLAB],
      ],
      0,
      TAU,
      [UNDER, l.no, a, b],
      { steps: 200, out: () => V(0, -1, 0) },
    )
    for (const [r, s] of [
      [a, -1],
      [b, 1],
    ]) {
      B.sweep(
        Array.from({ length: 9 }, (_, i) => {
          const w = (Math.PI * i) / 8
          return [r + s * Math.sin(w) * 13, y - SLAB / 2 + (Math.cos(w) * SLAB) / 2]
        }),
        0,
        TAU,
        [IVORY, l.no / 10, 0, 0],
        { steps: 200, out: (p) => dir(Math.atan2(p.x, p.z), s, (p.y - y + SLAB / 2) / 15) },
      )
      B.add(
        new THREE.TorusGeometry(r + s * 13, 2.3, 6, 260)
          .rotateX(Math.PI / 2)
          .translate(0, y - SLAB / 2, 0),
        [LIGHT, s < 0 ? 2 : 0, 1.25, 0],
      )
      B.add(
        new THREE.TorusGeometry(r + s * 5, 1.1, 5, 220)
          .rotateX(Math.PI / 2)
          .translate(0, y + 15, 0),
        [GOLD, 0, 0, 0],
      )
    }
    for (const r of l.streets)
      B.ribbon(circle(r, y + 1.4), l.no === 3 ? 44 : 34, [ROAD, r, l.no === 3 ? 44 : 34, 0], {
        closed: true,
      })
  }
  // Avenues from the gates to the centre; the four between them cross the levels.
  for (let k = 0; k < AVENUES; k++) {
    const a = k * TURN,
      line = (r0, r1, y, n = 24) =>
        Array.from({ length: n + 1 }, (_, i) => dir(a, r0 + ((r1 - r0) * i) / n, y)),
      main = k % 2 === 0
    if (main) {
      const w = 58,
        y = 2.6
      B.ribbon(line(HULL * 0.985, HEART.plaza - 24, y, 60), w, [ROAD, k, w, 1])
      const s = V(Math.cos(a), 0, -Math.sin(a))
      for (const [r0, r1] of [
        [HULL * 0.985, LEVELS[2].outer],
        [LEVELS[2].inner, HEART.plaza],
      ])
        for (const q of [-1, 1]) {
          B.ribbon(
            line(r0, r1, y - 0.4, 6).map((p) => p.addScaledVector(s, q * (w + 10))),
            11,
            [IVORY, 0.3, 0, 0],
          )
          B.ribbon(
            line(r0, r1, y - 16, 6).map((p) => p.addScaledVector(s, q * (w + 21))),
            16,
            [IVORY, 0.3, 0, 0],
            { up: s.clone().multiplyScalar(q) },
          )
          B.ribbon(
            line(r0, r1, y - 8, 6).map((p) => p.addScaledVector(s, q * (w + 21.6))),
            1.8,
            [LIGHT, 0, 1.2, 0],
            { up: s.clone().multiplyScalar(q) },
          )
        }
      for (const [r0, r1] of [
        [HULL * 0.985, LEVELS[2].outer],
        [LEVELS[2].inner, HEART.plaza],
      ])
        B.ribbon(line(r0, r1, y - 32, 6), w + 21, [UNDER, k, 0, 0], { up: V(0, -1, 0) })
    }
    for (const l of LEVELS)
      if (!(main && l.no === 3))
        B.ribbon(line(l.outer - 8, l.inner + 8, l.y + 2.2), 26, [ROAD, k + 9, 26, 1])
  }
  for (const r of ramps) {
    const curve = new THREE.CatmullRomCurve3(r.points),
      pts = curve.getSpacedPoints(Math.round(curve.getLength() / 16)),
      n = pts.length - 1
    B.ribbon(pts, r.half, [ROAD, r.points[0].x, r.half, 0])
    B.ribbon(
      pts.map((p) => p.clone().setY(p.y - 7)),
      r.half + 3,
      [IVORY, 0.6, 0, 0],
      { up: V(0, -1, 0) },
    )
    for (const q of [-1, 1]) {
      const side = pts.map((p, i) => {
        const t = V()
          .subVectors(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)])
          .setY(0)
          .normalize()
        return p
          .clone()
          .addScaledVector(V(-t.z, 0, t.x), q * (r.half + 3))
          .setY(p.y - 1)
      })
      B.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(side), pts.length, 3.4, 6), [
        q > 0 ? IVORY : IVORY,
        0.4,
        0,
        0,
      ])
      B.add(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(side.map((p) => p.clone().setY(p.y + 4))),
          pts.length,
          0.9,
          5,
        ),
        [LIGHT, 0, 1.2, 0],
      )
    }
  }
  // Houses along the streets: plinth, piers, cornice, roof garden and gables. The offices are added
  // by city.js.
  for (const s of sectors) {
    const y = s.level.y,
      top = y + PLINTH + s.storeys * ROOM.h,
      [i, o] = [s.mid - HALF, s.mid + HALF],
      a = s.from,
      b = s.to,
      far = (r, k) => dir(k, r)
    for (const q of [1, -1]) {
      const r = s.mid + q * HALF,
        outward = (p) => dir(Math.atan2(p.x, p.z), q)
      B.sweep(
        [
          [r + q * 12, y],
          [r + q * 12, y + PLINTH - 2],
          [r + q * 9, y + PLINTH],
          [r - q * 4, y + PLINTH],
        ],
        a,
        b,
        [IVORY, 0.2, 0, 0],
        { out: (p) => dir(Math.atan2(p.x, p.z), q, 0.6) },
      )
      B.sweep(
        [
          [r - q * 4, top],
          [r + q * 16, top + 1],
          [r + q * 21, top + 5],
          [r + q * 21, top + 11],
          [r + q * 15, top + 16],
          [r - q * 6, top + 16],
        ],
        a,
        b,
        [IVORY, 0.7, 0, 0],
        { out: (p) => dir(Math.atan2(p.x, p.z), q, p.y > top + 9 ? 1 : -0.8) },
      )
      B.sweep(
        [
          [r + q * 21.6, top + 6.4],
          [r + q * 21.6, top + 9.6],
        ],
        a,
        b,
        [LIGHT, 0, 1.35, 0],
        { out: outward },
      )
      for (let f = 1; f < s.storeys; f++)
        B.sweep(
          [
            [r + q * 1, top - f * ROOM.h - 3.4],
            [r + q * 9, top - f * ROOM.h - 2],
            [r + q * 9, top - f * ROOM.h + 2],
            [r + q * 1, top - f * ROOM.h + 3.4],
          ],
          a,
          b,
          [GOLD, 0, 0, 0],
          { out: outward },
        )
    }
    B.sweep(
      [
        [i + 6, top + 16],
        [s.mid, top + 16],
        [o - 6, top + 16],
      ],
      a,
      b,
      [GARDEN, s.s + s.mid, i, o],
    )
    for (const [k, q] of [
      [a, -1],
      [b, 1],
    ]) {
      // Gables: tall windows between light piers.
      const n = dir(k + (q * Math.PI) / 2),
        P = (u, v) =>
          far(i + 4 + (2 * HALF - 8) * u, k)
            .add(V(0, y + (top + 16 - y) * v, 0))
            .addScaledVector(n, 1)
      B.grid(12, 6, P, [TOWER, 0.31 + s.s / 40, top - y, 5], {
        uv: (u, v) => [u, v * (top + 16 - y)],
        out: () => n,
      })
      for (const u of [0, 1])
        B.add(
          new THREE.CylinderGeometry(15, 15, top + 22 - y, 20).translate(0, (top + 22 + y) / 2, 0),
          [IVORY, 0.9, 0, 0],
          new THREE.Matrix4().makeTranslation(...far(i + 2 + (2 * HALF - 4) * u, k).toArray()),
        )
      for (const u of [0, 1])
        B.add(
          new THREE.SphereGeometry(15, 20, 10, 0, TAU, 0, Math.PI / 2).translate(0, top + 22, 0),
          [GOLD, 0, 0, 0],
          new THREE.Matrix4().makeTranslation(...far(i + 2 + (2 * HALF - 4) * u, k).toArray()),
        )
    }
    for (let g = 0; g < 7; g++)
      if (!(s.level.no >= 4 || s.row === 0) || rnd() < 0.8)
        spots.push([
          dir(
            a + ((b - a) * (g + 0.2 + rnd() * 0.6)) / 7,
            s.mid + (rnd() < 0.5 ? -1 : 1) * (62 + rnd() * 40),
            top + 16,
          ),
          0.55 + rnd() * 0.5,
        ])
  }
  for (const f of faces) {
    // Piers between the offices.
    const h = f.storeys * ROOM.h,
      y = f.level.y + PLINTH
    for (let c = 0; c <= f.count; c++) {
      const a = f.from + c * f.step,
        m = new THREE.Matrix4()
          .makeRotationY(f.side > 0 ? a : a + Math.PI)
          .setPosition(dir(a, f.r / Math.cos(f.step / 2), y))
      B.add(new THREE.BoxGeometry(7, h, 17).translate(0, h / 2, 3), [IVORY, 0.5, 0, 0], m)
      B.add(
        new THREE.BoxGeometry(1.5, h - 10, 0.8).translate(0, h / 2, 11.8),
        [LIGHT, 0, 0.8, 0],
        m,
      )
    }
  }
  // Centre: a square of still water around the heart, supporting ribs, and the spire above and
  // below.
  B.sweep(
    [
      [HEART.r + 46, 0],
      [HEART.r + 60, 0],
      [HEART.plaza - 90, 0],
    ],
    0,
    TAU,
    [WATER, 0, 0, 0],
    { steps: 160 },
  )
  B.sweep(
    [
      [HEART.plaza - 90, 0],
      [HEART.plaza - 88, 4],
      [HEART.plaza, 4],
    ],
    0,
    TAU,
    [DECK, 0, HEART.plaza - 90, HEART.plaza],
    { steps: 160 },
  )
  B.sweep(
    [
      [HEART.r + 34, -SLAB],
      [HEART.plaza, -SLAB],
    ],
    0,
    TAU,
    [UNDER, 0, HEART.r, HEART.plaza],
    { steps: 160, out: () => V(0, -1, 0) },
  )
  for (const [r, s] of [
    [HEART.r + 34, -1],
    [HEART.plaza, 1],
  ]) {
    B.sweep(
      Array.from({ length: 7 }, (_, i) => {
        const w = (Math.PI * i) / 6
        return [r + s * Math.sin(w) * 12, -SLAB / 2 + 2 + Math.cos(w) * (SLAB / 2 + 2)]
      }),
      0,
      TAU,
      [IVORY, 0, 0, 0],
      { steps: 160, out: (p) => dir(Math.atan2(p.x, p.z), s) },
    )
    B.add(
      new THREE.TorusGeometry(r + s * 12, 2.4, 6, 200).rotateX(Math.PI / 2).translate(0, -12, 0),
      [LIGHT, 2, 1.3, 0],
    )
  }
  const spire = (y0, y1, wide) => {
    const up = Math.sign(y1 - y0),
      H = Math.abs(y1 - y0)
    B.grid(
      48,
      40,
      (u, v) => {
        const r =
          wide *
          (0.3 + 0.7 * Math.pow(Math.max(0, 1 - v), 1.7)) *
          (1 - smooth(0.82, 1, v) * 0.96) *
          (1 + 0.1 * Math.cos(6 * u * TAU + v * 4))
        return dir(u * TAU, r, y0 + up * H * v)
      },
      [TOWER, 0.77, H, 6],
      { uv: (u, v) => [u + (v * 4) / (6 * TAU), v * H], out: (p) => dir(Math.atan2(p.x, p.z), 1) },
    )
    for (const [t, w] of [
      [0.2, 1.5],
      [0.42, 1.12],
      [0.6, 0.8],
      [0.74, 0.52],
    ]) {
      const y = y0 + up * H * t,
        r = wide * w
      B.grid(
        64,
        6,
        (u, v) => {
          const [k, q] = [
            [0.25, -20],
            [0.8, -9],
            [1, 0],
            [1, 9],
            [0.95, 11],
            [0.93, 8],
            [0.2, 8],
          ][Math.round(v * 6)]
          return dir(u * TAU, r * k, y + up * q)
        },
        [IVORY, 0.1, 0, 0],
        {
          uv: (u, v) => [u * TAU * r, v * 60],
          out: (p) => dir(Math.atan2(p.x, p.z), 1, (p.y - y) / 8),
        },
      )
      B.add(
        new THREE.TorusGeometry(r * 1.005, 2.8, 6, 90)
          .rotateX(Math.PI / 2)
          .translate(0, y + up * 4, 0),
        [LIGHT, 0, 1.5, 0],
      )
    }
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * TAU) / 6,
        c = new THREE.CatmullRomCurve3(
          [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
            const w = (t * Math.PI) / 2
            return dir(
              a + up * t * 0.5,
              (HEART.r + 12) * Math.cos(w * 0.86) + 4,
              HEART.y + up * (HEART.r + 12) * Math.sin(w * 0.94),
            )
          }),
        )
      B.add(new THREE.TubeGeometry(c, 40, 7, 8), [GOLD, 0, 0, 0])
    }
  }
  spire(HEART.y + HEART.r - 8, 2180, 104)
  spire(HEART.y - HEART.r + 8, -1980, 92)
  for (const t of plan) tower(B, t)
  // Tree positions: along the avenues, on the inner ring of the main level and around the water.
  for (let k = 0; k < AVENUES; k += 2)
    for (const q of [-1, 1])
      for (let r = 610; r < 960; r += 58)
        spots.push([dir(k * TURN, r, 1).add(dir(k * TURN + Math.PI / 2, q * 71)), 0.5])
  for (let i = 0; i < 88; i++) {
    const a = (TAU * i) / 88
    if (Math.abs(Math.sin(a * 4)) > 0.45) spots.push([dir(a, 1040, 0), 0.62 + rnd() * 0.3])
  }
  for (let i = 0; i < 40; i++) {
    const a = (TAU * i) / 40
    if (Math.abs(Math.sin(a * 2)) > 0.3)
      spots.push([dir(a, HEART.plaza - 38, 4), 0.7 + rnd() * 0.25])
  }
  for (let i = 0; i < 96; i++) {
    const a = (TAU * i) / 96 + 0.02
    if (Math.abs(Math.sin(a * 4)) > 0.4) spots.push([dir(a, 1984, 0), 0.6 + rnd() * 0.35])
  }
  return { geometry: B.geometry(), spots }
}

// City lighting shared by all its shaders. The position p is relative to the city centre.
export const GLOW = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 sky(vec3 r) {
    return vec3(0.040, 0.062, 0.090) * smoothstep(-0.2, 1.0, r.y)
      + vec3(0.95, 0.60, 0.33) * exp(-r.y * r.y * 6.8) * 0.17
      + vec3(0.62, 0.34, 0.15) * smoothstep(0.1, -0.9, r.y) * 0.22
      + vec3(1.0, 0.90, 0.76)
      * (pow(max(0.0, dot(r, vec3(0.482, 0.723, 0.530))), 60.0) * 1.6
      + pow(max(0.0, dot(r, vec3(-0.80, 0.42, 0.33))), 24.0) * 0.45);
  }
  // Soft light from above, warm light from the streets and the heart in the centre.
  vec3 lit(vec3 p, vec3 n) {
    float up = n.y * 0.5 + 0.5;
    vec3 c = mix(vec3(0.034, 0.024, 0.018), vec3(0.074, 0.092, 0.116), up)
      + vec3(1.0, 0.93, 0.83) * 0.205 * max(0.0, dot(n, vec3(0.482, 0.723, 0.530)));
    vec3 h = vec3(0.0, 70.0, 0.0) - p;
    float d = length(h);
    c += vec3(1.0, 0.68, 0.38) * 0.42 * max(0.0, dot(n, h / d) * 0.8 + 0.2)
      / (1.0 + d * d / 420000.0);
    float s = 1e4;
    s = min(s, p.y > -1010.0 ? abs(p.y + 1000.0) : 1e4);
    s = min(s, p.y > -530.0 ? abs(p.y + 520.0) : 1e4);
    s = min(s, p.y > -10.0 ? abs(p.y) : 1e4);
    s = min(s, p.y > 510.0 ? abs(p.y - 520.0) : 1e4);
    s = min(s, p.y > 990.0 ? abs(p.y - 1000.0) : 1e4);
    return c + vec3(1.0, 0.56, 0.25) * (0.34 * exp(-s / 30.0) + 0.055 * exp(-s / 130.0))
      * (1.0 - 0.72 * up);
  }
  // Light scattered in the air inside the sphere.
  vec3 air(vec3 c, vec3 p, vec3 eye) {
    vec3 d = p - eye;
    float l = length(d);
    d /= l;
    float b = dot(eye, d), q = b * b - dot(eye, eye) + ${(HULL * HULL).toFixed(1)};
    float from = q > 0.0 ? max(0.0, -b - sqrt(q)) : l, w = max(0.0, l - from);
    return mix(c, vec3(0.050, 0.036, 0.028), (1.0 - exp(-w / 4200.0)) * 0.55);
  }
`

const VERT = `
    attribute vec4 info;
    varying vec3 vP;
    varying vec3 vN;
    varying vec2 vU;
    varying vec4 vI;
    varying vec3 vEye;
    void main() {
      vP = position;
      vN = normal;
      vU = uv;
      vI = info;
      vEye = cameraPosition - modelMatrix[3].xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `
const FRAG = `
  uniform float time;
  varying vec3 vP;
  varying vec3 vN;
  varying vec2 vU;
  varying vec4 vI;
  varying vec3 vEye;
  ${GLOW}
  float line(float x, float w) {
    float f = max(fwidth(x), 1e-5), a = abs(fract(x + 0.5) - 0.5);
    return (1.0 - smoothstep(w, w + f * 1.4, a)) * clamp(0.35 / max(f, 1e-4), 0.0, 1.0);
  }
  vec3 gold(vec3 n, vec3 e) {
    vec3 r = reflect(-e, n);
    return vec3(1.0, 0.70, 0.38) * (sky(r) * 1.25 + lit(vP, n) * 0.30);
  }
  vec3 tone = vec3(0.90, 0.87, 0.82);
  vec3 ivory(vec3 n, vec3 e, float shade) {
    float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 5.0);
    return tone * shade * lit(vP, n) * 1.45 + sky(reflect(-e, n)) * (0.07 + 0.55 * f);
  }
  void main() {
    float kind = floor(vI.x + 0.5), id0 = floor(vI.y * 256.0 + 0.5) / 256.0;
    vec3 e = normalize(vEye - vP), n = normalize(vN);
    if (dot(n, e) < 0.0) n = -n;
    vec3 c;
    if (kind < 0.5) {
      float seam = max(line(vU.x / 46.0, 0.010), line(vU.y / 23.0, 0.020)) * 0.8;
      c = ivory(n, e, 1.0 - 0.22 * seam);
    } else if (kind < 1.5) c = gold(n, e);
    // Light shells with tall slots and lit rooms behind them.
    else if (kind < 2.5) {
      gl_FragColor =
        vec4(air((vI.y > 1.5 ? vec3(0.50, 0.84, 1.0) : vec3(1.0, 0.74, 0.44)) * vI.z, vP, vEye),
        1.0);
      return;
    } else if (kind < 3.5) {
      float ribs = floor(vI.w + 0.5), g = fract(vU.x * ribs) - 0.5,
        wa = max(fwidth(vU.x * ribs), 1e-4), wide = 0.23 + 0.13 * fract(id0 * 7.3);
      wa = min(wa, 0.5);
      float hue = fract(id0 * 5.3);
      tone = hue < 0.60 ? vec3(0.90, 0.87, 0.82) : hue < 0.84 ? vec3(0.56, 0.64, 0.72)
        : vec3(0.62, 0.46, 0.32);
      float len = 130.0 + 190.0 * fract(id0 * 3.7), col = floor(vU.x * ribs),
        s = vU.y / len + 0.37 * hash(vec2(col, id0)), k = fract(s),
        ends = smoothstep(0.02, 0.05, k) * smoothstep(0.98, 0.95, k),
        slot = smoothstep(wide + wa, wide - wa, abs(g)) * ends * step(6.0, vU.y);
      float fy = vU.y / 20.0, fx = (g / wide) * 1.5 + 1.5, wy = max(fwidth(fy), 1e-4),
        wx = max(fwidth(fx), 1e-4), far = smoothstep(0.30, 0.95, max(wy, wx));
      vec2 cell = vec2(floor(fx) + col * 7.0, floor(fy));
      float room = hash(cell + id0 * 31.0), on = step(0.30, room),
        bar = max(1.0
        - smoothstep(0.05, 0.05 + wy,
        abs(fract(fy) - 0.5) < 0.5 ? min(fract(fy), 1.0 - fract(fy)) : 0.0),
        1.0 - smoothstep(0.03, 0.03 + wx, min(fract(fx), 1.0 - fract(fx))));
      vec3 tint = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.64), hash(cell + 3.0));
      tint = mix(tint, vec3(0.62, 0.86, 1.0), step(0.93, hash(cell + 9.0)));
      vec3 glass = tint * on * (0.35 + 0.85 * hash(cell + 5.0)) * (0.72 + 0.28 * fract(fy))
        * (1.0 - bar);
      glass *= 1.25;
      vec3 mean = vec3(1.0, 0.72, 0.42) * 0.40;
      float fr = pow(max(0.0, 1.0 - abs(dot(n, e))), 3.0);
      vec3 win = mix(glass, mean, far) + sky(reflect(-e, n)) * (0.16 + 0.75 * fr)
        + vec3(0.020, 0.016, 0.014);
      float edge = smoothstep(wide + 0.05 + wa, wide + 0.02, abs(g)) * (1.0 - slot) * ends,
        seam = line(vU.y / 80.0, 0.012);
      // Streets: long light lines, warm in one direction and cool in the other.
      c = mix(ivory(n, e, 1.0 - 0.25 * seam), gold(n, e), edge * 0.85);
      c = mix(c, win, slot);
    } else if (kind < 4.5) {
      float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 1.6);
      vec2 q = abs(fract(vU * vec2(8.0, 3.0)) - 0.5);
      float rim = smoothstep(0.44, 0.5, max(q.x, q.y));
      c = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.84, 0.58), vU.y) * (0.52 + 0.5 * f + 0.55 * rim)
        + sky(reflect(-e, n)) * 0.5;
    } else if (kind < 5.5) {
      float half_ = vI.z, x = vU.y * half_, edge = smoothstep(half_ - 5.0, half_ - 3.5, abs(x)),
        dirn = sign(x), aa = max(fwidth(x), 1e-4);
      vec3 stream = vec3(0.0), base = vec3(0.075, 0.062, 0.052);
      for (int i = 0; i < 4; i++) {
        float fi = float(i), at = half_ * (0.17 + 0.19 * fi) + sin(vU.x * 0.004 + fi * 2.0) * 2.0,
          w = 0.55 + 0.22 * fi, d = abs(abs(x) - at), id = hash(vec2(fi + 4.0 * step(0.0, x), id0)),
          run = fract(vU.x / (340.0 + 160.0 * id) - dirn * time * (0.16 + 0.12 * id) + id * 9.0),
          tail = dirn > 0.0 ? run : 1.0 - run;
        float l = exp(-d * d / (w * w + aa * aa * 0.6)) * w / sqrt(w * w + aa * aa * 0.6),
          glow = exp(-d / 5.0) * 0.16;
        stream += mix(vec3(1.0, 0.55, 0.22),
          mix(vec3(0.55, 0.80, 1.0), vec3(1.0, 0.92, 0.80), 0.45), step(0.0, x))
          * (l * (0.38 + 1.5 * pow(tail, 5.0)) + glow * (0.35 + 0.65 * pow(tail, 3.0)));
      }
      // Polished pale stone with gold inlay.
      float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 4.0);
      c = base * lit(vP, n) * 1.6 + sky(reflect(-e, n)) * (0.03 + 0.28 * f) + stream * 1.05;
      c = mix(c, vec3(1.0, 0.70, 0.40) * 0.95, edge);
    } else if (kind < 6.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z), many = floor(r / 24.0);
      vec2 t = vec2(a * many * 1.0, r / 36.0);
      float joint = max(line(t.x, 0.012), line(t.y, 0.016)),
        tone = 0.86 + 0.14 * hash(vec2(floor(t.x), floor(t.y))),
        inlay = max(line((r - vI.z - 20.0) / (vI.w - vI.z - 40.0), 0.0035),
        line(a * ${((AVENUES * 3) / TAU).toFixed(5)}, 0.0022 * 900.0 / r));
      float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 4.0);
      // Roof gardens: beds, paths and small lamps.
      c = vec3(0.70, 0.67, 0.62) * mix(tone, 0.93, smoothstep(0.2, 0.9, fwidth(t.y)))
        * (1.0 - 0.30 * joint) * lit(vP, n) * 1.35 + sky(reflect(-e, n)) * (0.06 + 0.50 * f);
      c = mix(c, vec3(1.0, 0.72, 0.42) * 0.9, inlay * 0.85);
    } else if (kind < 7.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z);
      float ribs = line(a * ${((AVENUES * 12) / TAU).toFixed(5)}, 0.05),
        lamps = line(a * ${((AVENUES * 6) / TAU).toFixed(5)}, 0.010) + line(r / 110.0, 0.010);
      tone = vec3(0.40, 0.36, 0.33);
      c = ivory(n, e, 0.75 + 0.5 * ribs) + vec3(1.0, 0.70, 0.40) * lamps * 0.65;
    } else if (kind < 8.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z) * r;
      vec2 q = vec2(a / 30.0, r / 30.0);
      float w = sin(q.x * 0.7 + sin(q.y * 1.3) * 1.6) + sin(q.y * 1.7 + vI.y) * 0.6,
        path = smoothstep(0.24, 0.12, abs(w)),
        lamp = smoothstep(0.10, 0.02, length(fract(vec2(a / 44.0, r / 40.0)) - 0.5)),
        rim = step(min(r - vI.z, vI.w - r), 15.0);
      float leaf = hash(floor(vP.xz / 2.6)) * smoothstep(1.2, 0.3, fwidth(vP.x))
        + 0.5 * smoothstep(0.3, 1.2, fwidth(vP.x));
      // Still water that reflects the heart, the avenues and the towers.
      c = mix(vec3(0.15, 0.30, 0.10) * (0.7 + 0.8 * leaf), vec3(0.70, 0.66, 0.58), max(path, rim))
        * lit(vP, n) * 2.0 + vec3(1.0, 0.78, 0.48) * lamp * 1.1 * (1.0 - rim);
    } else {
      float r = length(vP.xz),
        wave = sin(r * 0.32 - time * 1.1) * 0.012 + sin(vP.x * 0.11 + time * 0.7) * 0.010
        + sin(vP.z * 0.13 - time * 0.6) * 0.010;
      vec3 m = normalize(vec3(wave * vP.x / r + 0.008 * sin(vP.z * 0.4 + time), 1.0,
        wave * vP.z / r)), q = reflect(-e, m);
      float f = 0.10 + 0.90 * pow(max(0.0, 1.0 - max(0.0, dot(m, e))), 3.0);
      vec3 o = vP - vec3(0.0, 70.0, 0.0);
      float b = dot(o, q), d2 = dot(o, o) - b * b,
        hit = smoothstep(300.0, 270.0, sqrt(max(d2, 0.0))) * step(b, 0.0),
        glow = exp(-max(0.0, sqrt(max(d2, 0.0)) - 270.0) / 150.0) * step(b, 200.0);
      c = vec3(0.012, 0.020, 0.026)
        + (sky(q) * 0.9 + vec3(1.0, 0.64, 0.34) * (hit * 0.62 + glow * 0.30)) * f;
      float spark =
        pow(max(0.0, sin(vP.x * 0.35 + time * 0.9) * sin(vP.z * 0.31 - time * 0.7)), 24.0);
      c += vec3(1.0, 0.85, 0.62) * spark * 0.5;
    }
    gl_FragColor = vec4(air(c, vP, vEye), 1.0);
  }
`
export const material = (u) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
  })

// Trees with lights.
export function trees(spots, u) {
  const B = new Builder(),
    r = seeded('tree')
  B.add(new THREE.CylinderGeometry(1.2, 2.2, 26, 7).translate(0, 13, 0), [0, 0, 0, 0])
  for (const [x, z] of [
    [8, 3],
    [-7, 5],
    [-2, -9],
    [5, -6],
  ]) {
    const from = V(0, 19, 0),
      to = V(x, 37, z),
      m = new THREE.Matrix4().compose(
        from.clone().lerp(to, 0.5),
        new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), to.clone().sub(from).normalize()),
        V(1, 1, 1),
      )
    B.add(new THREE.CylinderGeometry(0.4, 0.9, from.distanceTo(to), 5), [0, 0, 0, 0], m)
  }
  for (let i = 0; i < 190; i++) {
    const t = Math.acos(1 - 2 * r()),
      k = r() * TAU,
      d = Math.cbrt(0.25 + 0.75 * r()),
      o = V(Math.sin(t) * Math.sin(k), Math.cos(t), Math.sin(t) * Math.cos(k)),
      p = o
        .clone()
        .multiplyScalar(d)
        .multiply(V(19, 14.5, 19))
        .add(V(0, 41, 0)),
      size = 3.0 + 2.6 * r(),
      first = B.p.length / 3,
      m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)),
      id = r(),
      n = o
        .clone()
        .add(V(0, 0.35, 0))
        .normalize()
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      B.at(
        V(u * size, v * size, 0)
          .applyMatrix4(m)
          .add(p),
        n,
        u,
        v,
        [1, id, d, 0],
      )
    B.index.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const mesh = new THREE.InstancedMesh(
    B.geometry(),
    new THREE.ShaderMaterial({
      uniforms: u,
      side: THREE.DoubleSide,
      vertexShader: `
          attribute vec4 info;
          varying vec3 vP;
          varying vec2 vU;
          varying vec3 vN;
          varying vec3 vI;
          varying vec3 vEye;
          varying float vS;
          void main() {
            vec4 w = instanceMatrix * vec4(position, 1.0);
            vP = w.xyz;
            vU = uv;
            vN = normalize(mat3(instanceMatrix) * normal);
            vI = info.xyz;
            vS = fract(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71);
            vEye = cameraPosition - modelMatrix[3].xyz;
            gl_Position = projectionMatrix * modelViewMatrix * w;
          }
        `,
      fragmentShader: `
        uniform float time;
        varying vec3 vP;
        varying vec2 vU;
        varying vec3 vN;
        varying vec3 vI;
        varying vec3 vEye;
        varying float vS;
        ${GLOW}
        void main() {
          vec3 n = normalize(vN), c;
          float id = floor(vI.y * 512.0 + 0.5) / 512.0;
          if (vI.x < 0.5) c = vec3(0.30, 0.22, 0.15) * lit(vP, n) * 1.5;
          else {
            vec2 q = fract(vU * 1.5 + 0.5) - 0.5, k = floor(vU * 1.5 + 0.5);
            float s = hash(k + id * 40.0), a = s * 6.283;
            q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
            if (length(vU) > 1.05 || q.x * q.x * 5.5 + q.y * q.y * 2.0 * 2.1 > 0.62 + 0.3 * s)
              discard;
            vec3 leaf = mix(mix(vec3(0.16, 0.27, 0.10), vec3(0.30, 0.38, 0.13), s),
              mix(vec3(0.46, 0.30, 0.09), vec3(0.62, 0.44, 0.15), s), step(0.74, vS));
            c = leaf * lit(vP, n) * (0.55 + 0.9 * vI.z * vI.z) * 2.1
              + vec3(1.0, 0.76, 0.44) * step(0.93, hash(k + id * 71.0))
              * smoothstep(0.30, 0.05, length(q)) * 1.5;
          }
          gl_FragColor = vec4(air(c, vP, vEye), 1.0);
        }
      `,
    }),
    spots.length,
  )
  const m = new THREE.Matrix4()
  spots.forEach(([p, s], i) =>
    mesh.setMatrixAt(
      i,
      m.compose(p, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), i * 2.4), V(s, s, s)),
    ),
  )
  mesh.frustumCulled = false
  return mesh
}
