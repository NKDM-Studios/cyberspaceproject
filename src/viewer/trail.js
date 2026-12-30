// Navigation history of one tab. No persistence, polling, animation or navigation by URL. Only
// actual navigation calls mark(), never free flight.
import { placeNow, putPlace } from './place.js'
const limit = 32
export function trail(
  viewer,
  { exit, select, enter, choose, cancelTransition, line, card, layout },
) {
  const { flight, space, state } = viewer
  const steps = []
  let skipping = 0
  function skip(fn) {
    ++skipping
    try {
      return fn()
    } finally {
      --skipping
    }
  }
  const busy = () => !!(skipping || viewer.design?.active || viewer.races || flight.ride)
  function mark() {
    if (busy()) return false
    const inside = viewer.inside,
      node = inside?.n ?? state.selected
    const last = steps.at(-1),
      room = inside?.id ?? null
    // One departure may pass through more than one routing function.
    if (
      last &&
      last.room === room &&
      last.pos.equals(flight.pos) &&
      last.quat.equals(flight.quat) &&
      last.tilt.equals(flight.tilt)
    )
      return false
    steps.push({
      pos: flight.pos.clone(),
      quat: flight.quat.clone(),
      tilt: flight.tilt.clone(),
      order: space.order,
      gate: viewer.spaces?.capture?.(),
      room,
      // The body, description and room scene of a peer are not kept.
      key: node?.key,
      peer: node?.id,
      example: !!node?.example,
      place: node ? null : state.place,
    })
    if (steps.length > limit) steps.shift()
    return true
  }
  function lookup(p) {
    if (!p.key) return null
    if (p.example) return state.example ? space.examples.find((n) => n.key === p.key) : null
    const node = viewer.real.get(p.key)
    return node && (!p.peer || p.peer === node.id) ? node : null
  }
  // Records the restored selection without a popstate event or a second trip. Back
  // never opens a bookmark.
  function address() {
    if (!globalThis.location || !globalThis.history) return
    const n = state.selected,
      room = viewer.inside?.id
    const path = n && !n.example ? n.key + (room ? '/' + room : '') : state.place?.path
    if (placeNow() === (path ?? '')) return
    try {
      putPlace(path, true)
    } catch {
      // An embedded viewer may forbid history changes.
    }
  }
  function apply(p, node) {
    cancelTransition()
    if (p.room) {
      if (viewer.inside?.n !== node || viewer.inside?.id !== p.room) {
        enter(node, p.room, { push: false, immediate: true })
        // Room coordinates of a removed room must not be used in the world.
        if (viewer.inside?.n !== node || viewer.inside?.id !== p.room) return false
      }
    } else if (viewer.inside) exit()

    flight.halt()
    flight.trip = null
    flight.speed = 0
    flight.righting = false
    flight.look.x = flight.look.y = 0
    if (p.gate && viewer.spaces?.restore) viewer.spaces.restore(p.gate)
    else if (space.order !== p.order) {
      state.order = p.order
      space.arrange(p.order)
      layout?.()
    }
    // An instant return leaves no layout transition, even if the cancelled flight was changing the
    // order.
    if (space.T < 1) {
      space.T = 1
      for (const n of space.nodes) n.from = null
      space.fill()
      viewer.town?.arrived()
    }
    flight.pos.copy(p.pos)
    flight.quat.copy(p.quat)
    flight.tilt.copy(p.tilt)
    if (!p.room) viewer.town?.was.copy(flight.pos)
    state.hover = null
    if (node) select(node)
    else if (p.place?.kind === 'web' && viewer.web?.cloud.visible) viewer.web.open(p.place.web)
    else choose(p.place ?? null, false)
    line()
    card()
    address()
    return true
  }
  function back() {
    if (busy()) return false
    return skip(() => {
      while (steps.length) {
        const p = steps.pop(),
          node = lookup(p)
        if (p.key && !node) continue
        if (apply(p, node)) return true
      }
      return false
    })
  }
  function canBack() {
    return !busy() && steps.some((p) => !p.key || !!lookup(p))
  }
  // The most recently left places, newest first, limited to those reachable now.
  function recent(most = 5) {
    const out = [],
      known = new Set([viewer.inside?.n?.key ?? state.selected?.key ?? state.place?.path])
    for (const p of steps.toReversed()) {
      const node = lookup(p),
        path = p.key ?? p.place?.path
      if (!path || known.has(path) || (p.key && !node) || p.place?.web) continue
      known.add(path)
      const [kind, id, room] = path.split('/')
      out.push({
        id: 'last-' + path,
        title: node?.name ?? p.place.name,
        address: p.example ? undefined : path,
        go: () => (node ? viewer.visit(node) : viewer.openPlace(kind, id, true, room)),
      })
      if (out.length === most) break
    }
    return out
  }
  return { mark, canBack, back, skip, recent }
}
