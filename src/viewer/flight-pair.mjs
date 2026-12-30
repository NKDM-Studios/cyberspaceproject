// One passenger seat on the existing encrypted guest channel. A session is the trusted, live
// guestHost session object, never an id provided by the guest. No timers, storage, network calls,
// HTML, URL navigation or control of the running viewer.
const type = 'flight/1',
  joinFor = 5 * 60_000,
  flyFor = 15 * 60_000,
  silence = 10_000
const validAddress = (s) =>
  typeof s === 'string' &&
  /^(?:[0123456789abcdefghjkmnpqrstvwxyz]{4}-){3}[0123456789abcdefghjkmnpqrstvwxyz]{4}$/.test(s)
const validToken = (s) => typeof s === 'string' && /^[a-f0-9]{48}$/.test(s)
const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
const ended = () => ({ type, op: 'end' })
const shape = (v, keys) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const expected = keys.split(' ')
  return Object.keys(v).length === expected.length && expected.every((k) => Object.hasOwn(v, k))
}
const vector = (v, n) =>
  Array.isArray(v) &&
  v.length === n &&
  Object.keys(v).length === n &&
  Array.from(v).every(Number.isFinite)
const monotonic = () => performance.now()
const siteOrigin = (origin) => {
  const u = new URL(origin)
  if (
    u.origin !== origin ||
    !(u.protocol === 'https:' || /^http:\/\/127\.0\.0\.1:17\d{3}$/.test(origin))
  )
    throw Error('Site origin required')
  return u.origin
}
const line = (s) =>
  typeof s === 'string' &&
  s.length <= 440 &&
  [...s].length <= 220 &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s)
    ? s.normalize('NFC').trim()
    : null
const addressId = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(s)

// Unknown fields, unknown rooms and private routes are rejected. The supplied predicate checks them
// against current local public data.
export function flightFrame(view, allow) {
  if (!shape(view, 'position rotation route') || !shape(view.route, 'node room space')) return
  const { space, node, room } = view.route,
    { position, rotation } = view
  if (
    !addressId(space) ||
    space === 'home' ||
    (node !== '' && !validAddress(node)) ||
    (room !== '' && (!node || !addressId(room)))
  )
    return
  // The shared sky has a radius of 96,000. Positions near the host are relative to its local copy.
  // Rooms have a maximum radius of 800.
  if (
    !vector(position, 3) ||
    Math.hypot(...position) > (room ? 850 : node ? 1500 : 96000) ||
    !vector(rotation, 4) ||
    Math.abs(1 - Math.hypot(...rotation)) > 0.001
  )
    return
  const route = Object.freeze({ space, node, room })
  try {
    if (allow(route) !== true) return
  } catch {
    return
  }
  return { route, position: position.slice(), rotation: rotation.slice() }
}

// The guest sits 1.5 units to the right of the pilot. The local room must check clearance before
// applying this position, or choose a safe seat nearby.
export function beside(view) {
  const [x, y, z, w] = view.rotation
  const right = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)]
  return { ...view, position: view.position.map((p, i) => p + 1.5 * right[i]) }
}

export function flightHost({ origin, address, allow, onText = () => {}, now = monotonic }) {
  const site = siteOrigin(origin)
  if (!validAddress(address) || typeof allow !== 'function')
    throw Error('Verified public host required')
  let token = '',
    peer = null,
    deadline = 0,
    heard = 0,
    sequence = 0,
    queued = '',
    spoke = -Infinity,
    lastText = -Infinity
  function stop() {
    token = queued = ''
    peer = null
    deadline = heard = sequence = 0
    spoke = lastText = -Infinity
  }
  function sweep() {
    const t = now()
    if (t >= deadline || (peer && t - heard >= silence)) stop()
    return peer ? 'flying' : token ? 'invited' : 'off'
  }
  function invite() {
    stop()
    token = secret()
    deadline = now() + joinFor
    // The address is only a hint for comparison with an independently verified card.
    return site + '/viewer/#flight1=' + address + '.' + token
  }
  function say(text) {
    const t = now(),
      value = line(text)
    if (sweep() !== 'flying' || !value || queued || t - spoke < 800) return false
    queued = value
    spoke = t
    return true
  }
  function handle(session, packet, view) {
    sweep()
    if (!session || typeof session !== 'object' || packet?.type !== type) return ended()
    const t = now()
    if (!peer) {
      if (
        !token ||
        !shape(packet, 'op seq token type') ||
        packet.op !== 'join' ||
        packet.seq !== 1 ||
        !validToken(packet.token) ||
        packet.token !== token
      )
        return ended()
      peer = session
      token = ''
      deadline = t + flyFor
    } else {
      if (peer !== session) return ended()
      if (packet.op === 'leave') {
        stop()
        return ended()
      }
      if (
        !shape(packet, 'op seq text type') ||
        packet.op !== 'step' ||
        packet.seq !== sequence + 1 ||
        t - heard < 100
      ) {
        stop()
        return ended()
      }
    }
    const text = packet.op === 'join' ? '' : line(packet.text)
    const frame = flightFrame(view, allow)
    if (!frame || text === null || (text && t - lastText < 800)) {
      stop()
      return ended()
    }
    sequence = packet.seq
    heard = t
    if (text) {
      lastText = t
      onText(text)
    }
    const reply = { type, op: 'frame', seq: sequence, frame, text: queued }
    queued = ''
    return reply
  }
  function lost(session) {
    if (peer === session) stop()
  }
  return { invite, say, handle, stop, sweep, lost }
}

// Call this before the ordinary hash router. The fragment is removed even for an invalid
// invitation. Only after a click may the trusted adapter resolve the public address and open its
// pinned guest channel.
export function flightPassenger({
  href,
  origin,
  replace,
  allow,
  onText = () => {},
  now = monotonic,
}) {
  const url = new URL(href)
  if (
    url.origin !== siteOrigin(origin) ||
    url.pathname !== '/viewer/' ||
    !url.hash.startsWith('#flight1=')
  )
    return
  replace('/viewer/')
  if (url.search || url.username || url.password) return
  const parts = url.hash.slice('#flight1='.length).split('.')
  url.hash = ''
  if (
    parts.length !== 2 ||
    !validAddress(parts[0]) ||
    !validToken(parts[1]) ||
    typeof allow !== 'function'
  )
    return
  const address = parts[0]
  let token = parts[1],
    sequence = 0,
    pending = false,
    heard = now(),
    sent = -Infinity,
    spoke = -Infinity,
    deadline = heard + joinFor
  parts.length = 0
  function leave() {
    const packet = sequence ? { type, op: 'leave' } : null
    deadline = sequence = 0
    token = ''
    pending = false
    return packet
  }
  function sweep() {
    const t = now()
    if (t >= deadline || (sequence && t - heard >= silence)) leave()
    return sequence ? 'flying' : token ? 'invited' : 'off'
  }
  function open(verifiedAddress) {
    if (sweep() !== 'invited' || verifiedAddress !== address) return
    const packet = { type, op: 'join', seq: 1, token }
    token = ''
    sequence = 1
    pending = true
    heard = sent = now()
    deadline = heard + flyFor
    return packet
  }
  function next(message = '') {
    const text = line(message),
      t = now()
    if (
      sweep() !== 'flying' ||
      pending ||
      text === null ||
      t - sent < 200 ||
      (text && t - spoke < 800)
    )
      return
    if (text) spoke = t
    sent = t
    pending = true
    return { type, op: 'step', seq: ++sequence, text }
  }
  function accept(packet) {
    if (sweep() !== 'flying') return
    if (
      !pending ||
      !shape(packet, 'frame op seq text type') ||
      packet.type !== type ||
      packet.op !== 'frame' ||
      packet.seq !== sequence
    ) {
      leave()
      return
    }
    const frame = flightFrame(packet.frame, allow),
      message = line(packet.text)
    if (!frame || message === null) {
      leave()
      return
    }
    heard = now()
    pending = false
    if (message) onText(message)
    return beside(frame)
  }
  return { address, open, next, accept, leave, sweep }
}
