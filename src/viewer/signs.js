// Signs at nodes: the name from far away, then domain or address, and the services when near.
// Services sit beside the body on an opened arc, one line each: bright is open, dim is hinted. The
// sign faces the camera and keeps its size. Text from others is only inserted as text, never as
// markup.
import * as THREE from 'three'
import { UNIT, PX } from './base.js'
import { t as trText, number } from './words.js'

const clamp = THREE.MathUtils.clamp,
  smooth = THREE.MathUtils.smoothstep,
  V = () => new THREE.Vector3(),
  PITCH = 23,
  GAP = 13,
  EDGE = 8,
  ROWS = 8,
  MANY = 3
const make = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children)
  return e
}
const svg = (tag, attrs) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  return e
}

// Second line under a name. Example nodes are marked and use an .example domain, which is reserved
// and can never exist (RFC 2606).
const whereabouts = (n) => {
  if (n.example)
    return (
      trText('main.example') +
      ' · ' +
      (n.tld ? n.name.toLowerCase() + '.example' : 'cyber://' + n.key)
    )
  return [n.doc?.attrs.domain, 'cyber://' + n.key].filter(Boolean).join(' · ')
}

// Height of a node as text. km is the value set by the node's owner.
export function heightOf(km) {
  if (!Number.isFinite(km) || km === 0) return null
  const n = Math.abs(km),
    size =
      n < 1 || (n < 9 && km > 0)
        ? `${number(Math.round(n * 1000))} m`
        : `${number(n, { maximumFractionDigits: n < 20 ? 1 : 0 })} km`
  return trText(
    km < 0
      ? 'signs.belowSea'
      : km < 9
        ? 'signs.aboveSea'
        : km < 100
          ? 'signs.aboveEarth'
          : Math.abs(km - 35786) < 60
            ? 'signs.geostationary'
            : 'signs.orbit',
    { v0: size },
  )
}

// Rows of a sign: open services by name, hinted services without a name summed up in one line.
function rowsOf(doc, title) {
  const all = doc.children.filter((c) => c.tag === 'service').slice(0, 12),
    told = all.filter((c) => c.attrs.show !== 'hint' || c.attrs.name),
    quiet = all.length - told.length,
    most = ROWS - (quiet ? 1 : 0)
  const rows = told.slice(0, told.length > most ? most - 1 : most).map((c) => ({
    text: c.attrs.name || title(c),
    kind: c.attrs.show === 'me' ? 'mine' : c.attrs.show === 'hint' ? 'hint' : 'open',
    note: c.attrs.show === 'me' ? trText('signs.onlyYou') : '',
  }))
  if (told.length > rows.length)
    rows.push({
      text: trText('signs.more', { v0: told.length - rows.length }),
      kind: 'more',
      note: '',
    })
  if (quiet)
    rows.push({
      text: quiet === 1 ? trText('signs.oneHinted') : trText('signs.hinted', { v0: quiet }),
      kind: 'hint',
      note: '',
    })
  return rows
}

export class Signs {
  // on: { doc(n), title(n, service), radius(n) }
  constructor(box, on) {
    this.box = box
    this.on = on
    this.all = new Map()
    this.at = V()
  }
  // Update a name tag. The second line fades in below, the name does not move. word: presence text
  // between the two. Returns the estimated widths of the added lines.
  name(tag, n, ring, word = '') {
    let [name, who, line] = tag.childNodes
    if (!line) {
      tag.replaceChildren(
        (name = document.createTextNode('')),
        (who = make('em')),
        (line = make('small')),
      )
    }
    if (who.textContent !== word) {
      who.textContent = word
      tag.classList.toggle('here', !!word)
    }
    if (name.data !== n.name) name.data = n.name
    const k = smooth(ring, 26, 42),
      text = k ? whereabouts(n) : ''
    if (text && line.textContent !== text) line.textContent = text
    const o = k.toFixed(2)
    if (line.style.opacity !== o) line.style.opacity = o
    return [word.length * 6.4, k > 0.05 ? text.length * 6.4 : 0].filter((w, i) => i || word)
  }
  open(n, doc) {
    // One sign per node, rebuilt only when its content changes.
    const rows = rowsOf(doc, (c) => this.on.title(n, c)),
      stamp = JSON.stringify([n.color, rows])
    let s = this.all.get(n)
    if (!rows.length) return null
    if (s?.stamp === stamp) return s
    s?.box.remove()
    const ring = svg('svg', { width: 1, height: 1, 'aria-hidden': 'true' }),
      base = ring.appendChild(svg('path', { class: 'base', stroke: n.color })),
      lines = rows.map((r) =>
        make(
          'p',
          { className: r.kind },
          make('span', { textContent: r.text }),
          ...(r.note ? [make('small', { textContent: r.note })] : []),
        ),
      ),
      arcs = rows.map((r) => ring.appendChild(svg('path', { class: r.kind, stroke: n.color })))
    s = {
      n,
      stamp,
      lines,
      arcs,
      base,
      k: s?.k ?? 0,
      side: s?.side ?? 1,
      R: -1,
      box: make('div', { className: 'sign' }, ring, ...lines),
    }
    this.box.append(s.box)
    this.all.set(n, s)
    s.wide = Math.max(...lines.map((l) => l.offsetWidth))
    return s
  }
  close(s) {
    s.box.remove()
    this.all.delete(s.n)
  }
  bend(s, R) {
    // The arc follows the body. A long list uses a wider, flatter arc that touches the body in the
    // middle.
    s.R = R
    s.drawn = s.side
    const n = s.lines.length,
      half = (n * PITCH) / 2,
      W = Math.max(R, half * 1.3),
      x = (y) => R - W + Math.sqrt(W * W - y * y),
      f = (v) => v.toFixed(1),
      e = s.side
    const arc = (a, b) =>
        `M${f(e * x(a))} ${f(a)}A${f(W)} ${f(W)} 0 0 ${e > 0 ? 1 : 0} ${f(e * x(b))} ${f(b)}`,
      more = Math.min(half * 1.25, half + 26)
    s.base.setAttribute('d', arc(-more, more))
    s.lines.forEach((l, i) => {
      const y = (i + 0.5) * PITCH - half
      s.arcs[i].setAttribute('d', arc(y - PITCH * 0.34, y + PITCH * 0.34))
      l.style.transform = `translate(${e > 0 ? '0%' : '-100%'}, -50%) translate(${f(e * (x(y) + GAP))}px, ${f(y)}px)`
    })
    s.box.classList.toggle('left', s.side < 0)
  }
  discs(bodies, camera, ratio) {
    // Screen discs of the bodies, so that no sign covers another body.
    const out = []
    for (const n of bodies) {
      if (!n.body) continue
      const at = this.at.copy(n.body.position),
        d = at.distanceTo(camera.position),
        r = UNIT * (n.size ?? 1) * 1.1
      if (at.project(camera).z < 1)
        out.push({
          n,
          d,
          x: ((at.x + 1) / 2) * innerWidth,
          y: ((1 - at.y) / 2) * innerHeight,
          r: (r * PX.value) / ratio / Math.sqrt(Math.max(d * d - r * r, 1)),
        })
    }
    return out
  }
  // list: nodes that may get a sign, most important first. bodies: all nodes with a body. left,
  // right: free part of the window. placed: filled with the areas that name tags must avoid.
  draw(
    list,
    { camera, ratio, dt, bodies = list, left = 0, right = innerWidth, placed = [], still = false },
  ) {
    const done = [],
      want = new Map(),
      discs = this.discs(bodies, camera, ratio)
    // Visible signs come first, so that two neighbours do not alternate.
    const up = (n) => (this.all.get(n)?.k > 0.05 ? 1 : 0)
    for (const n of [...list].sort((a, b) => up(b) - up(a))) {
      if (want.size >= MANY || !n.body) continue
      const at = this.at.copy(n.body.position),
        d = at.distanceTo(camera.position),
        r = Math.min(this.on.radius(n), d * 0.95),
        f = PX.value / ratio,
        R = (r * f) / Math.sqrt(d * d - r * r) + EDGE,
        ring = (UNIT * (n.size ?? 1) * 2.2 * f) / d
      const near = smooth(Math.max(ring / 92, R / 215), 0.62, 0.92)
      if (!near || at.project(camera).z > 1) continue
      const x = ((at.x + 1) / 2) * innerWidth,
        y = ((1 - at.y) / 2) * innerHeight
      if (y < 50 || y > innerHeight - 80 || x < 0 || x > innerWidth) continue
      const s = this.open(n, this.on.doc(n))
      if (!s) continue
      // Hysteresis: a visible sign tolerates more overlap than a new one.
      const room = (e) => (e > 0 ? right - x : x - left) - R - GAP - s.wide,
        high = (s.lines.length * PITCH) / 2,
        slim = s.k > 0.05 ? 14 : 0
      const free = (e) =>
        !discs.some((o) => {
          if (o.n === n) return false
          if (o.d < d && Math.hypot(o.x - x, o.y - y) < o.r * 0.7) return true
          const a = x + e * (R + GAP),
            b = a + e * s.wide,
            px = clamp(o.x, Math.min(a, b), Math.max(a, b)),
            py = clamp(o.y, y - high, y + high)
          return Math.hypot(o.x - px, o.y - py) < o.r + 6 - slim
        })
      const fits = room(s.side) > (s.k > 0.05 ? -6 : 10) && free(s.side),
        other = !fits && room(-s.side) > 24 && free(-s.side)
      // Change sides only while the sign is hidden.
      if (other && s.k < 0.05) s.side = -s.side
      const box = {
          x0: s.side > 0 ? x + R - 20 : x - R - GAP - s.wide,
          x1: s.side > 0 ? x + R + GAP + s.wide : x - R + 20,
          y0: y - (s.lines.length * PITCH) / 2,
          y1: y + (s.lines.length * PITCH) / 2,
        },
        slack = s.k > 0.05 ? 0 : 10
      const hit = done.some(
        (o) =>
          box.x0 < o.x1 + slack &&
          box.x1 > o.x0 - slack &&
          box.y0 < o.y1 + slack &&
          box.y1 > o.y0 - slack,
      )
      want.set(n, { s, near: !hit && (fits || (other && s.k < 0.05)) ? near : 0, x, y, R })
      if (!hit) done.push(box)
    }
    for (const s of [...this.all.values()]) {
      const w = want.get(s.n)
      s.rest = w?.near ? (s.rest ?? 0) + dt : 0
      const goal = still || s.k > 0.05 || s.rest > 0.3 ? (w?.near ?? 0) : 0
      s.k = still ? goal : s.k + clamp(goal - s.k, -dt * 4, dt * 3)
      if (w) s.last = w
      if (!w && (s.k < 0.01 || !s.last)) {
        this.close(s)
        continue
      }
      if (!w) {
        this.follow(s, camera, ratio)
      }
      const { x, y } = s.last,
        R = s.last.R - 12 * (1 - s.k)
      if (Math.abs(R - s.R) > 0.3 || s.drawn !== s.side) this.bend(s, R)
      s.box.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`
      s.box.style.opacity = s.k.toFixed(3)
      s.box.style.visibility = s.k > 0.01 ? '' : 'hidden'
      if (s.k > 0.3)
        s.lines.forEach((l, i) =>
          placed.push({
            x: x + s.side * (R + GAP + s.wide / 2),
            y: y + (i + 0.5 - s.lines.length / 2) * PITCH,
            w: s.wide,
          }),
        )
    }
  }
  // A fading sign stays with its node.
  follow(s, camera, ratio) {
    if (!s.n.body) return
    const at = this.at.copy(s.n.body.position).project(camera)
    if (at.z > 1) {
      s.k = 0
      return
    }
    s.last = { ...s.last, x: ((at.x + 1) / 2) * innerWidth, y: ((1 - at.y) / 2) * innerHeight }
  }
  clear() {
    for (const s of [...this.all.values()]) this.close(s)
  }
}
