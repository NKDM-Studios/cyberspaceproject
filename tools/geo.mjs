// Converts the public-domain country outlines of Natural Earth (1:50m, admin 0) into the small
// data files of the viewer.
//   node tools/geo.mjs <ne_50m_admin_0_countries.geojson>
//      ->  src/viewer/geo/countries.json, src/viewer/geo/land.js
// Borders are cut into arcs that two countries share, and each arc is simplified only once,
// so there are no gaps between neighbours.
import fs from 'node:fs'

const [file, tolerance = '0.05'] = process.argv.slice(2),
  eps = +tolerance,
  K = 100,
  features = JSON.parse(fs.readFileSync(file, 'utf8')).features
const key = (p) => Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4),
  area = (r) =>
    Math.abs(
      r.reduce((s, p, i) => {
        const q = r[(i + 1) % r.length]
        return s + (p[0] * q[1] - q[0] * p[1])
      }, 0) / 2,
    )

// Countries as classified by Germany (ADM0_A3_DE). Small islets are left out.
const countries = new Map()
for (const f of features) {
  const p = f.properties,
    id =
      p.ADMIN === 'Ashmore and Cartier Islands'
        ? 'AUS'
        : p.ADM0_A3_DE === '-99'
          ? p.ADM0_A3
          : p.ADM0_A3_DE,
    main = p.ADM0_A3 === id || !countries.has(id)
  const c = countries.get(id) ?? { polygons: [] }
  countries.set(id, c)
  if (main)
    Object.assign(c, {
      code: /^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : id,
      name: p.NAME_DE,
      at: [p.LABEL_Y, p.LABEL_X],
      people: p.POP_EST,
      rank: p.LABELRANK,
    })
  for (const poly of f.geometry.type === 'Polygon'
    ? [f.geometry.coordinates]
    : f.geometry.coordinates)
    c.polygons.push(
      poly.map((r) => {
        const o = r.slice(0, -1).filter((q, i, a) => key(q) !== key(a[(i || a.length) - 1]))
        return o
      }),
    )
}
for (const c of countries.values()) {
  c.polygons.sort((a, b) => area(b[0]) - area(a[0]))
  c.size = c.polygons.reduce((s, p) => s + area(p[0]) * Math.cos(p[0][0][1] / 57.3), 0)
  c.polygons = c.polygons
    .filter((p, i) => !i || area(p[0]) > 0.03)
    .map((p) => p.filter((r, i) => !i || area(r) > 0.03))
}

// Shared arcs.
const near = new Map(),
  join = (a, b) => {
    const k = key(a)
    if (!near.has(k)) near.set(k, new Set())
    near.get(k).add(key(b))
  }
for (const c of countries.values())
  for (const p of c.polygons)
    for (const r of p)
      r.forEach((q, i) => {
        const n = r[(i + 1) % r.length]
        join(q, n)
        join(n, q)
      })
const knot = (p) => near.get(key(p)).size !== 2,
  arcs = [],
  known = new Map()
function thin(line) {
  // Douglas-Peucker line simplification.
  const keep = new Set([0, line.length - 1]),
    todo = [[0, line.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop(),
      [x, y] = line[a],
      dx = line[b][0] - x,
      dy = line[b][1] - y,
      l = Math.hypot(dx, dy)
    let far = 0,
      at = -1
    for (let i = a + 1; i < b; i++) {
      const d =
        l < 1e-9
          ? Math.hypot(line[i][0] - x, line[i][1] - y)
          : Math.abs((line[i][0] - x) * dy - (line[i][1] - y) * dx) / l
      if (d > far) {
        far = d
        at = i
      }
    }
    if (far > eps) {
      keep.add(at)
      todo.push([a, at], [at, b])
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => line[i])
}
function arc(line) {
  // Returns the index of the arc, negative (~i) if it runs the other way.
  const a = key(line[0]),
    b = key(line.at(-1)),
    turned = a > b || (a === b && key(line[1]) > key(line.at(-2))),
    l = turned ? [...line].reverse() : line,
    id = [key(l[0]), key(l[1]), key(l.at(-1)), l.length].join('|')
  if (!known.has(id)) {
    known.set(id, arcs.length)
    arcs.push({ line: thin(l), used: 0 })
  }
  const i = known.get(id)
  arcs[i].used++
  return turned ? ~i : i
}
for (const c of countries.values())
  c.rings = c.polygons.map((p) =>
    p.map((r) => {
      let s = r.findIndex(knot)
      if (s < 0) s = r.reduce((m, q, i) => (key(q) < key(r[m]) ? i : m), 0)
      const round = [...r.slice(s), ...r.slice(0, s), r[s]],
        out = []
      let from = 0
      for (let i = 1; i < round.length; i++)
        if (i === round.length - 1 || knot(round[i])) {
          out.push(arc(round.slice(from, i + 1)))
          from = i
        }
      return out
    }),
  )

// Output in hundredths of a degree: the first point is absolute, the rest are differences.
const pack = (l) =>
  l.flatMap(([x, y], i) => {
    const q = [Math.round(x * K), Math.round(y * K)],
      b = i ? [Math.round(l[i - 1][0] * K), Math.round(l[i - 1][1] * K)] : [0, 0]
    return [q[0] - b[0], q[1] - b[1]]
  })
fs.mkdirSync('src/viewer/geo', { recursive: true })
const list = [...countries.entries()]
  .map(([id, c]) => ({ ...c, id }))
  .sort((a, b) => b.size - a.size)
list.forEach((c, i) => {
  if (list.findIndex((o) => o.code === c.code) < i) c.code = c.id
})
const out = {
  source: 'Made with Natural Earth, 1:50m, public domain',
  scale: K,
  arcs: arcs.map((a) => pack(a.line)),
  border: arcs.map((a) => (a.used > 1 ? 1 : 0)).join(''),
  countries: list.map((c) => ({
    code: c.code,
    name: c.name,
    at: c.at.map((v) => +v.toFixed(2)),
    people: c.people,
    rank: c.rank,
    size: +c.size.toFixed(2),
    rings: c.rings,
  })),
}
fs.writeFileSync('src/viewer/geo/countries.json', JSON.stringify(out))
// One bit per degree: whether there is land. Rows start at 90 north, columns at 180 west.
const inside = (r, x, y) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (
      r[i][1] > y !== r[j][1] > y &&
      x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
    )
      c = !c
  return c
}
const boxes = list.flatMap((c) =>
    c.polygons.map((p) => ({
      p,
      x0: Math.min(...p[0].map((q) => q[0])),
      x1: Math.max(...p[0].map((q) => q[0])),
      y0: Math.min(...p[0].map((q) => q[1])),
      y1: Math.max(...p[0].map((q) => q[1])),
    })),
  ),
  bits = Buffer.alloc((360 * 180) / 8)
let land = 0
for (let row = 0; row < 180; row++)
  for (let col = 0; col < 360; col++) {
    const x = col - 179.5,
      y = 89.5 - row
    if (
      boxes.some(
        (b) =>
          x >= b.x0 &&
          x <= b.x1 &&
          y >= b.y0 &&
          y <= b.y1 &&
          inside(b.p[0], x, y) &&
          !b.p.slice(1).some((h) => inside(h, x, y)),
      )
    ) {
      bits[(row * 360 + col) >> 3] |= 1 << (col & 7)
      land++
    }
  }
fs.writeFileSync(
  'src/viewer/geo/land.js',
  `// Where there is land, one bit for every degree. Made by tools/geo.mjs from Natural Earth (public domain).\nconst bits = Uint8Array.from(atob('${bits.toString('base64')}'), c => c.charCodeAt(0));\nexport const onLand = (lat, lon) => { const row = Math.min(179, Math.max(0, Math.floor(90 - lat))), col = ((Math.floor(lon + 180) % 360) + 360) % 360; return !!(bits[(row * 360 + col) >> 3] >> (col & 7) & 1); };\n`,
)
console.log({
  countries: list.length,
  arcs: arcs.length,
  points: arcs.reduce((s, a) => s + a.line.length, 0),
  shared: arcs.filter((a) => a.used > 1).length,
  odd: arcs.filter((a) => a.used > 2).length,
  land,
  kB: Math.round(fs.statSync('src/viewer/geo/countries.json').size / 1024),
})
