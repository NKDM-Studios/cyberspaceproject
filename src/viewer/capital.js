// Virtual capital, built from a country plan (cities.js) with the materials of Cyber Central.
// Capitals differ in shape (ground plan, outline, heights) and slightly in hue. Building runs in
// steps of a few milliseconds so that rendering continues; dispose removes the city completely.
import * as THREE from 'three'
import { glass } from './glass.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { seeded, V, TAU, PX, DPR } from './base.js'
import { HULL, HALF, PLINTH, SLAB, ROOM, dir, roof } from './plan.js'
import { plan as planOf, clear, distance } from './cities.js'
import { Place, emptyOffices, banner } from './city.js'
import { Builder, KIND, rise, winding, material, trees } from './skyline-dawn.js'
import {
  airBlock,
  sky,
  halo,
  clouds,
  shaft,
  traffic,
  lamps,
  GLOW,
  TINTS,
  SIGN,
  MOOD,
} from './dawn.js'
import { PLATE } from './rent.js'

const { PANEL, METAL, LIGHT, TOWER, ROAD, DECK, UNDER, GARDEN, RIM, HEDGE } = KIND,
  UP = V(0, 1, 0),
  clamp = THREE.MathUtils.clamp
// Hue offset of the light for each of the six ground plans, in radians (read by the haze in
// dawn.js).
const HUES = {
  crescent: -0.1,
  twins: 0.06,
  orbit: -0.16,
  helix: 0.12,
  petals: 0.18,
  steps: -0.05,
}
const FONT = '"Bahnschrift", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  STREET = 34,
  AVENUE = 26,
  OFF = 75 // Half widths. OFF: distance of the avenue from the last house.

// Ground: a terrace is an arc with two streets, avenues at its ends and houses in between.
const arc = (a, b, r, y) => {
  const n = Math.max(2, Math.ceil(((b - a) * r) / 34))
  return Array.from({ length: n + 1 }, (_, i) => dir(a + ((b - a) * i) / n, r, y))
}
function* terrace(B, plan, level, tone, out, rnd) {
  const y = level.y,
    [A, Z] = [level.inner, level.outer],
    mid = level.rows[0][0],
    clearOf = (p, pad) =>
      plan.towers.every(
        (t) =>
          t.h < 0 ||
          Math.abs(t.y - p.y) > 40 ||
          Math.hypot(p.x - t.c.x, p.z - t.c.z) > t.wide * 1.3 + pad,
      )
  for (const s of plan.sectors.filter((s) => s.level === level)) {
    const { start, end } = level.arcs[s.s],
      a = s.from,
      b = s.to,
      ends = [a - OFF / mid, b + OFF / mid],
      n = Math.round(((end - start) * Z) / 32),
      radial = (p) => dir(Math.atan2(p.x, p.z), 1)
    B.sweep(
      [
        [A, y],
        [(A * 2 + Z) / 3, y],
        [(A + Z * 2) / 3, y],
        [Z, y],
      ],
      start,
      end,
      [DECK, tone, A, Z],
      { steps: n },
    )
    B.sweep(
      [
        [A, y - SLAB],
        [(A + Z) / 2, y - SLAB - 5],
        [Z, y - SLAB],
      ],
      start,
      end,
      [UNDER, tone, A, Z],
      { steps: n, out: () => V(0, -1, 0) },
    )
    for (const [r, q] of [
      [A, -1],
      [Z, 1],
    ]) {
      // Long edges: windows under a projecting edge, thin lines of light.
      B.sweep(
        [
          [r, y + 1],
          [r + q * 7, y + 1],
          [r + q * 9, y - 1.5],
          [r + q * 3, y - SLAB],
          [r, y - SLAB],
        ],
        start,
        end,
        [RIM, tone, q, 0],
        { steps: n, out: (p) => dir(Math.atan2(p.x, p.z), q, (p.y - y + SLAB / 2) / 40) },
      )
      B.sweep(
        [
          [r + q * 9.4, y - 1.9],
          [r + q * 9.4, y - 1.0],
        ],
        start,
        end,
        [LIGHT, tone, 1.2, 1],
        { out: (p) => radial(p).multiplyScalar(q) },
      )
    }
    for (const [k, q] of [
      [start, -1],
      [end, 1],
    ]) {
      const t = dir(k + (q * Math.PI) / 2),
        P = (u, v) =>
          dir(k, A - 7 + (Z - A + 14) * u, y - SLAB + (SLAB + 1) * v).addScaledVector(t, 1)
      B.grid(12, 1, P, [PANEL, 0.5, 0.95, 0], {
        uv: (u, v) => [u * (Z - A), v * SLAB],
        out: () => t,
      })
      B.grid(
        12,
        1,
        (u, v) => P(u, 0.955 + 0.013 * v).addScaledVector(t, 0.6),
        [LIGHT, tone, 1, 1],
        { out: () => t },
      )
    }
    yield
    // Streets, avenues, hedges, lamps and trees.
    for (const r of level.streets) {
      B.ribbon(arc(ends[0], ends[1], r, y + 1.4), STREET, [ROAD, r, STREET, tone])
      for (const q of [-1, 1]) {
        const h = r + q * (STREET + 9),
          f = a + 0.01,
          t = b - 0.01,
          m = Math.max(3, Math.round(((t - f) * h) / 260))
        for (let i = 0; i < m; i++)
          B.sweep(
            [
              [h - 2.6, y],
              [h - 2.2, y + 3.6],
              [h + 2.2, y + 3.6],
              [h + 2.6, y],
            ],
            f + ((t - f) * (i + 0.05)) / m,
            f + ((t - f) * (i + 0.94)) / m,
            [HEDGE, rnd(), 0, 0],
            {
              out: (p) =>
                V(0, 1, 0).add(
                  dir(Math.atan2(p.x, p.z), Math.sign(Math.hypot(p.x, p.z) - h) * 1.2),
                ),
            },
          )
      }
      for (const q of [-1, 1]) {
        const h = r + q * (STREET + 4),
          m = Math.round(((b - a) * h) / 78)
        for (let i = 0; i <= m; i++) {
          const p = dir(a + ((b - a) * (i + (q > 0 ? 0.5 : 0))) / (m + 0.5), h, y)
          B.add(new THREE.BoxGeometry(0.55, 15, 0.55).translate(p.x, y + 7.5, p.z), [
            METAL,
            0,
            0,
            0,
          ])
          out.lamps.push([p.setY(y + 15.5), 17, 0])
        }
      }
    }
    for (const k of ends)
      B.ribbon(
        Array.from({ length: 13 }, (_, i) =>
          dir(
            k,
            level.streets[0] +
              STREET -
              3 +
              ((level.streets[1] - level.streets[0] - 2 * STREET + 6) * i) / 12,
            y + 2.2,
          ),
        ),
        AVENUE,
        [ROAD, k + 9, AVENUE, tone],
      )
    for (const [r, wide] of [
      [A + 22, 14],
      [Z - 22, 14],
    ])
      for (let i = 0, m = Math.round(((end - start) * r) / 27); i < m; i++) {
        const p = dir(
          start + 0.02 + ((end - start - 0.04) * (i + rnd() * 0.6)) / m,
          r + (rnd() - 0.5) * wide,
          y,
        )
        if (clearOf(p, 8) && rnd() < 0.86) out.spots.push([p, 0.34 + rnd() * 0.34])
      }
    yield
    yield* house(B, s, tone, out, rnd, clearOf)
  }
}
// A house as in Cyber Central: plinth, cornice, roof garden, gables and small pavilions.
function* house(B, s, tone, out, rnd, clearOf) {
  const y = s.level.y,
    top = y + PLINTH + s.storeys * ROOM.h,
    i = s.mid - HALF,
    o = s.mid + HALF,
    a = s.from,
    b = s.to,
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
      { out: (p) => dir(Math.atan2(p.x, p.z), q, p.y > top + 14 ? 1 : p.y < top + 0.9 ? -0.8 : 0) },
    )
    B.sweep(
      [
        [r + q * 6.4, top + 14.4],
        [r + q * 6.4, top + 15.2],
      ],
      a,
      b,
      [LIGHT, tone, 1, 1],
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
  for (const [k, q] of [
    [a, -1],
    [b, 1],
  ]) {
    const n = dir(k + (q * Math.PI) / 2),
      P = (u, v) =>
        dir(k, i + 4 + (2 * HALF - 8) * u)
          .add(V(0, y + (top + 16 - y) * v, 0))
          .addScaledVector(n, 1)
    B.grid(12, 6, P, [TOWER, 0.31 + (s.s % 8) / 40, top - y, 28 + tone / 10], {
      uv: (u, v) => [u, v * (top + 16 - y)],
      out: () => n,
    })
    for (const u of [0, 1]) {
      const p = dir(k, i + 2 + (2 * HALF - 4) * u)
      B.add(
        new THREE.CylinderGeometry(7, 7, top + 16 - y, 16).translate(p.x, (top + 16 + y) / 2, p.z),
        [PANEL, 0.9, 1, 0],
      )
    }
  }
  yield
  for (let g = 0, n = Math.round(((b - a) * s.mid) / 13); g < n; g++) {
    const an = a + 0.02 + (b - a - 0.04) * rnd(),
      r = i + 24 + (2 * HALF - 48) * rnd(),
      p = dir(an, r, top + 16),
      w = Math.abs(winding((an > Math.PI ? an - TAU : an) * r, r, seed))
    if (w > 0.34 && w < 1.15 && clearOf(p, 5)) out.spots.push([p, 0.3 + rnd() * 0.36])
  }
  for (let g = 0, n = Math.round(((b - a) * s.mid) / 420); g < n; g++) {
    const p = dir(
      a + ((b - a) * (g + 0.3 + 0.4 * rnd())) / n,
      s.mid + (rnd() < 0.5 ? -1 : 1) * 78,
      top + 16,
    )
    if (!clearOf(p, 22)) continue
    B.add(new THREE.CylinderGeometry(13, 13, 10, 28, 1, true).translate(p.x, p.y + 5, p.z), [
      TOWER,
      0.5,
      10,
      12 + tone / 10,
    ])
    B.add(new THREE.CylinderGeometry(15, 14.6, 1.0, 32).translate(p.x, p.y + 10.6, p.z), [
      PANEL,
      0.4,
      1,
      0,
    ])
  }
}
function piers(B, faces) {
  for (const f of faces)
    for (let c = 0; c <= f.count; c++) {
      const a = f.from + c * f.step,
        m = new THREE.Matrix4()
          .makeRotationY(f.side > 0 ? a : a + Math.PI)
          .setPosition(dir(a, f.r / Math.cos(f.step / 2), f.level.y + PLINTH))
      B.add(
        new THREE.BoxGeometry(2.4, ROOM.h, 8).translate(0, ROOM.h / 2, 0),
        [PANEL, 0.5, 1, 0],
        m,
      )
    }
}
// Ramp between two levels. The plan gives both ends; the course is a spiral with a slope of at most
// 1 in 5. All turn in the same direction, so ramps between one pair of levels never intersect.
const RING = 430
export function spiral(r) {
  const a = r.points[0],
    b = r.points.at(-1),
    [ra, rb] = [a, b].map((p) => Math.hypot(p.x, p.z)),
    from = Math.atan2(a.x, a.z),
    rise = b.y - a.y
  let turn = (Math.atan2(b.x, b.z) - from + 2 * TAU) % TAU
  while (turn * RING < Math.abs(rise) * 5 + 700) turn += TAU
  const n = Math.ceil(turn / 0.12),
    s = (x, lo, hi) => {
      const t = clamp((x - lo) / (hi - lo), 0, 1)
      return t * t * (3 - 2 * t)
    },
    arm = Math.min(0.34, 1.35 / turn),
    end = s(1, 1 - arm, 1 + arm * 0.35)
  return {
    ...r,
    points: Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n
      return dir(
        from + turn * t,
        RING +
          ((ra - RING) * (1 - s(t, -arm * 0.35, arm))) / end +
          ((rb - RING) * s(t, 1 - arm, 1 + arm * 0.35)) / end,
        a.y + rise * s(t, arm * 0.35, 1 - arm * 0.35),
      )
    }),
  }
}
function ramp(B, r) {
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
      [LIGHT, 5, 1, 1],
    )
  }
}
function lanes(plan, levels, ramps) {
  // Moving lights along the streets, up the ramps and through the gate.
  const out = [],
    add = (points, count, speed, tint, back, wide = 1) =>
      out.push({ points, count, speed, tint, back, wide }),
    even = (p) => {
      const c = new THREE.CatmullRomCurve3(p)
      return [c.getSpacedPoints(128), c.getLength()]
    }
  for (const l of levels)
    for (const q of l.arcs)
      for (const r of l.streets)
        for (const [k, s] of [
          [0.62, 1],
          [0.34, 1],
          [-0.34, -1],
          [-0.62, -1],
        ]) {
          const h = r + k * STREET,
            cut = 64 / l.rows[0][0]
          add(
            even(arc(q.start + cut, q.end - cut, h, l.y + 4))[0],
            Math.max(2, Math.round(((q.end - q.start) * h) / 900)),
            s * (100 + 30 * Math.abs(k)),
            s > 0 ? 0 : l.no,
            0,
          )
        }
  for (const r of ramps) {
    const [pts, len] = even(r.points)
    for (const [k, s] of [
      [0.42, 1],
      [-0.42, -1],
    ])
      add(
        pts.map((p, i) => {
          const t = V()
            .subVectors(pts[Math.min(128, i + 1)], pts[Math.max(0, i - 1)])
            .setY(0)
            .normalize()
          return V(p.x - t.z * k * r.half, p.y + 5, p.z + t.x * k * r.half)
        }),
        Math.round(len / 330),
        s * 110,
        s > 0 ? 0 : 3,
        0,
      )
  }
  for (const [x, y, s] of [
    [40, 40, 1],
    [58, 52, 1],
    [-40, 40, -1],
    [-58, 52, -1],
  ])
    add(
      Array.from({ length: 129 }, (_, i) => V(x, y, HULL * 0.98 - ((HULL * 0.98 - 300) * i) / 128)),
      16,
      s * 150,
      s > 0 ? 0 : 6,
      0,
      1.1,
    )
  return out
}

// Center: the outline of the country as a curtain of light above a plate of points.
function outline(polygons) {
  // [longitude, latitude] to rings around 0, at most 215 wide. Distant islands are left out.
  const box = (p) => {
      const x = p[0].map((q) => q[0]),
        y = p[0].map((q) => q[1])
      return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]
    },
    size = (b) => (b[1] - b[0]) * Math.cos((((b[2] + b[3]) / 2) * Math.PI) / 180) * (b[3] - b[2]),
    list = polygons.map((p) => ({ p, b: box(p) })).sort((a, b) => size(b.b) - size(a.b)),
    m = list[0].b,
    wide = Math.max(m[1] - m[0], m[3] - m[2]) * 0.35
  const near = list.filter(
      ({ b }) =>
        b[0] > m[0] - wide && b[1] < m[1] + wide && b[2] > m[2] - wide && b[3] < m[3] + wide,
    ),
    all = near.reduce(
      (s, { b }) => [
        Math.min(s[0], b[0]),
        Math.max(s[1], b[1]),
        Math.min(s[2], b[2]),
        Math.max(s[3], b[3]),
      ],
      [999, -999, 999, -999],
    ),
    lon = (all[0] + all[1]) / 2,
    lat = (all[2] + all[3]) / 2,
    c = Math.max(0.12, Math.cos((lat * Math.PI) / 180))
  const rings = near.map(({ p }) =>
      p.map((r) => r.map(([x, y]) => new THREE.Vector2((x - lon) * c, -(y - lat)))),
    ),
    reach = Math.max(...rings.flat(2).map((v) => v.length()))
  for (const v of rings.flat(2)) v.multiplyScalar(215 / reach)
  return rings
}
const CURTAIN = { y: -40, h: 460 }
function emblem(polygons, u, tone) {
  const p = [],
    h = [],
    rings = outline(polygons),
    add = (x, z, k, f) => {
      p.push(x, CURTAIN.y + k * CURTAIN.h, z)
      h.push(k, f)
    }
  for (const poly of rings) {
    for (const r of poly)
      for (let i = 0; i < r.length; i++) {
        const a = r[i],
          b = r[(i + 1) % r.length]
        for (const [q, k] of [
          [a, 0],
          [b, 0],
          [b, 1],
          [a, 0],
          [b, 1],
          [a, 1],
        ])
          add(q.x, q.y, k, 1)
      }
    const all = poly.flat()
    for (const t of THREE.ShapeUtils.triangulateShape(poly[0], poly.slice(1)))
      for (const i of t) add(all[i].x, all[i].y, 0, 0)
  }
  const g = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
      .setAttribute('k', new THREE.BufferAttribute(new Float32Array(h), 2)),
    c = (TINTS[tone] ?? TINTS[6]).map((x) => x.toFixed(4)).join(', '),
    w = SIGN.letter.join(', ')
  const o = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
          attribute vec2 k;
          varying vec2 vK;
          varying vec3 vP;
          void main() {
            vK = k;
            vP = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
      fragmentShader: `
        uniform float time;
        varying vec2 vK;
        varying vec3 vP;
        void main() {
          vec3 c = vec3(${c}), w = vec3(${w});
          float y = vP.y, aa = max(fwidth(y), 1e-3), up = clamp(vK.x, 0.0, 1.0);
          if (vK.y > 0.5) {
            float row = abs(fract(y / 23.0 - time * 0.02 + 0.5) - 0.5) * 23.0,
              line = smoothstep(0.5 + aa, 0.5 - aa * 0.2, row) * min(1.0, 0.7 / aa + 0.15);
            gl_FragColor =
              vec4((c * 0.10 + mix(c, w, 0.6) * line * 0.42) * pow(1.0 - up, 1.8)
              + w * 0.9 * smoothstep(1.6 + aa, 0.4, y + ${(-CURTAIN.y).toFixed(1)}), 1.0);
          } else {
            vec2 g = vP.xz / 7.0;
            float px = max(fwidth(g.x) + fwidth(g.y), 1e-3), d = length(fract(g) - 0.5),
              dot_ = smoothstep(0.14 + px, 0.14 - px, d) * min(1.0, 0.35 / px);
            gl_FragColor = vec4(c * 0.045 + mix(c, w, 0.5) * dot_ * 0.40, 1.0);
          }
        }
      `,
    }),
  )
  o.renderOrder = 4
  return o
}

// The ring gate and the sign above it.
function plate(name, note) {
  const c = Object.assign(document.createElement('canvas'), { width: 1536, height: 384 }),
    g = c.getContext('2d'),
    rgb = (l, k = 1) =>
      `rgb(${l.map((x) => Math.round(255 * Math.pow(Math.min(1, x * k), 1 / 2.2))).join(',')})`
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1536, 384)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  let size = 190
  do g.font = `300 ${size}px ${FONT}`
  while (g.measureText(name).width > 1380 && (size -= 6) > 40)
  g.fillStyle = rgb(SIGN.letter, 0.85)
  g.fillText(name, 768, 142)
  g.font = `300 74px ${FONT}`
  g.fillStyle = rgb(SIGN.letter, 0.62)
  g.fillText(note, 768, 298)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
function gate(name, note) {
  const at = V(0, 95, HULL * 0.965),
    r = 340,
    t = 4.5,
    body = [],
    light = [],
    out = new THREE.Group()
  body.push(new THREE.TorusGeometry(r, t, 18, 160))
  light.push(new THREE.TorusGeometry(r - t * 1.07, t * 0.36, 6, 200))
  for (let i = 0; i < 4; i++)
    body.push(
      new THREE.CapsuleGeometry(t * 1.25, t * 14, 6, 20)
        .translate(r, 0, 0)
        .rotateZ((i * Math.PI) / 2 + Math.PI / 4),
    )
  for (const x of [-250, 250])
    body.push(
      new THREE.CylinderGeometry(1.2, 1.2, 120, 8)
        .rotateZ(-x / 1000)
        .translate(x * 0.94, r - 32, 0),
    )
  const steel = new THREE.Mesh(
      mergeGeometries(body.map((g) => g.toNonIndexed())),
      new THREE.MeshStandardMaterial({
        color: '#27404c',
        metalness: 0.7,
        roughness: 0.4,
        emissive: new THREE.Color(),
      }),
    ),
    line = new THREE.Mesh(
      mergeGeometries(light),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(...SIGN.letter).multiplyScalar(1.1),
        side: THREE.DoubleSide,
      }),
    )
  const map = plate(name, note),
    sign = new THREE.Mesh(
      new THREE.PlaneGeometry(760, 190),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: map } },
        transparent: true,
        side: THREE.DoubleSide,
        vertexShader: `
            varying vec2 vU;
            void main() {
              vU = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
        fragmentShader: `
          uniform sampler2D map;
          varying vec2 vU;
          void main() {
            vec2 u = vec2(gl_FrontFacing ? vU.x : 1.0 - vU.x, vU.y);
            vec3 t = texture2D(map, u).rgb;
            vec2 px = fwidth(vU), q = min(vU, 1.0 - vU) / px;
            float aa = px.y, line = smoothstep(0.008 + aa, 0.008 - aa * 0.2, abs(vU.y - 0.024)),
              edge = min(q.x, q.y), rim = smoothstep(2.6, 0.9, edge);
            gl_FragColor =
              vec4(vec3(${PLATE.join(', ')}) * (0.7 + 0.6 * vU.y)
              + vec3(${SIGN.letter.join(', ')}) * rim * 0.34 + t * ${SIGN.letters.toFixed(2)} * 1.15
              + vec3(${SIGN.letter.join(', ')}) * line * 0.4,
              clamp(${SIGN.cover.toFixed(2)} + 0.06 + t.g, 0.0, 1.0));
          }
        `,
      }),
    )
  sign.position.y = r + 122
  sign.renderOrder = 3
  sign.userData.map = map
  out.userData.steel = steel.material
  out.add(steel, line, sign)
  out.position.copy(at)
  return out
}

function twin(m, u) {
  const all = m.uniforms
  m.uniforms = {}
  const t = m.clone()
  m.uniforms = all
  t.uniforms = {
    ...all,
    ...Object.fromEntries(['time', 'k'].filter((x) => all[x]).map((x) => [x, u[x]])),
  }
  return t
}
export class Capital extends Place {
  // central: Cyber Central, whose glass, room and light maps are reused. turn: direction of the
  // gate. country: { code, polygons }.
  constructor(central, stage, country, name, title, note, turn) {
    super()
    Object.assign(this, {
      central,
      stage,
      code: country.code.toLowerCase(),
      name,
      turn,
      ready: false,
      group: new THREE.Group(),
      near: new THREE.Group(),
      u: { time: { value: 0 }, k: { value: 1 } },
    })
    this.group.add(this.near)
    this.group.visible = false
    this.plan = planOf(this.code)
    this.towers = this.plan.towers
    this.kind = this.plan.kind
    this.ramps = this.plan.ramps.map(spiral)
    this.rooms = this.plan.rooms.map((r) => {
      const t = {
        ...r,
        front: this.out(r.front.clone()),
        normal: this.out(r.normal.clone()),
        a: r.a + turn,
        turn: r.turn + turn,
        tenant: null,
        hall: null,
        open: 0,
      }
      t.q = new THREE.Quaternion().setFromAxisAngle(UP, t.turn)
      t.side = V(1, 0, 0).applyQuaternion(t.q)
      return t
    })
    this.work = this.build(country, title, note)
  }
  out(v) {
    return v.applyAxisAngle(UP, this.turn)
  } // Converts from plan coordinates (gate at angle 0) to world coordinates and back.
  in(v) {
    return v.applyAxisAngle(UP, -this.turn)
  }
  get axis() {
    return dir(this.turn)
  } // Points outwards through the gate.
  // Runs build steps for up to ms milliseconds. The caller sets the budget per frame.
  step(ms) {
    const end = performance.now() + ms
    do {
      if (this.work.next().done) return true
    } while (performance.now() < end)
    return false
  }
  warm(o) {
    const t = (this.tiny ??= new THREE.WebGLRenderTarget(2, 2, {
        type: THREE.HalfFloatType,
        depthTexture: new THREE.DepthTexture(2, 2),
      })),
      s = new THREE.Scene(),
      r = this.stage.renderer,
      was = r.getRenderTarget(),
      cull = o.frustumCulled
    o.frustumCulled = false
    s.children = [o]
    r.setRenderTarget(t)
    r.render(s, this.stage.camera)
    r.setRenderTarget(was)
    o.frustumCulled = cull
  } // Uploads one part to the GPU before it is needed.
  *build(country, title, note) {
    const { plan, u, near, turn } = this,
      levels = plan.levels.map((l) => ({ ...l, no: 1 + ((l.no - 1) % 5) })),
      out = { spots: [], lamps: [] },
      rnd = seeded('gardens ' + this.code),
      solid = [],
      skin = (B) => {
        const o = this.mesh(B.geometry().rotateY(turn), this.skin, 0, near)
        solid.push(o)
        return o
      }
    let steps = airBlock(
        plan.towers.map((t) => ({ ...t, c: this.out(t.c.clone()) })),
        {
          levels: levels.map((l) => ({
            ...l,
            arcs: l.arcs.map((q) => ({ start: q.start + turn, end: q.end + turn })),
          })),
          sectors: plan.sectors
            .map((s) => ({ ...s, ...this.wrap(s.from + turn, s.to + turn) }))
            .flatMap((s) =>
              s.to > TAU
                ? [
                    { ...s, to: TAU },
                    { ...s, from: 0, to: s.to - TAU },
                  ]
                : [s],
            ),
          heart: null,
        },
      ),
      s
    while (!(s = steps.next()).done) yield
    this.central.dawn.guest(u, (this.air = s.value))
    u.shift.value = HUES[this.kind] ?? 0
    this.skin = material(u)
    yield
    for (const [i, l] of plan.levels.entries()) {
      const B = new Builder()
      yield* terrace(B, plan, l, levels[i].no, out, rnd)
      piers(
        B,
        plan.faces.filter((f) => f.level === l),
      )
      yield
      const o = skin(B)
      yield
      this.warm(o)
      yield
    }
    for (let i = 0; i < plan.towers.length; i += 6) {
      const B = new Builder()
      for (const t of plan.towers.slice(i, i + 6)) {
        rise(B, t, out, levels)
        yield
      }
      const o = skin(B)
      yield
      this.warm(o)
      yield
    }
    {
      const B = new Builder()
      for (const r of this.ramps) {
        ramp(B, r)
        yield
      }
      const o = skin(B)
      yield
      this.warm(o)
      yield
    }
    for (const p of [...out.spots, ...out.lamps]) this.out(p[0])
    this.trees = trees(out.spots, u)
    near.add(this.trees)
    yield
    this.warm(this.trees)
    yield
    const { inside, panes } = emptyOffices(this.rooms, u, this.central.rooms_.geometry)
    near.add(inside, panes)
    this.warm(inside)
    yield
    const way = lanes(plan, levels, this.ramps)
    for (const l of way) for (const p of l.points) this.out(p)
    yield
    near.add(traffic(u, way, PX))
    yield
    near.add(lamps(u, out.lamps, PX, DPR))
    yield
    near.add((this.light_ = shaft(u, PX, DPR)))
    yield
    this.dome = sky(u, [this.axis])
    this.sea = clouds(u)
    near.add(this.sea)
    yield
    this.halo = halo()
    this.group.add(this.dome, this.halo)
    yield
    for (const [k, parent] of [
      ['glass', this.group],
      ['lattice', this.group],
      ['sparks', this.group],
      ['axis', this.group],
    ]) {
      const a = this.central[k]
      if (!a) continue
      const o = new a.constructor(a.geometry, twin(a.material, u))
      Object.assign(o, { renderOrder: a.renderOrder })
      o.userData.shared = 'all'
      if (k === 'glass') this.coat = glass(this, o, this.axis)
      parent.add(o)
    }
    const map = banner(title),
      m = twin(this.central.band.material, u)
    m.uniforms.map = { value: map }
    this.band = new THREE.Mesh(this.central.band.geometry, m)
    this.band.renderOrder = 5
    this.band.position.y = 1610
    this.band.userData = { shared: 'all', map }
    this.group.add(this.band)
    yield
    this.gate = gate(this.name, note)
    this.group.add(this.gate)
    this.out(this.gate.position)
    this.gate.rotation.y = turn
    {
      const r = 340 * 0.98,
        film = new THREE.Mesh(
          new THREE.PlaneGeometry(r * 2, r * 2),
          this.central.portals.skin.clone(),
        )
      film.material.uniforms.time = u.time
      film.renderOrder = 3
      this.gate.add(film)
    }
    this.doors = [{ at: this.gate.position.clone(), n: this.axis, r: 340 }]
    yield
    {
      const e = emblem(country.polygons, u, 2)
      e.rotation.y = turn
      near.add(e)
    }
    this.group.updateMatrixWorld(true)
    yield
    for (const o of [this.sea, this.trees, panes]) {
      this.warm(o)
      yield
    }
    this.solid = [...solid, this.trees, inside]
    this.seen = [this.dome, this.sea, ...solid, this.trees, inside, panes]
    this.tiny.dispose()
    this.ready = true
  }
  wrap(from, to) {
    const k = Math.floor(from / TAU) * TAU
    return { from: from - k, to: to - k }
  }
  // Lighting: shadows and reflections of this city go into the shared maps, then the haze follows.
  theme() {
    this.gate.userData.steel.emissive
      .setRGB(...MOOD.haze.low)
      .multiplyScalar(Math.min(0.9, 0.1 / MOOD.haze.low[1]))
  } // The colors have changed; all other users read them directly.
  *light() {
    this.group.visible = false
    this.theme()
    this.central.dawn.host = this
    this.atHome(() => this.central.dawn.bake(this.solid, this.seen, this.out(dir(0, 330, 60))))
    yield
    this.stage.haze.use(this.u, this.group)
  }

  // Walls: taken from the plan, rotated into place.
  roomAt(q) {
    const r = this.plan.officeAt(this.in(q.clone()))
    return r && r !== 'core' ? this.rooms[r.index] : r
  }
  free(p) {
    return this.plan.free(this.in(p.clone()))
  }
  solidAt(q) {
    // Distance to levels and towers. Houses are handled by hold(), where windows are open.
    const r = Math.hypot(q.x, q.z),
      a = (Math.atan2(q.x, q.z) + TAU) % TAU
    let d = 1e4
    for (const l of this.plan.levels) {
      if (Math.abs(q.y - l.y) > 900) continue
      for (const c of l.arcs)
        d = Math.min(d, distance(q, r, a, l.inner, l.outer, c.start, c.end, l.y - SLAB, l.y))
    }
    for (const t of this.towers) {
      const dx = Math.max(0, Math.hypot(q.x - t.c.x, q.z - t.c.z) - t.wide * 1.05),
        dy = Math.max(0, Math.min(t.y, t.y + t.h) - q.y, q.y - Math.max(t.y, t.y + t.h))
      d = Math.min(d, Math.hypot(dx, dy))
    }
    return d
  }
  block(was, p) {
    // Move up to the wall; the rest of the step slides along it.
    const f = (q) => this.solidAt(q),
      a = this.in(was.clone()),
      b = this.in(p.clone())
    if (clear(a, b, f, 6)) return
    if (f(a) < 6.1) {
      const g = this.slope(a)
      a.addScaledVector(g, 6.2 - f(a))
    }
    let lo = 0,
      hi = 1
    for (let i = 0; i < 10; i++) {
      const t = (lo + hi) / 2
      if (clear(a, a.clone().lerp(b, t), f, 6)) lo = t
      else hi = t
    }
    const at = a.clone().lerp(b, lo),
      rest = b.sub(at),
      n = this.slope(at),
      into = rest.dot(n)
    if (into < 0) rest.addScaledVector(n, -into)
    const next = at.clone().add(rest),
      short = f(next)
    if (short < 6.2) next.addScaledVector(this.slope(next), 6.2 - short)
    p.copy(this.out(clear(at, next, f, 5.6) ? next : at))
  }
  slope(q) {
    const e = 0.5,
      f = (v) => this.solidAt(v),
      x = V(e, 0, 0),
      y = V(0, e, 0),
      z = V(0, 0, e),
      n = V(
        f(q.clone().add(x)) - f(q.clone().sub(x)),
        f(q.clone().add(y)) - f(q.clone().sub(y)),
        f(q.clone().add(z)) - f(q.clone().sub(z)),
      )
    return n.lengthSq() > 1e-9 ? n.normalize() : V(0, 1, 0)
  }
  way(from, r) {
    try {
      return this.plan
        .way(this.in(from.clone()), this.plan.rooms[r.index])
        .map((v) => this.out(v.clone()))
    } catch {
      return []
    }
  }

  update(dt, time, camera) {
    const far = camera.position.distanceTo(this.group.position)
    this.u.time.value = time
    this.u.k.value = 0.3 + 0.7 * clamp((far - HULL * 0.9) / HULL, 0, 1)
    this.halo.material.uniforms.k.value = 0.14 + 0.86 * clamp((far - HULL) / 900, 0, 1)
    this.band.rotation.y = time * 0.025
    this.stage.haze.enabled = true
    this.coat?.()
  }
  dispose() {
    // Remove everything this city owns; resources shared with Cyber Central stay.
    this.group.removeFromParent()
    this.group.traverse((o) => {
      if (!o.geometry) return
      const own = o.userData.shared
      o.userData.map?.dispose()
      if (own !== 'all') {
        for (const k of own ?? []) o.geometry.deleteAttribute(k)
        if (own) o.geometry.setIndex(null)
        o.geometry.dispose()
      }
      for (const [k, x] of Object.entries(o.material.uniforms ?? {}))
        if (k === 'laneMap') x.value.dispose()
      o.material.dispose()
      if (o.isInstancedMesh) o.dispose()
    })
    this.air?.dispose()
    this.tiny?.dispose()
    this.work = null
  }
}
