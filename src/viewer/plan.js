// Layout of a city in its sphere: five levels around an open middle, ring streets, avenues from the
// gates, offices along the streets and towers on and below the levels. Numbers only: skyline.js
// draws the plan, city.js furnishes it. Angle 0 is the main gate (+z), angles grow towards +x.
// Heights are measured from the centre.
import { seeded, V, TAU } from './base.js'

// Radius of the glass sphere.
export const HULL = 2400
export const ROOM = { w: 128, h: 107, d: 114 },
  HALF = 120,
  PLINTH = 8,
  SLAB = 30,
  AVENUES = 8,
  HEART = { y: 70, r: 290, plaza: 560 }
const TURN = TAU / AVENUES,
  deg = Math.PI / 180,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  mod = (a, m) => ((a % m) + m) % m
// Half the width of an avenue. The four avenues from the gates are wider.
export const gap = (k) => (k % 2 ? 78 : 108)
export const dir = (a, r = 1, y = 0) => V(Math.sin(a) * r, y, Math.cos(a) * r)

// y: the street; inner, outer: edges of the level; rows: houses [radius of the wall in the middle,
// storeys]; streets: radii of the ring streets.
export const LEVELS = [
  { no: 1, y: -1000, inner: 450, outer: 1030, rows: [[740, 1]], streets: [945, 535] },
  { no: 2, y: -520, inner: 950, outer: 1530, rows: [[1240, 2]], streets: [1445, 1035] },
  {
    no: 3,
    y: 0,
    inner: 960,
    outer: 2090,
    rows: [
      [1720, 2],
      [1320, 2],
    ],
    streets: [1925, 1520, 1120],
  },
  { no: 4, y: 520, inner: 910, outer: 1490, rows: [[1200, 2]], streets: [1405, 995] },
  { no: 5, y: 1000, inner: 450, outer: 1030, rows: [[740, 1]], streets: [945, 535] },
]

// Offices: each sector lies between two avenues, and each side has its own offices.
export const faces = [],
  sectors = []
export function offices() {
  const out = []
  faces.length = sectors.length = 0
  for (const level of LEVELS) {
    let no = 0
    for (let s = 0; s < AVENUES; s++)
      for (const [row, [mid, storeys]] of level.rows.entries()) {
        const from = s * TURN + gap(s) / mid,
          to = (s + 1) * TURN - gap(s + 1) / mid
        sectors.push({ level, row, mid, storeys, from, to, s })
        for (const side of [1, -1]) {
          const r = mid + side * HALF,
            count = Math.round(((to - from) * r) / ROOM.w),
            step = (to - from) / count,
            w = 2 * r * Math.tan(step / 2)
          faces.push({ level, mid, side, storeys, from, to, count, step, first: out.length, r })
          for (let f = 0; f < storeys; f++)
            for (let c = 0; c < count; c++) {
              const a = from + (c + 0.5) * step,
                turn = side > 0 ? a : a + Math.PI,
                id = `${level.no}-${String(++no).padStart(3, '0')}`
              out.push({
                index: out.length,
                id,
                level,
                a,
                turn,
                storey: f,
                front: dir(a, r, level.y + PLINTH + f * ROOM.h),
                normal: dir(a, side),
                w,
                h: ROOM.h,
                d: ROOM.d,
                taper: (side * ROOM.d) / r,
                street: r + side * 82,
                seed: seeded('office ' + id)(),
              })
            }
        }
      }
  }
  return out
}
export const roof = (level, storeys) => level.y + PLINTH + storeys * ROOM.h + 16

// Towers; a negative h hangs down. Each form has one use: gates (a pair with a beam at each of the
// four main avenues), stores (wide drums), exchanges (tall waisted nets, one per quarter, the
// highest) and glass gardens (along the outer edge and on the roofs of the top level). The city
// rises towards the middle. Below hang four roots under the exchanges and bowls under the lowest
// level.
const dome = (r, share) => share * Math.sqrt(HULL * HULL - r * r)
export function towers() {
  const out = [],
    put = (form, a, at, y, h, wide, more = {}) =>
      out.push({
        form,
        a,
        r: at,
        c: dir(a, at),
        y,
        h,
        wide,
        style: 0,
        seed: 0.13 + 0.61 * ((out.length * 0.618) % 1),
        ...more,
      })
  const [l1, l2, l3, l4, l5] = LEVELS
  for (let s = 0; s < AVENUES; s++) {
    const a = (s + 0.5) * TURN
    put('garden', a, 1985, 0, 92, 88, { garden: true })
    put('garden', a, 740, roof(l5, 1), 100, 98, { garden: true })
    if (s % 2) put('store', a, 1720, roof(l3, 2), 330, 114)
    else {
      put('exchange', a, 1200, roof(l4, 2), dome(1200, 0.86) - roof(l4, 2), 116)
      put('exchange', a, 1240, l2.y - SLAB, -430, 104)
    }
    put('garden', a, 740, l1.y - SLAB, -76, 104)
    if (s % 2 === 0)
      for (const o of [-1, 1])
        put(
          'gate',
          s * TURN + (o * (gap(0) + 58)) / 1720,
          1720,
          roof(l3, 2),
          s % 4 ? 250 : 470,
          44,
          { beam: o < 0 },
        )
  }
  return out
}

// Ramps between levels as lines through [angle in degrees, radius, height]. Two per pair of levels,
// on opposite sides, each starting where the previous one ends, so that one route leads up and one
// down. The sides of the main gate and opposite it stay free.
export function ramps() {
  const out = [],
    curve = (b, points, half) => {
      for (const q of [b, b + 180])
        out.push({ points: points.map(([a, r, y]) => dir((q + a) * deg, r, y)), half })
    }
  curve(
    90,
    [
      [13, 1120, 4],
      [20, 1000, 10],
      [27, 878, 60],
      [36, 862, 180],
      [46, 862, 330],
      [56, 872, 460],
      [64, 920, 522],
      [72, 995, 526],
    ],
    30,
  )
  curve(
    90,
    [
      [-13, 1120, 4],
      [-20, 1010, 6],
      [-27, 905, -40],
      [-36, 890, -180],
      [-46, 890, -330],
      [-56, 900, -460],
      [-64, 955, -514],
      [-72, 1035, -515],
    ],
    30,
  )
  curve(
    180,
    [
      [-14, 995, 524],
      [-24, 1000, 580],
      [-34, 1000, 690],
      [-44, 1030, 810],
      [-54, 1075, 920],
      [-62, 1070, 985],
      [-70, 1010, 1006],
      [-78, 945, 1005],
    ],
    28,
  )
  curve(
    0,
    [
      [14, 1035, -516],
      [22, 950, -522],
      [30, 895, -590],
      [40, 880, -720],
      [50, 880, -860],
      [60, 890, -970],
      [68, 915, -996],
      [76, 945, -996],
    ],
    28,
  )
  return out
}

// Queries on positions.
const polar = (q) => [Math.hypot(q.x, q.z), mod(Math.atan2(q.x, q.z), TAU)]
export function officeAt(q, rooms) {
  // Returns the office, 'core' (a wall or a gable) or null.
  const [r, a] = polar(q)
  for (const f of faces) {
    const y = q.y - f.level.y - PLINTH
    if (
      y < 0 ||
      y > f.storeys * ROOM.h ||
      (r - f.mid) * f.side < 0 ||
      Math.abs(r - f.mid) > HALF ||
      a < f.from ||
      a > f.to
    )
      continue
    if (Math.abs(r - f.mid) < HALF - ROOM.d) return 'core'
    return rooms[
      f.first +
        Math.min(f.storeys - 1, Math.floor(y / ROOM.h)) * f.count +
        clamp(Math.floor((a - f.from) / f.step), 0, f.count - 1)
    ]
  }
  return null
}
export function free(q, list) {
  // Distance to the nearest wall, level or tower.
  const [r, a] = polar(q)
  let d = Math.max(20, HULL - q.length())
  for (const l of LEVELS) {
    const dr = Math.max(l.inner - r, r - l.outer, 0),
      dy = q.y > l.y ? q.y - l.y : Math.max(0, l.y - SLAB - q.y)
    d = Math.min(d, Math.hypot(dr, dy))
  }
  for (const s of sectors) {
    const da = a < s.from ? s.from - a : a > s.to ? a - s.to : 0,
      side = Math.min(da, TAU - da) * r,
      dr = Math.max(0, Math.abs(r - s.mid) - HALF),
      y0 = s.level.y,
      y1 = roof(s.level, s.storeys),
      dy = Math.max(y0 - q.y, q.y - y1, 0)
    d = Math.min(d, Math.hypot(side, dr, dy))
  }
  for (const t of list) {
    const p = t.c,
      y0 = Math.min(t.y, t.y + t.h),
      y1 = Math.max(t.y, t.y + t.h)
    d = Math.min(
      d,
      Math.hypot(
        Math.max(0, Math.hypot(q.x - p.x, q.z - p.z) - t.wide),
        Math.max(y0 - q.y, q.y - y1, 0),
      ),
    )
  }
  const heart = Math.hypot(q.x, q.y - HEART.y, q.z) - HEART.r
  return Math.max(0, Math.min(d, Math.abs(heart)))
}
export function block(was, p, list) {
  // Levels and towers are solid; the position slides along them.
  const [r] = polar(p),
    pad = 6
  for (const l of LEVELS)
    if (r > l.inner - pad && r < l.outer + pad) {
      const top = l.y + pad,
        low = l.y - SLAB - pad
      if (p.y < top && p.y > low) {
        if (was.y >= top - 0.01) p.y = top
        else if (was.y <= low + 0.01) p.y = low
        else {
          const k = r < (l.inner + l.outer) / 2 ? (l.inner - pad) / r : (l.outer + pad) / r
          p.x *= k
          p.z *= k
        }
      }
    }
  for (const t of list) {
    const c = t.c,
      dx = p.x - c.x,
      dz = p.z - c.z,
      d = Math.hypot(dx, dz),
      w = t.wide * 1.05 + pad
    if (d < w && d > 0 && p.y > Math.min(t.y, t.y + t.h) && p.y < Math.max(t.y, t.y + t.h)) {
      p.x = c.x + (dx / d) * w
      p.z = c.z + (dz / d) * w
    }
  }
}

// Route to an office: through a gate, along an avenue, into the ring street.
const near = (a, step) => Math.round(a / step) * step,
  turnTo = (a, b) => mod(b - a + Math.PI, TAU) - Math.PI
export function way(from, room) {
  const out = [],
    [r0, a0] = polar(from),
    l = room.level,
    eye = l.y + PLINTH + room.storey * ROOM.h + 58,
    put = (a, r, y) => {
      out.push(dir(a, r, y))
    },
    inside = from.length() < HULL * 0.98
  const arc = (a, b, r, y) => {
    const d = turnTo(a, b),
      n = Math.ceil(Math.abs(d) / 0.3)
    for (let i = 1; i <= n; i++) put(a + (d * i) / n, r, y)
  }
  let a = near(a0, TAU / 4),
    r = 2200,
    y = 95
  if (!inside) {
    put(a, HULL * 1.3, 95)
    put(a, HULL * 0.93, 95)
  } else {
    const here = LEVELS.reduce((b, x) =>
        Math.abs(from.y - x.y - 90) < Math.abs(from.y - b.y - 90) ? x : b,
      ),
      road = here.streets.reduce((b, x) => (Math.abs(r0 - x) < Math.abs(r0 - b) ? x : b))
    if (r0 < HEART.plaza + 330) {
      a = near(a0, TAU / 4)
      r = 800
      y = clamp(from.y, -900, 700)
    } else if (r0 > 2100) {
      a = near(a0, TAU / 4)
      put(a0, 2200, clamp(from.y, 60, 300))
      arc(a0, a, 2200, 95)
      r = 2200
    } else if (here === l && road === room.street) {
      arc(a0, room.a, road, eye)
      return out
    } else {
      const y1 = clamp(from.y, here.y + 50, here.y + 170)
      a = near(a0, TURN)
      put(a0, road, y1)
      arc(a0, a, road, y1)
      r = road
      y = y1
      if (here.no === 5) {
        put(a, 1100, y1)
        put(a, 1100, 620)
        r = 1100
        y = 620
      }
    }
  }
  const same = LEVELS.find((x) => y > x.y && y < x.y + 260 && r >= x.inner && r <= x.outer)
  if (same !== l && !(l.no === 3 && r > 2100)) {
    put(a, 800, y)
    if (l.no === 5) {
      put(a, 800, 620)
      put(a, 1100, 620)
      put(a, 1100, eye)
    } else {
      const end = clamp(eye, -940, 700)
      if (Math.abs(y - end) > 200) put(a, 790, end + Math.sign(y - end) * 90)
      put(a, 860, end)
    }
  }
  put(a, room.street, eye)
  const d = turnTo(a, room.a),
    n = Math.ceil(Math.abs(d) / 0.3)
  for (let i = 1; i < n; i++) put(a + (d * i) / n, room.street, eye)
  return out
}

// Rentable places open ring by ring, so that occupied places stay together. The first ring has 21
// places on the ground floor of the main level near the middle, where visitors arrive and the ride
// passes, spread evenly; the offices of the program close it at the main avenue. Then follow the
// rest of that front, then front by front outwards.
const PLACES = 21,
  rings = () => {
    const all = offices(),
      fronts = new Map(),
      key = (r) => [r.level.no, r.street, r.storey].join('/'),
      order = [3, 4, 2, 5, 1]
    for (const r of all) {
      const k = key(r)
      if (!fronts.has(k)) fronts.set(k, [])
      fronts.get(k).push(r)
    }
    const list = [...fronts.values()].sort(
        (a, b) =>
          order.indexOf(a[0].level.no) - order.indexOf(b[0].level.no) ||
          a[0].storey - b[0].storey ||
          a[0].street - b[0].street,
      ),
      front = list.shift(),
      house = [front[0], front[1], front.at(-1)],
      free = front.filter((r) => !house.includes(r)),
      a = free[0].a,
      step = (free.at(-1).a - a) / (PLACES - 1)
    const first = Array.from({ length: PLACES }, (_, i) =>
        free.reduce((x, r) =>
          Math.abs(r.a - a - i * step) < Math.abs(x.a - a - i * step) ? r : x,
        ),
      ),
      rest = free.filter((r) => !first.includes(r))
    return [first, rest, ...list].map((l) => l.map((r) => r.id))
  }
// Share of a ring that must be taken before the next one opens.
export const RINGS = rings(),
  FULL = 0.7
const bare = (a) =>
    String(a)
      .toLowerCase()
      .replace(/^cyber:\/\//, '')
      .replace(/^central\//, ''),
  RING = new Map(RINGS.flatMap((l, i) => l.map((id) => [id, i])))
const ringsOpen = (taken) => {
  const t = new Set([...taken].map(bare))
  let n = 1
  while (
    n < RINGS.length &&
    RINGS[n - 1].filter((id) => t.has(id)).length >= FULL * RINGS[n - 1].length
  )
    n++
  return n
}
// taken: the addresses that are rented.
export const isOpen = (address, taken) => (RING.get(bare(address)) ?? Infinity) < ringsOpen(taken)
