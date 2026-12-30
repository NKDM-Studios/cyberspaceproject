// Skyline in the dawn style (dawn.js), built from the layout of plan.js. 3 units are about 1 m.
// Solid geometry is one mesh with one material; "kind" tells the shader what a surface is.
// Trees are one instanced set of stems and one set of points.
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
import { Builder as Plain } from './skyline.js'
import { GLOW, REACH } from './dawn.js'
import { NET, MERIDIANS, core } from './net.js'
import { PROBE, SURFACE } from './surface.js'
import { patch } from './shader-text.js'

const PANEL = 0,
  METAL = 1,
  LIGHT = 2,
  TOWER = 3,
  ROOF = 4,
  ROAD = 5,
  DECK = 6,
  UNDER = 7,
  GARDEN = 8,
  WATER = 9,
  RIM = 10,
  HEDGE = 11,
  GROUND = 12,
  CEIL = 13,
  SKIN = 14,
  PLAZA = 15,
  clamp = THREE.MathUtils.clamp,
  TURN = TAU / AVENUES,
  FLOOR = 11,
  BAY = 8.5
export const KIND = {
  PANEL,
  METAL,
  LIGHT,
  TOWER,
  ROOF,
  ROAD,
  DECK,
  UNDER,
  GARDEN,
  WATER,
  RIM,
  HEDGE,
  GROUND,
  CEIL,
  SKIN,
  PLAZA,
} // LIGHT: [kind, tint, strength, 1 = stays visible from afar].
export class Builder extends Plain {
  add(g, info, m) {
    return super.add(g, info[0] === PANEL ? [info[0], info[1], info[2], 1] : info, m)
  }
} // Whole bodies have no seams; only geometry swept along the streets has them.
const up3 = V(0, 1, 0),
  f1 = (x) => x.toFixed(6)

// Towers. A body is a rounded section extruded upwards; every tower type is composed of bodies.
function sections(shape, flat) {
  // Outline points at equal arc length, so that the lines are evenly spaced.
  const n = 180,
    p = [],
    len = [0]
  for (let i = 0; i <= n; i++) {
    const a = (TAU * i) / n,
      c = Math.cos(a),
      s = Math.sin(a),
      q = Math.pow(Math.abs(c) ** shape + Math.abs(s) ** shape, -1 / shape)
    p.push([s * q, c * q * flat])
    if (i) len.push(len[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  }
  const at = (u) => {
    const want = (((u % 1) + 1) % 1) * len[n]
    let i = 1
    while (len[i] < want) i++
    const f = (want - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1])
    return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]
  }
  return {
    at: (u) => (u === 1 ? at(0) : at(u)),
    length: len[n],
    reach: Math.max(...p.map((q) => Math.hypot(...q))),
  }
}
export function rise(B, t, out, levels = LEVELS) {
  // The seed value 0.5 is reserved for lit halls.
  if (Math.abs(t.seed - 0.5) < 0.02) t = { ...t, seed: t.seed + 0.06 }
  const c = dir(t.a, t.r, t.y),
    up = Math.sign(t.h),
    H = Math.abs(t.h),
    R = t.wide,
    r = seeded('rise' + t.seed),
    turn = r() * TAU,
    level = levels.reduce((b, l) => (Math.abs(l.y - t.y) < Math.abs(b.y - t.y) ? l : b)).no,
    at = (x, y, z) => V(c.x + x, c.y + up * y, c.z + z),
    beat = () => 0.05 + r()
  const body = ({
    x = 0,
    z = 0,
    wide,
    y0,
    y1,
    shape = 2,
    flat = 1,
    twist = 0,
    spin = turn,
    taper = () => 1,
    rows = 4,
    cols = 44,
    seed = t.seed,
    slant = 0,
    cap = true,
    line = 0,
  }) => {
    const S = sections(shape, flat),
      k = wide / S.reach,
      bays = Math.max(8, Math.round((S.length * k) / BAY / 4) * 4),
      top = (u) => y1 - slant * (0.5 - 0.5 * Math.cos(u * TAU)),
      P = (u, h) => {
        const f = clamp((h - y0) / (y1 - y0), 0, 1),
          [sx, sz] = S.at(u),
          q = k * taper(f),
          w = spin + twist * f,
          a = sx * q,
          b = sz * q
        return at(x + a * Math.cos(w) + b * Math.sin(w), h, z - a * Math.sin(w) + b * Math.cos(w))
      },
      mid = (p) => V(p.x - c.x - x, 0, p.z - c.z - z)
    B.grid(
      cols,
      rows,
      (u, v) => P(u, y0 + (top(u) - y0) * v),
      [TOWER, seed, H, bays + level / 10],
      { uv: (u, v) => [u, y0 + (top(u) - y0) * v], out: mid },
    )
    if (cap) {
      const m = at(x, y1 - slant / 2 - 2.5, z)
      B.grid(cols, 1, (u, v) => (v ? m : P(u, top(u) - 2.5)), [ROOF, seed, k * taper(1), 0], {
        uv: (u, v) => {
          const p = v ? m : P(u, top(u))
          return [p.x - m.x, p.z - m.z]
        },
        out: () => V(0, up, 0),
      })
    }
    if (line) {
      const pts = Array.from({ length: cols }, (_, i) => {
        const p = P(i / cols, top(i / cols) - 1)
        return p.add(mid(p).normalize().multiplyScalar(0.3))
      })
      B.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), cols, 0.45, 4, true), [
        LIGHT,
        level,
        line,
        1,
      ])
    }
    if (rows > 1)
      for (let i = 0, n = Math.round((y1 - y0) / 34); i < n; i++) {
        const p = P(r(), y0 + (y1 - y0) * (0.05 + 0.92 * r()))
        out.lamps.push([p.add(mid(p).normalize().multiplyScalar(0.8)), 1.7 + r() * 1.3, 6, 0])
      } // Single small lights that give a sense of scale.
    return P
  }
  const seam = (P, u, y0, y1) =>
    B.add(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(
          Array.from({ length: 15 }, (_, i) => P(u, y0 + ((y1 - y0) * i) / 14)),
        ),
        28,
        0.4,
        4,
      ),
      [LIGHT, level, 1, 0],
    )
  const mast = (x, y, z, len, w = 1.0) => {
    B.add(
      new THREE.CylinderGeometry(0.25, w, len, 6, 1)
        .applyMatrix4(new THREE.Matrix4().makeScale(1, up, 1))
        .translate(c.x + x, c.y + up * (y + len / 2), c.z + z),
      [METAL, 0, 0, 0],
    )
    out.lamps.push([at(x, y + len, z), 5, 6, beat()])
  }
  B.add(new THREE.CylinderGeometry(R * 1.1, R * 1.14, 3, 44).translate(c.x, c.y + up * 1.5, c.z), [
    PANEL,
    t.seed,
    0.8,
    0,
  ])
  const y0 = 3
  const kind =
      t.h < 0
        ? t.style === 2
          ? 2
          : t.style === 1
            ? 1
            : 0
        : t.style === 3
          ? r() < 0.55
            ? 3
            : 4
          : t.style,
    down = t.h < 0 ? 1 : 0
  if (kind === 0) {
    // Sail: a narrow, leaning body with a slanted top.
    const flat = 0.52 + r() * 0.14,
      P = body({
        wide: R * 0.99,
        y0,
        y1: H,
        shape: 2.3,
        flat,
        taper: (f) => 1 - (down ? 0.72 : 0.4) * f ** (down ? 1.7 : 2.3),
        rows: 18,
        slant: down ? 0 : Math.min(H * 0.11, 80),
        line: 1,
        twist: down ? 0.5 : 0,
      })
    for (const u of [0.25, 0.75]) seam(P, u, y0, H * 0.93)
    mast(0, H * 0.94, 0, H * 0.1)
  } else if (kind === 1) {
    // Stacked bodies, each set back, with a dark joint between them.
    const n = 3 + Math.floor(r() * 3),
      flat = 0.8 + r() * 0.2,
      cuts = Array.from({ length: n + 1 }, (_, i) => y0 + (H - y0) * Math.pow(i / n, 0.86))
    let w = R * 0.98
    for (let i = 0; i < n; i++) {
      const shape = i % 2 ? 2 : 4.2,
        spin = turn + i * 0.35
      if (i) {
        body({
          wide: w * 0.8,
          y0: cuts[i],
          y1: cuts[i] + FLOOR,
          rows: 1,
          cap: false,
          seed: 0.5,
          shape: 2,
        })
        w *= down ? 0.76 : 0.85
      }
      body({
        wide: w,
        y0: cuts[i] + (i ? FLOOR : 0),
        y1: cuts[i + 1],
        shape,
        flat,
        spin,
        rows: 2,
        seed: t.seed,
        line: i === n - 1 ? 1 : 0.5,
      })
    }
    mast(0, H - 2, 0, H * 0.1)
  } else if (kind === 2) {
    // A square section that twists with height.
    const twist = (r() < 0.5 ? -1 : 1) * (0.8 + r() * 0.9),
      P = body({
        wide: R * 0.99,
        y0,
        y1: H,
        shape: 4.6,
        twist,
        taper: (f) => 1 - (down ? 0.55 : 0.3) * f,
        rows: 44,
        cols: 56,
        line: 1,
      })
    for (const u of [0.125, 0.625]) seam(P, u, y0, H)
    mast(0, H - 2, 0, H * 0.08)
  } else if (kind === 3) {
    // Four joined shafts, each with its own height.
    const hs = [1, 0.84, 0.68, 0.52].map((h) => h * (0.97 + r() * 0.06))
    hs[0] = 1
    hs.forEach((h, i) => {
      const a = turn + (i * TAU) / 4,
        q = R * 0.4,
        x = Math.sin(a) * q,
        z = Math.cos(a) * q
      body({
        x,
        z,
        wide: R * 0.56,
        y0,
        y1: H * h,
        shape: 4,
        spin: turn + 0.785,
        rows: 2,
        cols: 32,
        line: i ? 0.5 : 1,
        seed: t.seed,
      })
      if (!i) mast(x, H * h - 2, z, H * 0.1)
    })
  } else {
    // A slim shaft with rings.
    const w = R * 0.46
    body({ wide: w, y0, y1: H, shape: 2.6, taper: (f) => 1 - 0.28 * f, rows: 6, cols: 32, line: 1 })
    const n = 2 + Math.floor(r() * 2)
    for (let i = 0; i < n; i++) {
      const y = H * (0.42 + (0.46 * i) / n),
        q = R * (0.98 - 0.22 * i),
        h = 2 * FLOOR
      body({ wide: q, y0: y, y1: y + h, rows: 1, cap: true, seed: t.seed })
      B.grid(
        44,
        1,
        (u, v) =>
          at(
            Math.sin(u * TAU) * (v ? q : w * 0.8),
            y - (v ? 0 : 16),
            Math.cos(u * TAU) * (v ? q : w * 0.8),
          ),
        [PANEL, t.seed, 0.8, 0],
        { out: () => V(0, -up, 0) },
      )
      B.add(
        new THREE.TorusGeometry(q * 1.004, 0.45, 4, 56)
          .rotateX(Math.PI / 2)
          .translate(c.x, c.y + up * (y - 0.5), c.z),
        [LIGHT, level, 1, 1],
      )
    }
    mast(0, H - 2, 0, H * 0.1)
  }
  if (down) out.lamps.push([at(0, H + 3, 0), 9, 6, 0])
}

export const winding = (a, r, seed) =>
  // A path runs through the roof garden where this value is near 0 (a: length along the arc).
  Math.sin((a / 30) * 0.7 + Math.sin((r / 30) * 1.3) * 1.6) + Math.sin((r / 30) * 1.7 + seed) * 0.6

export const STEP = 40,
  // Radial and vertical step of the grid. CARRY: inner houses of the main level carry the next
  // level.
  CARRY = LEVELS[3].y - SLAB - 1
export function skyline(plan, ramps) {
  const B = new Builder(),
    spots = [],
    lights = [],
    out = { spots, lamps: lights },
    rnd = seeded('gardens'),
    circle = (r, y, n = 200) => Array.from({ length: n + 1 }, (_, i) => dir((TAU * i) / n, r, y)),
    clear = (p, y, pad) =>
      plan.every(
        (t) =>
          t.h < 0 ||
          Math.abs(t.y - y) > 40 ||
          Math.hypot(p.x - t.c.x, p.z - t.c.z) > t.wide * 1.3 + pad,
      )
  // Levels: thin slabs of dark glass with a line of light around the edge.
  for (const l of LEVELS) {
    const y = l.y,
      [a, b] = [l.inner, l.outer],
      half = l.no === 3 ? 44 : 34
    B.sweep(
      [
        [a, y],
        [(a * 2 + b) / 3, y],
        [(a + b * 2) / 3, y],
        [b, y],
      ],
      0,
      TAU,
      [GROUND, l.no, a, b],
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
      [CEIL, l.no, a, b],
      { steps: 200, out: () => V(0, -1, 0) },
    )
    for (const [r, s] of [
      [a, -1],
      [b, 1],
    ]) {
      B.sweep(
        [
          [r, y + 1],
          [r + s * 7, y + 1],
          [r + s * 9, y - 1.5],
          [r + s * 3, y - SLAB],
          [r, y - SLAB],
        ],
        0,
        TAU,
        [RIM, l.no, s, 0],
        { steps: 260, out: (p) => dir(Math.atan2(p.x, p.z), s, (p.y - y + SLAB / 2) / 40) },
      )
      B.add(
        new THREE.TorusGeometry(r + s * 9.1, 0.5, 4, 320)
          .rotateX(Math.PI / 2)
          .translate(0, y - 1.4, 0),
        [LIGHT, l.no, l.no === 3 && s > 0 ? 1.5 : 1.1, 1],
      )
    }
    for (const r of l.streets)
      B.ribbon(circle(r, y + 1.4), half, [ROAD, r, half, l.no], { closed: true })
    for (const [r, s] of [
      [a + 24, 1],
      [b - 24, -1],
    ])
      for (let i = 0, n = Math.round((TAU * r) / 46); i < n; i++) {
        const an = (TAU * (i + rnd() * 0.6)) / n,
          q = r + (rnd() - 0.5) * 16,
          p = dir(an, q, y),
          near = Math.abs(((an + TURN / 2) % TURN) - TURN / 2) * q
        if (
          near > 46 &&
          l.streets.every((x) => Math.abs(q - x) > half + 7) &&
          clear(p, y, 8) &&
          rnd() < 0.72
        )
          spots.push([p, 0.32 + rnd() * 0.36])
      }
  }
  // Avenues from the gates to the center; the four in between cross the levels.
  for (let k = 0; k < AVENUES; k++) {
    const a = k * TURN,
      line = (r0, r1, y, n = 24) =>
        Array.from({ length: n + 1 }, (_, i) => dir(a, r0 + ((r1 - r0) * i) / n, y)),
      main = k % 2 === 0
    if (main) {
      const w = 58,
        y = 2.6
      B.ribbon(line(HULL * 0.985, HEART.plaza - 24, y, 60), w, [ROAD, k, w, 6])
      const s = V(Math.cos(a), 0, -Math.sin(a))
      for (const [r0, r1] of [
        [HULL * 0.985, LEVELS[2].outer],
        [LEVELS[2].inner, HEART.plaza],
      ]) {
        for (const q of [-1, 1]) {
          B.ribbon(
            line(r0, r1, y - 0.4, 6).map((p) => p.addScaledVector(s, q * (w + 8))),
            9,
            [PANEL, 0.3, 0.9, 0],
          )
          B.ribbon(
            line(r0, r1, y - 9, 6).map((p) => p.addScaledVector(s, q * (w + 17))),
            9,
            [PANEL, 0.3, 0.9, 0],
            { up: s.clone().multiplyScalar(q) },
          )
          B.ribbon(
            line(r0, r1, y - 1.2, 6).map((p) => p.addScaledVector(s, q * (w + 17.4))),
            0.5,
            [LIGHT, 3, 1.1, 1],
            { up: s.clone().multiplyScalar(q) },
          )
        }
        B.ribbon(line(r0, r1, y - 18, 6), w + 17, [UNDER, 3, r1, r0], { up: V(0, -1, 0) })
      }
    }
    for (const l of LEVELS)
      if (!(main && l.no === 3))
        // From ring street to ring street.
        B.ribbon(line(l.streets[0], l.streets.at(-1), l.y + 2.2), 26, [ROAD, k + 9, 26, l.no])
  }
  for (const r of ramps) {
    const curve = new THREE.CatmullRomCurve3(r.points),
      pts = curve.getSpacedPoints(Math.round(curve.getLength() / 16)),
      n = pts.length - 1
    B.ribbon(pts, r.half, [ROAD, r.points[0].x, r.half, 3])
    B.ribbon(
      pts.map((p) => p.clone().setY(p.y - 4)),
      r.half + 1,
      [PANEL, 0.6, 0.7, 0],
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
          .addScaledVector(V(-t.z, 0, t.x), q * (r.half + 1))
          .setY(p.y - 1.5)
      })
      B.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(side), pts.length, 2.2, 6), [
        PANEL,
        0.4,
        0.95,
        0,
      ])
      B.add(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(side.map((p) => p.clone().setY(p.y + 2.3))),
          pts.length,
          0.35,
          4,
        ),
        [LIGHT, 3, 0.9, 1],
      )
    }
  }
  // Houses along the streets: plinth, joints, flat edge, roof garden and gables (offices: city.js).
  for (const s of sectors) {
    const y = s.level.y,
      top = y + PLINTH + s.storeys * ROOM.h,
      [i, o] = [s.mid - HALF, s.mid + HALF],
      a = s.from,
      b = s.to,
      far = (r, k) => dir(k, r),
      seed = s.s + s.mid
    for (const q of [1, -1]) {
      const r = s.mid + q * HALF,
        outward = (p) => dir(Math.atan2(p.x, p.z), q)
      B.sweep(
        [
          [r + q * 7, y],
          [r + q * 7, y + PLINTH - 1],
          [r + q * 5, y + PLINTH],
          [r - q * 4, y + PLINTH],
        ],
        a,
        b,
        [PANEL, 0.2, 0.55, 0],
        { out: (p) => dir(Math.atan2(p.x, p.z), q, 0.6) },
      )
      B.sweep(
        [
          [r - q * 4, top],
          [r + q * 5, top],
          [r + q * 6, top + 1],
          [r + q * 6, top + 15],
          [r + q * 5, top + 16],
          [r - q * 6, top + 16],
        ],
        a,
        b,
        [PANEL, 0.7, 1, 0],
        {
          out: (p) => dir(Math.atan2(p.x, p.z), q, p.y > top + 14 ? 1 : p.y < top + 0.9 ? -0.8 : 0),
        },
      )
      B.sweep(
        [
          [r + q * 6.4, top + 14.4],
          [r + q * 6.4, top + 15.2],
        ],
        a,
        b,
        [LIGHT, s.level.no, 0.9, 1],
        { out: outward },
      )
      for (let f = 1; f < s.storeys; f++)
        B.sweep(
          [
            [r + q * 1, top - f * ROOM.h - 1.6],
            [r + q * 4, top - f * ROOM.h - 1.2],
            [r + q * 4, top - f * ROOM.h + 1.2],
            [r + q * 1, top - f * ROOM.h + 1.6],
          ],
          a,
          b,
          [PANEL, 0.5, 0.9, 0],
          { out: outward },
        )
    }
    const carries = s.level.no === 3 && s.mid === 1320,
      roof_ = carries ? CARRY : top + 16
    if (!carries)
      B.sweep(
        [
          [i + 6, top + 16],
          [s.mid, top + 16],
          [o - 6, top + 16],
        ],
        a,
        b,
        [GARDEN, seed, i, o],
      )
    else
      for (const q of [1, -1]) {
        const r = s.mid + q * (HALF - 4)
        B.grid(
          40,
          1,
          (u, v) => dir(a + (b - a) * u, r, top + 14 + (roof_ - top - 14) * v),
          [SKIN, 0.2 + s.s / 40, 3, 0],
          {
            uv: (u, v) => [
              ((a + (b - a) * u) * MERIDIANS) / TAU,
              (top + 14 + (roof_ - top - 14) * v) / STEP,
            ],
            out: (p) => dir(Math.atan2(p.x, p.z), q),
          },
        )
      }
    for (const [k, q] of [
      [a, -1],
      [b, 1],
    ]) {
      // Gables.
      const n = dir(k + (q * Math.PI) / 2),
        P = (u, v) =>
          far(i + 4 + (2 * HALF - 8) * u, k)
            .add(V(0, y + (roof_ - y) * v, 0))
            .addScaledVector(n, 1)
      B.grid(12, 6, P, [SKIN, 0.31 + s.s / 40, s.level.no, 1], {
        uv: (u, v) => [(i + 4 + (2 * HALF - 8) * u) / STEP, (y + (roof_ - y) * v) / STEP],
        out: () => n,
      })
      for (const u of [0, 1]) {
        const p = far(i + 2 + (2 * HALF - 4) * u, k)
        B.add(
          new THREE.CylinderGeometry(7, 7, roof_ - y, 16).translate(p.x, (roof_ + y) / 2, p.z),
          [PANEL, 0.9, 1, 0],
        )
      }
    }
    for (let g = 0, n = carries ? 0 : Math.round(((b - a) * s.mid) / 26); g < n; g++) {
      // Groves beside the paths of the roof garden.
      const an = a + 0.02 + (b - a - 0.04) * rnd(),
        r = i + 24 + (2 * HALF - 48) * rnd(),
        p = dir(an, r, top + 16),
        w = Math.abs(winding((an > Math.PI ? an - TAU : an) * r, r, seed))
      if (w > 0.34 && w < 1.15 && clear(p, top + 16, 5)) spots.push([p, 0.3 + rnd() * 0.4])
    }
  }
  for (const f of faces) {
    // Joints between the offices.
    const h = f.storeys * ROOM.h,
      y = f.level.y + PLINTH
    for (let c = 0; c <= f.count; c++) {
      const a = f.from + c * f.step,
        m = new THREE.Matrix4()
          .makeRotationY(f.side > 0 ? a : a + Math.PI)
          .setPosition(dir(a, f.r / Math.cos(f.step / 2), y))
      B.add(new THREE.BoxGeometry(2.4, h, 8).translate(0, h / 2, 0), [PANEL, 0.5, 1, 0], m)
    }
  }
  // Center: the square around the heart, with an opening for the shaft of light (dawn.js).
  B.sweep(
    [
      [HEART.r + 34, 1],
      [HEART.r + 110, 1.8],
      [HEART.plaza - 80, 2.5],
      [HEART.plaza, 2.5],
    ],
    0,
    TAU,
    [PLAZA, 0, HEART.r + 34, HEART.plaza],
    { steps: 200 },
  )
  B.sweep(
    [
      [HEART.r + 34, -SLAB],
      [HEART.plaza, -SLAB],
    ],
    0,
    TAU,
    [CEIL, 3, HEART.r, HEART.plaza],
    { steps: 160, out: () => V(0, -1, 0) },
  )
  for (const [r, s] of [
    [HEART.r + 34, -1],
    [HEART.plaza, 1],
  ]) {
    const y = s > 0 ? 2.5 : 1
    B.sweep(
      [
        [r - s * 12, y],
        [r, y],
        [r + s * 7, y - 1.5],
        [r + s * 2, -SLAB],
        [r, -SLAB],
      ],
      0,
      TAU,
      [RIM, 6, s, 0],
      { steps: 200, out: (p) => dir(Math.atan2(p.x, p.z), s, (p.y + SLAB / 2) / 20) },
    )
    B.add(
      new THREE.TorusGeometry(r + s * 7.1, 0.5, 4, 240)
        .rotateX(Math.PI / 2)
        .translate(0, y - 1.5, 0),
      [LIGHT, 6, 1.2, 1],
    )
  }
  if (PROBE)
    B.sweep(
      [
        [HEART.plaza + 4, -13],
        [HEART.plaza + 130, -13],
        [HEART.plaza + 270, -13],
        [LEVELS[2].inner - 1, -13],
      ],
      0,
      TAU,
      [WATER, 0, 0, 0],
      { steps: 160 },
    ) // The trial: a basin instead of the pale depth.
  for (const t of plan) core(B, t, out, KIND)
  // More trees: along the main avenues, on the square between the ways, and under each garden dome.
  for (let k = 0; k < AVENUES; k += 2)
    for (const q of [-1, 1]) {
      const put = (r, x, s) =>
        spots.push([
          dir(k * TURN, r, 2).add(dir(k * TURN + Math.PI / 2, q * x)),
          s + rnd() * 0.14,
          1,
        ])
      for (let r = 604; r < 960; r += 44) put(r, 67, 0.5)
      for (let r = 1190; r < 2080; r += 46)
        if (LEVELS[2].streets.every((x) => Math.abs(r - x) > 62)) put(r, 84, 0.62)
    }
  for (let k = 0; k < AVENUES; k++)
    for (let i = 0; i < 5; i++) {
      const a = (k + 0.5) * TURN + (i - 2) * 0.092
      spots.push([dir(a, HEART.plaza - 34 + (i % 2) * 14, 2.5), 0.74 + rnd() * 0.22, 1])
    }
  for (let i = 0; i < 128; i++) {
    const a = (TAU * i) / 128
    if (Math.abs(Math.sin(a * 4)) * 1062 > 330) spots.push([dir(a, 1062, 0), 0.52 + rnd() * 0.18])
  }
  for (const t of plan)
    if (t.garden && t.h > 0) {
      spots.push([t.c.clone().setY(t.y + 3), 0.66 + rnd() * 0.08, 1])
      for (let i = 0; i < 3; i++)
        spots.push([
          t.c
            .clone()
            .setY(t.y + 3)
            .add(dir(i * 2.09 + t.a, 46)),
          0.34 + rnd() * 0.1,
          1,
        ])
    }
  return { geometry: B.geometry(), spots, lamps: lights }
}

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
// Walls: dark glass with single storeys lit as thin lines and scattered points.
const FACADE = `
  float mark(float x, float w) { return smoothstep(w, w * 0.4, x); }
  // Returns the lights on the wall. body: the glass itself, without light.
  vec3 facade(vec3 p, vec2 at, float id, float bays, float lev, float own, out vec3 body) {
    // Weaker when near; from afar the lines are thinner than a pixel and need more intensity.
    float away_ = length(vEye_ - p),
      force = mix(0.50, 1.0, smoothstep(60.0, 420.0, away_))
      * (1.0 + 1.5 * smoothstep(1500.0, 4200.0, away_))
      * mix(1.0, mix(1.7, 0.45, smoothstep(600.0, 2100.0, length(p.xz))), afar);
    float hall = step(abs(id - 0.5), 0.004);
    vec2 uv = vec2(at.x * bays, at.y / ${FLOOR.toFixed(1)}), w = clamp(fwidth(uv), 1e-4, 40.0),
      cell = floor(uv);
    // Bundles of lines and unlit stretches.
    float pack = floor(uv.y / 9.0), part = hash(vec2(pack, id * 311.0)),
      row = hash(vec2(cell.y, id * 173.0)), many = mix(0.06, 0.42, part * part) * own,
      has = step(1.0 - many, row);
    float turn = at.x * (2.0 + floor(row * 57.0 - floor(row * 57.0 / 3.0) * 3.0)) + row * 13.0,
      piece = fract(turn),
      run = step(0.25, hash(vec2(floor(turn) + 7.0 * cell.y, id * 57.0)))
      * smoothstep(0.0, 0.7, piece) * smoothstep(1.0, 0.985, piece);
    float thin = cover(uv.y, 0.48, 0.523, w.y), storey = cover(uv.y, 0.0, 0.05, w.y);
    body = GLASS * (0.72 + 0.56 * hash(vec2(pack, id * 91.0))) * (1.0 - 0.45 * storey);
    vec3 c = tint(lev) * LINE * (has * run * thin * force + 0.020 * storey)
      + tint(6.0) * DOTS * force * step(0.982, hash(cell + id * 57.0))
      * cover(uv.x, 0.40, 0.58, w.x) * cover(uv.y, 0.30, 0.44, w.y);
    // Soft light through the glass.
    c += INNER * (0.45 + 0.9 * hash(vec2(pack, id * 37.0))) * (1.0 - 0.6 * storey);
    c += tint(3.0) * hall * 0.040 * (0.4 + 0.6 * cover(uv.x, 0.06, 0.94, w.x));
    return c;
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
  ${NET}
  ${FACADE.replaceAll('vEye_', 'vEye')}
  float line(float x, float w) {
    float f = max(fwidth(x), 1e-5);
    return cover(x + 0.5, 0.5 - w, 0.5 + w, f);
  }
  // Small points; from afar their mean value.
  float dots(vec2 q, float size, float grain) {
    vec2 i = floor(q), f = fract(q) - 0.5;
    float one = hash(i), px = max(length(fwidth(q)), 1e-4) * 0.6;
    vec2 off = (vec2(hash(i + 3.0), hash(i + 5.0)) - 0.5) * 0.6;
    float d = length(f - off), r = max(size, px);
    return step(1.0 - grain, one) * smoothstep(r, r * 0.3, d) * min(1.0, size * size / (px * px))
      * smoothstep(0.75, 0.35, px) + grain * size * size * 2.0 * smoothstep(0.35, 0.75, px);
  }
  void main() {
    // body: the dark glass material; its lighting is computed once, at the end.
    float kind = floor(vI.x + 0.5), id0 = floor(vI.y * 1024.0 + 0.5) / 1024.0,
      dist = length(vEye - vP);
    vec3 e = (vEye - vP) / max(dist, 1e-3), n = normalize(vN), flat_ = cross(dFdx(vP), dFdy(vP));
    if (dot(n, flat_) * dot(e, flat_) < 0.0) n = -n;
    float away = dot(n, e);
    if (away < 0.0) n = normalize(n - e * away * 1.02);
    vec3 c = vec3(0.0), body = vec3(-1.0);
    float rough = 0.5;
    // Edges: a thin line that fades with distance.
    if (kind < 0.5) {
      rough = 0.45;
      body = GLASS * vI.z * 0.9;
    } else if (kind < 1.5) {
      rough = 0.6;
      body = GLASS * 0.6;
    } else if (kind < 2.5) {
      gl_FragColor =
        vec4(tint(vI.y) * vI.z * EDGE
        * (vI.w > 0.5 ? mix(1.0, 0.85, smoothstep(500.0, 4500.0, dist))
        : smoothstep(2600.0, 300.0, dist)), 1.0);
      return;
    } else if (kind < 3.5) {
      rough = 0.42;
      c = facade(vP, vU, id0, floor(vI.w), floor(fract(vI.w) * 10.0 + 0.5),
        vI.z < 260.0 ? 1.0 : hash(vec2(id0 * 41.0, 2.0)) < 0.30 ? 0.10
        : mix(0.30, 0.85, hash(vec2(id0 * 67.0, 4.0))) * mix(1.0, 0.70, afar), body);
    } else if (kind < 4.5) body = FLOOR;
    // Ways: dark glass with thin lines of light flowing in it.
    else if (kind < 5.5) {
      float half_ = vI.z, x = vU.y * half_, aa = max(fwidth(x), 1e-4), s = vU.x;
      vec3 m = normalize(n
        + vec3(texture(noiseMap, vP.xz / 33.0).b - 0.5, 0.0,
        texture(noiseMap, vP.zx / 33.0).b - 0.5) * 0.020);
      float g = graze(m, e), f = 0.045 + 0.70 * g * g * g * g;
      c = FLOOR * 0.55 * lit(vP, n) + env(reflect(-e, m), 3.4) * f + gleam(vP, m, e, 0.020) * f;
      vec3 run = vec3(0.0);
      for (int i = 0; i < 4; i++) {
        float fi = float(i), side = x < 0.0 ? -1.0 : 1.0,
          id = hash(vec2(fi + 7.0 * step(0.0, x), id0 * 77.0)),
          at = half_ * (0.17 + 0.215 * fi)
          + (sin(s / (95.0 + 70.0 * id) + id * 20.0) * 0.095 + sin(s / 41.0 + id * 50.0) * 0.018)
          * half_, d = abs(abs(x) - at),
          k = fract(s / (360.0 + 420.0 * id) - side * time * (0.07 + 0.08 * id) + id * 9.0),
          tail = side > 0.0 ? k : 1.0 - k, w = 0.10, v = sqrt(w * w + aa * aa * 0.5);
        run += mix(tint(vI.w), tint(6.0), 0.5 * pow(tail, 8.0)) * exp(-min(30.0, d * d / (v * v)))
          * w / v * mix(0.10 + 1.5 * pow(tail, 6.0),
          (i == 1 || i == 3) ? 0.10 + 0.22 * tail * tail : 0.0, smoothstep(900.0, 2600.0, dist));
      }
      // Levels: large plates, thin joints, a strip of small points along the edges.
      c += run * (1.0 + 5.0 * smoothstep(900.0, 3600.0, dist))
        + tint(vI.w) * 0.30 * (1.0 + 2.0 * smoothstep(900.0, 3600.0, dist))
        * cover((abs(x) - half_ + 1.0) / 60.0 + 0.5, 0.4965, 0.5035, aa / 60.0);
    } else if (kind < 6.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z), in_ = min(r - vI.z, vI.w - r),
        bed = smoothstep(10.0, 13.0, in_) * smoothstep(40.0, 36.0, in_) * step(0.5, vI.y),
        net = max(line(r / 56.0, 0.0045), line(a * ${f1((AVENUES * 12) / TAU)}, 0.0022));
      float soil = texture(noiseMap, vP.xz / 340.0).r;
      // Seen from below: thin lines and widely spaced small lights.
      rough = 0.16 + 0.35 * soil + 0.4 * bed;
      body = FLOOR * (0.70 + 0.55 * soil) * (1.0 - 0.5 * bed);
      c = tint(vI.y) * (net * 0.13 + bed * dots(vec2(a * r, r) / 3.4, 0.10, 0.55) * 0.9);
    } else if (kind < 7.5) {
      // Roof gardens: a dark field of small points with a path left free.
      float r = length(vP.xz), a = atan(vP.x, vP.z);
      rough = 0.35;
      body = FLOOR * 0.9;
      vec2 q = vec2((fract(a * ${f1((AVENUES * 9) / TAU)}) - 0.5) * r * ${f1(TAU / AVENUES / 9)},
        (fract(r / 73.0) - 0.5) * 73.0);
      float px = fwidth(r) + 0.02,
        dot_ = smoothstep(1.0 + px, 1.0 - px, length(q)) * min(1.0, 1.4 / px);
      c = tint(6.0) * dot_ * 0.9
        + tint(vI.y)
        * (line(a * ${f1((AVENUES * 3) / TAU)}, 0.0014) * 0.55 + line(r / 146.0, 0.0022) * 0.16);
    } else if (kind < 8.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z) * r;
      vec2 q = vec2(a / 30.0, r / 30.0);
      float w = sin(q.x * 0.7 + sin(q.y * 1.3) * 1.6) + sin(q.y * 1.7 + vI.y) * 0.6, aw = fwidth(w),
        path = smoothstep(0.13 + aw, 0.13 - aw, abs(w)), rim = step(min(r - vI.z, vI.w - r), 12.0),
        n1 = texture(noiseMap, vP.xz / 210.0).r;
      // Still water that reflects the shaft and the towers.
      rough = 0.55;
      body = FLOOR * 0.75;
      float field = (1.0 - path) * (1.0 - rim) * mix(1.0, 0.22, smoothstep(350.0, 1900.0, dist));
      c = mix(tint(3.0), tint(5.0), n1) * field
        * (dots(vec2(a, r) / 3.0, 0.11, 0.15 + 0.65 * n1) * 0.75
        + dots(vec2(a, r) / 7.3 + 0.4, 0.07, 0.20) * 1.4)
        + tint(5.0) * (1.0 - rim) * smoothstep(1.6 * aw + 0.012, 0.0, abs(abs(w) - 0.13)) * 0.030
        * smoothstep(700.0, 150.0, dist);
    } else if (kind < 9.5) {
      float r = length(vP.xz);
      vec2 g = vec2(texture(noiseMap, vP.xz / 60.0 + time * 0.010).r
        - texture(noiseMap, vP.xz / 60.0 + time * 0.010 + 0.01).r,
        texture(noiseMap, vP.zx / 47.0 - time * 0.012).g
        - texture(noiseMap, vP.zx / 47.0 - time * 0.012 + 0.01).g);
      vec3 m = normalize(vec3(g.x * 0.20 + 0.005 * sin(r * 0.32 - time * 1.1) * vP.x / r, 1.0,
        g.y * 0.20 + 0.005 * sin(r * 0.32 - time * 1.1) * vP.z / r));
      float f = 0.05 + 0.90 * pow(clamp(1.0 - dot(m, e), 0.0, 1.0), 3.5);
      // Floors and ceilings continue the grid of the globe.
      c = BELOW * vec3(0.090, 0.117, 0.102) + env(reflect(-e, m), 0.6) * f
        + gleam(vP, m, e, 0.02) * (0.10 + f) + SHAFT * 0.010 * POWER / (r + 60.0);
    } else if (kind < 10.5) {
      rough = 0.30;
      body = GLASS * (vI.y > 5.5 && vI.z < 0.0 ? 0.22 : 0.75);
      c = tint(vI.y) * 0.05 * cover(vU.x / 36.0, 0.0, 0.02, fwidth(vU.x) / 36.0);
    } else if (kind < 11.5) {
      rough = 0.7;
      body = FLOOR * 0.7;
      c = tint(3.0) * dots(vP.xz / 2.4 + vP.y, 0.12, 0.5) * 0.7;
    } else if (kind < 13.5) {
      float r = length(vP.xz), a = atan(vP.x, vP.z), up = step(kind, 12.5),
        in_ = min(r - vI.z, vI.w - r),
        bed = up * smoothstep(10.0, 13.0, in_) * smoothstep(40.0, 36.0, in_),
        soil = texture(noiseMap, vP.xz / 340.0).r, wa = turns(vP.xz);
      vec2 g = vec2(a * ${f1(MERIDIANS / TAU)}, r / ${STEP.toFixed(1)}),
        m = weave(g, vec2(wa * ${f1(MERIDIANS / TAU)}, fwidth(r) / ${STEP.toFixed(1)}));
      rough = mix(0.35, 0.16 + 0.35 * soil + 0.4 * bed, up);
      body = FLOOR * mix(0.9, (0.70 + 0.55 * soil) * (1.0 - 0.5 * bed), up);
      c = tint(vI.y)
        * ((m.x * 0.050 + m.y * 0.110) * mix(1.25, 1.0, up) * (1.0 - bed)
        + bed * dots(vec2(a * r, r) / 3.4, 0.10, 0.55) * 0.9);
      // Skin of houses and towers: dark glass with the same grid, a few lines and points of light
      // behind it.
      if (up < 0.5) {
        vec2 k = (abs(fract(vec2(a * ${f1(MERIDIANS / 8 / TAU)}, r / ${(STEP * 4).toFixed(1)})
          + 0.5) - 0.5)) * vec2(r * ${f1((TAU * 8) / MERIDIANS)}, ${(STEP * 4).toFixed(1)});
        float px = fwidth(r) + 0.02;
        c += tint(6.0) * smoothstep(1.5 + px, 1.5 - px, length(k)) * min(1.0, 1.8 / px) * 0.8;
      }
    } else if (kind < 14.5) {
      // The square: polished, all ways cross on it. Eight mouths, a way around the globe and
      // pedestrian crossing stripes.
      vec2 m = weave(vU, fwidth(vU));
      rough = 0.42;
      c = facade(vP, vec2(vU.x / 32.0, vP.y + 1100.0), id0, 32.0, vI.z, 0.34, body);
      c += mix(tint(vI.z), tint(5.0), 0.4) * (m.x * 0.034 + m.y * 0.050);
    } else {
      float r = length(vP.xz), a = atan(vP.x, vP.z), k = floor(a * ${f1(AVENUES / TAU)} + 0.5),
        da = a - k * ${f1(TAU / AVENUES)}, along = r * cos(da), x = abs(r * sin(da)),
        main = 1.0 - mod(abs(k), 2.0), half_ = mix(44.0, 58.0, main),
        aa = max(length(fwidth(vP.xz)), 1e-3) * 0.75, wa = turns(vP.xz);
      vec3 q = normalize(n
        + vec3(texture(noiseMap, vP.xz / 61.0).b - 0.5, 0.0,
        texture(noiseMap, vP.zx / 61.0).b - 0.5) * 0.012);
      float g = graze(q, e), f = 0.05 + 0.72 * g * g * g * g;
      c = FLOOR * 0.55 * lit(vP, n) + env(reflect(-e, q), 2.0) * f + gleam(vP, q, e, 0.014) * f;
      vec2 m = weave(vec2(a * ${f1(MERIDIANS / TAU)}, r / ${STEP.toFixed(1)}),
        vec2(wa * ${f1(MERIDIANS / TAU)}, fwidth(r) / ${STEP.toFixed(1)}));
      float mouth = step(x, half_) * step(388.0, along);
      c += tint(3.0) * (m.x * 0.050 + m.y * 0.110) * (1.0 - 0.7 * mouth);
      float edge = smoothstep(0.55 + aa, 0.55, abs(x - half_)) * step(446.0, along),
        around = max(smoothstep(0.55 + aa, 0.55, abs(r - 388.0)),
        smoothstep(0.55 + aa, 0.55, abs(r - 446.0)) * step(half_, x)),
        zebra = step(x, half_ - 5.0) * cover(x / 13.0, 0.10, 0.60, aa / 13.0)
        * smoothstep(462.0 - aa, 462.0 + aa, along) * smoothstep(506.0 + aa, 506.0 - aa, along);
      float flow = fract(along / 46.0 - time * 0.22),
        lead = (1.0 - main) * smoothstep(0.9 + aa, 0.9, abs(x - 9.0)) * step(512.0, along)
        * (0.25 + 0.75 * smoothstep(0.35, 1.0, flow));
      float gain = min(1.0, 1.1 / aa + 0.25);
      c += tint(6.0) * (edge * 0.42 + around * 0.34 + zebra * 0.150 + lead * 0.55) * gain;
    }
    if (body.x >= 0.0) c += dark(vP, n, e, rough, body);
    gl_FragColor = vec4(safe(c), 1.0);
  }
`
// Trial with the real material (surface.js), only with ?probe= in the address.
// The shadow of one row of houses on its floor and on the wall above it.
const contactAt = (y, mid) => `
      q = vec2(max(0.0, abs(r - ${mid.toFixed(1)}) - ${HALF.toFixed(1)}),
        max(0.0, way - off * ${mid.toFixed(1)} / r));
      if (n.y > 0.5) {
        if (abs(p.y - ${y.toFixed(1)}) < 14.0)
          s *= 1.0 - 0.72 * exp(-length(q) / 17.0) - 0.22 * exp(-length(q) / 75.0);
      } else if (length(q) < 16.0 && p.y > ${y.toFixed(1)} - 1.0)
        s *= 1.0 - 0.70 * exp(-(p.y - ${y.toFixed(1)}) / 15.0);`
const CONTACT = `
  // Small contact shadows, computed from the plan: at every base, edge and under every ceiling.
  float contact(vec3 p, vec3 n) {
    float r = length(p.xz), t = fract(atan(p.x, p.z) * ${f1(AVENUES / TAU)} + 0.5),
      k = mod(floor(atan(p.x, p.z) * ${f1(AVENUES / TAU)} + 0.5), 2.0),
      off = abs(t - 0.5) * r * ${f1(TURN)}, s = 1.0,
      way = k > 0.5 ? ${gap(1).toFixed(1)} : ${gap(0).toFixed(1)};
    vec2 q;
    ${LEVELS.flatMap((l) => l.rows.map(([mid]) => contactAt(l.y, mid))).join('\n  ')}
    if (r > 1180.0 && r < 1460.0 && p.y > 200.0 && p.y < ${(CARRY + 1).toFixed(1)})
      s *= 1.0 - 0.70 * exp(-(${CARRY.toFixed(1)} - p.y) / 34.0);
    float a = min(abs(atan(p.x, p.z)), 3.14159265 - abs(atan(p.x, p.z))) * r;
    if (n.y > 0.5 && abs(p.y) < 14.0) {
      vec2 h = max(abs(vec2(a - 0.377 * r, r - 999.0)) - vec2(0.13 * r, 31.0), 0.0);
      s *= 1.0 - 0.45 * exp(-length(h) / 40.0);
    }
    return max(s, 0.06);
  }
`
const FRAG_TRIAL = () =>
  patch(FRAG, [
    ['float line(float x, float w)', `${SURFACE} ${CONTACT}\nfloat line(float x, float w)`],
    [
      'float rough = 0.5;',
      `
        // Where the slope changes from pixel to pixel, the highlight would jump while the camera
        // moves.
        float rough = 0.5;
        float quad = kind < 0.5 || (kind > 9.5 && kind < 11.5) ? 1.0 : kind > 13.5 && kind < 14.5
          ? (hash(vec2(floor(vU.x / 6.4), id0 * 9.0)) < 0.16 ? 3.0 : 0.0)
          : kind > 12.5 && kind < 13.5 ? 3.0 : 2.0;
        Skin S = skin(vP, n, quad, kind < 0.5 ? 150.0 : quad > 2.5 && kind < 13.5 ? 230.0 : 128.0,
          vU * ${STEP.toFixed(1)}, kind > 13.5 && kind < 14.5 ? 1.0 : 0.0);
        float fine = smoothstep(2200.0, 500.0, dist), shade = contact(vP, n);
        S.n = normalize(mix(n, S.n, fine));
        float wild = clamp(length(fwidth(S.n)) * 2.2 - 0.05, 0.0, 1.0);
        S.n = normalize(mix(S.n, n, wild * 0.9));
        S.rough = max(S.rough, wild);
      `,
    ],
    [
      'c = FLOOR * 0.55 * lit(vP, n) + env(reflect(-e, m), 3.4) * f + gleam(vP, m, e, 0.020) * f;',
      'c = wet(vP, n, e, S, shade);',
    ],
    [
      'c = FLOOR * 0.55 * lit(vP, n) + env(reflect(-e, q), 2.0) * f + gleam(vP, q, e, 0.014) * f;',
      'c = wet(vP, n, e, S, shade);',
    ],
    [
      `
        c = BELOW * vec3(0.090, 0.117, 0.102) + env(reflect(-e, m), 0.6) * f
          + gleam(vP, m, e, 0.02) * (0.10 + f) + SHAFT * 0.010 * POWER / (r + 60.0);
      `,
      'c = basin(vP, e) * mix(0.55, 1.0, smoothstep(0.0, 26.0, min(r - 566.0, 960.0 - r)));',
    ],
    [
      'if (body.x >= 0.0) c += dark(vP, n, e, rough, body);',
      `
        if (kind > 11.5 && kind < 12.5) {
          c = c * 0.75 + wet(vP, n, e, S, shade);
          body = vec3(-1.0);
        }
        if (body.x >= 0.0) {
          float up = abs(n.y) > 0.7 ? 0.0 : 1.0, gl = 0.0;
          rough = mix(rough, 0.12 + 0.75 * S.rough, fine);
          vec3 r = reflect(-e, S.n);
          float g = graze(S.n, e), f = 0.05 + 0.55 * g * g * g * g;
          c = c * mix(1.0, 0.62, fine)
            + (dark(vP, S.n, e, rough, body * mix(1.0, S.tone, fine)) * shade
            + body * S.tone * calm_(spill(vP, S.n)) * 0.85
            + calm_(signs(vP, r, rough + 0.1)) * f * 0.5 * up) * mix(1.0, S.shade, fine)
            + tint(6.0) * S.lamp * S.lamp * 0.34 * fine;
          if (kind > 13.5) {
            vec4 b = behind(vP, n, e, gl);
            if (gl > 0.0)
              c = mix(c, b.rgb * 0.62 + env(reflect(-e, n), 1.2) * (0.05 + 0.8 * g * g * g * g)
              + mix(calm_(signs(vP, reflect(-e, n), 0.03)), signs(vP, reflect(-e, n), 0.03), 0.12)
              * f, gl * smoothstep(3400.0, 1500.0, dist));
          }
        }
      `,
    ],
  ])
export const material = (u) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: VERT,
    fragmentShader: PROBE ? FRAG_TRIAL() : FRAG,
    side: THREE.DoubleSide,
  })

// Trees: a crown of small points on a dark stem. Fewer points are drawn at a distance.
export function trees(spots, u) {
  const r = seeded('tree-light'),
    stem = new Builder()
  stem.add(new THREE.CylinderGeometry(0.35, 1.3, 34, 5).translate(0, 17, 0), [METAL, 0, 0, 0])
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4,
      m = new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(0.75 + 0.2 * r(), a, 0, 'YXZ'))
        .setPosition(0, 22 + i * 2.2, 0)
    stem.add(
      new THREE.CylinderGeometry(0.12, 0.42, 17, 4).translate(0, 8.5, 0),
      [METAL, 0, 0, 0],
      m,
    )
  }
  const m = new THREE.Matrix4(),
    mesh = new THREE.InstancedMesh(
      stem.geometry(),
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: `
            attribute vec4 info;
            varying vec3 vP;
            varying vec3 vN;
            varying vec3 vEye;
            void main() {
              vec4 w = instanceMatrix * vec4(position, 1.0);
              vP = w.xyz;
              vN = normalize(mat3(instanceMatrix) * normal);
              vEye = cameraPosition - modelMatrix[3].xyz;
              gl_Position = projectionMatrix * modelViewMatrix * w;
            }
          `,
        fragmentShader: `
          varying vec3 vP;
          varying vec3 vN;
          varying vec3 vEye;
          ${GLOW}
          void main() {
            gl_FragColor = vec4(safe(FLOOR * 0.8 * lit(vP, normalize(vN))), 1.0);
          }
        `,
      }),
      spots.length,
    )
  spots.forEach(([p, s], i) =>
    mesh.setMatrixAt(
      i,
      m.compose(
        p,
        new THREE.Quaternion().setFromAxisAngle(up3, i * 2.4),
        V(s, s * (0.9 + (i % 7) * 0.05), s),
      ),
    ),
  )
  mesh.frustumCulled = false
  mesh.userData.airy = true
  const n = 210,
    lobes = [
      [0, 45, 0, 15],
      [10, 38, 4, 11],
      [-9, 39, 6, 11],
      [-3, 37, -11, 11],
      [7, 41, -8, 10],
      [0, 55, 1, 9],
    ],
    p = new Float32Array(n * 3),
    own = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const l = lobes[i % 6],
      t = Math.acos(1 - 2 * r()),
      k = r() * TAU,
      d = l[3] * (0.35 + 0.65 * Math.sqrt(r())) * 1.08
    p.set(
      [
        l[0] + d * Math.sin(t) * Math.sin(k),
        l[1] + 0.8 * d * Math.cos(t),
        l[2] + d * Math.sin(t) * Math.cos(k),
      ],
      i * 3,
    )
    own.set([i / n, r()], i * 2)
  }
  const g = new THREE.InstancedBufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(p, 3))
    .setAttribute('own', new THREE.BufferAttribute(own, 2))
    .setAttribute(
      'tree',
      new THREE.InstancedBufferAttribute(
        new Float32Array(spots.flatMap(([q, s], i) => [q.x, q.y, q.z, s])),
        4,
      ),
    )
    .setAttribute(
      'sort',
      new THREE.InstancedBufferAttribute(
        new Float32Array(spots.flatMap((s, i) => [(i * 2.4) % TAU, s[2] ?? 0])),
        2,
      ),
    )
  g.instanceCount = spots.length
  const crown = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec2 own;
        attribute vec4 tree;
        attribute vec2 sort;
        uniform float time;
        varying vec3 vC;
        ${REACH}
        void main() {
          float a = sort.x, c = cos(a), s = sin(a);
          vec3 q = position;
          q.xz = mat2(c, -s, s, c) * q.xz;
          q.x += 0.35 * sin(time * 0.7 + own.y * 30.0 + tree.x);
          vec3 p = tree.xyz + q * tree.w;
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          float z = max(1.0, -v.z), px = projectionMatrix[1][1] * 540.0 / z,
            part = clamp(2300.0 / z, 0.34, 1.0);
          if (own.x > part || z > 8200.0) {
            gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
            gl_PointSize = 0.0;
            vC = vec3(0.0);
            return;
          }
          float size = (0.30 + 0.38 * own.y) * px, r = max(1.0, length(p.xz)),
            side = 0.35 + 0.65
            * clamp(0.5 - 0.5 * dot(normalize(q.xz + 1e-3), p.xz / r) * 1.4, 0.0, 1.0),
            high = clamp((position.y - 24.0) / 40.0, 0.0, 1.0);
          gl_PointSize = clamp(size * 1.35 / sqrt(part), 1.5, 9.0);
          vC = mix(tint(4.0), tint(6.0), own.y * own.y * 0.8 + 0.2 * sort.y)
            * (0.16 + POWER / (r + 200.0) * 0.55 * side * sunAt(p)) * (0.45 + 0.65 * high)
            * min(1.0, 0.34 + size * 0.60) * smoothstep(8200.0, 4600.0, z)
            * smoothstep(3.0, 14.0, z);
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
          varying vec3 vC;
          void main() {
            float r = length(gl_PointCoord * 2.0 - 1.0);
            if (r > 1.0) discard;
            gl_FragColor = vec4(vC * exp(-r * r * 2.6), 1.0);
          }
        `,
    }),
  )
  crown.frustumCulled = false
  crown.renderOrder = 2
  mesh.add(crown)
  return mesh
}

// Offices: from afar a dark glass wall with thin joints, lit from within when taken. Near by the
// glass opens and shows the room.
const PANE_ = `
  uniform float time;
  varying vec2 vU;
  varying vec3 vE;
  varying vec3 vNw;
  varying float vState;
  varying float vNear;
  varying float vSeed;
  varying vec3 vC;
  varying vec3 vLook;
  ${GLOW}
  ${FACADE.replaceAll('vEye_ - p', 'vE')}
  void main() {
    float l = length(vE);
    vec3 e = vE / l,
      n = normalize(vNw
      + (vec3(hash(vec2(vSeed, 3.0)), hash(vec2(vSeed, 5.0)), hash(vec2(vSeed, 9.0))) - 0.5)
      * 0.035);
    if (dot(n, e) < 0.0) n = -n;
    float g = graze(n, e), f = 0.05 + 0.90 * g * g * g * g, taken = step(1.5, vState);
    vec2 w = clamp(fwidth(vU), 1e-5, 0.5);
    float joint = 1.0 - cover(vU.x, 0.008, 0.992, w.x) * cover(vU.y, 0.010, 0.990, w.y);
    vec3 c = env(reflect(-e, n), 0.8) * f + gleam(vC, n, e, 0.012) * f;
    c = mix(c, GLASS * 0.5 * (ABOVE * 4.0 + airAt(vC + n * 40.0).rgb), joint);
    float k = mix(clamp(f * 0.95 + (vState < 1.5 ? 0.12 : 0.0), 0.0, 1.0), 0.95, joint),
      wall = smoothstep(420.0, 1150.0, l);
    if (wall > 0.01) {
      vec3 body, b =
        facade(vC, vec2(atan(vC.x, vC.z) * ${f1(AVENUES / TAU)}, vC.y + 1100.0), 0.37, 60.0, 5.0,
        1.0, body);
      b = FRONT * (b + dark(vC, n, e, 0.42, body)) * (1.0 - 0.75 * joint)
        * (0.70 + 0.50 * hash(vec2(vSeed * 91.0, 1.0))) * mix(1.45, 0.62, sqrt(vU.y));
      // Gold marks a taken office.
      b += taken * GOLD
        * (0.032 * exp(-vU.y * 3.2) * smoothstep(0.0, 0.10, vU.x) * smoothstep(1.0, 0.90, vU.x)
        + 0.55 * cover(vU.y, 0.035, 0.050, w.y) * step(abs(vU.x - 0.5), 0.40));
      c = mix(c, b, wall);
      k = mix(k, 1.0
        - 0.30 * (1.0 - joint) * (1.0 - FRONT) * (1.0 - 0.7 * taken) * smoothstep(2200.0, 900.0, l),
        wall);
    }
    gl_FragColor = vec4(safe(c), k * vNear);
  }
`
export const PANE = !PROBE
  ? PANE_
  : patch(PANE_, [
      ['float mark(float x, float w)', `${SURFACE}\nfloat mark(float x, float w)`],
      ['wall = smoothstep(420.0, 1150.0, l)', 'wall = smoothstep(1500.0, 2700.0, l)'],
      [
        '  if (wall > 0.01) {',
        `
          c += signs(vC, reflect(-e, n), 0.025) * f * 1.6 * (1.0 - joint);
          float idle = step(vState, 0.5),
            low = 1.0 - 0.85 * step(0.52, hash(vec2(vSeed * 71.0, 4.0)))
            * hash(vec2(vSeed * 37.0, 8.0)), blind = idle * step(low, vU.y) * (1.0 - joint),
            slat = vU.y * 46.0, sw = fwidth(slat);
          vec3 cloth = GLASS * 1.1 * lit(vC, n)
            * mix(0.45 + 0.75 * smoothstep(0.0, 0.8, fract(slat)), 0.8, smoothstep(0.25, 0.8, sw));
          c = mix(c, cloth, blind);
          k = mix(k, 0.96, blind);
          vec2 mu = abs(vec2(fract(vU.x * 4.0 + 0.5) - 0.5, vU.y - 0.62));
          float bars =
            max(cover(vU.x * 4.0 + 0.5, 0.486, 0.514, w.x * 4.0), cover(vU.y, 0.614, 0.626, w.y));
          c = mix(c, GLASS * 0.35 * lit(vC, n), bars);
          k = mix(k, 0.95, bars);
          if (wall > 0.01) {
        `,
      ],
    ])
