// Coordinate scene startup, navigation and the frame loop for the browser viewer.
// launch.js loads this entry. Keep persistent changes behind the local server's owner routes.
import { t as trText, country, locale } from './words.js'
import { operatorCard } from './operator.js'
import { withoutOperator } from './operator-model.mjs'
import { mountVoyage, wordsOf } from './voyage.js'
import { darken, lastSeen } from './away.js'
import * as THREE from 'three'
import { venueRoom } from './venue-room.js'
import { webLayer } from './web-places.js'
import { mountSpaces } from './gates.js'
import { historyOf, favourite, inFront } from './web-history.mjs'
import { Space, ORDERS, VIEWS, exampleDoc, MOONS, placed as hasPlace } from './space.js'
import { buildNode, dispose, release, PX, DPR, UNIT } from './body.js'
import { levelFor } from './emblems.js'
import { Ribbons } from './links.js'
import { Flight } from './flight.js'
import { mountHolo, savedHints } from './holo.js'
import { saved as savedSetting, remember } from './memory.js'
import { meeting } from './near.js'
import { createDock } from './dock.js'
import { Live } from './live.js'
import { attachFollow, followCamera } from './follow.js'
import { sharedFlight } from './flight-seat.js'
import { enterXR } from './xr-entry.js'
import { Stage } from './stage.js'
import { Ride, Rings, clock as clockOf, untilTouched } from './ride.js'
import { Room } from './room.js'
import { prepare } from './backdrop.js'
import { Act } from './act.js'
import { Design, formName } from './design.js'
import { attachDirectory, addressOfNode, nameNote, suggestions } from './directory.js'
import { parseAddress, split, resolveName, showRegistry } from './names.js'
import { directory, remote as findRemote, tellNewer } from './program.js'
import { outside, asked } from './outside.js'
import { projection } from './room-screen.js'
import { ways } from './ways.js'
import { door as doorCost } from './allowance.mjs'
import { loadingRings, tint } from './loading-ring.js'
const paintProgress = loadingRings()
import { approach } from './approach.js'
import { detail } from './detail.js'
import { Settings } from './settings.js'
import { ringMenu } from './ring.js'
import { arrive, firstTime, toNet } from './outlook.js'
import { Passage } from './passage.js'
import { prefs, actionOf, keysOf, readLayout } from './prefs.js'
import { fullScreen } from './fullscreen.js'
import { HULL } from './plan.js'
import { sound, motion, audio } from './sound.js'
import { messages } from './messages.js'
import { edge, EDGE } from './light.js'
import { Town } from './town.js'
import { MOON_R } from './moon.js'
import { TownModels } from './town-models.js'
import { Signs, heightOf } from './signs.js'
import { Crowd } from './crowd.js'
import { warm, prepare as prepareBody } from './warm.js'
import { Presence, state as stateOf } from './presence.js'
import {
  dress,
  follow as followLight,
  menu as lightMenu,
  themes,
  words as lightWords,
} from './theme.js'
import * as dawn from './dawn.js'
import { parse, visible, survey, weigh, write } from './lang.mjs'
import { placeNow, putPlace, tidyAddress } from './place.js'

const $ = (s) => document.querySelector(s),
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  clamp = THREE.MathUtils.clamp,
  smooth = THREE.MathUtils.smoothstep
const params = new URLSearchParams(location.search),
  phone = matchMedia('(pointer: coarse)').matches,
  still = params.has('still'),
  saved = savedSetting('view') ?? {}
const state = {
  names: true,
  links: true,
  example: true,
  cities: true,
  order: 'earth',
  picked: false,
  ...saved,
  ...(params.has('order') ? { order: params.get('order') } : {}),
  selected: null,
  hover: null,
}
if (!ORDERS[state.order]) state.order = 'earth'
// The lights of the example net are there unless the owner switched them off.
state.example = saved.emptied !== true
const keep = () => {
  const { names, links, example, cities, picked, crowd } = state,
    order = picked ? state.order : 'earth'
  remember({ view: { names, links, example, emptied: !example, cities, order, picked, crowd } })
}
const light = () => {
  const name = dress()
  dawn.setTheme?.(name)
}
light()
followLight(light)
lightMenu(light) // The only place that sets the light of the world.
let world = await (await fetch('world.json')).json()
// A guest and a link lead to a node or an office: there the city net stays the frame.
const aimed = !world.me || !!(params.get('at') ?? placeNow())
if (aimed && !state.picked && !params.has('order')) state.order = 'address'
for (let i = 0; world.me && !world.me.address && i < 20; i++) {
  await new Promise((r) => setTimeout(r, 250))
  world = await (await fetch('world.json')).json()
} // The node is still starting.

// Stage.
const canvas = $('#view'),
  stage = new Stage(canvas, { phone, look: params.get('look') }),
  { renderer, scene, camera, sky, dust } = stage,
  shift = Object.assign(stage.shift, { wx: 0, wy: 0 }),
  lens = () => stage.lens()
scene.add(edge())
const fine = () =>
  ({
    auto: Math.min(devicePixelRatio, phone ? 1.4 : 1.75),
    low: 0.7,
    high: Math.min(devicePixelRatio, 1.5),
    full: Math.min(devicePixelRatio * 1.5, 2.5),
  })[prefs.fine]
const resize = () => stage.size(innerWidth, innerHeight, stage.ratio)
stage.ratio = fine()
const detailLevel = detail(stage, resize, fine)
function picture() {
  stage.glow.strength = 0.22 * prefs.glow
  stage.fov = prefs.fov
  const want = fine()
  if (prefs.fine !== 'auto' || want < stage.ratio || picture.fine !== prefs.fine) stage.ratio = want
  picture.fine = prefs.fine
  if (prefs.fine !== 'auto') detailLevel.select(0)
  else resize()
}
addEventListener('resize', resize)
picture()

const space = new Space(scene, phone ? 6000 : 16000),
  flight = new Flight(canvas)
const catalogue = await fetch('/web-places.json')
  .then((r) => r.json())
  .catch(() => ({ places: [] }))
const web = webLayer({
  THREE,
  space,
  catalogue,
  historyOf,
  favourite,
  travel: (...args) => travel(...args),
  t: trText,
})
const dock = createDock({
  flight,
  say: (t) => say(t),
  visitor: () => mine?.doc?.attrs,
  current: (n) => !inside && real.get(n.key) === n,
})
if (state.order !== 'address') {
  space.arrange(state.order)
  space.T = 1
  space.update(0, 0, camera, innerHeight)
}
space.wantShown = space.shown = state.example ? 1 : 0

// Nodes.
const real = new Map() // Address to node of this space.
let me = world.me,
  mine = null,
  draft = null,
  asOthers = false
const plain = (name, color) => ({ tag: 'node', attrs: { name, color }, children: [] })
const docOf = (n) =>
  n.own && draft
    ? asOthers
      ? visible(draft)
      : draft
    : (n.doc ??= n.example ? exampleDoc(n, space.examples) : plain(n.name, n.color))
const crowd = new Crowd(space, {
  state,
  real: () => real.size,
  stars: () => space.nodes.filter((n) => n.here > 0).length,
  docOf,
  find: (to) => find(to),
  menu: () => $('#more').click(),
  changed() {
    // The example network changed size. Removed nodes are dropped with body and card.
    for (const n of [...bodies]) if (n.example) drop(n)
    const n = state.selected
    state.hover = null
    if (n?.example && !(state.example && space.examples.includes(n))) {
      putPlace('', true)
      select(null)
    }
    toggle('example', state.example)
    card()
  },
})
function describe(n, doc) {
  // Apply the appearance and position given in the description.
  const a = doc.attrs,
    tld = a.domain?.includes('.') ? '.' + a.domain.split('.').at(-1).toLowerCase() : null,
    moved =
      n.goal &&
      (tld !== n.tld ||
        String(a.region) !== String(n.region ?? undefined) ||
        a.near !== (n.near ?? undefined) ||
        a.height !== (n.height ?? undefined))
  Object.assign(n, {
    doc,
    load: undefined,
    name: a.name || trText('main.unnamed'),
    color: a.color ?? '#ffb765',
    size: a.size ?? 1,
    tld,
    region: a.region ?? null,
    near: a.near ?? null,
    height: a.height ?? null,
    stale: true,
  })
  if (moved) n.goal = window.viewer?.spaces?.position(n) ?? space.spot(n, space.order)
}
const approachPlan = approach({
  receive(list, counts) {
    if (window.viewer && counts) window.viewer.nearCounts = counts
    meet(list)
  },
  loaded(n, text) {
    if (real.get(n.key) !== n) return
    const doc = parse(text, { strict: false })
    n.text = text
    describe(n, doc)
    if (state.selected === n) {
      threads()
      card()
    }
  },
})
addEventListener('spacechange', () => approachPlan.change(window.viewer?.activeSpace))
addEventListener('pagehide', approachPlan.clear)
async function remote(q, owner, all, say, go) {
  if (/^[0-9a-z-]{19}$/.test(q)) {
    await approachPlan.locate(q)
    if (all.has(q)) {
      go(all.get(q))
      return true
    }
  }
  return findRemote(q, owner, all, say, go)
}
function meet(list) {
  // Nodes that are running now.
  const seen = new Set()
  if (me?.address && !list.some((n) => n.own))
    list = [
      ...list,
      {
        key: null,
        address: me.address,
        own: true,
        title: '',
        color: '#ffb765',
        text: null,
        block: (me.route[0] ?? '192.168.0.1').split('.').slice(0, 3).join('.'),
      },
    ]
  for (const d of list) {
    let n = real.get(d.address)
    const block = d.block.split('.').map(Number),
      fresh = !n
    if (fresh) real.set(d.address, (n = { key: d.address, real: true, block }))
    seen.add(d.address)
    if (!fresh && String(block) !== String(n.block)) {
      n.block = block
      n.goal = space.spot(n, space.order)
    } // Same address, different connection.
    if (!!n.away !== !!d.away) {
      n.stale = true
      n.retryAfter = 0
    } // Online state changed. The body is lit differently.
    n.away = d.away ?? 0
    Object.assign(n, {
      presence: d.presence ? { ...d.presence, started: d.started, published: d.published } : null,
      started: d.started,
      published: d.published,
      ...(d.fileBytes && { fileBytes: d.fileBytes }),
      id: d.key,
      own: d.own && !!me,
      open: d.open,
      line: d.line,
      via: d.via,
      there: !!d.here && !d.away,
    })
    if (n.own) {
      n.publishedText = d.text
      mine = n
      n.fileBytes = me?.fileBytes ?? {}
      if (fresh) describe(n, draft ?? plain(d.title, d.color))
    } else if (fresh || n.hash !== d.hash || n.name !== d.title || (d.own && n.text !== d.text)) {
      approachPlan.cancel(n)
      let doc = null
      try {
        doc = d.text && parse(d.text, { strict: false })
      } catch {}
      Object.assign(n, {
        text: d.text,
        hash: d.hash,
        bytes: d.bytes,
        fileBytes: d.fileBytes ?? {},
        retryAfter: 0,
      })
      describe(n, doc ?? plain(d.title, tint(d.key ?? d.address)))
      if (!d.text && n.body) drop(n)
    }
  }
  for (const [k, n] of real)
    if (!seen.has(k)) {
      approachPlan.cancel(n)
      real.delete(k)
      drop(n)
      if (inside?.n === n) {
        exit()
        say(trText('main.justLeft', { v0: n.name }))
      }
      if (state.selected === n) select(null)
    }
  space.setReal([...real.values()])
  town.renew()
  crowd.mark()
  threads()
  card()
  window.viewer?.spaces?.refresh()
}
const town = new Town(scene, space, {
  stage,
  look: params.get('look') === 'classic' ? 'classic' : 'dawn',
  state,
  nodes: () => [...real.values()],
  mine: () => mine,
  design: () => design,
  eye: () => flight.pos,
  frame: (r) => stage.frame(r),
  choose,
  visit: (n) => visit(n),
  say: (t) => say(t),
  follow: (n, to) => follow(n, to),
  travel: (to, target, via, seconds) => travel(to, target, seconds, undefined, via),
  // Trips through a gate take half the time of other trips of the same length.
  hurry: () => {
    if (flight.trip) flight.trip.seconds /= 2
  },
  start,
  open: (kind, id) => openPlace(kind, id),
  dark: (f) => dark(f),
  travelling: () => !!flight.trip,
  still,
})
town.on.passage = (name) => passage.go(name)
town.on.free = () => !races && !window.viewer?.sharedFlight?.aboard
const passage = new Passage(scene, () => still || calm.matches)
const venue = venueRoom(town, (key) => real.get(key))
const models = new TownModels(scene, space, phone)
// Says once how to lighten the earth view when it has been slow for a while.
let slow = 0
function burden(dt) {
  if (slow < 0 || models.k < 1 || prefs.fine !== 'auto' || flight.trip) return
  slow = stats.level === 2 && stats.ms > 38 ? slow + dt : 0
  if (slow < 5) return
  slow = -1
  say(trText('settings.citiesSlow'))
}

// Bodies. Only the nearest nodes have one, all others are drawn as points of light.
const SHOW = phone ? 620 : 950,
  MANY = phone ? 6 : 14,
  bodies = new Set()
const radius = (n) => n.body?.userData.radius ?? UNIT * (n.size ?? 1) * 2.45
const quality = phone ? { side: 1024, triangles: 150_000 } : { side: 2048, triangles: 1_200_000 }
const source = (n) => (f) => (n.own ? 'mine/' : `files/${n.key}/`) + encodeURIComponent(f)
const acting = (built, unit, n) =>
  new Act(built, unit, { say: (t) => say(`${n.name}: ${t}`), go: (to) => follow(n, to) })
function drop(n) {
  if (n.next) {
    dispose(n.next)
    n.next = null
  }
  if (!n.body) return
  scene.remove(n.body)
  dispose(n.body)
  n.body = null
  bodies.delete(n)
}
const spot = new THREE.Vector3(),
  // Diameter of a form in pixels at this distance.
  across = (d) => (2 * UNIT * PX.value) / Math.max(d, 1)
// Compiles a body or a part of it before it is seen, which avoids a stall. Never waits for long.
const compiled = (object) =>
  Promise.race([
    prepareBody(stage, object).catch(() => {}),
    new Promise((r) => setTimeout(r, 1500)),
  ])
function raise(n, lite = false) {
  const old = n.body,
    pixels = (n.size ?? 1) * across(space.at(n, spot).distanceTo(camera.position)),
    b = buildNode(docOf(n), n.key, !phone, lite, levelFor(pixels)),
    u = b.userData,
    show = () => {
      if (n.away) darken(b)
      if (n.next !== b) return
      n.next = null
      const grown = n.body?.userData.grown ?? 0
      drop(n)
      n.body = b
      Object.assign(u, { grown: still ? 1 : grown, scale: b.scale.x, k: -1, radius: u.measure() })
      space.at(n, b.position)
      b.updateMatrixWorld(true)
      u.act = acting(u.built, UNIT * (n.size ?? 1), n)
      bodies.add(n)
      scene.add(b)
      if (n === state.selected || n.own) threads()
      stepBack(n)
    }
  if (n.next) dispose(n.next)
  n.next = b
  n.stale = false
  if (n.away && u.emblem) u.emblem.dress = darken
  const waits = []
  if (u.emblem && !still) waits.push(compiled(b))
  if (old && u.built.assets.length) waits.push(fetchAssets(n, b))
  if (waits.length)
    Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 1500))]).then(show)
  else show() // The old body stays until the new one is complete.
}
function fetchAssets(n, b) {
  const u = b.userData
  if (!u.loading) {
    const job = approachPlan.assets(n, (options) =>
      u.built.load(source(n), { ...quality, ...options, outside: true, phone, sizes: n.fileBytes }),
    )
    if (job)
      u.loading = job.then((problems) => {
        u.loaded = true
        if (u.built.dead) return
        u.radius = u.measure()
        stepBack(n)
        if (n.away) darken(b)
        for (const p of problems) console.warn(n.name, p)
      })
  }
  return u.loading
}
const heavy = (n) =>
  (n.load ??= (() => {
    try {
      return weigh(docOf(n))[0].live
    } catch {
      return 0
    }
  })()) > 60
let close = [],
  ahead = [],
  waiting = 0
// The earth shows nodes with a place on it. The own node and the chosen one always stay visible.
const unseen = (n) =>
  space.order === 'earth' && n.real && !n.own && n !== state.selected && !hasPlace(n)
function tend() {
  close = space.near(camera.position, 3, SHOW)
  // Prefers bodies in the view direction.
  ahead = space.near(camera.position, MANY, SHOW, flight.forward)
  const want = new Map(
    [...new Map([...close, ...ahead].map((c) => [c.n, c])).values()]
      .sort((a, b) => a.d - b.d)
      .map((c, i) => [c.n, i > 2 && c.n !== state.selected && heavy(c.n)]),
  )
  if (state.selected && (flight.trip || flight.orbit)) want.set(state.selected, false)
  const project = state.place?.project
  if (project && (flight.trip || project.goal.distanceTo(camera.position) < SHOW))
    want.set(project, false)
  const destination = flight.trip?.destination ?? (flight.orbit ? state.selected : null)
  const fast = !!(flight.trip || flight.ride || races) || flight.speed > 250
  approachPlan.update(want.keys(), { destination, fast })
  if (space.order === 'earth' && !design.active)
    for (const n of want.keys()) if (unseen(n)) want.delete(n)
  for (const n of [...bodies])
    if (!want.has(n)) {
      drop(n)
      space.hide(n, 1)
    }
  const todo = [...want].filter(
    ([n, lite]) =>
      approachPlan.allowed(n) &&
      !n.next &&
      (!n.body || n.stale || (n.body.userData.built.lite && !lite)),
  )
  waiting = todo.length
  for (const [n, lite] of todo.slice(0, still ? 20 : 1)) raise(n, lite)
}
function pose(dt, clock) {
  for (const n of bodies) {
    const b = n.body,
      u = b.userData,
      d = space.at(n, b.position).distanceTo(camera.position),
      k = smooth(d, SHOW * 0.45, SHOW * 0.95)
    u.grown = Math.min(1, u.grown + dt * 2.5)
    b.scale.setScalar(u.scale * (0.6 + 0.4 * u.grown * (2 - u.grown)))
    u.animate(clock, dt)
    u.emblem?.see(
      u.scale * (across(d) / UNIT),
      !n.away && stateOf(n).here > 0,
      dt,
      still || calm.matches,
      release,
      compiled,
    )
    if (d < SHOW * 0.7) u.act.play(dt, camera.position)
    if (
      !u.loading &&
      u.built.assets.length &&
      approachPlan.allowed(n) &&
      (d < SHOW * 0.5 || n === state.selected)
    )
      fetchAssets(n, b)
    if (Math.abs(k - u.k) > 0.02) space.hide(n, (u.k = k))
  }
}

// Rooms. A place inside a node, entered through its gate.
let inside = null // { n, id, room, act }
let transition = 0
const veil = $('#veil'),
  cancelTransition = () => {
    ++transition
    veil.classList.remove('on')
  }
function dark(change) {
  const turn = ++transition
  if (still) return change()
  veil.classList.add('on')
  setTimeout(() => {
    if (transition !== turn) return
    try {
      change()
    } finally {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (turn === transition) veil.classList.remove('on')
        }),
      )
    }
  }, 240)
}
function build(n, id) {
  const room = new Room(docOf(n), id, n.key, stage.environment, phone)
  room.loading = room.built.load(source(n), quality).then((p) => {
    room.loaded = true
    for (const x of p) console.warn(room.name, x)
  })
  return { n, id, room, act: acting(room.built, UNIT, n) }
}
const lastLook = () => window.viewer?.holo?.trail.mark()
function enter(n, id, { push = true, immediate = false } = {}) {
  if (n.real && !n.own && !n.text && n.hash) {
    return approachPlan.ensure(n).then((ok) => {
      if (ok) return enter(n, id, { push, immediate })
      if (state.selected === n) say(trText('main.thatNodeIsAway'), true)
    })
  }
  if (!survey(docOf(n)).places.has(id)) return say(trText('main.thisRoomDoesnTExist'), true)
  const cost = doorCost(
    docOf(n),
    id,
    n.own
      ? (me.fileBytes ?? Object.fromEntries(me.files.map((f) => [f.name, f.bytes])))
      : n.fileBytes,
    phone,
  )
  const size = { v0: (Math.ceil(cost.bytes / 10000) / 100).toLocaleString(locale) }
  if (cost.ask && !confirm(cost.exact ? trText('door.size', size) : trText('door.atMost', size)))
    return
  if (push) lastLook()
  if (push) putPlace(n.key + '/' + id)
  const change = () => {
    const next = build(n, id)
    live.into(next.room.scene)
    inside?.room.dispose()
    inside = next
    if (state.selected !== n) state.selected = n
    Object.assign(flight, { trip: null, orbit: null })
    flight.vel.set(0, 0, 0)
    flight.push.set(0, 0, 0)
    flight.pos.copy(next.room.arrival)
    flight.quat.setFromRotationMatrix(
      new THREE.Matrix4().lookAt(flight.pos, V(0, 0, 0), V(0, 1, 0)),
    )
    sound('arrival', n.address || n.key)
    document.body.classList.add('inside')
    $('#out').hidden = false
    onward(next.room.place)
    tip(null)
    line()
    card()
  }
  if (immediate) change()
  else dark(change)
}
function exit() {
  // Return to the outside of the node without a transition.
  if (!inside) return
  const { n, room } = inside
  sound('arrival', n.address || n.key)
  inside = null
  live.into(scene)
  room.dispose()
  document.body.classList.remove('inside')
  $('#out').hidden = true
  onward(null)
  tip(null)
  Object.assign(flight, { trip: null, orbit: null })
  flight.vel.set(0, 0, 0)
  flight.push.set(0, 0, 0)
  flight.pos.copy(before(n))
  flight.quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(flight.pos, space.at(n), V(0, 1, 0)))
  if (design.active) design.on.onOpen(design.room())
  line()
  card()
}
async function roomLink(to) {
  const room = inside?.room
  if (window.viewer?.xr?.active) await window.viewer.xr.end()
  if (room && room !== inside?.room) return
  const opened = outside(to)
  const question = document.querySelector('dialog.question[open]:last-of-type')
  if (room) room.question = question
  if (!(await opened) || !room) return
  const pane = document.querySelector('dialog.web-pane[open]')
  if (room !== inside?.room) {
    pane?.remove()
    return
  }
  projection(room, to, pane)
}
const onward = ways({
  out: () => leave(),
  web: (to) => {
    if (inside) sound('arrival', inside.n.address || inside.n.key)
    return roomLink(to)
  },
})
function leave() {
  if (!inside || veil.classList.contains('on')) return
  lastLook()
  const n = inside.n
  putPlace(n.key)
  dark(exit)
}
function refresh() {
  // Rebuild the current room after a change while the user is inside.
  if (!inside) return
  const { n, id, room } = inside
  if (!survey(docOf(n)).places.has(id)) return exit()
  const next = build(n, id),
    show = () => {
      if (inside?.room !== room) return next.room.dispose()
      inside = next
      live.into(next.room.scene)
      room.dispose()
      onward(next.room.place)
      card()
    }
  if (next.room.built.assets.length)
    Promise.race([next.room.loading, new Promise((r) => setTimeout(r, 1500))]).then(show)
  else show()
}
// Follow the target of a part, a service or a link.
function follow(n, to) {
  if (to.startsWith('#')) return enter(n, to.slice(1))
  if (to.startsWith('https://')) return void roomLink(to)
  const m = find(to),
    id = split(to)[1]
  if (design.active) return say(trText('main.youStayHereWhileDesigning'))
  const go = (target) => visit(target, { then: id ? () => enter(target, id) : undefined })
  if (m) go(m)
  else if (['name', 'domain'].includes(parseAddress(to)?.kind))
    resolveName(to, { me, real, remote, say, go })
  else
    remote(split(to)[0], me, real, say, go).then((tried) => {
      if (!tried) say(trText('main.thatNodeIsAway'), true)
    })
}
const leads = (n, to) =>
  to.startsWith('#')
    ? survey(docOf(n)).places.get(to.slice(1))?.attrs.name || trText('main.enter')
    : to.startsWith('https://')
      ? new URL(to).host
      : (find(to)?.name ?? trText('main.away'))
const ray = new THREE.Raycaster()
function touched(x, y) {
  // The part under the pointer, only for nodes close in front of the camera.
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
  if (inside) {
    const h = inside.room.built.hit(ray)
    return h && { ...h, n: inside.n, act: inside.act }
  }
  let best = null
  for (const n of bodies) {
    if (
      n !== state.selected &&
      !n.own &&
      n.body.position.distanceTo(camera.position) > frame(n) * 1.8
    )
      continue
    const h = n.body.userData.built.hit(ray)
    if (h && !(best?.distance < h.distance)) best = { ...h, n, act: n.body.userData.act }
  }
  return best
}
const tipBox = $('#tip')
function tip(text, x, y) {
  tipBox.hidden = !text
  if (text) {
    tipBox.textContent = text
    tipBox.style.translate = `${x + 14}px ${y + 16}px`
  }
}

// Threads. Links of the selected node and of the own node.
const wires = new Ribbons()
scene.add(wires.mesh)
const find = (to) => {
  const [a] = split(to)
  return !a
    ? null
    : (real.get(a) ?? (/^x\d+$/.test(a) ? space.examples[+a.slice(1)] : null) ?? null)
}
function threads() {
  wires.clear()
  for (const n of new Set([state.selected, mine])) {
    if (!n) continue
    const from = space.at(n),
      ends =
        n.body?.userData.links ??
        docOf(n)
          .children.filter((c) => c.tag === 'link')
          .map((l) => ({ to: l.attrs.to, at: V() }))
    for (const { to, at } of ends) {
      const m = find(to)
      if (!m || m === n || (m.example && !state.example)) continue
      const b = space.at(m),
        a = from.clone().add(at)
      wires.add(space.way(a, b, from), {
        id: m.key,
        color: n.color,
        width: 0.12,
        px: 1.1,
        rate: 0.1,
        bright: n === state.selected ? 0.9 : 0.5,
      })
    }
  }
  for (const [i, line] of (state.selected ? space.tether(state.selected) : []).entries())
    wires.add(line, {
      id: 'height',
      color: '#bcd6da',
      width: 0.05,
      px: 0.7,
      bright: i ? 0.3 : 0.42,
    })
  wires.mesh.visible = state.links && wires.items.length > 0
  if (wires.items.length) wires.build()
}

// Travel.
const frame = (n) => stage.frame(radius(n))
const SIDE = V(0.38, 0.27, 1).normalize()
const taken = (v) =>
  [...live.others.values()].some((o) => o.body.visible && o.body.position.distanceTo(v) < 15)
function before(n) {
  const c = space.at(n),
    d = frame(n),
    way = space.side(n) ?? SIDE,
    side = V(0, 1, 0).cross(way).normalize()
  for (let i = 0, v; ; i++) {
    v = c
      .clone()
      .addScaledVector(way, d)
      .addScaledVector(side, Math.ceil(i / 2) * (i % 2 ? 17 : -17))
    if (i > 12 || !taken(v)) return v
  }
} // Offset arrival points so that they do not overlap.
const calm = matchMedia('(prefers-reduced-motion: reduce)')
function travel(to, target, seconds, then, via) {
  flight.go(to, target, seconds, then, via)
  if (still || calm.matches) flight.trip.t = 1
}
function tour() {
  flight.halt()
  flight.trip = null
  document.body.classList.add('riding')
  const free = untilTouched(() => flight.halt())
  flight.ride = new Ride(
    () => town.at,
    flight.pos,
    (end) => {
      free()
      document.body.classList.remove('riding')
      if (end) town.visit(false)
    },
  )
  window.viewer?.xr?.allowRide('tour')
  say(trText('main.pressAnyKeyToEnd'))
}
function start(what) {
  if (ORDERS[what]) return arrange(what)
  if (what === 'ai' || what === 'look') return design.open(what)
  town.arrived()
  choose(null)
  select(null)
  races?.end()
  races = null
  if (what === 'net') {
    lastLook()
    return state.order === 'address' ? toNet({ camera, at: town.at, travel }) : overview(false)
  }
  if (what === 'square') {
    lastLook()
    return town.walkIn()
  }
  if (what === 'tour') tour()
  if (what === 'race') {
    races = new Rings(scene, {
      origin: () => town.at,
      show: score,
      done: (t, best) =>
        say(
          `${clockOf(t)}${!best ? '' : t < best ? trText('main.newBestTime') : trText('main.bestTime') + clockOf(best)}`,
        ),
    })
    const s = races.start()
    town.travelIn(s.from, s.to)
    window.viewer?.xr?.allowRide('race')
  }
} // Races, started from an office of the program.
let races = null
const score = (t) => {
  const s = $('#score')
  s.hidden = t === null
  if (t !== null && s.firstChild.textContent !== t) s.firstChild.textContent = t
}
$('#score button').onclick = () => {
  races?.end()
  races = null
}
function visit(n, { push = true, seconds, then } = {}) {
  if (!n) return
  if (push) lastLook()
  if (inside)
    return dark(() =>
      window.viewer.holo.trail.skip(() => {
        exit()
        visit(n, { push, seconds, then })
      }),
    )
  if (n.example && !state.example) toggle('example', true)
  if (push && state.selected !== n) putPlace(n.key)
  select(n)
  approachPlan.visit(n)
  if (n.real && !n.own) approachPlan.focus(n.key)
  if (!n.body && approachPlan.allowed(n)) raise(n)
  arrival = { n, r: radius(n), to: before(n) }
  const announce = () => {
    if (arrival?.n === n && flight.pos.distanceTo(arrival.to) < 1)
      sound('arrival', n.address || n.key)
    then?.()
  }
  travel(arrival.to, space.at(n), seconds, announce)
  if (flight.trip) flight.trip.destination = n
}
// A first visit starts before the node size is known. When it is, the flight is extended so that
// the whole node is visible, unless the user has flown on.
let arrival = null
function stepBack(n) {
  if (arrival?.n !== n || inside || state.selected !== n || radius(n) < arrival.r * 1.1) return
  const trip = flight.trip
  if (trip ? trip.destination !== n : flight.pos.distanceTo(arrival.to) > UNIT) {
    arrival = null
    return
  }
  arrival = { n, r: radius(n), to: before(n) }
  travel(arrival.to, space.at(n), undefined, trip?.then)
  if (flight.trip) flight.trip.destination = n
}
function overview(push = true) {
  if (push) lastLook()
  if (inside)
    return dark(() =>
      window.viewer.holo.trail.skip(() => {
        exit()
        overview(push)
      }),
    )
  select(null)
  if (push) putPlace('')
  const [p, t] = VIEWS[space.order],
    far = Math.max(1, 0.8 / camera.aspect)
  travel(p.clone().sub(t).multiplyScalar(far).add(t), t)
}
const countryPlace = (c) => ({
  kind: 'country',
  path: 'land/' + c.id.toLowerCase(),
  name: c.name,
  country: c.country,
  facts: () =>
    [
      trText('main.nodes', {
        v0:
          [...real.values()].filter(
            (n) =>
              n.region && n.near !== 'moon' && space.earth.countryAt(...n.region) === c.country,
          ).length || trText('main.no'),
        v1: state.example
          ? trText('main.plusExamples', { v0: c.count.toLocaleString(locale) })
          : '',
      }),
      c.country.people
        ? trText('main.people', {
            v0:
              c.country.people > 1e6
                ? (c.country.people / 1e6).toLocaleString(locale, {
                    maximumFractionDigits: c.country.people > 1e7 ? 0 : 1,
                  }) + trText('main.million')
                : c.country.people.toLocaleString(locale),
          })
        : '',
    ].filter(Boolean),
  actions: () => [
    ...(town.capitals.has(c.id)
      ? [
          {
            name: trText('main.toCapital'),
            main: true,
            go: () => openPlace('city', c.id.toLowerCase()),
          },
        ]
      : []),
    { name: trText('main.flyThere'), go: () => visitCountry(c, false) },
  ],
})
function visitCountry(c, push = true) {
  choose(countryPlace(c), push)
  const up = c.at.clone().normalize(),
    side = V(0, 1, 0).cross(up).normalize(),
    south = side.clone().cross(up).negate()
  travel(
    c.at
      .clone()
      .addScaledVector(up, Math.max(700, c.r * 1.9))
      .addScaledVector(south, -Math.max(420, c.r * 0.9)),
    c.at.clone(),
  )
}
function arrange(order, picked = true) {
  lastLook()
  window.viewer?.spaces?.reset()
  state.order = order
  if (picked) state.picked = true
  keep()
  space.arrange(order)
  window.viewer?.spaces?.refresh()
  overview(false)
  // Keep the view on the city while the nodes move to their new places.
  if (flight.trip) flight.trip.d = 0
  mark()
}
async function openPlace(kind, id, push = true, room = null) {
  // cyber://central, cyber://central/3-042, cyber://land/de, cyber://city/de, cyber://city/de/3-042
  if (push) lastLook()
  if (inside)
    return dark(() =>
      window.viewer.holo.trail.skip(() => {
        exit()
        openPlace(kind, id, push, room)
      }),
    )
  if (kind === 'central') return town.open(id, push)
  if (space.order !== 'earth') arrange('earth', false)
  await space.earth.load()
  if (!space.states) space.settle()
  const c = space.states.get(id?.toUpperCase())
  if (c && kind === 'city' && town.capitals.has(id)) town.capitals.visit(c, push, room)
  else if (c) visitCountry(c, push)
  else say(trText('main.thatCountryIsnTOn'))
}
const isPlace = (a) => a === 'central' || a === 'land' || a === 'city'
function route(always) {
  // The current location: node, node/place or a place of the program.
  if (always) cancelTransition()
  const at = placeNow()
  const [kind, spot, room] = split(at)
  if (kind?.startsWith('cyber://'))
    return resolveName(kind, {
      me,
      real,
      remote,
      say,
      go: (n) =>
        visit(n, { push: false, then: spot ? () => enter(n, spot, { push: false }) : undefined }),
    })
  if (isPlace(kind))
    return state.place?.path === at && !always ? undefined : openPlace(kind, spot, false, room)
  const [, id] = split(at),
    n = find(at),
    here = n === state.selected && (id ?? null) === (inside?.id ?? null)
  if (n && id) {
    if (!here)
      n === state.selected || !always
        ? enter(n, id, { push: false })
        : visit(n, { push: false, then: () => enter(n, id, { push: false }) })
  } else if (n) {
    if (inside?.n === n) dark(exit)
    else if (always || !here) visit(n, { push: false })
  } else if (always) overview(false)
}
addEventListener('popstate', () => {
  tidyAddress()
  route(true)
})
addEventListener('hashchange', () => {
  tidyAddress()
  route(false)
})

// Address line and suggestions.
const address = $('#address'),
  hints = $('#hints')
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children)
  return e
}
const shown = (n) =>
  n.web
    ? trText('web.sites')
    : n.place
      ? (n.note ?? trText('main.place'))
      : n.example
        ? trText('main.example')
        : n.own
          ? trText('main.yourNode')
          : n.away
            ? trText('away.off')
            : stateOf(n).here
              ? trText('main.someoneIn')
              : trText('main.hereNow')
function localHints(input, editing) {
  const t = input.trim().toLowerCase(),
    typed = editing && t,
    hit = (n) =>
      !typed ||
      suggestions(n, t) ||
      n.name.toLowerCase().includes(t.replace(/^cyber:\/\//, '')) ||
      n.key.startsWith(t.replace(/^cyber:\/\//, ''))
  const places = [
    { name: trText('launch.cyberCentral'), color: '#ffe0b0', place: () => town.visit() },
    ...town.capitals.hints(typed ? t.replace(/^cyber:\/\//, '') : ''),
    ...(typed && space.states
      ? [...space.states.values()].map((c) => ({
          name: c.name,
          color: '#7fb8c9',
          place: () => openPlace('land', c.id),
        }))
      : []),
  ]
    .filter(
      (p) => !typed || p.note || p.name.toLowerCase().startsWith(t.replace(/^cyber:\/\//, '')),
    )
    .slice(0, 5)
  const list = [
    ...[...real.values()]
      .filter(hit)
      .sort((a, b) => !!b.own - !!a.own || a.name.localeCompare(b.name))
      .slice(0, 8),
    ...(typed && state.example
      ? space.examples
          .filter((n) => n.name.toLowerCase().startsWith(t))
          .sort((a, b) => a.name.length - b.name.length)
          .slice(0, 5)
      : []),
  ]
  list.splice(typed ? list.length : 1, 0, ...places)
  if (typed) list.unshift(...savedHints(t))
  if (typed) list.push(...web.search(t))
  return list
}
function suggest() {
  const typed = address.dataset.typed === '1' && address.value.trim(),
    list = localHints(address.value, typed)
  hints.replaceChildren(
    ...list.map((n) => {
      const b = el(
        'button',
        { type: 'button' },
        el('i', { style: `background:${n.color}` }),
        el('b', { textContent: n.name }),
        el('span', { textContent: nameNote(n) ? addressOfNode(n) : shown(n) }),
      )
      b.onpointerdown = (e) => e.preventDefault()
      b.onclick = () => {
        address.blur()
        hints.hidden = true
        n.place ? n.place() : visit(n)
      }
      return b
    }),
  )
  if (!list.length)
    hints.append(
      el('p', {
        textContent: typed ? trText('main.noMatchForThatName') : trText('main.nobodyHereYet'),
      }),
    )
  return list
}
address.onfocus = () => {
  address.dataset.typed = ''
  address.select()
  suggest()
  hints.hidden = false
}
address.oninput = () => {
  address.dataset.typed = '1'
  suggest()
}
$('#go').addEventListener('focusout', (e) => {
  if (!hints.contains(e.relatedTarget) && e.relatedTarget !== address) {
    hints.hidden = true
    line()
  }
})
address.onkeydown = (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    hints.querySelector('button')?.focus()
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    address.blur()
  }
}
const line = () => {
  address.value =
    state.selected && !state.selected.example
      ? addressOfNode(state.selected, inside?.id)
      : state.place?.path
        ? 'cyber://' + state.place.path
        : ''
  address.placeholder = state.selected?.example
    ? state.selected.name + trText('main.example744')
    : trText('main.nameOrCyber')
  $('#share').hidden = !state.place?.path && (!state.selected || !!state.selected.example)
}
$('#go').onsubmit = async (e) => {
  e.preventDefault()
  const text = address.value.trim(),
    [kind, id, room] = split(text)
  hints.hidden = true
  const host = web.byDomain.get(
    text
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, ''),
  )
  if (host && web.cloud.visible) {
    address.blur()
    return web.open(host)
  }
  if (isPlace(kind)) {
    address.blur()
    return openPlace(kind, id, true, room)
  }
  const go = (n) => {
    address.blur()
    visit(n, { then: id ? () => enter(n, id) : undefined })
  }
  if (kind?.startsWith('cyber://')) return resolveName(kind, { me, real, remote, say, go })
  if (!kind && /[:/]/.test(text)) return say(trText('main.thatNodeIsAway'), true)
  const n = find(text) ?? (parseAddress(text) ? null : suggest()[0])
  if (n?.place) {
    address.blur()
    n.place()
  } else if (n) go(n)
  else if (!(await remote(kind, me, real, say, go))) {
    const g = $('#go')
    g.classList.remove('miss')
    void g.offsetWidth
    g.classList.add('miss')
  }
}
$('#back').onclick = () => history.back()
async function copy(text, note) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const t = el('textarea', { value: text })
    document.body.append(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
  say(note)
}
$('#share').onclick = () =>
  copy(
    state.selected ? addressOfNode(state.selected, inside?.id) : 'cyber://' + state.place.path,
    trText('main.addressCopied'),
  )
const say = messages()

// Card of the selected node.
function select(n) {
  if (state.selected === n && !state.place) return
  if (n) sound('touch')
  state.selected = n
  state.place = null
  if (space.earth.ready) space.earth.mark(null, null)
  line()
  card()
  threads()
}
// Places of the program (country, city, office) look different, are labelled and have no key.
function choose(p, push = false) {
  if (push && p?.path) lastLook()
  if (state.selected) select(null)
  if (push && p?.path && placeNow() !== p.path) putPlace(p.path)
  if (p && state.place !== p) sound('touch')
  state.place = p
  if (space.earth.ready) space.earth.mark(null, p?.country ?? null)
  line()
  card()
}
function placeCard(p, box) {
  const parts = [
    el(
      'header',
      {},
      el('h2', { textContent: p.name }),
      el('button', {
        type: 'button',
        className: 'x',
        title: trText('main.close'),
        ariaLabel: trText('main.close'),
        onclick: () => choose(null),
      }),
    ),
  ]
  for (const t of p.facts?.() ?? []) parts.push(el('p', { className: 'facts', textContent: t }))
  for (const r of p.rows?.() ?? []) {
    if (typeof r === 'string') {
      parts.push(el('h3', { textContent: r }))
      continue
    }
    const words = [el('b', { textContent: r.name }), el('span', { textContent: r.note ?? '' })]
    parts.push(
      r.href
        ? webRow(r.href, words)
        : el(
            r.go ? 'button' : 'div',
            { type: 'button', className: 'row', onclick: r.go },
            ...words,
          ),
    )
  }
  const foot = el(
    'footer',
    {},
    ...(p.actions?.() ?? []).map((a) =>
      el('button', {
        type: 'button',
        className: a.main ? 'main' : 'line',
        textContent: a.name,
        onclick: a.go,
      }),
    ),
  )
  const offer = dock.offer(p)
  if (offer) {
    offer.className = 'row'
    parts.push(offer)
  }
  box.replaceChildren(...parts, foot)
}
const webRow = (href, words) =>
  el(
    'a',
    { href, target: '_blank', rel: 'noopener noreferrer', className: 'row', onclick: asked },
    ...words,
  )
function card() {
  const box = $('#card'),
    n = state.selected
  box.hidden = !(n || state.place) || design.active
  if (!design.active) shift.wy = 0
  if (box.hidden || n || inside) venue.card(null, null)
  if (box.hidden) return
  if (!n) {
    placeCard(state.place, box)
    if (!inside) venue.card(box, state.place)
    if (innerWidth < 760) shift.wy = box.offsetHeight / 2
    return
  }
  const doc = docOf(n),
    a = doc.attrs,
    here = inside?.n === n ? (survey(doc).places.get(inside.id) ?? doc) : doc,
    room = here !== doc
  const parts = [
    el(
      'header',
      {},
      el('h2', { textContent: room ? here.attrs.name || trText('design.room') : n.name }),
      el('button', {
        type: 'button',
        className: 'x',
        title: trText('main.close'),
        ariaLabel: trText('main.close'),
        onclick: () => (inside ? (box.hidden = true) : select(null)),
      }),
    ),
  ]
  if (room) parts.push(el('p', { className: 'facts', textContent: trText('main.roomIn') + n.name }))
  else {
    if (nameNote(n))
      parts.push(el('p', { className: 'facts', id: 'name-basis', textContent: nameNote(n) }))
    if (a.line) parts.push(el('p', { textContent: a.line }))
    const facts = [
      n.example
        ? trText('main.fictionalNodeFromTheSample')
        : n.own
          ? me.online
            ? trText('main.yourNodeVisibleToOthers')
            : trText('main.yourNodeVisibleOnlyTo')
          : n.away
            ? `${trText('away.off')} · ${lastSeen(n)}`
            : trText('main.hereNow761'),
      a.domain,
    ].filter(Boolean)
    parts.push(el('p', { className: 'facts', textContent: facts.join(' · ') }))
    if (stateOf(n).here) parts.push(el('p', { className: 'facts here', textContent: wordsOf(n) }))
    const high = heightOf(a.height)
    if (a.near === 'moon')
      parts.push(el('p', { className: 'facts', textContent: trText('design.nearMoon') }))
    else if (high) parts.push(el('p', { className: 'facts', textContent: high }))
  }
  const of = (tag) => here.children.filter((c) => c.tag === tag),
    row = (c) => {
      const { name, show, id } = c.attrs,
        to = c.tag === 'place' ? id && '#' + id : c.attrs.to,
        web = /^https:/.test(to ?? ''),
        known =
          web ||
          (to?.startsWith('#')
            ? survey(doc).places.has(to.slice(1))
            : !!find(to) || (!!me && /^cyber:\/\//.test(to ?? '')))
      const text = [
        el('b', {
          textContent:
            show === 'hint' && !name
              ? trText('main.noFurtherDetails')
              : name || (to && known ? leads(n, to) : trText('main.unnamed')),
        }),
        el('span', {
          textContent:
            show === 'me'
              ? trText('main.onlyYou')
              : show === 'hint'
                ? trText('main.hint')
                : web
                  ? new URL(to).host
                  : !known
                    ? ''
                    : to.startsWith('#')
                      ? trText('main.enter765')
                      : trText('main.flyThere766'),
        }),
      ]
      if (web) return webRow(to, text)
      if (!known) return el('div', { className: 'row' }, ...text)
      return el(
        'button',
        { type: 'button', className: 'row', onclick: () => follow(n, to) },
        ...text,
      )
    }
  for (const [tag, title] of [
    ['service', trText('main.offers')],
    ['place', trText('main.rooms')],
    ['link', trText('main.connectedTo')],
  ])
    if (of(tag).length) parts.push(el('h3', { textContent: title }), ...of(tag).map(row))
  const foot = el(
    'footer',
    {},
    room
      ? el('button', {
          type: 'button',
          className: 'line',
          textContent: trText('main.exit'),
          onclick: leave,
        })
      : el('button', {
          type: 'button',
          className: 'line',
          textContent: trText('main.flyThere'),
          onclick: () => visit(n, { push: false }),
        }),
  )
  window.viewer?.spaces?.showOrigin(n, parts, foot)
  operatorCard(foot, n, doc)
  if (n.own && !room) {
    const copied = () => copy(addressOfNode(n), trText('main.addressCopied'))
    const button = {
      type: 'button',
      className: 'line',
      id: 'copy-address',
      textContent: trText('main.copyAddress'),
      onclick: copied,
    }
    foot.append(el('button', button))
  }
  foot.append(
    el('button', {
      type: 'button',
      className: 'line',
      textContent: trText('main.source'),
      onclick: () => reveal(n),
    }),
  )
  if (n.own && !room)
    foot.append(
      el('button', {
        type: 'button',
        className: 'line',
        id: 'card-figure',
        textContent: trText('avatar.mine'),
        onclick: () => settings.open('me', 'avatar'),
      }),
    )
  if (n.own)
    foot.append(
      el('button', {
        type: 'button',
        className: 'line',
        textContent: trText('main.design'),
        onclick: () => design.open(),
      }),
      el('button', {
        type: 'button',
        className: 'line',
        textContent: trText('assist.buildWithAI'),
        onclick: () => design.open('ai'),
      }),
    )
  box.replaceChildren(...parts, foot)
  box.hidden = room // Inside a room the floor arrows navigate, and nothing covers the view.
  if (innerWidth < 760 && !room) shift.wy = box.offsetHeight / 2
}
function reveal(n) {
  // Shows the description source of a node.
  const text = write(n.own ? docOf(n) : withoutOperator(visible(docOf(n)))),
    box = $('#source')
  box.replaceChildren(
    el(
      'header',
      {},
      el('h2', { textContent: n.name }),
      el('button', {
        type: 'button',
        className: 'line',
        textContent: trText('main.copy'),
        onclick: () => copy(text, trText('main.sourceCopied')),
      }),
      el('button', {
        type: 'button',
        className: 'x',
        title: trText('main.close'),
        ariaLabel: trText('main.close'),
        onclick: () => box.close(),
      }),
    ),
    el('pre', { textContent: text, tabIndex: 0 }),
  )
  box.showModal()
}

// Bar and view menu.
$('#home').hidden = $('#design').hidden = !me
$('#home').onclick = () => {
  if (design.untouched && $('#first').hidden) return design.first()
  design.close()
  visit(mine)
}
$('#overview').onclick = () => {
  design.close()
  overview()
}
$('#out').onclick = leave
$('#design').onclick = () => (design.active ? design.close() : design.open())
$('#more').onclick = () => {
  const m = $('#menu')
  m.hidden = !m.hidden
  $('#help').classList.add('gone')
  $('#more').setAttribute('aria-expanded', !m.hidden)
}
$('#orders').append(
  ...Object.entries(ORDERS).map(([value, textContent]) =>
    el('button', {
      type: 'button',
      value,
      textContent,
      onclick: () => {
        design.close()
        arrange(value)
      },
    }),
  ),
)
const orderHeading = el('h3'),
  compactBar = matchMedia('(max-width: 759px), (pointer: coarse)')
function placeOrders() {
  if (compactBar.matches) {
    orderHeading.textContent = trText('main.layout')
    $('#menu').prepend(orderHeading, $('#orders'))
  } else {
    orderHeading.remove()
    $('#design').before($('#orders'))
  }
}
compactBar.addEventListener('change', placeOrders)
placeOrders()
function mark() {
  for (const b of $('#orders').children) b.setAttribute('aria-pressed', b.value === state.order)
  for (const b of document.querySelectorAll('#menu [data-key]'))
    b.setAttribute('aria-checked', !!state[b.dataset.key])
}
function toggle(k, on) {
  state[k] = on ?? !state[k]
  keep()
  if (k === 'example') {
    space.wantShown = state.example ? 1 : 0
    town.renew()
    crowd.mark()
    if (state.place) card()
  }
  mark()
  threads()
}
for (const b of document.querySelectorAll('#menu [data-key]'))
  b.onclick = () => toggle(b.dataset.key)
addEventListener('keydown', (e) => {
  if (
    (e.defaultPrevented && e.code === 'Escape') ||
    e.target.closest?.('dialog') ||
    (e.code !== 'Escape' && e.target.closest?.('input, textarea, select')) ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey
  )
    return
  const a = e.code === 'Escape' ? null : actionOf(e.code)
  if (a === 'settings') {
    e.preventDefault()
    settings.active ? settings.close() : settings.open()
  }
  if (a === 'home' && mine) visit(mine)
  if (a === 'overview') overview()
  if (a === 'address' && !settings.active) {
    e.preventDefault()
    address.focus()
  }
  if (e.code === 'Escape' && !$('#source').open) {
    if (settings.active) settings.close()
    else if (races) {
      races.end()
      races = null
      window.viewer.xr?.allowRide(null)
    } else if (inside) leave()
    else if (design.active) design.close()
    else {
      select(null)
      choose(null)
    }
    $('#menu').hidden = true
  }
})
flight.onUser = () => {
  $('#help').classList.add('gone')
}
flight.aim = () => {
  const n = inside ? null : state.selected,
    at = n && space.at(n),
    way = at?.clone().sub(flight.pos)
  return n && way.angleTo(flight.forward) < 0.6 ? { at, min: radius(n) * 0.75 } : null
} // The wheel moves towards the selection if it is in view.
flight.onPick = (x, y) => {
  $('#menu').hidden = true
  if (settings.active) return
  const t = touched(x, y)
  if (t) return t.act.touch(t.part)
  if (design.active || inside) return
  if (venue.pick(aimAt(x, y))) return
  const n0 = space.pick(x, y, camera, innerWidth, innerHeight, phone ? 26 : 16),
    h = cityAt(x, y, n0),
    n = h ? null : n0
  if (h)
    return h.place.path === state.place?.path
      ? h.go
        ? h.go()
        : h.room
          ? town.go(h.room)
          : town.visit()
      : choose(h.place, true)
  if (!n) return pickPlace(x, y)
  if (n === state.selected) {
    const u = n.body?.userData
    if (u?.built.root.touchable) u.act.touch(u.built.root)
    visit(n, { push: false })
  } else select(n)
  if (placeNow() !== n.key) putPlace(n.key)
}
const aimAt = (x, y) => {
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
  return ray.ray
}
const cityAt = (x, y, n) => {
  const h = town.pick(aimAt(x, y))
  return h && !(n && space.at(n).distanceTo(camera.position) < h.distance) ? h : null
} // The city hides what lies behind it.
const land = (x, y) =>
  space.order === 'earth' && space.earth.k > 0.5 ? space.earth.pick(aimAt(x, y)) : null
const moonSight = {}
// Whether the moon is the first thing in this direction.
function moonAt(x, y, city) {
  const way = aimAt(x, y),
    d = space.moon.pick(way)
  if (d === null || (city && city.distance < d)) return false
  return !space.behind(way.at(d, new THREE.Vector3()), camera.position)
}
// Stop beside the moon on its lit side, with the middle of the world behind it.
function visitMoon() {
  const at = MOONS[space.order]
  if (!at) return
  const out = at.clone().normalize().addScaledVector(space.earth.u.sun.value, 0.8).normalize()
  travel(at.clone().addScaledVector(out, MOON_R * 2.9), at.clone())
}
function pickPlace(x, y) {
  const city = models.pick(aimAt(x, y))
  if (moonAt(x, y, city)) return visitMoon()
  if (city) return openPlace('city', city.s.id.toLowerCase())
  const c = land(x, y),
    p = c && space.clusters.earth.get(c.code)
  if (!p) return (select(null), choose(null))
  state.place?.country === c ? visitCountry(p) : choose(countryPlace(p))
}
let hoverAt = 0
if (!phone)
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons || flight.turning || performance.now() - hoverAt < 70) return
    hoverAt = performance.now()
    const t = touched(e.clientX, e.clientY)
    tip(t?.part.to ? leads(t.n, t.part.to) : null, e.clientX, e.clientY)
    if (t || design.active || inside) {
      state.hover = null
      return canvas.classList.toggle('over', !!t)
    }
    state.hover = space.pick(e.clientX, e.clientY, camera, innerWidth, innerHeight, 12)
    const h = cityAt(e.clientX, e.clientY, state.hover)
    if (h) {
      state.hover = null
      if (h.room) tip(h.tip, e.clientX, e.clientY)
      return canvas.classList.add('over')
    }
    const city = state.hover ? null : models.pick(aimAt(e.clientX, e.clientY))
    if (!state.hover && moonAt(e.clientX, e.clientY, city)) {
      tip(trText('design.moon'), e.clientX, e.clientY)
      return canvas.classList.add('over')
    }
    if (city) {
      tip(town.capitals.name(city.s.id, city.s.name), e.clientX, e.clientY)
      return canvas.classList.add('over')
    }
    const c = state.hover ? null : land(e.clientX, e.clientY)
    if (space.earth.ready) space.earth.mark(c, state.place?.country ?? null)
    canvas.classList.toggle('over', !!(state.hover || c))
  })

// Names in space.
const tags = new Map(),
  clouds = new Map(),
  screen = V()
let placed = []
const signs = new Signs($('#tags'), {
  doc: docOf,
  title: (n, c) => (c.attrs.to ? leads(n, c.attrs.to) : trText('main.unnamed')),
  radius,
})
function place(at, div, dy, limit, wide) {
  const d = at.distanceTo(camera.position)
  screen.copy(at).project(camera)
  const x = ((screen.x + 1) / 2) * innerWidth,
    y = ((1 - screen.y) / 2) * innerHeight + dy,
    on =
      screen.z < 1 &&
      d < limit &&
      x > 0 &&
      x < innerWidth &&
      y > 50 &&
      y < innerHeight - 96 &&
      !placed.some((p) => Math.abs(p.x - x) < (p.w + wide) / 2 + 8 && Math.abs(p.y - y) < 20)
  div.style.visibility = on ? '' : 'hidden'
  if (on) {
    placed.push({ x, y, w: wide })
    div.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
  }
}
function label(dt) {
  placed = []
  if (inside) return signs.clear()
  const within = town.inside(camera.position),
    want = new Set(
      design.active
        ? []
        : within
          ? [state.selected].filter(Boolean)
          : [
              state.selected,
              state.hover,
              mine,
              ...real.values(),
              ...presence.places.slice(0, 12),
              ...crowd.names(),
              ...ahead.slice(0, phone ? 4 : 9).map((c) => c.n),
            ].filter(Boolean),
    )
  const calm = !flight.trip && !flight.ride && flight.speed < 600,
    near =
      design.active || settings.active
        ? []
        : [state.selected, ...(calm && state.names && !within ? ahead.map((c) => c.n) : [])].filter(
            Boolean,
          )
  signs.draw(new Set(near), {
    camera,
    ratio: stage.ratio,
    dt,
    bodies,
    left: $('#card').hidden || innerWidth < 760 ? 16 : 318,
    right: innerWidth - 16,
    placed,
    still,
  }) // Updated before the names, which avoid it.
  // Select names before creating or touching a label. A crowded sky shows only a few hundred
  // legible names. Priority and spacing are preserved.
  const visible = new Set(),
    few = new Set(crowd.names()),
    stars = presence.places.length
  const scale = (UNIT * 2.2 * PX.value) / stage.ratio
  for (const n of want) {
    if (unseen(n) && !design.active) continue
    const always = n === state.selected || n === state.hover || n.real || n.here > 0
    if (!state.names && !always) continue
    const at = space.at(n, screen),
      d = at.distanceTo(camera.position)
    if (!always && !few.has(n) && d >= SHOW * 0.9) continue
    screen.project(camera)
    if (
      screen.z >= 1 ||
      screen.z < -1 ||
      Math.abs(screen.x) >= 1 ||
      screen.y < -1 ||
      screen.y > 1.72
    )
      continue
    const ring = (scale * (n.size ?? 1)) / Math.max(1, d)
    const word =
      stars <= 6 || ring > 12 || n === state.selected || n === state.hover ? wordsOf(n) : ''
    const x = ((screen.x + 1) * innerWidth) / 2,
      y =
        ((1 - screen.y) * innerHeight) / 2 +
        Math.max(14, Math.min(innerHeight * 0.36 - (word ? 43 : 26), ring * 1.045 + 14))
    const w = n.name.length * 7
    if (
      y <= 50 ||
      y >= innerHeight - 96 ||
      placed.some((p) => Math.abs(p.y - y) < 20 && Math.abs(p.x - x) < (p.w + w) / 2 + 8)
    )
      continue
    if (n !== state.selected) {
      space.at(n, screen)
      if (
        town.covers(camera.position, screen) ||
        (n !== state.hover && space.behind(screen, camera.position))
      )
        continue
    }
    let t = tags.get(n)
    if (!t) {
      t = el('div', { className: 'tag' + (n.own ? ' own' : n.real ? ' real' : '') })
      $('#tags').append(t)
      tags.set(n, t)
    }
    visible.add(n)
    const under = signs.name(t, n, ring, word)
    if (n.real && ring > 26 && nameNote(n)) {
      const address = addressOfNode(n),
        line = t.querySelector('small')
      if (line && line.textContent !== address) {
        line.textContent = address
        under[word ? 1 : 0] = address.length * 6.4
      }
    }
    t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    placed.push({ x, y, w })
    under.forEach((w, i) => {
      if (w) placed.push({ x, y: y + 17 * (i + 1), w })
    })
  }
  for (const [n, t] of tags)
    if (!visible.has(n)) {
      t.remove()
      tags.delete(n)
    }
  const eye = camera.position,
    show = state.names && space.T > 0.85 && !design.active && !within,
    wide = (c) => (c.r * PX.value) / stage.ratio / c.at.distanceTo(eye),
    facing = (c) => eye.clone().sub(c.at).normalize().dot(c.at.clone().normalize())
  const sets = [...space.clusters[space.order].values()]
    .filter(
      (c) =>
        c.name &&
        (c.country
          ? space.earth.k > 0.5 && facing(c) > 0.12 && wide(c) > 17
          : state.example && c.count !== 0),
    )
    .sort((a, b) =>
      a.country && b.country
        ? wide(b) * (1 + Math.log10(1 + b.count) * 0.35) -
          wide(a) * (1 + Math.log10(1 + a.count) * 0.35)
        : (b.count ?? 1e6) - (a.count ?? 1e6),
    )
  sets.unshift(...town.sights())
  if (MOONS[space.order] && space.moon.shown > 0.3)
    sets.unshift(
      (moonSight[space.order] ??= {
        id: 'moon',
        get name() {
          return trText('design.moon')
        },
        at: MOONS[space.order],
        r: MOON_R,
        go: visitMoon,
      }),
    )
  for (const [c, t] of clouds)
    if (!show || !sets.includes(c)) {
      t.remove()
      clouds.delete(c)
    }
  if (show)
    for (const c of sets.slice(0, phone ? 12 : space.order === 'earth' ? 90 : 40)) {
      let t = clouds.get(c)
      if (!t) {
        t = el('button', {
          type: 'button',
          className: c.country ? 'cloud land' : c.town ? 'cloud town' : 'cloud',
          textContent: c.name,
          onclick: () =>
            c.go
              ? c.go()
              : c.country
                ? visitCountry(c)
                : travel(c.at.clone().addScaledVector(SIDE, (c.r ?? 1000) * 2.4), c.at.clone()),
        })
        $('#tags').append(t)
        clouds.set(c, t)
      }
      const d = c.at.distanceTo(camera.position)
      if (
        d < c.r * (c.country ? 0.35 : c.town ? 4 : 1.5) ||
        (!c.town && town.covers(eye, c.at)) ||
        (c.country ? space.moon.covers(eye, c.at) : space.behind(c.at, eye))
      ) {
        t.style.visibility = 'hidden'
        continue
      }
      place(
        c.at.clone(),
        t,
        c.country ? 0 : Math.min(200, ((c.r * PX.value) / stage.ratio / d) * 0.75) + 6,
        1e6,
        c.name.length * 8,
      )
    }
}

// Own node: design, first start, publishing.
const design = new Design({
  me,
  renderer,
  environment: stage.environment,
  say,
  copy,
  onDraft(doc) {
    draft = doc
    if (mine) {
      describe(mine, doc)
      if (mine.body) raise(mine)
      refresh()
      space.setReal([...real.values()])
      town.renew()
      if (flight.orbit)
        flight.orbit.want = clamp(flight.orbit.want, frame(mine) * 0.6, frame(mine) * 60)
      threads()
    }
  },
  onOthers(on) {
    asOthers = on
    if (mine) {
      raise(mine)
      refresh()
      threads()
    }
  },
  onDistance(k) {
    if (flight.orbit) flight.orbit.want = frame(mine) * k
  },
  onSaved(m) {
    me = m
    town.renew()
    card()
  },
  onOpen(size) {
    shift.wx = size.x * (document.dir === 'rtl' ? -1 : 1)
    shift.wy = size.y
    select(mine)
    $('#card').hidden = true
    document.body.classList.add('designing')
    if (inside) {
      if (inside.n === mine) return
      exit()
    }
    if (!mine.body) raise(mine)
    const c = space.at(mine)
    travel(
      c.clone().addScaledVector(SIDE, frame(mine)),
      c,
      undefined,
      () =>
        design.active &&
        flight.around(space.at(mine), frame(mine), frame(mine) * 0.35, frame(mine) * 70),
    )
  },
  onClose() {
    shift.wx = shift.wy = 0
    document.body.classList.remove('designing')
    if (flight.orbit) {
      flight.orbit = null
    }
    if (asOthers) this.onOthers(false)
    card()
  },
  onSettled() {
    nudge(false)
  },
})
draft = design.doc

// Settings. The space stays visible beside them and updates immediately.
function explain() {
  // The short help names the currently bound keys.
  const [f, l, b, r] = ['forward', 'left', 'back', 'right'].map((a) => keysOf(a)),
    move = [f, l, b, r].join(' ')
  $('#menu p.mouse').textContent = trText('main.holdTheRightMouseButton', {
    v0: move,
    v1: keysOf('fast'),
    v2: keysOf('up'),
    v3: keysOf('down'),
    v4: keysOf('rollLeft', 'rollRight'),
    v5: keysOf('level'),
    v6: keysOf('home'),
    v7: keysOf('overview'),
    v8: keysOf('address'),
    v9: keysOf('settings'),
  })
  $('#help .mouse').textContent = document.body.classList.contains('fresh')
    ? trText('main.firstMoves', { v0: move })
    : trText('main.rightDragToLookTo', { v0: move, v1: keysOf('rollLeft', 'rollRight') })
}
const orderNames = {
  get free() {
    return trText('space.free')
  },
  get address() {
    return trText('space.address')
  },
  get domain() {
    return trText('design.domain')
  },
  get earth() {
    return trText('space.earth')
  },
}
const settings = new Settings({
  themes,
  onLight: light,
  flight,
  owner: !!me,
  say,
  onPicture: picture,
  space: { orders: orderNames, get: (k) => state[k], toggle, arrange },
  onOpen() {
    design.close()
    $('#menu').hidden = true
    document.body.classList.add('setting')
    shift.wx = innerWidth > 1240 ? innerWidth * (document.dir === 'rtl' ? 0.24 : -0.24) : 0
    shift.wy = innerWidth < 860 ? innerHeight * 0.36 : 0
  },
  onClose() {
    shift.wx = shift.wy = 0
    document.body.classList.remove('setting')
    explain()
    card()
  },
})
audio.attachSound({ t: trText, keys: () => prefs.keys, learning: () => settings.listening })
$('#gear').onclick = () => settings.open()
$('#figure').hidden = !me
$('#figure').onclick = () => settings.open('me', 'avatar')
ringMenu()
fullScreen()
function labelCountries() {
  if (!space.states || (labelCountries.last === locale && labelCountries.set === space.states))
    return
  for (const [code, s] of space.states)
    if (/^[A-Za-z]{2}$/.test(code)) {
      s.name = s.country.name = country(code)
      const tag = clouds.get(s)
      if (tag) tag.textContent = s.name
    }
  labelCountries.last = locale
  labelCountries.set = space.states
}
function labels() {
  for (const b of $('#orders').children) b.textContent = orderNames[b.value]
  if ($('#menu > h3:first-child + #orders'))
    $('#menu > h3:first-child').textContent = trText('main.layout')
  crowd.mark()
  lightWords()
  $('#places').title = trText('page.nodes', { count: real.size })
  directory({ real, town, visit, openPlace, space, state })
  settings.relabel()
  explain()
  labelCountries()
  design.assist?.pill()
  if (design.active && !$('#studio').hidden) design.draw()
  for (const b of document.querySelectorAll('#first .forms button')) {
    b.ariaLabel = b.title = formName(b.value)
  }
  if (settings.active && innerWidth > 1240)
    shift.wx = innerWidth * (document.dir === 'rtl' ? 0.24 : -0.24)
  if ($('#first').hidden && $('#studio').hidden) {
    line()
    card()
  }
}
addEventListener('wordschange', labels)
// Nodes are solid. The whole step of a frame is tested, so fast movement cannot pass through one.
function solid(was, p) {
  for (const { n } of close) {
    if (!n.body) continue
    const c = n.body.position,
      r = UNIT * (n.size ?? 1),
      step = p.clone().sub(was),
      k = clamp(c.clone().sub(was).dot(step) / (step.lengthSq() || 1), 0, 1),
      v = was.clone().addScaledVector(step, k).sub(c)
    if (v.length() >= r) continue
    const from = was.clone().sub(c)
    if (v.length() < r * 0.3 && from.lengthSq() > 1e-6) v.copy(from)
    if (v.lengthSq() < 1e-6) v.set(0, 1, 0)
    p.copy(c).addScaledVector(v.normalize(), r)
  }
}
directory({ real, town, visit, openPlace, space, state })
explain()
readLayout().then(explain)

// The first start shows the whole network and flies towards the city, with a short flight hint.
// The own node exists but is not published. A setup button appears after a delay.
function nudge(on) {
  nudge.due = on
  $('#settle').hidden = !(on && design.untouched)
  if (!on) {
    clearTimeout(nudge.timer)
    document.body.classList.remove('fresh')
  }
}
$('#settle').onclick = () => {
  settings.close()
  design.first()
}
function look() {
  // Invented nodes, labelled as examples at the screen edge.
  if (!state.example && firstTime()) toggle('example', true)
  town.arrived()
  choose(null)
  if (space.order === 'earth') approachEarth(14)
  else arrive({ flight, camera, at: town.at, travel })
}
// The first sight of the program: the earth, coming slowly nearer.
function approachEarth(seconds) {
  const [p, t] = VIEWS.earth,
    way = p
      .clone()
      .sub(t)
      .multiplyScalar(Math.max(1, 0.8 / camera.aspect))
  flight.pos.copy(t).addScaledVector(way, 1.35)
  camera.position.copy(flight.pos)
  travel(way.add(t), t, seconds)
  // Moving from the first frame on, like the arrival at the city.
  flight.trip.k = 0.5
  flight.trip.d = 0
  flight.trip.t = Math.max(flight.trip.t, 0.3)
}
function greet() {
  document.body.classList.add('fresh')
  explain()
  look()
}
if (design.untouched) nudge.timer = setTimeout(nudge, (+params.get('minute') || 60) * 1000, true)

// Running nodes and other visitors.
if (me)
  fetch('/names', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then(showRegistry)
    .catch(() => {})
const live = new Live(scene, {
  compatibility: () => say(trText('compat.update')),
  names: showRegistry,
  onNodes: approachPlan.cards,
  onLost: (off) => ($('#lost').hidden = !off),
  draft: (d) => design.receive(d),
  files: (m) => {
    const stamps = (l) => l.files.map((f) => f.name + f.stamp).join(),
      other = stamps(m) !== stamps(me)
    me = design.me = m
    if (other && mine) design.on.onDraft(design.doc)
    design.assist.fill()
  },
  work: (w) => design.assist.work(w),
  ai: (a) => design.assist.changed(a),
  hire: lend,
})
function lend({ key }) {
  // No browser is available for the workshop camera, so this page hosts it in a hidden frame.
  document.querySelector('#camera')?.remove()
  const f = el('iframe', {
    id: 'camera',
    src: 'studio.html?key=' + key,
    tabIndex: -1,
    ariaHidden: 'true',
  })
  document.body.append(f)
  addEventListener('message', function on(e) {
    if (e.source === f.contentWindow && e.data?.type === 'studio-end') {
      removeEventListener('message', on)
      f.remove()
    }
  })
}
live.at = (id, place) => {
  if (inside) return inside.n.id === id && place === inside.id ? V() : null
  if (!place) for (const n of real.values()) if (n.id === id) return space.at(n)
  return null
}
const presence = new Presence(scene, space, {
  real: () => real.values(),
  find: (key) => space.nodes.find((n) => !n.real && n.key === key),
  live: () => live.others,
  changed(n) {
    crowd.mark()
    if (n === state.selected) card()
  },
})
// The static site replaces EventSource with an in-memory receiver. Its verified guest cards
// already form a complete local page, so /near is not requested.
if (typeof live.receive === 'function') live.receive = (nodes) => approachPlan.page({ nodes })
approachPlan.page(world)

// Frame loop.
const stats = { fps: 60, frames: 0 }
let last = performance.now(),
  tick = 0,
  clock = 0,
  flowing = false
function step(now, xrFrame) {
  if (dock.active) {
    last = now
    return
  }
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0.016))
  last = now
  tick++
  clock += dt
  stats.frames++
  if (stats.ms) stats.fps = 1000 / stats.ms
  if (inside) {
    motion(dt, flight.pos, 0, true, 0)
    return within(dt, xrFrame)
  }
  motion(
    dt,
    flight.pos,
    ahead.length,
    false,
    town.city.group.visible ? (HULL + 1400 - flight.pos.distanceTo(town.at)) / 1400 : 0,
  )
  if (tick % 6 === 1) tend()
  const c = close[0],
    gap = c ? space.at(c.n).distanceTo(flight.pos) - radius(c.n) * 0.8 : 1e5
  const room = Math.min(gap, town.reach(flight.pos), space.earth.reach(flight.pos))
  flight.reach +=
    (Math.max(6, room) - flight.reach) * Math.min(1, dt * (room < flight.reach ? 12 : 3))
  if (tick % 6 === 2 && !c) {
    const n = space.near(camera.position, 1, 1e6)[0]
    flight.far = n?.d ?? 1e5
  }
  if (!c) flight.reach = Math.min(flight.reach, flight.far ?? 1e5)
  const was = flight.pos.clone()
  if (!xrFrame && !window.viewer?.sharedFlight?.aboard) flight.update(dt, races ? 2.8 : 1)
  if (flight.trip || flight.orbit || flight.ride) town.was.copy(flight.pos)
  else {
    town.hold(flight.pos)
    space.earth.hold(was, flight.pos)
    solid(was, flight.pos)
  }
  if (flight.pos.length() > EDGE * 0.985) flight.pos.setLength(EDGE * 0.985)
  if (races && !flight.trip) {
    races.update(dt, flight.pos)
    if (races.over) {
      races = null
      window.viewer.xr?.allowRide(null)
    }
  }
  if (!flight.trip && !flight.orbit && !flight.ride) {
    live.apart(flight.pos, flight.quat, dt)
    if (c?.n.body) {
      const v = flight.pos.clone().sub(c.n.body.position),
        min = UNIT * (c.n.size ?? 1) * 1.5
      if (v.length() < min)
        flight.pos.addScaledVector(v.normalize(), (min - v.length()) * Math.min(1, dt * 8))
    }
  }
  if (!xrFrame) window.viewer?.sharedFlight?.draw(dt)
  camera.position.copy(flight.pos)
  camera.quaternion.copy(flight.quat)
  if (Math.abs(shift.x - shift.wx) + Math.abs(shift.y - shift.wy) > 0.5) {
    const k = still ? 1 : 1 - Math.exp(-dt * 6)
    shift.x += (shift.wx - shift.x) * k
    shift.y += (shift.wy - shift.y) * k
    lens()
  } else if (!shift.wx && !shift.wy && (shift.x || shift.y)) {
    shift.x = shift.y = 0
    lens()
  }
  const close0 = clamp(flight.trip || flight.orbit || flight.ride ? 1 : flight.reach * 0.02, 1, 12)
  if (Math.abs(close0 - camera.near) > camera.near * 0.2) {
    camera.near = close0
    camera.updateProjectionMatrix()
  } // Finer depth range when nothing is near.
  if (!xrFrame) followCamera(camera, scene, false)
  camera.updateMatrixWorld()
  const h = innerHeight * stage.ratio
  space.level = stats.level ?? 0
  space.update(dt, clock, camera, h, state.links)
  web.update()
  crowd.update(dt, clock, camera, h)
  presence.update(dt, still || calm.matches)
  passage.update(dt, camera, !xrFrame)
  town.city.earth = space.earth
  town.update(dt, clock, camera, space.T, space.order)
  models.update(
    dt,
    camera.position,
    state.cities && !design.active,
    town.capitals.now?.at ?? null,
    stats.level ?? 0,
  )
  burden(dt)
  venue.update(camera, dt, state.place)
  wires.update(clock, camera, h)
  if (space.T < 1 ? tick % 2 : flowing) threads()
  flowing = space.T < 1
  pose(dt, clock)
  sky.position.copy(camera.position)
  dust.userData.update(camera, flight.speed, dt)
  label(dt)
  live.update(dt, camera.position, (at, tag, dy, limit) => place(at, tag, dy, limit, 40))
  if (!xrFrame) paintProgress({ camera, space, real, models: live.models, inside })
  if (tick % 4 === 0) {
    const list = [...real.values()].filter((n) => n.id && !n.away && (!n.own || me?.online)),
      able = list.filter((n) => n.open !== false || n.line),
      n = (able.length ? able : list).sort(
        (a, b) => a.goal.distanceToSquared(flight.pos) - b.goal.distanceToSquared(flight.pos),
      )[0]
    if (n) live.send(n.id, space.at(n), flight.pos, flight.quat)
  }
  if (!xrFrame) {
    behind()
    labelCountries()
    pace()
  }
}
// The skies behind the doors of the node ahead are drawn before anyone enters.
let doors = []
function behind(n = state.selected ?? close[0]?.n) {
  if (tick % 20 === 3)
    doors =
      n && (n.body || n.doc || n.own)
        ? [...new Set([...survey(docOf(n)).places.values()].map((p) => p.attrs.sky))].filter(
            Boolean,
          )
        : []
  if (doors.length && !flight.trip && stats.level !== 2) prepare(renderer, doors, phone)
}
function pace(scene) {
  detailLevel.draw(scene, stats, !still && prefs.fine === 'auto', town.city)
}
function within(dt, xrFrame) {
  // The same flight controls, inside a room.
  const { room, act, n, id } = inside
  // Over open water and between islands the way is longer, so the flight is faster there.
  flight.reach = Math.max(8, room.r * 0.2 + Math.max(0, flight.pos.length() - room.r) * 0.5)
  if (!xrFrame && !window.viewer?.sharedFlight?.aboard) flight.update(dt)
  if (room.wide?.water) flight.pos.y = Math.max(flight.pos.y, room.wide.water + 5)
  live.apart(flight.pos, flight.quat, dt)
  if (!xrFrame) window.viewer?.sharedFlight?.draw(dt)
  if (flight.pos.length() > room.reach && !veil.classList.contains('on')) leave()
  camera.position.copy(flight.pos)
  camera.quaternion.copy(flight.quat)
  if (Math.abs(shift.x - shift.wx) + Math.abs(shift.y - shift.wy) > 0.5) {
    const k = still ? 1 : 1 - Math.exp(-dt * 6)
    shift.x += (shift.wx - shift.x) * k
    shift.y += (shift.wy - shift.y) * k
    lens()
  }
  if (!xrFrame) followCamera(camera, room.scene, false)
  camera.updateMatrixWorld()
  room.update(dt, camera, flight.speed)
  act.play(dt, camera.position)
  label(dt)
  live.update(dt, camera.position, (at, tag, dy, limit) => place(at, tag, dy, limit, 40))
  if (!xrFrame) paintProgress({ camera, space, real, models: live.models, inside })
  if (tick % 4 === 0 && n.id && (!n.own || me?.online))
    live.send(n.id, V(), flight.pos, flight.quat, id)
  if (!xrFrame) {
    if (!room.backdrop || room.backdrop.ready) behind(n)
    pace(room.scene)
  }
}
mark()
line()
setTimeout(() => warm(stage, !phone).catch((e) => console.warn('warm', e)), still ? 0 : 1200)
window.viewer = {
  say,
  nearCounts: approachPlan.counts,
  get races() {
    return races
  },
  stats,
  quality: detailLevel,
  stage,
  models,
  setTheme: dawn.setTheme,
  renderer,
  space,
  town,
  signs,
  crowd,
  presence,
  stateOf,
  openPlace,
  choose,
  flight,
  design,
  settings,
  prefs,
  real,
  state,
  live,
  visit,
  overview,
  arrange,
  toggle,
  enter,
  leave,
  touched,
  get inside() {
    return inside
  },
  get mine() {
    return mine
  },
  get ratio() {
    return stage.ratio
  },
  get waiting() {
    return (
      waiting +
      (space.T < 1 ? 1 : 0) +
      (still && flight.trip ? 1 : 0) +
      (inside
        ? inside.room.loaded
          ? 0
          : 1
        : [...bodies].filter((n) => n.next || (n.body?.userData.loading && !n.body.userData.loaded))
            .length)
    )
  },
}

window.viewer.web = web
window.viewer.look = look
window.viewer.sharedFlight = sharedFlight(window.viewer, {
  THREE,
  exit,
  cancelTransition,
  select,
  solid,
  inFront,
  say,
  owner: !!me,
})
web.attach(window.viewer)
if (me)
  window.viewer.spaces = mountSpaces(window.viewer, { THREE, views: VIEWS, travel, mark, inFront })
window.viewer.holo = mountHolo(window.viewer, {
  exit,
  select,
  enter,
  choose,
  cancelTransition,
  line,
  card,
  layout: mark,
  suggest,
  localHints,
})
if (me)
  window.viewer.voyage = mountVoyage(window.viewer, {
    start,
    travel,
    reveal,
    card,
    say,
    flyProject(n) {
      if (!n.body) raise(n)
      travel(before(n), n.goal)
    },
  })
const [p0, t0] = VIEWS[space.order]
flight.pos.copy(p0).multiplyScalar(Math.max(1, 0.8 / camera.aspect))
flight.quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(flight.pos, t0, V(0, 1, 0)))
camera.position.copy(flight.pos)
const at = params.get('at') ?? placeNow(),
  first = find(at),
  door = split(at)[1]
tidyAddress()
if (me && !me.text) design.silent()
if (me && params.has('first')) {
  if (mine) flight.pos.copy(before(mine)).add(V(260, 120, 900))
  design.first()
} else if (params.has('design')) design.open(params.get('design'))
else if (params.has('settings')) {
  if (mine) visit(mine, { push: false })
  settings.open(
    /^\d+$/.test(params.get('settings')) ? +params.get('settings') : params.get('settings') || 0,
  )
} else if (isPlace(split(at)[0])) openPlace(split(at)[0], door, false, split(at)[2])
else if (first)
  visit(first, { push: false, then: door ? () => enter(first, door, { push: false }) : undefined })
else if (at && me)
  remote(split(at)[0], me, real, say, (n) =>
    visit(n, { push: false, then: door ? () => enter(n, door, { push: false }) : undefined }),
  )
else if (params.get('view') === 'overview') overview(false)
else if (design.untouched) greet()
else if (mine && space.order === 'earth') approachEarth(5)
else if (mine) {
  flight.pos.copy(before(mine)).add(V(600, 420, 2600))
  visit(mine, { push: false, seconds: 4 })
} else if (real.size) visit([...real.values()][0], { push: false })
window.viewer.xr = enterXR(window.viewer, { select, choose, say, step, radius })
labels()
document.body.classList.add('ready')
if (me) {
  tellNewer(say)
  meeting(window.viewer, say)
  attachFollow(window.viewer)
  attachDirectory(real, () => {
    if (document.activeElement !== address) line()
    else suggest()
    card()
  })
}
