// Gates, used by Cyber Central and the view menu. A gate contacts no website and joins no meeting
// point. A transition never changes who is visible.
import { t, locale, date } from './words.js'
import { centre, constellation, oldSigns } from './web-signs.js'
import { totals, destinations, positions, members, spaceKeys, topicKeys } from './spaces.mjs'
const item = (tag, text = '', props = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, props)
const button = (text, onclick, id) =>
  item('button', text, { type: 'button', id, className: 'line', onclick })
async function read(path, body) {
  try {
    const r = await fetch(path, {
      mode: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    })
    if (r.ok) return await r.json()
  } catch {}
  return null
}
const fixed = ['central', 'earth', 'web'],
  SECONDS = 1
function hiddenSenders() {
  try {
    return new Set(
      JSON.parse(localStorage.getItem('cyber-hidden-shows') ?? '[]')
        .filter((k) => typeof k === 'string' && k.length < 100)
        .slice(-2000),
    )
  } catch {
    return new Set()
  }
}
export function mountSpaces(v, { THREE, views, travel, mark, inFront }) {
  const mesh = () => {
    const layout = constellation(v.web.places, Math.random, inFront)
    layout.mesh = oldSigns(THREE, layout)
    v.space.scene.add(layout.mesh)
    return layout
  }
  let web,
    roster,
    areas = [],
    connected = false,
    serial = 0,
    latest = 0
  const history = []
  const checkpoints = new WeakMap()
  const hidden = hiddenSenders(),
    moved = new Map(),
    shows = new Map(),
    groups = new Map()
  const menu = document.querySelector('#menu'),
    trigger = button('', panel, 'space-gates')
  const strip = item('aside', '', { id: 'arrival', hidden: true })
  const name = item('strong'),
    who = item('span'),
    notice = item('span')
  const back = button('', () => returnToPoint(), 'gate-return')
  const list = button('', panel, 'gate-list')
  const text = item('div')
  text.append(name, who, notice)
  strip.append(text, list, back)
  document.body.append(strip)
  menu.append(trigger)
  document.head.append(
    item('link', '', { rel: 'stylesheet', href: new URL('./gates.css', import.meta.url).href }),
  )
  const counts = () => v.nearCounts ?? totals(v.real.values())
  const catalog = () => destinations(areas, connected, counts())
  function title(id) {
    if (Object.hasOwn(spaceKeys, id)) return t(spaceKeys[id])
    return areas.find((a) => a.id === id)?.labels?.[locale] ?? id
  }
  function identity() {
    const me = roster?.entries?.find((n) => (n.primary ? null : n.id) === roster.travelling)
    const visitor = me?.title || t('guest.guest')
    const visible = me?.running && me.enabled && connected && me.scope === 'public'
    const scope = visible
      ? t('gate.public')
      : me?.running && me?.enabled
        ? t('names.local')
        : t('design.invisibleOnlyYouCanSee')
    return t('gate.arrival', { v0: visitor, v1: scope })
  }
  function label() {
    trigger.textContent = list.textContent = t('gate.title')
    back.textContent = t('program.back')
    name.textContent = title(v.activeSpace)
    who.textContent = identity()
    notice.hidden = v.activeSpace !== 'web'
    notice.textContent = notice.hidden ? '' : t('gate.example')
  }
  async function load() {
    const id = ++latest
    const [people, book, point] = await Promise.all([
      read('/presences'),
      read('/names', { action: 'directory', keys: [] }),
      read('/far'),
    ])
    if (id !== latest) return
    roster = people
    areas = book?.areas ?? []
    connected = !!point?.points?.length
    label()
    refresh()
  }
  function restore() {
    for (const [n, at] of moved) if (n.goal === at) n.goal = v.space.spot(n, v.space.order)
    moved.clear()
    shows.clear()
    groups.clear()
  }
  function refresh() {
    const active = v.activeSpace
    const central = active === 'central' && v.space.order === 'address'
    const changed = moved.size > 0
    restore()
    if (central || !fixed.includes(active)) {
      const membersHere = members(v.real.values(), active, catalog(), counts(), hidden)
      const focus = central
        ? v.town.at.clone().add(new THREE.Vector3(0, 200, 3300))
        : new THREE.Vector3(65000, 1600, -8400)
      for (const { node, x, y, z, show, key } of positions(membersHere, focus)) {
        if (central && !node.presence) continue
        node.goal = new THREE.Vector3(x, y, z)
        if (show) shows.set(node, show)
        if (!central) groups.set(node, key)
        moved.set(node, node.goal)
      }
    }
    if (moved.size || changed) v.space.fill()
  }
  function panel() {
    if (v.design.active || v.inside || v.races || v.flight.ride) return
    menu.hidden = true
    document.querySelector('#more').setAttribute('aria-expanded', 'false')
    const draw = () =>
      v.choose({
        name: t('gate.title'),
        kind: 'gates',
        facts: () => [identity(), t('gate.example')],
        rows: () =>
          ['central', ...[...catalog().values()].filter((a) => a.open).map((a) => a.id)].map(
            (id) => ({
              name: title(id),
              note: id === 'web' ? t('main.example') : '',
              go: () => go(id),
            }),
          ),
        actions: () => (history.length ? [{ name: t('program.back'), go: returnToPoint }] : []),
      })
    draw()
    load().then(() => {
      if (v.state.place?.kind === 'gates') draw()
    })
  }
  function point() {
    return {
      id: v.activeSpace,
      order: v.space.order,
      pos: v.flight.pos.clone(),
      quat: v.flight.quat.clone(),
    }
  }
  // The optional navigation trail owns the camera pose and can restore a gate and its return path
  // without a second flight. The handle is valid only in this tab and expires with its trail step.
  function capture() {
    const handle = Object.freeze({ id: v.activeSpace, order: v.space.order })
    checkpoints.set(handle, history.slice())
    return handle
  }
  function restoreGate(handle) {
    const previous = checkpoints.get(handle)
    if (!previous) return false
    ++serial
    history.splice(0, history.length, ...previous)
    if (handle.id !== v.activeSpace || handle.order !== v.space.order)
      change(handle.id, handle.order)
    else {
      strip.hidden = !history.length
      label()
    }
    return true
  }
  function change(id, order) {
    restore()
    v.choose(null)
    v.activeSpace = id
    v.state.order = order
    v.space.arrange(order)
    v.web.displayOld(id === 'web' ? (web ??= mesh()) : null)
    mark()
    refresh()
    label()
    strip.hidden = !history.length
    dispatchEvent(new CustomEvent('spacechange', { detail: id }))
  }
  function fly(to, target, quat, start) {
    const stamp = ++serial
    const promise = new Promise((resolve) => {
      travel(to, target, SECONDS, () => {
        if (stamp !== serial) return
        if (route.t < 1) return resolve({ arrived: false })
        if (quat) v.flight.quat.copy(quat)
        v.space.T = 1
        for (const n of v.space.nodes) n.from = null
        v.space.fill()
        resolve({ arrived: true, ms: performance.now() - start })
      })
      const route = v.flight.trip
      if (quat) route.q1.copy(quat)
      const step = (now) => {
        if (stamp !== serial || route !== v.flight.trip) return resolve({ arrived: false })
        // The normal flight caps the frame delta for held keys. A gate
        // keeps its duration even if geometry took a long frame.
        route.t = Math.max(route.t, Math.min(1, (now - start) / (SECONDS * 1000)))
        v.space.T = Math.max(v.space.T, route.t)
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    return promise
  }
  function returnToPoint() {
    if (!history.length || v.inside || v.design.active || v.flight.ride || v.races) return
    const p = history.pop(),
      start = performance.now()
    change(p.id, p.order)
    load()
    return fly(
      p.pos,
      p.pos.clone().add(new THREE.Vector3(0, 0, -1).applyQuaternion(p.quat)),
      p.quat,
      start,
    )
  }
  async function go(id) {
    if (v.design.active || v.inside || v.races || v.flight.ride) return
    if (!fixed.includes(id) && !catalog().get(id)?.open) return panel()
    v.holo?.trail?.mark()
    const start = performance.now()
    history.push(point())
    if (history.length > 24) history.shift()
    const order = id === 'earth' ? 'earth' : id === 'web' ? 'domain' : 'address'
    change(id, order)
    load()
    let target, at
    const aspect = Math.min(1, Math.max(0.4, v.stage.camera.aspect))
    if (id === 'earth') {
      v.space.earth.load().catch(() => {})
      target = views.earth[1].clone()
      at = views.earth[0]
        .clone()
        .sub(target)
        .multiplyScalar(Math.max(1, 0.8 / aspect))
        .add(target)
    } else {
      target =
        id === 'web'
          ? new THREE.Vector3(...centre)
          : id === 'central'
            ? v.town.at.clone().add(new THREE.Vector3(0, 200, 3300))
            : new THREE.Vector3(65000, 1600, -8400)
      at = target
        .clone()
        .add(
          new THREE.Vector3(0, 60, (id === 'web' ? 3460 : id === 'central' ? 1500 : 2900) / aspect),
        )
    }
    return fly(at, target, null, start)
  }
  function showOrigin(n, parts, foot) {
    const topic = groups.get(n)
    if (topic)
      parts.push(
        item('p', title(v.activeSpace) + ' · ' + t(topicKeys[topic]), { className: 'facts' }),
      )
    const exhibit = shows.get(n)
    if (!exhibit) return
    const note = t('gate.from', {
      v0: title(exhibit.origin),
      v1: date(exhibit.published, { dateStyle: 'medium' }),
    })
    parts.push(item('p', note, { className: 'facts' }))
    if (exhibit.room)
      foot.append(button(t('main.enter765'), () => v.enter(n, exhibit.room), 'show-enter'))
    foot.append(
      button(
        t('gate.hide'),
        () => {
          hidden.add(n.id)
          try {
            localStorage.setItem('cyber-hidden-shows', JSON.stringify([...hidden].slice(-2000)))
          } catch {}
          v.choose(null)
          refresh()
        },
        'show-hide',
      ),
    )
  }
  function reset() {
    history.length = 0
    ++serial
    const changed = moved.size > 0
    restore()
    if (changed) v.space.fill()
    v.activeSpace = 'central'
    strip.hidden = true
    if (web) v.web.displayOld(null)
    dispatchEvent(new CustomEvent('spacechange', { detail: 'central' }))
  }
  v.activeSpace = 'central'
  label()
  addEventListener('wordschange', label)
  addEventListener('presencechange', load)
  window.openSpace = v.openSpace = go
  load()
  return {
    panel,
    refresh,
    returnToPoint,
    showOrigin,
    reset,
    load,
    title,
    catalog,
    capture,
    restore: restoreGate,
    position: (n) => moved.get(n),
    get web() {
      return web
    },
    get current() {
      return v.activeSpace
    },
  }
}
