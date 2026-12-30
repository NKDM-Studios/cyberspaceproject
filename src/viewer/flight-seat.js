// The pilot sends only a pose, and the passenger gets a local, read only camera. No path, viewer
// command, link or asset URL is ever replayed.
import { flightPassenger } from './flight-pair.mjs'
import { flightBar, pilot } from './flight-panel.js'
import { survey, parse } from './lang.mjs'
import { spaceKeys } from './spaces.mjs'
import { constellation, oldSigns } from './web-signs.js'
import { t } from './words.js'

function flightView(v, address) {
  const { flight, inside, real, space } = v
  const area = v.activeSpace ?? 'central'
  if (v.design.active || v.xr?.active || !Object.hasOwn(spaceKeys, area)) return
  const pos = flight.pos.clone(),
    home = real.get(address)
  let node = '',
    room = ''
  if (inside) {
    if (inside.n.key !== address) return
    node = address
    room = inside.id
  } else if (home && pos.distanceTo(space.at(home)) <= 1500) {
    node = address
    pos.sub(space.at(home))
  }
  return {
    route: { space: area, node, room },
    position: pos.toArray(),
    rotation: flight.quat.toArray(),
  }
}

export function sharedFlight(
  v,
  { THREE, exit, cancelTransition, select, solid, inFront, say, owner },
) {
  if (owner) return { invite: pilot(v, (address) => flightView(v, address), say), draw() {} }
  const { flight, space, live, town } = v
  let active = null,
    sky = null
  const unavailable = () => say(t('flight.ended'))
  function offer({ href, addressOf, open, point, safe, done }) {
    let ui,
      socket,
      timer,
      closed = false,
      rooms,
      home,
      previous,
      world,
      changing,
      frame,
      first = true
    const savedSpace = v.activeSpace
    const seat = flightPassenger({
      origin: location.origin,
      href,
      replace: () => {},
      allow: (r) =>
        Object.hasOwn(spaceKeys, r.space) &&
        (!r.node || r.node === home?.key) &&
        (!r.room || rooms?.has(r.room)),
      onText: (text) => ui.incoming(text),
    })
    href = ''
    if (!seat || active) {
      done()
      unavailable()
      return
    }
    const guard = new AbortController()
    const listen = (target, event, fn) =>
      target.addEventListener(event, fn, { signal: guard.signal, capture: true })
    ui = flightBar(stop)
    document.body.classList.add('boarding')
    ui.requestGuest(begin)
    listen(window, 'pagehide', stop)
    listen(window, 'popstate', stop)
    listen(window, 'hashchange', stop)
    listen(document.querySelector('#view'), 'webglcontextlost', stop)
    listen(window, 'keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        stop()
      } else if (previous && !e.target.closest?.('#flight-pair')) e.stopImmediatePropagation()
    })
    timer = setInterval(() => {
      if (seat.sweep() === 'off') return stop()
      if (!socket || !home) return
      const packet = seat.next(ui.read())
      if (packet) {
        socket.flight(packet)
        if (packet.text) ui.sent()
      }
    }, 100)
    function halt() {
      flight.halt()
      flight.trip = null
      flight.speed = 0
      flight.keys.clear()
      flight.look.x = flight.look.y = 0
    }
    function stop() {
      if (closed) return
      closed = true
      guard.abort()
      clearInterval(timer)
      active = null
      seat.leave()
      // The normal encrypted departure also revokes the seat in guestHost.
      if (socket) {
        socket.leave()
        const old = socket
        setTimeout(() => old.close(), 120)
      }
      socket = null
      ui.remove()
      document.body.classList.remove('aboard', 'boarding')
      if (previous) {
        cancelTransition()
        if (v.inside) exit()
        select(null)
        live.receive([])
        v.web.displayOld(null)
        v.activeSpace = savedSpace
        v.state.order = previous.order
        space.arrange(previous.order)
        halt()
        flight.pos.copy(previous.pos)
        flight.quat.copy(previous.quat)
        town.was.copy(flight.pos)
        previous = frame = home = rooms = null
      }
      done()
      unavailable()
    }
    async function begin() {
      try {
        if (
          closed ||
          v.inside ||
          v.races ||
          v.xr?.active ||
          v.design.active ||
          seat.sweep() !== 'invited'
        )
          return stop()
        let rows = []
        const link = await open(point, {
          target: seat.address,
          cards: (list) => {
            rows = list
          },
          visitors: (_, ended) => {
            if (ended) stop()
          },
          offline: stop,
          flight: accept,
        })
        if (closed) return link.close()
        socket = link
        const options = await Promise.all(
          rows.map(async (row) => ({ ...row, address: await addressOf(row.key) })),
        )
        const matches = options.filter((c) => c.address === seat.address)
        if (matches.length !== 1 || closed) return stop()
        const card = matches[0]
        const source = await link.visit(card.key)
        if (closed) return
        const text = safe(source)
        if (!text) return stop()
        rooms = survey(parse(text)).places
        const packet = seat.open(card.address)
        if (!packet) return stop()
        previous = { pos: flight.pos.clone(), quat: flight.quat.clone(), order: space.order }
        cancelTransition()
        halt()
        select(null)
        document.body.classList.add('aboard')
        live.receive([{ ...card, text, block: '0.0.0', open: true, via: true, color: '#76bacc' }])
        home = v.real.get(card.address)
        if (!home || home.id !== card.key || !home.text) return stop()
        active = draw
        socket.flight(packet)
      } catch {
        stop()
      }
    }
    function enterSky(area) {
      const order = area === 'earth' ? 'earth' : area === 'web' ? 'domain' : 'address'
      v.state.order = order
      v.activeSpace = area
      space.arrange(order)
      if (area === 'earth') space.earth.load().catch(stop)
      if (area === 'web' && !sky) {
        sky = constellation(v.web.places, Math.random, inFront)
        sky.mesh = oldSigns(THREE, sky)
        space.scene.add(sky.mesh)
      }
      v.web.displayOld(area === 'web' ? sky : null)
      world = area
    }
    function accept(packet) {
      if (closed || !home) return
      const next = seat.accept(packet)
      if (!next) return stop()
      ui.joined()
      if (world !== next.route.space) enterSky(next.route.space)
      const room = next.route.room
      if (changing !== room) {
        cancelTransition()
        if (room) {
          if (v.inside?.id !== room) v.enter(home, room, { push: false })
        } else if (v.inside) exit()
        changing = room
        first = true
      }
      frame = next
    }
    function draw(dt) {
      if (!frame || closed || v.xr?.active) return
      const { room, node } = frame.route
      if ((v.inside?.id ?? '') !== room) return // The local door fade is still running.
      const goal = new THREE.Vector3().fromArray(frame.position)
      if (node && !room) goal.add(space.at(home))
      if (room) goal.clampLength(0, v.inside.room.reach * 0.98)
      const old = flight.pos.clone(),
        k = first ? 1 : 1 - Math.exp(-dt * 14)
      flight.pos.lerp(goal, k)
      flight.quat.slerp(new THREE.Quaternion().fromArray(frame.rotation).normalize(), k)
      if (!room) {
        town.hold(flight.pos)
        if (!first && old.distanceTo(flight.pos) < 500) {
          space.earth.hold(old, flight.pos)
          solid(old, flight.pos)
        }
      }
      first = false
    }
  }
  return {
    offer,
    unavailable,
    get aboard() {
      return !!active
    },
    draw(dt) {
      active?.(dt)
    },
  }
}
