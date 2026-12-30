// The square of Cyber Central: gates, animated walls, floor names and their supports. The walls
// show facts about the program and films rendered locally; no video is loaded. All walls share one
// mesh and material; each is a path unrolled left to right for the viewer. With reduced motion or
// ?still the pictures stand still.
import * as THREE from 'three'
import { V, TAU, PX, DPR } from './base.js'
import { HULL, HEART, LEVELS, SLAB, AVENUES, dir, gap, sectors } from './plan.js'
import { GLOW, mood } from './dawn.js'
import { Builder, KIND, material, CARRY, STEP } from './skyline-dawn.js'
import { NET, MERIDIANS } from './net.js'
import { onLand } from './geo/land.js'
import { sunNow } from './earth.js'
import { glow } from './glitter.js'
import { PROBE, RICH, HUES, signMap } from './surface.js'
import { t as trText, face, number } from './words.js'

const deg = Math.PI / 180,
  TURN = TAU / AVENUES,
  clamp = THREE.MathUtils.clamp,
  UP = V(0, 1, 0),
  f1 = (x) => x.toFixed(6)
// Gates stand on short bridges, on the diagonals between the avenues. r and y locate the centre,
// wide is the radius.
const GATE = { r: 690, y: 97, wide: 92 }
const GATES = [
  ['earth', 45],
  ['domain', 135],
  ['address', 225],
  ['mine', 315],
].map(([what, at]) => ({
  what,
  a: at * deg,
  at: dir(at * deg, GATE.r, GATE.y),
  n: dir(at * deg, -1),
}))

// Wall texts: one canvas with fields [left, top, width, height] in pixels.
const PAGE = 2048,
  HIGH = 2560,
  FIELD = {
    brand: [0, 0, 1024, 300],
    intro0: [1024, 0, 508, 300],
    intro1: [1536, 0, 512, 300],
    fly: [0, 304, 680, 376],
    what: [684, 304, 680, 376],
    build: [1368, 304, 680, 376],
    move: [0, 684, 680, 376],
    look: [684, 684, 680, 376],
    here: [1368, 684, 680, 376],
    brandTall: [0, 1064, 300, 700],
    freeTall: [304, 1064, 300, 700],
    meetTall: [608, 1064, 300, 700],
    earth: [912, 1064, 566, 150],
    domain: [1482, 1064, 566, 150],
    address: [912, 1218, 566, 150],
    mine: [1482, 1218, 566, 150],
    intro2: [912, 1372, 566, 392],
    globe: [1482, 1372, 566, 392],
    tape: [0, 1768, 2048, 88],
    facts: [0, 1860, 2048, 88],
    board: [0, 1956, 1440, 596],
    intro3: [1444, 1956, 604, 296],
    intro4: [1444, 2256, 604, 296],
  }
const NAMES = Object.keys(FIELD),
  FILM = {
    window: 40,
    earth: 41,
    spirals: 42,
    lattice: 43,
    globeFilm: 44,
    own: 45,
    flow: 46,
    streets: 47,
    tapeRun: 50,
    factsRun: 51,
  },
  // A trailing * on a field name selects dark letters on a lit background.
  id = (name) =>
    name.endsWith('*')
      ? 100 + NAMES.indexOf(name.slice(0, -1))
      : (FILM[name] ?? NAMES.indexOf(name))
// Frames that show existing presences: name, one line, address. A frame without a presence shows a
// film.
const INTRO = NAMES.indexOf('intro0'),
  INTROS = NAMES.map((n, i) => (n.startsWith('intro') ? i : -1)).filter((i) => i >= 0)
// Planned spaces, listed on the board until each has twelve presences. ROW: position of the board
// rows as shares of its height.
const ROOMS = ['Me', 'Business', 'Games', 'Play', 'News'],
  ROW = { top: 0.24, high: 0.145 }
// Names and slogans are not translated.
const BRAND = 'CYBERSPACE PROJECT',
  MEET = 'Meet us here',
  AT = 'cyber://central',
  FLY = 'Fly through the net'
function lines(g, text, wide) {
  // Break text into lines. Chinese and Japanese text may break between any two characters.
  const parts = /[\u3040-\u30ff\u4e00-\u9fff]/.test(text) ? [...text] : text.split(/(?<= )/),
    out = ['']
  for (const p of parts) {
    if (g.measureText(out.at(-1) + p).width > wide && out.at(-1)) out.push('')
    out[out.length - 1] += p
  }
  return out.map((l) => l.trim())
}
function put(
  g,
  text,
  [x, y, w, h],
  {
    size = h,
    narrow = false,
    weight = 300,
    ink = '#f00',
    least = 18,
    align = 'center',
    gap: space = 1.12,
    glow = 0,
  } = {},
) {
  // Shrink the font until the text fits the box or reaches the minimum size.
  let list
  for (; size > least; size *= 0.94) {
    g.font = `${weight} ${size}px ${narrow ? '"Bahnschrift Condensed", "Arial Narrow", ' : ''}"Bahnschrift", ${face(text)}`
    list = lines(g, text, w)
    if (list.length * size * space <= h && list.every((l) => g.measureText(l).width <= w)) break
  }
  g.textAlign = align
  g.textBaseline = 'middle'
  const cx = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x
  list.forEach((l, i) => {
    const cy = y + h / 2 + (i - (list.length - 1) / 2) * size * space
    if (glow) {
      g.filter = `blur(${(size * 0.16).toFixed(1)}px)`
      g.fillStyle = `rgba(0,0,255,${glow})`
      g.fillText(l, cx, cy)
      g.filter = 'none'
    }
    g.fillStyle = ink
    g.fillText(l, cx, cy)
  })
  return size
}
function mark(g, x, y, r, w = 2) {
  // Logo: a globe with grid lines and a vertical shaft.
  g.strokeStyle = '#0f0'
  g.lineWidth = w
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.stroke()
  g.lineWidth = w * 0.6
  for (const k of [0.38, 0.76]) {
    g.beginPath()
    g.ellipse(x, y, r * k, r, 0, 0, TAU)
    g.stroke()
  }
  for (const k of [-0.64, -0.34, 0, 0.34, 0.64]) {
    g.beginPath()
    g.moveTo(x - r * Math.sqrt(1 - k * k), y + r * k)
    g.lineTo(x + r * Math.sqrt(1 - k * k), y + r * k)
    g.stroke()
  }
  g.strokeStyle = '#f00'
  g.lineWidth = w * 1.5
  g.beginPath()
  g.moveTo(x, y - r * 1.28)
  g.lineTo(x, y + r * 1.28)
  g.stroke()
}
function paint(c, facts) {
  // Channels: red is white light, green is ice blue, blue is a soft glow around the letters.
  const g = c.getContext('2d')
  g.globalCompositeOperation = 'source-over'
  g.filter = 'none'
  g.fillStyle = '#000'
  g.fillRect(0, 0, PAGE, HIGH)
  g.globalCompositeOperation = 'lighter'
  const dim = '#0c0',
    inset = ([x, y, w, h], a, b, c1, d) => [x + w * a, y + h * b, w * (c1 - a), h * (d - b)],
    F = FIELD
  const rule = (f, y, a = 0.12, b = 0.88) => {
    g.fillStyle = '#0f0'
    g.fillRect(f[0] + f[2] * a, f[1] + f[3] * y, f[2] * (b - a), 2)
  }
  put(g, BRAND, inset(F.brand, 0.24, 0.12, 0.96, 0.52), { glow: 0.8 })
  put(g, `${MEET}  ·  ${AT}`, inset(F.brand, 0.24, 0.6, 0.96, 0.84), { ink: dim })
  mark(g, F.brand[0] + 128, F.brand[1] + 150, 78, 3)
  INTROS.forEach((k, i) => {
    const p = facts.shown?.[i],
      f = F[NAMES[k]]
    if (!p) return
    put(g, p.name, inset(f, 0.09, 0.12, 0.91, 0.44), { size: 72, align: 'left', glow: 0.5 })
    g.fillStyle = '#0a0'
    g.fillRect(f[0] + f[2] * 0.09, f[1] + f[3] * 0.49, f[2] * 0.14, 2)
    if (p.line)
      put(g, p.line, inset(f, 0.09, 0.53, 0.91, p.at ? 0.77 : 0.88), {
        size: 30,
        least: 13,
        align: 'left',
        ink: '#0d0',
      })
    if (p.at)
      put(g, p.at, inset(f, 0.09, 0.8, 0.91, 0.91), {
        size: 26,
        least: 10,
        align: 'left',
        ink: '#090',
      })
  })
  put(g, FLY, inset(F.fly, 0.08, 0.14, 0.92, 0.72), { glow: 0.8 })
  put(g, AT, inset(F.fly, 0.2, 0.78, 0.8, 0.9), { ink: dim })
  for (const [k, head, note] of [
    ['what', 'central.what', 'central.whatNote'],
    ['build', 'central.build', 'central.buildNote'],
    ['move', 'central.move', 'central.moveNote'],
    ['look', 'central.look', 'central.lookNote'],
  ]) {
    put(g, trText(head), inset(F[k], 0.08, 0.1, 0.92, 0.56), { size: 104, glow: 0.7 })
    rule(F[k], 0.6, 0.08, 0.3)
    put(g, trText(note), inset(F[k], 0.08, 0.64, 0.92, 0.92), { size: 46, ink: '#0f0' })
  }
  put(g, number(facts.here), inset(F.here, 0.08, 0.08, 0.92, 0.62), { size: 200, glow: 0.8 })
  put(g, trText('central.here'), inset(F.here, 0.08, 0.66, 0.92, 0.9), { size: 50, ink: '#0f0' })
  mark(g, F.brandTall[0] + 150, F.brandTall[1] + 120, 74, 3)
  put(g, 'CYBER SPACE PROJECT', inset(F.brandTall, 0.08, 0.32, 0.92, 0.78), { size: 64, glow: 0.8 })
  put(g, AT, inset(F.brandTall, 0.08, 0.84, 0.92, 0.94), { ink: dim })
  mark(g, F.freeTall[0] + 150, F.freeTall[1] + 150, 34, 1.5)
  put(g, trText('central.free'), inset(F.freeTall, 0.12, 0.34, 0.88, 0.72), {
    size: 42,
    ink: '#0c0',
  })
  put(g, 'MEET US HERE', inset(F.meetTall, 0.08, 0.12, 0.92, 0.72), { size: 96, glow: 0.8 })
  put(g, AT, inset(F.meetTall, 0.08, 0.82, 0.92, 0.92), { ink: dim })
  for (const [k, head, note] of [
    ['earth', 'central.earth', 'central.earthNote'],
    ['domain', null, 'central.domainNote'],
    ['address', 'central.address', 'central.addressNote'],
    ['mine', 'central.mine', 'central.mineNote'],
  ]) {
    put(g, head ? trText(head) : 'The Old Web', inset(F[k], 0.04, 0.04, 0.96, 0.66), { glow: 0.7 })
    put(g, trText(note), inset(F[k], 0.08, 0.7, 0.92, 0.96), { ink: '#0f0' })
  }
  put(g, trText('central.departures'), inset(F.board, 0.04, 0.04, 0.6, 0.19), {
    align: 'left',
    glow: 0.6,
  })
  put(g, 'CYBER CENTRAL', inset(F.board, 0.66, 0.07, 0.96, 0.16), { align: 'right', ink: dim })
  g.fillStyle = '#0f0'
  g.fillRect(F.board[0] + F.board[2] * 0.04, F.board[1] + F.board[3] * 0.205, F.board[2] * 0.92, 3)
  const row = (i, col, name, note, ink) => {
    const y = ROW.top + i * ROW.high,
      x = col ? 0.52 : 0.04
    put(g, name, inset(F.board, x, y, x + (col ? 0.15 : 0.27), y + ROW.high * 0.86), {
      align: 'left',
      size: 50,
      ink,
    })
    put(g, note, inset(F.board, x + (col ? 0.16 : 0.28), y, x + 0.44, y + ROW.high * 0.86), {
      align: 'right',
      size: 34,
      ink: col ? '#080' : '#0f0',
    })
  }
  GATES.forEach((q, i) =>
    row(
      i,
      0,
      q.what === 'domain' ? 'The Old Web' : trText(`central.${q.what}`),
      trText('central.open'),
      '#f00',
    ),
  )
  ROOMS.forEach((name, i) => row(i, 1, name, trText('central.closed'), '#0a0'))
  mark(g, F.globe[0] + 283, F.globe[1] + 196, 140, 4)
  const run = (f, list) => {
    const say = list.map((s) => s + '   ·   ')
    let size = 56
    const set = (s) => {
      g.font = `400 ${s}px "Bahnschrift", ${face(say.join(''))}`
      return g.measureText(say.join('')).width
    }
    while (set(size) > f[2] && size > 14) size *= 0.96
    const all = set(size),
      space = (f[2] - all) / say.length
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    let x = f[0]
    for (const [i, s] of say.entries()) {
      g.fillStyle = i % 2 ? '#0f0' : '#f00'
      g.fillText(s, x, f[1] + f[3] / 2)
      x += g.measureText(s).width + space
    }
  }
  run(F.tape, [BRAND, MEET, AT, FLY])
  run(F.facts, [
    `${trText('central.here')}: ${number(facts.here)}`,
    trText('central.offices', { v0: number(facts.free) }),
    trText('central.virtual'),
  ])
}

// Wall positions.
const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n)),
  // Points on an arc. Seen from the centre, the left end has the larger angle.
  arc = (r, a, b) =>
    steps(Math.max(1, Math.ceil((Math.abs(b - a) * r) / 26)), (t) => dir(a + (b - a) * t, r))
// A wall around a corner. front holds the indices of its front part.
const around = (a, b, second) =>
  Object.assign([...a, ...b], {
    front: second ? [a.length, a.length + b.length - 1] : [0, a.length - 1],
  })
export function layout() {
  const walls = [],
    solid = [],
    posts = [],
    hang = (path, y0, y1, show, seed = walls.length * 0.137, more = {}) =>
      walls.push({
        path,
        y0,
        y1,
        show: [...show, ...show, ...show].slice(0, 3).map(id),
        seed: seed % 1,
        ...more,
      })
  // Inner front of the main level: walls around both corners, two stacked walls and a high one
  // between them.
  for (const s of sectors) {
    if (s.level.no !== 3 || s.mid !== 1320) continue
    const r = 1191,
      k = s.s,
      m = k % 2 ? -1 : 1,
      near = m > 0 ? s.from : s.to,
      far = m > 0 ? s.to : s.from,
      a = (x) => near + (m * x) / r,
      // x is measured along the arc from the corner at the main avenue.
      len = Math.abs(far - near) * r
    solid.push({ a0: s.from, a1: s.to, r0: 1200, r1: 1440, y0: 230, y1: CARRY })
    const corner = (at, inward, deep, wide) => {
      const side = dir(at + ((inward > 0 ? -1 : 1) * Math.PI) / 2, 5),
        gable = steps(Math.ceil(deep / 40), (t) => dir(at, r + deep * t).add(side)),
        front = arc(r, at + (inward * wide) / r, at)
      return inward > 0
        ? around(front, gable)
        : around(gable.reverse(), arc(r, at, at + (inward * wide) / r), true)
    }
    const strip = (x0, x1, y0, y1, show, more) =>
        hang(m > 0 ? arc(r, a(x1), a(x0)) : arc(r, a(x0), a(x1)), y0, y1, show, undefined, more),
      A = k % 4 < 2
    // Each quarter gets one of four text pairs, so each text appears once per direction. The other
    // walls show films.
    const [wide_, tall] = [
        ['what', 'meetTall*'],
        ['move', 'brandTall'],
        ['build', 'freeTall'],
        ['look*', 'spirals'],
      ][k % 4],
      F = (i) => ['window', 'spirals', 'earth', 'lattice', 'spirals', 'globeFilm'][(k + i) % 6]
    hang(corner(near, m, 200, 262), 262, 478, [F(0), F(2), F(4)], undefined, { part: 'near', k })
    if (A) {
      strip(280, 474, 374, 478, [wide_, F(4), F(5)], { part: 'wide', k })
      strip(280, 474, 258, 364, [F(2), F(1), F(3)], { part: 'other', k })
      strip(492, 584, 258, 478, [tall, F(1), F(1)], { part: 'tall', k })
    } else {
      strip(280, 372, 258, 478, [tall, F(1), F(1)], { part: 'tall', k })
      strip(390, 584, 374, 478, [F(2), F(5), F(4)], { part: 'other', k })
      strip(390, 584, 258, 364, [wide_, F(1), F(0)], { part: 'wide', k })
    }
    hang(corner(far, -m, 120, len - 602), 258, 478, [F(3), F(0), F(5)], undefined, {
      part: 'far',
      k,
    })
  }
  // Four wall houses on posts beside the main axis, open underneath.
  for (const [c, m] of [
    [0, 1],
    [0, -1],
    [180, 1],
    [180, -1],
  ]) {
    const at = (x) => (c + m * x) * deg,
      [n, f] = [14.2, 29],
      r0 = 968,
      r1 = 1030,
      y0 = 134,
      y1 = 474
    solid.push({
      a0: Math.min(at(n), at(f)),
      a1: Math.max(at(n), at(f)),
      r0,
      r1,
      y0: y0 - 14,
      y1: CARRY,
      house: true,
    })
    for (const x of [n + 1, (n + f) / 2, f - 1])
      for (const r of [r0 + 9, r1 - 9]) posts.push(dir(at(x), r))
    const side = (x) => dir(at(x) + ((x === n ? -m : m) * Math.PI) / 2, 5),
      gable = (x) =>
        Array.from({ length: 3 }, (_, i) =>
          dir(at(x), r0 - 5 + ((r1 - r0 + 4) * i) / 2).add(side(x)),
        ),
      R = r0 - 5,
      front = (a, b) => (m > 0 ? arc(R, at(b), at(a)) : arc(R, at(a), at(b)))
    const wrap =
      m > 0
        ? around(front(n, n + 9.6), gable(n))
        : around(gable(n).reverse(), front(n, n + 9.6), true)
    const [one, two, three, low, right, small] = c
      ? m > 0
        ? ['window', 'spirals', 'earth', 'board', 'spirals', 'globe']
        : ['spirals', 'globeFilm', 'lattice', 'here', 'earth', 'lattice']
      : m > 0
        ? ['earth', 'window', 'spirals', 'board', 'spirals', 'globe']
        : ['lattice', 'spirals', 'window', 'globeFilm', 'spirals', 'earth']
    hang(wrap, 252, y1 - 6, [one, two, three], undefined, {
      part: 'top',
      k: (c ? 2 : 0) + (m > 0 ? 0 : 1),
    })
    hang(wrap, y0, 242, [low, low, low === 'board' ? low : two], undefined, { part: 'low' })
    hang(front(n + 10.2, f), 298, y1 - 6, [right, three, one], undefined, { part: 'right' })
    hang(front(n + 10.2, f), y0, 288, [small, two, three], undefined, { part: 'small' })
    const back = m > 0 ? arc(r1 + 5, at(n), at(f)) : arc(r1 + 5, at(f), at(n))
    hang(
      back,
      176,
      y1 - 6,
      m > 0 ? ['fly', 'window', 'earth'] : ['globeFilm', 'spirals', 'window'],
      undefined,
      { part: 'back' },
    )
  }
  // Tickers around the opening above, with gaps where the ramps pass.
  for (const [a, b] of [
    [-28, 138],
    [152, 318],
  ])
    hang(arc(903, b * deg, a * deg), 452, 484, [a < 0 ? 'tapeRun' : 'factsRun'])
  // Two round pillars on opposite sides of the square, away from the crossings.
  for (const [x, say] of [
    [112.5, 'spirals'],
    [292.5, 'flow'],
  ]) {
    const c = dir(x * deg, 527),
      R = 15
    solid.push({ c, wide: R + 2, y0: 0, y1: 104 })
    hang(
      Array.from({ length: 33 }, (_, i) =>
        c.clone().add(dir(x * deg + (Math.PI * 2) / 3 + (TAU * i) / 32, R)),
      ),
      14,
      92,
      [say],
      undefined,
      { around: 3, pillar: x * deg },
    )
  }
  if (PROBE) trial(walls)
  return { walls, solid, posts }
}
// Content of the trial layout (PROBE): at most one invitation per direction, five frames for
// presences, films elsewhere. Adjacent walls use different film sets, the earth appears twice on
// opposite sides, and about half of the walls have a colour.
const EARTH = [2, 6],
  SLOT = { 1: 0, 5: 1, 6: 2, 2: 3, 7: 4 }
function trial(walls) {
  const sets = [
      ['lattice', 'streets', 'flow'],
      ['spirals', 'window', 'spirals'],
    ].map((l) => l.map(id)),
    warm = ['spirals', 'lattice', 'streets'].map(id),
    keep = ['board', 'freeTall', 'tapeRun', 'factsRun'].map(id),
    film = (n, from) => [0, 1, 2].map((j) => sets[n][(from + j) % 3]),
    side = {
      near: 0,
      wide: 0,
      other: 1,
      tall: 0,
      far: 1,
      top: 0,
      low: 1,
      right: 1,
      small: 0,
      back: 0,
    }
  walls.forEach((w, i) => {
    if (keep.includes(w.show[0])) return
    if (w.part === 'wide') {
      w.show = Array(3).fill(w.k in SLOT ? INTROS[SLOT[w.k]] : id('fly'))
      return
    }
    if (w.part === 'far' && EARTH.includes(w.k)) {
      w.show = Array(3).fill(id('earth'))
      return
    }
    if (w.around) {
      w.show = Array(3).fill(id('lattice'))
      return
    }
    w.show = film(side[w.part], w.part === 'right' ? 1 : w.part === 'low' ? 0 : i)
    if (!RICH) return
    w.hue =
      {
        near: 1 + (w.k % 3),
        far: w.k % 2 ? 1 + ((w.k + 1) % 3) : 0,
        top: [1, 3, 2, 1][w.k],
        other: w.k % 3 ? 0 : 2,
        tall: w.k % 2 ? 3 : 0,
        back: 1 + (w.k % 3),
      }[w.part] || 0
    if (w.hue) w.show = [0, 1, 2].map((j) => warm[(w.k + j + (w.part === 'top' ? 1 : 0)) % 3])
  })
  for (const s of sectors)
    if (s.level.no === 3 && s.mid === 1320) {
      const a = s.from + (s.to - s.from) * 0.5
      walls.push({
        path: [dir(a, 1194), dir(a, 1146)],
        y0: 130,
        y1: 242,
        show: Array(3).fill(id(s.s % 2 ? 'globe' : 'brandTall')),
        seed: (s.s * 0.31 + 0.05) % 1,
        blade: true,
      })
    }
}

// Wall material.
const SHOW = `
  uniform sampler2D page;
  uniform sampler2D windowMap;
  uniform sampler2D landMap;
  uniform vec4 field[${NAMES.length}];
  uniform float time;
  uniform float calm;
  uniform vec3 sun;
  uniform float live;
  uniform float shown;
  uniform sampler2D winkMap;
  uniform vec2 wink;
  varying vec2 vU;
  varying vec3 vC;
  varying vec3 vEye;
  flat varying vec4 vShow;
  flat varying vec4 vSize;
  vec3 ICE = vec3(0.16, 0.66, 0.92), WHITE = vec3(0.80, 0.95, 1.0),
    DEEP_ = vec3(0.0022, 0.0130, 0.0270);
  const vec3 HUE[4] = vec3[4](${HUES.map((h) => `vec3(${h.map(f1).join(', ')})`).join(', ')});
  float spot(vec2 p, float r, float px) {
    r = max(r, px);
    return exp(-dot(p, p) / (r * r) * 2.6);
  }
  float seam(float x, float w) {
    return 1.0 - smoothstep(0.3, 1.2, abs(fract(x + 0.5) - 0.5) / max(w, 1e-6));
  }
  float T;
  const float PAGE_ = ${f1(PAGE / HIGH)};
  vec3 back(vec2 u) {
    return DEEP_ * (0.7 + 1.3 * u.y)
      + ICE * 0.020 * exp(-dot(u - vec2(0.5, 0.0), u - vec2(0.5, 0.0)) * 5.0);
  }
  // A field of the page, fitted into the wall. Black outside the field.
  vec3 letters(int k, vec2 u, float wide) {
    vec4 f = field[k];
    float own = f.z / f.w * PAGE_;
    vec2 s = wide > own ? vec2(wide / own, 1.0) : vec2(1.0, own / wide), q = (u - 0.5) * s + 0.5,
      dx = dFdx(q) * f.zw, dy = dFdy(q) * f.zw;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec3(0.0);
    return textureGrad(page, f.xy + q * f.zw, dx, dy).rgb;
  }
  vec3 tape(int k, vec2 u, float wide) {
    vec4 f = field[k];
    float own = f.z / f.w * PAGE_, x = u.x * wide / own + time * 0.012;
    vec2 d = vec2(wide / own, 1.0);
    return textureGrad(page, f.xy + vec2(fract(x), u.y) * f.zw, dFdx(u) * d * f.zw,
      dFdy(u) * d * f.zw).rgb;
  }
  // A sphere projected onto the wall. Returns the point in globe coordinates, n the surface normal,
  // in_ the coverage.
  vec3 globe(vec2 p, float px, float turn, out vec3 n, out float in_) {
    float r = length(p);
    in_ = smoothstep(1.0 + px, 1.0 - px, r);
    n = vec3(p, sqrt(max(0.0, 1.0 - min(1.0, r * r))));
    float t = 0.36, c = cos(t), s = sin(t);
    vec3 q = vec3(n.x, c * n.y + s * n.z, -s * n.y + c * n.z);
    float a = cos(turn), b = sin(turn);
    return vec3(a * q.x + b * q.z, q.y, -b * q.x + a * q.z);
  }
  // Globe with day and night according to the sun uniform.
  vec3 earth(vec2 u, float wide) {
    vec2 p = (u - vec2(0.5, 0.5)) * vec2(wide, 1.0) * 2.35;
    float px = fwidth(p.y), in_;
    vec3 n, q = globe(p, px, T * 0.05, n, in_), c = back(u);
    float lat = asin(clamp(q.y, -1.0, 1.0)), lon = atan(q.x, q.z);
    vec2 m = vec2(lon * 0.1591549 + 0.5, lat * 0.3183099 + 0.5);
    float w = 1.0 / max(n.z, 0.12), land = smoothstep(0.35, 0.65, textureLod(landMap, m, 0.0).r);
    float cl = cos(lat);
    vec3 s = vec3(cl * sin(sun.y), sin(sun.x), cl * 0.0 + cos(sun.y));
    vec3 S = normalize(vec3(cos(sun.x) * sin(sun.y), sin(sun.x), cos(sun.x) * cos(sun.y)));
    float day = smoothstep(-0.12, 0.30, dot(q, S));
    vec2 g = vec2(lon, lat) * 38.197, k = abs(fract(g) - 0.5);
    float rows = step(0.0, 1.0) * smoothstep(0.42 + px * 30.0 * w, 0.30, length(k * vec2(cl, 1.0))),
      net = max(seam(lon * 3.81972, px * 3.81972 * w / max(cl, 0.2)),
      seam(lat * 3.81972, px * 3.81972 * w));
    vec3 ball = mix(vec3(0.0020, 0.0120, 0.0260), vec3(0.0060, 0.0400, 0.0760), day)
      + ICE * net * 0.085
      + land * (mix(ICE * 0.10, vec3(0.42, 0.80, 0.96) * 0.62, day)
      * mix(1.0, rows, smoothstep(0.022, 0.006, px)) + ICE * 0.02);
    float rim = pow(1.0 - n.z, 3.0);
    ball += ICE * rim * 0.55 * (0.35 + 0.65 * day);
    c += ICE * 0.30 * exp(-max(0.0, length(p) - 1.0) * 9.0) * (1.0 - in_);
    return mix(c, ball, in_);
  }
  // Seven drifting spiral clusters.
  vec3 spirals(vec2 u, float wide) {
    vec2 p = (u - 0.5) * vec2(wide, 1.0);
    float px = fwidth(p.y);
    vec3 c = back(u);
    float drift = T * 0.012;
    for (int i = 0; i < 7; i++) {
      float fi = float(i), h1 = hash(vec2(fi, 3.7)), h2 = hash(vec2(fi, 9.1)),
        z = fract(h1 + drift * (0.7 + 0.3 * h2)), far = mix(2.6, 0.42, z),
        show_ = smoothstep(0.0, 0.18, z) * smoothstep(1.0, 0.82, z);
      vec2 o = (vec2(fract(fi * 0.381966 + 0.21), h2) - 0.5) * vec2(wide * 1.25, 1.5) / far * 1.1,
        q = (p - o) * far * 2.1;
      float l = 0.5 + 0.9 * h2;
      q = vec2(cos(l) * q.x + sin(l) * q.y, (-sin(l) * q.x + cos(l) * q.y) / 0.46);
      float r = length(q);
      if (r > 1.25) continue;
      float pr = px * far * 2.1, a = atan(q.y, q.x) + T * 0.05 / (0.35 + r) + log(r + 0.03) * 2.6;
      vec3 sum = ICE * 0.30 * exp(-r * r * 9.0) + WHITE * 0.7 * exp(-r * r * 160.0);
      for (int j = 0; j < 2; j++) {
        vec2 cell = vec2(a / 6.2831853 * (j == 0 ? 46.0 : 74.0), r * (j == 0 ? 17.0 : 29.0)),
          I = floor(cell);
        I.x = mod(I.x, j == 0 ? 46.0 : 74.0);
        vec2 e = vec2(hash(I + fi * 7.0 + float(j)), hash(I.yx + fi * 3.0 + 11.0)),
          f = fract(cell) - 0.25 - 0.5 * e;
        f *= vec2(r * 6.2831853 / (j == 0 ? 46.0 : 74.0), 1.0 / (j == 0 ? 17.0 : 29.0));
        float arm = pow(0.5 + 0.5 * cos(a * 2.0), 2.0), b = step(0.55 - 0.45 * arm, e.x);
        sum += mix(ICE, WHITE, e.y * e.y) * b * spot(f, 0.0085 + 0.006 * e.y, pr * 0.9)
          * (0.35 + 1.1 * e.y) * min(1.0, 0.0085 / (pr * 0.9) + 0.2);
      }
      c += sum * show_ * smoothstep(1.22, 0.5, r);
    }
    return c;
  }
  // Two perspective grids with nodes and moving pulses, above and below the horizon.
  vec3 lattice(vec2 u, float wide) {
    vec2 p = (u - vec2(0.5, 0.56)) * vec2(wide, 1.0);
    vec3 c = back(u);
    float px = fwidth(p.y);
    for (int i = 0; i < 2; i++) {
      float s = i == 0 ? -1.0 : 1.0, y = p.y * s;
      if (y < 0.004) continue;
      float z = 0.34 / y, x = p.x * z * 3.0, w = px * z / y;
      vec2 g = vec2(x, z * 3.0 + T * 0.35 * (i == 0 ? 1.0 : 0.6)),
        wg = vec2(px * z * 3.0, w * 3.0 + 1e-4), d = abs(fract(g + 0.5) - 0.5);
      float fade = exp(-z * 0.16),
        net = max(seam(g.x, wg.x) * smoothstep(0.45, 0.12, wg.x),
        seam(g.y, wg.y) * smoothstep(0.45, 0.12, wg.y));
      vec2 I = floor(g + 0.5);
      float on = hash(I + 5.0 * float(i)),
        node = exp(-dot(d / vec2(0.055 + wg.x, 0.055 + wg.y), d / vec2(0.055 + wg.x, 0.055 + wg.y)))
        * step(0.62, on),
        pulse = exp(-abs(fract(g.y * 0.12 - T * 0.10 + hash(vec2(I.x, 2.0))) - 0.5) * 40.0)
        * seam(g.x, wg.x) * step(0.5, hash(vec2(I.x, 8.0)));
      c += (ICE * net * 0.34 + WHITE * node * (0.35 + 0.6 * on) + WHITE * pulse * 0.8) * fade
        * (i == 0 ? 1.0 : 0.5);
    }
    return c + ICE * 0.32 * exp(-abs(p.y) * 14.0) + WHITE * 0.10 * exp(-abs(p.y) * 90.0);
  }
  // Logo film: a rotating globe grid with a vertical beam through it.
  vec3 heart(vec2 u, float wide) {
    vec2 p = (u - 0.5) * vec2(wide, 1.0) * 2.5;
    float px = fwidth(p.y), in_;
    vec3 n, q = globe(p, px, T * 0.08, n, in_), c = back(u);
    float lat = asin(clamp(q.y, -1.0, 1.0)), lon = atan(q.x, q.z), w = 1.0 / max(n.z, 0.10),
      net = max(seam(lon * 3.81972, px * 3.81972 * w / max(cos(lat), 0.15)),
      seam(lat * 3.81972, px * 3.81972 * w)), rim = pow(1.0 - n.z, 2.5);
    vec3 k = globe(p, px, T * 0.08 + 3.14159, n, in_);
    float lat2 = asin(clamp(-k.y, -1.0, 1.0));
    c += in_ * ICE * (net * 0.55 + rim * 0.40 + 0.030) + WHITE * exp(-p.x * p.x * 900.0) * 0.95
      + ICE * exp(-abs(p.x) * 7.0) * 0.32;
    vec2 s = p * 9.0, I = floor(s);
    float a = hash(I);
    c += WHITE * step(0.90, a) * spot(fract(s) - 0.5, 0.05, px * 8.0) * (0.3 + 0.5 * hash(I + 3.0))
      * in_;
    return c;
  }
  // The user's own place: a gold centre light with three rings of orbiting lights.
  vec3 own(vec2 u, float wide) {
    vec2 p = (u - 0.5) * vec2(wide, 1.0) * 2.0;
    float px = fwidth(p.y), r = length(p);
    vec3 c = back(u);
    for (int i = 0; i < 3; i++) {
      float fi = float(i), R = 0.30 + 0.21 * fi;
      c += ICE * smoothstep(0.004 + px * 1.4, 0.004, abs(r - R)) * (0.60 - 0.14 * fi);
      for (int j = 0; j < 4; j++) {
        float a = time * (0.10 - 0.025 * fi) + float(j) * 1.7 + fi * 2.1;
        c += WHITE * spot(p - R * vec2(cos(a), sin(a)), 0.020, px * 1.4) * 0.8;
      }
    }
    return c + vec3(1.0, 0.62, 0.26) * (0.95 * exp(-r * r * 300.0) + 0.22 * exp(-r * r * 26.0));
  }
  // Slowly moving silk-like noise pattern.
  vec3 flow(vec2 u, float wide) {
    vec2 p = (u - 0.5) * vec2(wide, 1.0) * 0.17 + vShow.w * 3.0;
    float t = T * 0.006;
    vec2 a = texture(noiseMap, p * 0.7 + vec2(t, -t * 0.6)).rg - 0.5,
      b = texture(noiseMap, p * 0.9 + a * 0.34 - vec2(t * 0.4, t)).rg - 0.5;
    float v = texture(noiseMap, p * 0.8 + b * 0.42).r,
      r = 1.0 - abs(2.0 * fract(v * 2.6 + t * 2.0) - 1.0), deep = smoothstep(0.28, 0.82, v);
    return DEEP_ + ICE * (0.04 + 0.38 * deep * deep) * (0.35 + 0.65 * r)
      + WHITE * pow(r, 14.0) * 0.40 * deep;
  }
  // Flight between generated house fronts, mirrored in water below.
  vec3 streets(vec2 u, float wide) {
    vec2 p = (u - vec2(0.5, 0.40)) * vec2(wide, 1.0);
    float low = u.y - 0.40;
    if (low < -0.12) {
      p.y = -0.24 - low;
      p.x += 0.012 * sin(low * 90.0 + T * 1.3) * smoothstep(-0.12, -0.4, low);
    }
    float water = smoothstep(-0.10, -0.14, low), run = T * 0.22, px = max(fwidth(u.y), 1e-3);
    vec3 c = DEEP_ + ICE * 0.17 * exp(-abs(p.y) * 5.0) + WHITE * 0.05 * exp(-dot(p, p) * 60.0);
    for (int i = 0; i < 8; i++) {
      float near = (float(i) + fract(run)) / 8.0, z = mix(5.2, 0.62, near),
        id_ = float(i) - floor(run);
      vec2 q = p * z;
      float x = abs(q.x) - 0.34, side = step(0.0, q.x);
      if (x < 0.0) continue;
      float B = floor(x / 0.42), f = fract(x / 0.42),
        H = 0.35 + 1.75 * hash(vec2(B + 13.0 * side, id_));
      if (q.y > H) continue;
      float show_ = smoothstep(0.0, 0.14, near) * smoothstep(1.0, 0.90, near);
      vec2 g = vec2(f * 22.0, q.y * 64.0), w = vec2(px * z * 64.0);
      float on = step(0.74, hash(floor(g / vec2(2.0, 1.0)) + id_ * 7.0 + B * 3.0))
        * step(0.30, fract(g.x)) * step(0.45, fract(g.y)) * (0.35 + 0.65 * hash(floor(g) + 9.0));
      on = mix(on, 0.07, smoothstep(0.35, 1.2, w.y));
      vec3 wall = mix(ICE * 0.24, DEEP_ * 0.7, near)
        + mix(ICE, WHITE, hash(floor(g) + 4.0)) * on * (0.30 + 0.75 * near)
        + ICE * 0.8 * smoothstep(0.010 + px * z * 2.0, 0.010, abs(f - 0.06))
        * step(0.72, hash(vec2(B, id_ + 2.0)));
      c = mix(c, wall, show_);
    }
    return c * mix(1.0, 0.38, water);
  }
  // Single return, so that shader compilers do not warn about an unassigned result.
  vec3 look(float k, vec2 u, float wide) {
    vec3 o = vec3(0.0);
    if (k > 99.5) {
      vec3 t = letters(int(k - 99.5), u, wide);
      o = mix(vec3(0.10, 0.46, 0.66), vec3(0.34, 0.76, 0.90),
        smoothstep(-0.1, 1.1, u.y + 0.25 * u.x))
        * (1.0 - 0.97 * pow(clamp(max(t.r, t.g), 0.0, 1.0), 0.55)) * 0.80;
    } else if (k > ${FILM.tapeRun - 0.5}) {
      vec3 t = tape(k > ${FILM.factsRun - 0.5} ? ${id('facts')} : ${id('tape')}, u, wide);
      o = DEEP_ * 1.2 + WHITE * t.r * 0.80 + ICE * t.g * 0.85;
    } else if (k > ${FILM.window - 0.5}) {
      if (k < ${FILM.window + 0.5} && live > 0.5) {
        vec2 q = (u - 0.5) * (wide > 1.7778 ? vec2(1.0, 1.7778 / wide) : vec2(wide / 1.7778, 1.0))
          + 0.5;
        o = min(texture2D(windowMap, q).rgb * 2.4, vec3(1.0)) + ICE * 0.004;
      } else if (k < ${FILM.window + 0.5}) o = spirals(u, wide);
      else if (k < ${FILM.earth + 0.5}) o = earth(u, wide);
      else if (k < ${FILM.spirals + 0.5}) o = spirals(u, wide);
      else if (k < ${FILM.lattice + 0.5}) o = lattice(u, wide);
      else if (k < ${FILM.globeFilm + 0.5}) o = heart(u, wide);
      else if (k < ${FILM.own + 0.5}) o = own(u, wide);
      else if (k < ${FILM.flow + 0.5}) o = flow(u, wide);
      else o = streets(u, wide);
    } else if (${INTROS.map((k, i) => `(abs(k - ${k}.0) < 0.5 && shown < ${i}.5)`).join(' || ')})
      o = flow(u, wide);
    else {
      vec3 t = letters(int(k + 0.5), u, wide);
      o = back(u) + ICE * 0.010
        * smoothstep(0.35, 0.0, abs(fract(u.x * 0.35 + u.y * 0.12 - time * 0.02) - 0.5))
        + WHITE * t.r * 0.86 + ICE * t.g * 0.72 + ICE * t.b * 0.16;
    }
    return o;
  }
`
const WALL_VERT = `
    attribute vec4 show;
    attribute vec4 size;
    attribute vec3 front;
    flat varying vec3 vFront;
    varying vec2 vU;
    varying vec3 vC;
    varying vec3 vN;
    varying vec3 vEye;
    flat varying vec4 vShow;
    flat varying vec4 vSize;
    void main() {
      vU = uv;
      vC = position;
      vN = normal;
      vShow = show;
      vSize = size;
      vFront = front;
      vEye = cameraPosition - modelMatrix[3].xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `
const WALL_FRAG = `
  ${GLOW}
  varying vec3 vN;
  flat varying vec3 vFront;
  ${SHOW}
  const bool RICH_ = ${RICH};
  void main() {
    if (vFront.z > 0.5) {
      ICE = HUE[int(vFront.z + 0.5)];
      WHITE = mix(ICE, vec3(1.0), 0.62) * 1.25;
      DEEP_ = ICE * 0.004;
    }
    vec2 u = vU;
    bool round_ = vSize.w > 0.5;
    if (!gl_FrontFacing) u.x = 1.0 - u.x;
    float wide = vSize.x / vSize.y / max(1.0, vSize.z), l = length(vEye - vC);
    if (vSize.z > 1.5) {
      u.x = fract(u.x * vSize.z + time * 0.02);
      if (vShow.x < 39.5) u = (u - 0.5) * 1.42 + 0.5;
    }
    u.x = (u.x - vFront.x) / (vFront.y - vFront.x);
    wide *= vFront.y - vFront.x;
    float mask = 1.0;
    if (round_) {
      float r = length(u - 0.5) * 2.0, w = fwidth(r);
      mask = smoothstep(1.0 + w, 1.0 - w, r);
      if (mask < 0.01) discard;
    }
    T = time + vShow.w * 160.0;
    float s = calm > 0.5 ? 0.0 : time / 15.0 + vShow.w * 3.0, i = floor(s),
      k = calm > 0.5 ? 0.0 : smoothstep(0.90, 1.0, fract(s));
    int a = int(i - 3.0 * floor(i / 3.0) + 0.5), b = a == 2 ? 0 : a + 1;
    float A = vShow[a], B = vShow[b];
    vec3 c = look(A, u, wide);
    if (k > 0.0 && abs(A - B) > 0.5) {
      float edge = k * 1.24 - 0.12, turn = smoothstep(edge + 0.12, edge - 0.12, u.x);
      c = mix(c, look(B, u, wide), turn) + ICE * 0.16 * turn * (1.0 - turn) * 4.0;
    }
    if (wink.y > 0.0 && abs(vShow.w - wink.x) < 1e-5) {
      vec2 s = wide > 2.0 ? vec2(wide / 2.0, 1.0) : vec2(1.0, 2.0 / wide), v = (u - 0.5) * s + 0.5;
      float ink = v.x < 0.0 || v.x > 1.0 || v.y < 0.0 || v.y > 1.0 ? 0.0 : texture2D(winkMap, v).r;
      c = mix(c, vec3(0.25, 0.265, 0.27) * (1.0 - 0.985 * ink), wink.y);
    }
    // Brighten the films 41 to 49. The window, texts and tickers stay unchanged.
    if (RICH_ && vShow.x > 40.5 && vShow.x < 49.5 && vSize.w < 0.5) {
      float m = max(c.r, max(c.g, c.b));
      c *= 0.75 + 2.3 * smoothstep(0.03, 0.75, m);
    }
    // At close range the picture shows as a grid of lamp dots.
    vec2 q = vU * vSize.xy / 1.3, w = fwidth(q);
    float near = smoothstep(0.55, 0.16, max(w.x, w.y)),
      dot_ = smoothstep(0.62, 0.30, length(fract(q) - 0.5));
    c *= mix(1.0, 0.35 + 1.05 * dot_, near * 0.75);
    vec2 d = min(vU, 1.0 - vU) * vSize.xy;
    if (round_ || vSize.z > 1.5) d = vec2(9.0, d.y);
    float e = min(d.x, d.y), px = max(fwidth(e), 1e-3);
    if (!round_)
      c = mix(c, tint(5.0) * 0.55, smoothstep(0.7 + px, 0.7, e) * min(1.0, 0.8 / px + 0.15));
    vec3 y = vEye - vC;
    float g = graze(normalize(vN), y / l);
    c += env(reflect(-y / l, normalize(vN)), 2.5) * (0.018 + 0.30 * g * g * g * g);
    if (round_) {
      float r = length(u - 0.5) * 2.0;
      c += ICE * (0.85 * pow(r, 26.0) + 0.10 * r * r * r);
    }
    c *= mix(1.0, 0.62, smoothstep(2200.0, 5200.0, l));
    gl_FragColor = vec4(safe(c), mask);
  }
`

// Occasionally one wall shows a short English sentence for STAY seconds plus fades, every PAUSE
// seconds. ?wink shows it at once and keeps it (?wink=2: the third sentence). WINK = false disables
// it.
const WINK = true,
  SENTENCES = [
    'YOU ARE NOT THE PRODUCT',
    'THINK FOR YOURSELF',
    'BUILD SOMETHING',
    'THIS SCREEN SELLS NOTHING',
    'STAY CURIOUS',
    'LOOK BEHIND THE GRID',
  ],
  PAUSE = [180, 360],
  STAY = 2,
  SOFT = 0.35
export class Square {
  // city: the city the square belongs to. scene: rendered into the window film.
  constructor(city, scene) {
    Object.assign(this, { city, scene, facts: { here: 0, free: 0 }, tick: 0, outlook: null })
    const group = (this.group = new THREE.Group()),
      plan = (this.plan = layout()),
      u = (this.u = { ...city.u })
    city.near.add(group)
    this.canvas = Object.assign(document.createElement('canvas'), { width: PAGE, height: HIGH })
    this.page = new THREE.CanvasTexture(this.canvas)
    this.page.anisotropy = 16
    this.page.generateMipmaps = true
    this.page.minFilter = THREE.LinearMipmapLinearFilter
    this.window = new THREE.WebGLRenderTarget(960, 540, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      samples: 2,
    })
    this.window.texture.anisotropy = 8
    this.window.texture.wrapS = THREE.MirroredRepeatWrapping
    this.eye = new THREE.PerspectiveCamera(58, 16 / 9, 5, 220000)
    const land = new Uint8Array(720 * 360)
    for (let y = 0; y < 360; y++)
      for (let x = 0; x < 720; x++)
        land[y * 720 + x] = onLand(y / 2 - 89.75, x / 2 - 179.75) ? 255 : 0
    const map = new THREE.DataTexture(land, 720, 360, THREE.RedFormat)
    map.wrapS = THREE.RepeatWrapping
    map.magFilter = map.minFilter = THREE.LinearFilter
    map.needsUpdate = true
    const [lat, lon] = sunNow()
    Object.assign(u, {
      page: { value: this.page },
      windowMap: { value: this.window.texture },
      landMap: { value: map },
      field: {
        value: NAMES.map((n) => {
          const [x, y, w, h] = FIELD[n]
          return new THREE.Vector4(x / PAGE, 1 - (y + h) / HIGH, w / PAGE, h / HIGH)
        }),
      },
      calm: { value: 0 },
      live: { value: 0 },
      shown: { value: 0 },
      sun: { value: V(lat * deg, lon * deg, 0) },
      wink: { value: new THREE.Vector2(0, 0) },
      time: { value: 0 },
    })
    const sheet = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 })
    u.winkMap = { value: Object.assign(new THREE.CanvasTexture(sheet), { anisotropy: 8 }) }
    const asked = new URLSearchParams(location.search)
    this.wink = {
      sheet,
      test: asked.has('wink'),
      first: +asked.get('wink') || 0,
      wait: PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]),
      t: -1,
      last: -1,
    }
    this.calm = asked.has('still') ? null : matchMedia('(prefers-reduced-motion: reduce)')
    if (PROBE) city.u.signMap = { value: signMap(plan.walls) }
    this.walls(plan.walls)
    this.frames(plan)
    this.repaint()
    addEventListener('wordschange', () => this.repaint())
  }
  repaint() {
    paint(this.canvas, this.facts)
    this.page.needsUpdate = true
  }
  tell(facts) {
    const say = JSON.stringify([
      facts.here,
      facts.free,
      facts.shown?.map((p) => [p.name, p.line, p.at]),
    ])
    if (say === this.said) return
    this.said = say
    this.facts = facts
    this.u.shown.value = Math.min(INTROS.length, facts.shown?.length ?? 0)
    this.repaint()
  }
  // The occasional sentence: on one visible film wall, never on a presence frame, off with reduced
  // motion.
  say(k) {
    const { sheet } = this.wink,
      g = sheet.getContext('2d')
    g.fillStyle = '#000'
    g.fillRect(0, 0, 1024, 512)
    put(g, SENTENCES[k], [70, 60, 884, 392], { size: 230, weight: 700, narrow: true, gap: 1.0 })
    this.u.winkMap.value.needsUpdate = true
  }
  blink(dt, quiet, camera, center) {
    const w = this.wink,
      u = this.u.wink.value
    if (w.t >= 0 && !w.test) {
      w.t += dt
      const all = STAY + 2 * SOFT
      u.y = clamp(Math.min(w.t, all - w.t) / SOFT, 0, 1)
      u.y *= u.y * (3 - 2 * u.y)
      if (w.t > all || quiet) {
        w.t = -1
        u.y = 0
        w.wait = PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0])
      }
      return
    }
    if (!WINK || !camera || (quiet && !w.test) || (!w.test && (w.wait -= dt) > 0)) return
    const eye = camera.position.clone().sub(center)
    let best = null
    for (const q of this.plan.walls) {
      if (q.blade || q.around || q.show.some((k) => k < 40 || k >= 50) || !q.seed) continue
      const f = q.path.front ?? [0, q.path.length - 1],
        a = q.path[f[0]],
        b = q.path[f[1]],
        c = a
          .clone()
          .add(b)
          .multiplyScalar(0.5)
          .setY((q.y0 + q.y1) / 2),
        n = V().subVectors(b, a).setY(0).normalize().cross(UP),
        to = eye.clone().sub(c),
        d = to.length(),
        p = c.clone().add(center).project(camera)
      if (
        to.dot(n) < d * 0.35 ||
        p.z > 1 ||
        Math.abs(p.x) > 0.75 ||
        Math.abs(p.y) > 0.75 ||
        d > 1700
      )
        continue
      const size = (a.distanceTo(b) * (q.y1 - q.y0)) / (d * d)
      if (size > (best?.size ?? 0.004)) best = { size, seed: q.seed }
    }
    if (!best) {
      w.wait = 5
      return
    }
    if (w.test && w.last >= 0) {
      u.set(best.seed, 1)
      return
    }
    let k = w.test ? w.first % SENTENCES.length : Math.floor(Math.random() * SENTENCES.length)
    if (k === w.last) k = (k + 1) % SENTENCES.length
    w.last = k
    this.say(k)
    u.x = best.seed
    w.t = 0
  }
  walls(list) {
    const p = [],
      n = [],
      uv = [],
      show = [],
      size = [],
      front = [],
      index = []
    let base = 0
    const strip = (path, y0, y1, what, seed, { around = 1, round = 0, hue = 0 } = {}) => {
      const len = [0]
      for (let i = 1; i < path.length; i++) len.push(len[i - 1] + path[i].distanceTo(path[i - 1]))
      const all = len.at(-1),
        last = path.length - 1,
        f = path.front ? path.front.map((i) => len[i] / all) : [0, 1]
      path.forEach((q, i) => {
        const d = V()
            .subVectors(path[Math.min(last, i + 1)], path[Math.max(0, i - 1)])
            .setY(0)
            .normalize(),
          k = d.cross(UP)
        for (const [y, v] of [
          [y0, 0],
          [y1, 1],
        ]) {
          p.push(q.x, y, q.z)
          n.push(k.x, 0, k.z)
          uv.push(len[i] / all, v)
          show.push(...what, seed)
          size.push(all, y1 - y0, around, round)
          front.push(...f, hue)
        }
        if (i)
          index.push(
            base + i * 2 - 2,
            base + i * 2,
            base + i * 2 + 1,
            base + i * 2 - 2,
            base + i * 2 + 1,
            base + i * 2 - 1,
          )
      })
      base += path.length * 2
    }
    for (const w of list) strip(w.path, w.y0, w.y1, w.show, w.seed, w)
    for (const g of GATES) {
      const right = V(Math.cos(g.a), 0, -Math.sin(g.a)).negate(),
        flat = (w, r = GATE.r) => [
          dir(g.a, r).addScaledVector(right, -w),
          dir(g.a, r).addScaledVector(right, w),
        ],
        film = id({ earth: 'earth', domain: 'spirals', address: 'lattice', mine: 'own' }[g.what])
      strip(flat(GATE.wide), GATE.y - GATE.wide, GATE.y + GATE.wide, [film, film, film], 0, {
        round: 1,
      })
      const t = NAMES.indexOf(g.what)
      strip(flat(76, GATE.r - 6), 206, 246, [t, t, t], 0)
      strip(flat(76, GATE.r + 6).reverse(), 206, 246, [t, t, t], 0)
    }
    const g = new THREE.BufferGeometry(),
      f = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k)
    g.setAttribute('position', f(p, 3))
      .setAttribute('normal', f(n, 3))
      .setAttribute('uv', f(uv, 2))
      .setAttribute('show', f(show, 4))
      .setAttribute('size', f(size, 4))
      .setAttribute('front', f(front, 3))
      .setIndex(index)
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        side: THREE.DoubleSide,
        vertexShader: WALL_VERT,
        fragmentShader: WALL_FRAG,
      }),
    )
    this.mesh.frustumCulled = false
    this.group.add(this.mesh)
    if (RICH) this.group.add(glow(list))
    // Gate names on the floor, readable when approaching the gate.
    const fp = [],
      fu = [],
      fi = []
    GATES.forEach((q, j) => {
      const [x, y, w, h] = FIELD[q.what],
        right = V(Math.cos(q.a), 0, -Math.sin(q.a)).negate()
      for (const [s, r, a, b] of [
        [-1, 566, 0, 0],
        [1, 566, 1, 0],
        [1, 594, 1, 0.68],
        [-1, 594, 0, 0.68],
      ]) {
        const c = dir(q.a, r, 3.6).addScaledVector(right, s * 39)
        fp.push(c.x, c.y, c.z)
        fu.push((x + w * a) / PAGE, 1 - (y + h * 0.68 - h * b) / HIGH)
      }
      fi.push(j * 4, j * 4 + 1, j * 4 + 2, j * 4, j * 4 + 2, j * 4 + 3)
    })
    this.floor = new THREE.Mesh(
      new THREE.BufferGeometry()
        .setAttribute('position', f(fp, 3))
        .setAttribute('uv', f(fu, 2))
        .setIndex(fi),
      new THREE.ShaderMaterial({
        uniforms: { page: { value: this.page } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `
            varying vec2 vU;
            void main() {
              vU = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
        fragmentShader: `
            uniform sampler2D page;
            varying vec2 vU;
            void main() {
              vec4 t = texture2D(page, vU);
              gl_FragColor = vec4(vec3(0.62, 0.90, 1.0) * t.r * 0.62, 1.0);
            }
          `,
      }),
    )
    this.floor.renderOrder = 2
    this.group.add(this.floor)
  }
  frames({ walls, solid, posts }) {
    // Supports: thin cases behind the walls, houses on posts, bridges and rings of the gates.
    const B = new Builder(),
      { PANEL, LIGHT, SKIN, ROAD, CEIL, METAL } = KIND
    for (const w of walls) {
      const last = w.path.length - 1,
        nrm = w.path.map((q, i) =>
          V()
            .subVectors(w.path[Math.min(last, i + 1)], w.path[Math.max(0, i - 1)])
            .setY(0)
            .normalize()
            .cross(UP),
        ),
        at = (i, y, d) => w.path[i].clone().setY(y).addScaledVector(nrm[i], d)
      if (w.around) continue
      for (const [y, s] of [
        [w.y0 - 1.6, -1],
        [w.y1 + 1.6, 1],
      ])
        B.grid(last, 1, (a, v) => at(Math.round(a * last), y, 0.6 - v * 7), [PANEL, 0.4, 0.9, 0], {
          out: () => V(0, s, 0),
        })
      for (const y of [w.y0 - 1.6, w.y1])
        B.grid(last, 1, (a, v) => at(Math.round(a * last), y + v * 1.6, 0.6), [PANEL, 0.4, 1, 0], {
          out: (q) => nrm[0],
        })
      for (const [i, s] of [
        [0, -1],
        [last, 1],
      ])
        B.grid(
          1,
          1,
          (a, v) => at(i, w.y0 - 1.6 + (w.y1 - w.y0 + 3.2) * v, 0.6 - a * 7),
          [PANEL, 0.4, 0.9, 0],
          { out: () => nrm[i].clone().cross(UP).multiplyScalar(-s) },
        )
    }
    if (PROBE) {
      // Trial geometry (PROBE): bevelled frames around the walls and a canopy with a light strip
      // above the ground floor.
      const bevel = [
        [0, 0.4],
        [1.6, 5.5],
        [4.6, 7.5],
        [7, 5],
        [7, -7],
      ]
      for (const w of walls) {
        if (w.around) continue
        const last = w.path.length - 1,
          tan = w.path.map((q, i) =>
            V()
              .subVectors(w.path[Math.min(last, i + 1)], w.path[Math.max(0, i - 1)])
              .setY(0)
              .normalize(),
          ),
          nrm = tan.map((t) => t.clone().cross(UP)),
          at = (i, y, d, x = 0) =>
            w.path[i].clone().setY(y).addScaledVector(nrm[i], d).addScaledVector(tan[i], x)
        for (const [y, q] of [
          [w.y0, -1],
          [w.y1, 1],
        ]) {
          B.grid(
            Math.max(1, last),
            4,
            (a, v) => {
              const i = Math.round(a * last),
                [o, d] = bevel[Math.round(v * 4)]
              return at(i, y + q * o, d, i === 0 ? -o : i === last ? o : 0)
            },
            [PANEL, 0.6, 1.1, 0],
            {
              out: () =>
                nrm[0]
                  .clone()
                  .multiplyScalar(0.8)
                  .add(V(0, q * 0.6, 0)),
            },
          )
          B.grid(
            Math.max(1, last),
            1,
            (a, v) => at(Math.round(a * last), y + q * (1.7 + v * 0.9), 5.9 + v * 0.7),
            [LIGHT, 5, q > 0 ? 1.0 : 0.6, 1],
            { out: () => nrm[0] },
          )
        }
        for (const [i, q] of [
          [0, -1],
          [last, 1],
        ])
          B.grid(
            1,
            4,
            (a, v) => {
              const [o, d] = bevel[Math.round(v * 4)]
              return at(i, w.y0 - o + (w.y1 - w.y0 + 2 * o) * a, d, q * o)
            },
            [PANEL, 0.6, 1.1, 0],
            { out: () => nrm[i].clone().addScaledVector(tan[i], q * 0.8) },
          )
      }
      for (const s of sectors)
        if (s.level.no === 3 && s.mid === 1320) {
          const a = s.from + 0.004,
            b = s.to - 0.004
          for (const [p, o] of [
            [
              [
                [1200, 128],
                [1166, 123],
              ],
              V(0, 1, 0),
            ],
            [
              [
                [1166, 123],
                [1160, 117],
                [1164, 112],
              ],
              null,
            ],
            [
              [
                [1164, 112],
                [1200, 114],
              ],
              V(0, -1, 0),
            ],
          ])
            B.sweep(p, a, b, [PANEL, 0.7, 1.1, 0], {
              out: (q) => o ?? dir(Math.atan2(q.x, q.z), -1),
            })
          B.sweep(
            [
              [1159.4, 116.2],
              [1159.4, 117.8],
            ],
            a,
            b,
            [LIGHT, 6, 1.1, 1],
            { out: (q) => dir(Math.atan2(q.x, q.z), -1) },
          )
          B.sweep(
            [
              [1176, 111.6],
              [1184, 112.0],
            ],
            a,
            b,
            [LIGHT, 6, 0.55, 0],
            { out: () => V(0, -1, 0) },
          )
        }
    }
    for (const s of solid.filter((s) => s.house)) {
      const wide = ((s.a1 - s.a0) * MERIDIANS) / TAU
      for (const [r, q] of [
        [s.r0, -1],
        [s.r1, 1],
      ])
        B.grid(
          18,
          1,
          (a, v) => dir(s.a0 + (s.a1 - s.a0) * a, r, s.y0 + (s.y1 - s.y0) * v),
          [SKIN, 0.3, 3, 1],
          {
            uv: (a, v) => [
              ((s.a0 + (s.a1 - s.a0) * a) * MERIDIANS) / TAU,
              (s.y0 + (s.y1 - s.y0) * v) / STEP,
            ],
            out: (p) => dir(Math.atan2(p.x, p.z), q),
          },
        )
      for (const [a, q] of [
        [s.a0, -1],
        [s.a1, 1],
      ])
        B.grid(
          2,
          1,
          (x, v) => dir(a, s.r0 + (s.r1 - s.r0) * x, s.y0 + (s.y1 - s.y0) * v),
          [SKIN, 0.3, 3, 1],
          {
            uv: (x, v) => [(s.r0 + (s.r1 - s.r0) * x) / STEP, (s.y0 + (s.y1 - s.y0) * v) / STEP],
            out: () => dir(a + (q * Math.PI) / 2),
          },
        )
      B.sweep(
        [
          [s.r0, s.y0],
          [s.r1, s.y0],
        ],
        s.a0,
        s.a1,
        [CEIL, 3, s.r0 - 60, s.r1 + 60],
        { steps: 18, out: () => V(0, -1, 0) },
      )
      for (const r of [s.r0 - 0.5, s.r1 + 0.5])
        B.sweep(
          [
            [r, s.y0],
            [r, s.y0 + 0.9],
          ],
          s.a0,
          s.a1,
          [LIGHT, 5, 1.2, 1],
          { steps: 18, out: (p) => dir(Math.atan2(p.x, p.z), r < s.r1 ? -1 : 1) },
        )
    }
    for (const p of posts) {
      B.add(new THREE.CylinderGeometry(3.4, 3.4, 124, 14).translate(p.x, 62, p.z), [
        PANEL,
        0.7,
        1,
        0,
      ])
      B.add(new THREE.CylinderGeometry(3.6, 3.6, 0.9, 14, 1, true).translate(p.x, 9, p.z), [
        LIGHT,
        5,
        0.9,
        0,
      ])
    }
    for (const w of walls.filter((w) => w.around)) {
      const c = dir(w.pillar, 527)
      for (const [y, h, r] of [
        [8, 11, 14],
        [97, 9, 17],
      ])
        B.add(new THREE.CylinderGeometry(r, r, h, 36).translate(c.x, y, c.z), [PANEL, 0.6, 1, 0])
      for (const y of [13.4, 92.6])
        B.add(
          new THREE.TorusGeometry(15.4, 0.4, 5, 48).rotateX(Math.PI / 2).translate(c.x, y, c.z),
          [LIGHT, 6, 1.1, 1],
        )
    }
    for (const g of GATES) {
      // Bridge, round platform and gate ring.
      const side = V(Math.cos(g.a), 0, -Math.sin(g.a)),
        line = (r0, r1, y, x = 0) =>
          [0, 1, 2, 3, 4].map((i) =>
            dir(g.a, r0 + ((r1 - r0) * i) / 4, y).addScaledVector(side, x),
          ),
        P = dir(g.a, GATE.r),
        q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir(g.a)),
        place = (geo, y) => geo.applyQuaternion(q).translate(P.x, y, P.z)
      B.ribbon(line(552, 640, 2.8), 44, [KIND.GROUND, 6, 0, 4000])
      for (const s of [-1, 1]) {
        B.ribbon(line(556, 606, -3, s * 44), 6, [PANEL, 0.5, 0.9, 0], {
          up: side.clone().multiplyScalar(s),
        })
        B.ribbon(line(556, 604, 1.6, s * 44.4), 0.5, [LIGHT, 5, 1.1, 1], {
          up: side.clone().multiplyScalar(s),
        })
      }
      B.ribbon(line(552, 640, -9), 44, [CEIL, 5, 0, 4000], { up: V(0, -1, 0) })
      const R = 96
      B.add(new THREE.CircleGeometry(R, 72).rotateX(-Math.PI / 2).translate(P.x, 3.1, P.z), [
        KIND.GROUND,
        6,
        0,
        4000,
      ])
      B.add(new THREE.CylinderGeometry(R, R - 10, 13, 72, 1, true).translate(P.x, -3.6, P.z), [
        PANEL,
        0.5,
        0.9,
        0,
      ])
      B.add(new THREE.CircleGeometry(R - 10, 72).rotateX(Math.PI / 2).translate(P.x, -10, P.z), [
        CEIL,
        5,
        0,
        4000,
      ])
      B.add(
        new THREE.TorusGeometry(R + 0.4, 0.5, 4, 96).rotateX(Math.PI / 2).translate(P.x, 2.4, P.z),
        [LIGHT, 6, 1.2, 1],
      )
      B.add(place(new THREE.TorusGeometry(GATE.wide + 5, 4.2, 18, 120), GATE.y), [PANEL, 0.8, 1, 0])
      B.add(place(new THREE.TorusGeometry(GATE.wide + 0.6, 0.8, 8, 120), GATE.y), [
        LIGHT,
        6,
        1.5,
        1,
      ])
      B.add(place(new THREE.TorusGeometry(GATE.wide + 12, 0.35, 5, 120), GATE.y), [
        LIGHT,
        5,
        0.8,
        1,
      ])
      for (const s of [-1, 1])
        for (const [x, y, h] of [[64, 206, 4]]) {
          const b = P.clone().addScaledVector(side, s * x)
          B.add(new THREE.CylinderGeometry(1.2, 1.2, 34, 8).translate(b.x, 190, b.z), [
            METAL,
            0,
            0,
            0,
          ])
        }
    }
    this.frame = new THREE.Mesh(B.geometry(), material(this.city.u))
    this.frame.frustumCulled = false
    this.group.add(this.frame)
  }
  // The live window: renders the space around the city into a small texture. update() calls this
  // every third frame while the camera is near.
  look(renderer) {
    const o = this.outlook
    if (!o || !o(this.eye, this.u.time.value)) {
      this.u.live.value = 0
      return
    }
    const { near, group } = this.city,
      shown = group.visible,
      px = PX.value,
      dpr = DPR.value,
      tone = renderer.toneMapping,
      target = renderer.getRenderTarget()
    group.visible = false
    renderer.toneMapping = THREE.NoToneMapping
    this.eye.updateMatrixWorld()
    PX.value = this.window.height / 2 / Math.tan((this.eye.fov * deg) / 2)
    DPR.value = 1
    renderer.setRenderTarget(this.window)
    renderer.clear()
    renderer.render(this.scene, this.eye)
    renderer.setRenderTarget(target)
    renderer.toneMapping = tone
    PX.value = px
    DPR.value = dpr
    group.visible = shown
    this.u.live.value = 1
  }
  update(dt, time, far, renderer, camera) {
    const quiet = this.calm === null || this.calm.matches
    this.u.calm.value = quiet ? 1 : 0
    const near = far < 2600
    if (!quiet && near) this.u.time.value += Math.min(dt, 0.1)
    else if (quiet) this.u.time.value = 24
    if (near) this.blink(Math.min(dt, 0.1), quiet, camera, this.city.group.position)
    this.city.portals.update(dt, quiet)
    if (near && renderer && (quiet ? this.tick++ === 3 : this.tick++ % 3 === 0)) this.look(renderer)
  }
  // Collision with solid parts, in city coordinates.
  free(q) {
    let d = 1e9
    const r = Math.hypot(q.x, q.z),
      a = Math.atan2(q.x, q.z)
    for (const s of this.plan.solid) {
      const dy = Math.max(s.y0 - q.y, q.y - s.y1, 0)
      if (s.c) {
        d = Math.min(d, Math.hypot(Math.max(0, Math.hypot(q.x - s.c.x, q.z - s.c.z) - s.wide), dy))
        continue
      }
      const m = (s.a0 + s.a1) / 2,
        w = Math.abs(((a - m + 3 * Math.PI) % TAU) - Math.PI) - (s.a1 - s.a0) / 2
      d = Math.min(d, Math.hypot(Math.max(0, w) * r, Math.max(s.r0 - r, r - s.r1, 0), dy))
    }
    return d
  }
  block(was, p) {
    const pad = 7
    for (const s of this.plan.solid) {
      if (p.y < s.y0 - pad || p.y > s.y1 + pad) continue
      if (s.c) {
        const x = p.x - s.c.x,
          z = p.z - s.c.z,
          d = Math.hypot(x, z),
          w = s.wide + pad
        if (d < w && d > 0) {
          p.x = s.c.x + (x / d) * w
          p.z = s.c.z + (z / d) * w
        }
        continue
      }
      const r = Math.hypot(p.x, p.z),
        a = Math.atan2(p.x, p.z),
        m = (s.a0 + s.a1) / 2,
        half = (s.a1 - s.a0) / 2 + pad / r,
        w = ((a - m + 3 * Math.PI) % TAU) - Math.PI
      if (r < s.r0 - pad || r > s.r1 + pad || Math.abs(w) > half) continue
      const outs = [
        [
          r - s.r0 + pad,
          () => {
            const k = (s.r0 - pad) / r
            p.x *= k
            p.z *= k
          },
        ],
        [
          s.r1 + pad - r,
          () => {
            const k = (s.r1 + pad) / r
            p.x *= k
            p.z *= k
          },
        ],
        [
          (half - Math.abs(w)) * r,
          () => {
            const b = m + Math.sign(w || 1) * half
            p.x = Math.sin(b) * r
            p.z = Math.cos(b) * r
          },
        ],
        [
          p.y - s.y0 + pad,
          () => {
            p.y = s.y0 - pad
          },
        ],
        [
          s.y1 + pad - p.y,
          () => {
            p.y = s.y1 + pad
          },
        ],
      ]
      // Push out through the nearest side.
      outs.sort((x, y) => x[0] - y[0])[0][1]()
    }
  }
  // Picking gates and walls along a ray, and detecting a flight through a gate.
  pick(ray, center) {
    const o = ray.origin.clone().sub(center),
      d = ray.direction
    let best = null
    for (const g of GATES) {
      const k = d.dot(g.n)
      if (Math.abs(k) < 0.02) continue
      const t = g.at.clone().sub(o).dot(g.n) / k
      if (t < 0) continue
      if (o.clone().addScaledVector(d, t).distanceTo(g.at) < GATE.wide + 6 && t < (best?.at ?? 1e9))
        best = { gate: g, at: t }
    }
    const cast = (this.cast ??= new THREE.Raycaster())
    cast.ray.copy(ray)
    const hit = []
    this.mesh.raycast(cast, hit)
    hit.sort((a, b) => a.distance - b.distance)
    const h = hit[0]
    if (h && h.distance < (best?.at ?? 1e9) - 8) {
      const i = h.face.a,
        s = this.mesh.geometry.attributes,
        k = NAMES[s.show.getX(i) % 100] ?? 'film',
        x = (h.uv.x - s.front.getX(i)) / (s.front.getY(i) - s.front.getX(i)),
        row = k === 'board' ? Math.floor((1 - h.uv.y - ROW.top) / ROW.high) : -1
      if (k === 'board' && x > 0.5 && x < 1 && ROOMS[row])
        return { closed: ROOMS[row], at: h.distance }
      const gate = k === 'board' && x > 0 && x < 0.5 ? GATES[row] : GATES.find((g) => g.what === k)
      best = gate
        ? { gate, at: h.distance }
        : {
            wall: k,
            free: k === 'freeTall',
            intro:
              this.facts.shown?.[+k.slice(5)] && k.startsWith('intro')
                ? this.facts.shown[+k.slice(5)]
                : null,
            at: h.distance,
          }
    }
    return best
  }
  // Returns the gate or city portal crossed on the way between the two points.
  through(from, to) {
    for (const g of GATES) {
      const a = from.clone().sub(g.at).dot(g.n),
        b = to.clone().sub(g.at).dot(g.n)
      if (
        a * b < 0 &&
        from
          .clone()
          .lerp(to, a / (a - b))
          .distanceTo(g.at) <
          GATE.wide - 2
      )
        return g
    }
    return this.city.portals.crossed(from, to)
  }
}
