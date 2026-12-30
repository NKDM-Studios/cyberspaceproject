// Private IPC from exactly one active owner view. Only the filtered publication
// and child-process session objects can authorise a guest seat.
import { flightHost, flightFrame } from '../../viewer/flight-pair.mjs'
import { parse, visible, survey } from '../../viewer/lang.mjs'
import { spaceKeys } from '../../viewer/spaces.mjs'

export function flightCore({ address, current, accepts, now = () => performance.now() }) {
  let seat, lease, hash, origin, view, session, until, mail, allow
  function stop() {
    seat?.stop()
    seat = lease = hash = origin = view = session = until = mail = allow = null
  }
  const enabled = (site, line) => {
    const p = current()
    return !!(site && p.visible && p.space && p.beacon.gate === 'open' && accepts(site, line))
  }
  function sweep() {
    if (!seat) return 'off'
    const state = seat.sweep()
    if (
      state === 'off' ||
      now() >= until ||
      !enabled(origin, session?.line) ||
      current().beacon.facade.space?.hash !== hash
    ) {
      stop()
      return 'off'
    }
    return state
  }
  function control(site, action) {
    const available = enabled(site),
      off = { available, state: 'off' }
    sweep()
    if (!available || !action || typeof action !== 'object') return off
    if (action.op === 'status') return { ...off, address }
    if (typeof action.lease !== 'string' || !/^[a-f0-9]{32}$/.test(action.lease)) return off
    if (action.op === 'invite') {
      stop()
      const pub = current(),
        rooms = survey(visible(parse(pub.space, { strict: false }))).places
      allow = (r) =>
        Object.hasOwn(spaceKeys, r.space) &&
        (!r.node || r.node === address) &&
        (!r.room || rooms.has(r.room))
      hash = pub.beacon.facade.space?.hash
      if (!hash || !(view = flightFrame(action.view, allow))) {
        stop()
        return off
      }
      lease = action.lease
      origin = site
      until = now() + 4000
      seat = flightHost({
        origin,
        address,
        allow,
        now,
        onText: (text) => {
          mail = text
        },
      })
      return { state: 'invited', link: seat.invite(), available, address }
    }
    if (!seat || site !== origin || action.lease !== lease) return off
    if (action.op !== 'step' || !(view = flightFrame(action.view, allow))) {
      stop()
      return off
    }
    until = now() + 4000
    const accepted = !!action.text && seat.say(action.text)
    const result = { state: sweep(), available, accepted, text: mail || '' }
    mail = ''
    return result
  }
  const holds = (s) => sweep() === 'flying' && s === session
  function handle(s, packet) {
    if (sweep() === 'off' || !accepts(origin, s.line)) return { type: 'flight/1', op: 'end' }
    const reply = seat.handle(s, packet, view)
    if (reply.op === 'frame') session = s
    else sweep()
    return reply
  }
  function lost(s) {
    if (session === s) stop()
  }
  return { control, handle, holds, lost, stop, sweep }
}

export function flightChannel(options) {
  const flight = flightCore(options)
  process.on('message', (m) => {
    if (m?.type === 'flight-stop') flight.stop()
    if (m?.type !== 'flight-owner' || !process.connected) return
    let value
    try {
      value = flight.control(m.origin, m.action)
    } catch {
      flight.stop()
      value = { state: 'off', available: false }
    }
    process.send({ type: 'flight-answer', id: m.id, value }, () => {})
  })
  setInterval(flight.sweep, 800).unref()
  return flight
}
