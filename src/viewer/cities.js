// Plans of the virtual capitals: one per country in six ground plans, chosen so that neighbouring
// countries differ. Numbers only, in the units of plan.js. capital.js draws them. Plan format 1.
// The gate is at angle 0.
import { HULL, ROOM, HALF, PLINTH, SLAB, dir, roof as top } from './plan.js'
import { TAU } from './base.js'

const roof = (level, storeys = 1) => top(level, storeys),
  clamp = (x, min, max) => Math.max(min, Math.min(x, max))
const angle = (p) => (Math.atan2(p.x, p.z) + TAU) % TAU
const line = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n))
const arc = (a, b, r, y) =>
  line(Math.max(1, Math.ceil(Math.abs(b - a) * 9)), (t) => dir(a + t * (b - a), r, y))

// Frozen six-colouring of shared land arcs in viewer/geo/countries.json (Natural Earth).
// Keeping only the resulting classes prevents a new coastline from changing leases.
// Unlisted two-letter codes still get a plan. Never infer political status from these classes.
const classes = [
  'ag am as bb bh bo bt bz ci co cu dj dk ee ga gg gs gy hn ht hu io jp ma mg mm ms my nz sa sg sm sn ss sy sz tn tt tz',
  'al ar ax ba bg bm bn bs by cf cn de do fk gl gm hm it jo ke kw lk lr mf ml mx ng rw sr tg th uz vc vi vu za zm',
  'af aq aw bf bi bl br cm cy cz dz ec fj gw hr im in is ki kp lv mk mw na nf nl nr om ph pn pt se sl sx tf tl tr ua ug us vn',
  'ad ae be ca cg cl dm fi fo gd ge gq gr hk il ir jm kh kn kz lc li me mp mr mv ne pa pg pl pm py ro sd sv tw uy va vg ye zw',
  'ai ao au bd bj bw ch ck cr cw eg eh es et gu ie iq kg km ky lb lu mc md mo mu np pf pr qa ru sc si sk td tm tv ws xk',
  'at az cd cv er fm fr gb gh gn gt id je kr la ls lt ly mh mn mt mz nc ni no nu pe pk ps pw rs sb sh so st tc tj to ve wf',
]
const families = new Map(classes.flatMap((list, k) => list.split(' ').map((code) => [code, k])))
export const examples = ['dk', 'de', 'cz', 'pl', 'ch', 'fr']

// Level radii, vertical pitch, number and sweep of the separate terraces, rotation,
// ramp winding, tower style and architectural light. The gate at angle zero stays clear.
const designs = [
  ['crescent', [1580, 1000], 540, 1, 4.65, (i) => (i ? -0.35 : 0.23), -1.35, 0, '#ffb16b'],
  ['twins', [1140, 1480, 1140], 620, 2, 1.89, (i) => (i === 1 ? 0.2 : -0.23), 1.5, 1, '#8ee2ff'],
  ['orbit', [940, 1450, 1450, 940], 430, 3, 1.06, (i) => (i % 2 ? 0.18 : -0.18), -1, 3, '#4ce6c0'],
  ['helix', [1170, 1200, 1230, 1260, 1290], 410, 1, 1.64, (i) => 0.9 * (i - 2), 1.4, 2, '#ffa596'],
  [
    'petals',
    [980, 1210, 1450, 1450, 1210, 980],
    364,
    4,
    0.54,
    (i) => (i % 2 ? -0.16 : 0.16),
    1,
    0,
    '#cab0ff',
  ],
  [
    'steps',
    [1560, 1450, 1340, 1230, 1120, 1010, 900],
    320,
    1,
    1.91,
    (i) => -0.02 * i,
    -0.52,
    1,
    '#f4df87',
  ],
]

// Distance to a solid annular sector, including the radial ends. Clamping the
// projection to ONE of the radial edges is essential near the 0 / 2π seam.
export function distance(p, r, a, inner, outer, start, end, bottom, top) {
  const y = Math.max(bottom - p.y, p.y - top, 0)
  if (start <= a && a <= end) return Math.hypot(Math.max(inner - r, r - outer, 0), y)
  const c = Math.max(Math.cos(a - start), Math.cos(a - end))
  const z = clamp(r * c, inner, outer)
  return Math.sqrt(Math.max(0, r * r + z * z - 2 * r * z * c) + y * y)
}

// A distance to a closed obstacle is 1-Lipschitz. Certify the WHOLE straight
// segment from its midpoint or bisect. An unresolved segment fails closed.
export function clear(a, b, free, pad = 8) {
  const p = a.clone().lerp(b, 0.5),
    d = free(p) - pad,
    half = a.distanceTo(b) / 2
  if (d > half) return true
  return d > 0 && half > 0.1 && clear(a, p, free, pad) && clear(p, b, free, pad)
}

export function plan(country) {
  if (typeof country !== 'string' || !/^[a-zA-Z]{2}$/.test(country))
    throw new TypeError('Expected country code')
  const code = country.toLowerCase(),
    number = 26 * (code.charCodeAt(0) - 97) + code.charCodeAt(1) - 97
  const family = families.get(code) ?? number % designs.length
  const [kind, radii, pitch, wings, span, shift, turn, style, light] = designs[family]
  const levels = [],
    sectors = [],
    faces = [],
    rooms = [],
    towers = [],
    ramps = [],
    ways = []
  const step = TAU / wings,
    variation = ((number * 37) % 45) - 22
  const seed = (i) => ((i * 331 + number * 1237 + 7) % 16127) / 16127
  for (const [i, radius] of radii.entries()) {
    const mid = radius + variation,
      y = (i - (radii.length - 1) / 2) * pitch
    const level = {
      no: i + 1,
      y,
      inner: mid - 295,
      outer: mid + 295,
      rows: [[mid, 1]],
      streets: [mid + 224, mid - 224],
      arcs: [],
    }
    levels.push(level)
    let serial = 0
    for (let s = 0; s < wings; s++) {
      const centre = (s + 0.5) * step + shift(i) + variation / 500
      const from = centre - span / 2,
        to = centre + span / 2
      const start = from - 139 / mid,
        end = to + 139 / mid
      const sector = { level, row: 0, mid, storeys: 1, from, to, s }
      sectors.push(sector)
      level.arcs.push({ start, end })
      // Two curved streets and an avenue at each end.
      for (const r of level.streets) ways.push(arc(start, end, r, y + 3))
      for (const a of [start, end]) ways.push(level.streets.map((r) => dir(a, r, y + 3)))

      for (const side of [1, -1]) {
        const r = mid + side * HALF,
          count = Math.ceil((span * r) / ROOM.w),
          delta = span / count
        faces.push({ ...sector, r, side, count, step: delta, first: rooms.length })
        for (let k = 0; k < count; k++) {
          const index = rooms.length,
            a = from + (k + 0.5) * delta
          const id = code + '/' + level.no + '-' + String(++serial).padStart(3, '0')
          rooms.push({
            index,
            id,
            level,
            a,
            turn: a + (side < 0 ? Math.PI : 0),
            storey: 0,
            front: dir(a, r, y + PLINTH),
            normal: dir(a, side),
            w: 2 * r * Math.tan(delta / 2),
            h: ROOM.h,
            d: ROOM.d,
            taper: (side * ROOM.d) / r,
            street: mid + side * 224,
            seed: seed(index),
            entry: start,
            side,
          })
        }
      }

      // The highest and lowest terraces form the skyline. Towers between terraces stay within the
      // available headroom.
      const count = Math.max(2, Math.floor((span * mid) / (family === 5 ? 290 : 245)))
      for (let j = 0; j < count; j++) {
        const u = (j + 0.5) / count,
          a = from + u * span
        const quality = seed(towers.length * 17 + 3)
        const height = [1050 - 760 * u, 380 + 750 * Math.sin(Math.PI * u), 570, 740, 460, 690][
          family
        ]
        const put = (y, h) => {
          const wide = 36 + 23 * quality
          towers.push({ a, r: mid, c: dir(a, mid), y, h, wide, style, seed: quality })
        }
        if (i === radii.length - 1) put(roof(level), height * (0.78 + 0.22 * quality))
        else if (family !== 5 || j % 3 === 0)
          put(roof(level), (pitch - 180) * (0.36 + 0.42 * quality))
        if (i === 0 && family !== 5 && j % 2 === 0)
          put(y - SLAB, -(family === 0 ? 240 : 500) * (0.4 + 0.6 * quality))
      }
    }
  }

  // Open annulus inside every terrace. The ramp is a polyline, shared by
  // rendering and inspection. Its two flat landings meet the inner streets.
  for (let i = 1; i < levels.length; i++) {
    const lo = levels[i - 1],
      hi = levels[i]
    for (let s = 0; s < wings; s++) {
      const mid = (l) => (l.arcs[s].start + l.arcs[s].end) / 2
      const a = mid(lo),
        b = mid(hi),
        radius = 414 + 24 * Math.sin(i)
      const curve = line(32, (t) => {
        const phi = a + t * (b - a) + turn * Math.sin(Math.PI * t)
        return dir(phi, radius + 55 * Math.sin(Math.PI * t), lo.y + 4 + t * t * (3 - 2 * t) * pitch)
      })
      const points = [dir(a, lo.streets[1], lo.y + 4), ...curve, dir(b, hi.streets[1], hi.y + 4)]
      ramps.push({ points, half: 22 })
    }
  }

  function officeAt(q, list = rooms) {
    const a = angle(q)
    for (const f of faces) {
      const h = q.y - f.level.y - PLINTH
      if (h < 0 || h >= ROOM.h || a < f.from || a >= f.to) continue
      const i = Math.min(f.count - 1, Math.floor((a - f.from) / f.step))
      const room = list[f.first + i]
      const depth = (room.front.x - q.x) * room.normal.x + (room.front.z - q.z) * room.normal.z
      if (depth >= -1e-8 && depth <= ROOM.d) return room
      if (depth > ROOM.d && depth < HALF + 5) return 'core'
    }
    return null
  }

  function free(q, list = towers) {
    const r = Math.hypot(q.x, q.z),
      a = angle(q)
    let d = Math.max(0, HULL - q.length())
    for (const s of sectors) {
      const l = s.level,
        { start, end } = l.arcs[s.s]
      d = Math.min(d, distance(q, r, a, l.inner, l.outer, start, end, l.y - SLAB, l.y))
      // Includes the cornice, tangent corners and side walls.
      d = Math.min(
        d,
        distance(q, r, a, s.mid - HALF - 25, s.mid + HALF + 25, s.from, s.to, l.y, roof(l)),
      )
    }
    for (const t of list) {
      const dx = Math.max(0, Math.hypot(q.x - t.c.x, q.z - t.c.z) - t.wide)
      const dy = Math.max(0, Math.min(t.y, t.y + t.h) - q.y, q.y - Math.max(t.y, t.y + t.h))
      d = Math.min(d, Math.hypot(dx, dy))
    }
    return d
  }

  function block(was, p, list = towers) {
    const solid = (q) => free(q, list)
    if (clear(was, p, solid, 6)) return
    // Keep the last free point, also for long fast steps across thin slabs.
    const dest = p.clone()
    let lo = 0,
      hi = 1
    for (let i = 0; i < 12; i++) {
      const t = (lo + hi) / 2
      if (clear(was, p.copy(was).lerp(dest, t), solid, 6)) lo = t
      else hi = t
    }
    p.copy(was).lerp(dest, lo)
  }

  const gate = dir(0, HULL - 60, 85)
  function route(room) {
    const y = room.level.y + 66,
      r = room.street,
      a = room.entry
    return [gate.clone(), dir(0, 290, 85), ...arc(0, a, 290, y), ...arc(a, room.a, r, y)]
  }
  function way(from, room) {
    const path = route(room)
    if (from.length() >= HULL) return path
    // Snap to the closest reachable point of the route, or leave the
    // current office street along its own checked path in reverse.
    const join = (via) => {
      for (let i = via.length - 1; i >= 0; i--) if (clear(from, via[i], free)) return via.slice(i)
    }
    const direct = join(path)
    if (direct) return direct
    const nearby = rooms
      .map((r) => ({ r, d: r.front.distanceToSquared(from) }))
      .sort((a, b) => a.d - b.d)
    for (const { r } of nearby) {
      const escape = join(route(r).slice(1).reverse())
      if (escape) return [...escape, ...path.slice(2)]
    }
    throw new RangeError('Start from the gate or a clear street')
  }
  const courses = () => ({
    offices: rooms.map(route),
    ramps: ramps.map((r) => r.points.map((p) => p.clone().setY(p.y + 60))),
    streets: ways.map((w) => w.map((p) => p.clone().setY(p.y + 60))),
  })
  return {
    version: 1,
    code,
    kind,
    light,
    levels,
    LEVELS: levels,
    HULL,
    ROOM,
    faces,
    sectors,
    rooms,
    offices: () => rooms,
    towers,
    ramps,
    ways,
    gate,
    way,
    officeAt,
    free,
    block,
    courses,
  }
}
