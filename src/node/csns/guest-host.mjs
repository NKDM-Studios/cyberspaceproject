// Browser visits have a distinct handshake context and a closed vocabulary.
// Only an explicitly invited session can exchange short flight messages.
import { randomBytes } from 'node:crypto'
import { keyPattern } from './cards.mjs'
import { respond } from './noise.mjs'

const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const pose = (m) =>
  vector(m.position) &&
  Math.hypot(...m.position) <= 1500 &&
  vector(m.direction) &&
  Math.abs(1 - Math.hypot(...m.direction)) < 0.05
const distance = (a, b) => a.reduce((r, x, i) => r + (x - b[i]) ** 2, 0)
const chunk = 24000
export function guestHost({ key, privateKey, current, guests, upload }) {
  const sessions = new Map()
  let budget = 24,
    waves = 12,
    interval = 0
  function remove(k) {
    if (sessions.has(k)) guests?.flight?.lost(sessions.get(k))
    sessions.get(k)?.block?.abort()
    sessions.get(k)?.state.clear()
    sessions.delete(k)
  }
  function sweep() {
    const now = Date.now()
    for (const [k, s] of sessions) if (s.until < now) remove(k)
  }
  function lost(line) {
    for (const [k, s] of sessions) if (!line || s.line === line) remove(k)
  }
  function receive({ from, body }, line) {
    const pub = current(),
      now = Date.now()
    if (
      !guests ||
      !pub.visible ||
      pub.beacon.gate !== 'open' ||
      !keyPattern.test(from) ||
      from === key ||
      typeof body !== 'string' ||
      body.length > 2500
    )
      return
    const second = Math.floor(now / 1000)
    if (second !== interval) {
      interval = second
      budget = 24
      waves = 12
    }
    let s = sessions.get(from)
    const send = (message) => {
      if (!line.send({ type: 'guest', to: from, body: JSON.stringify(message) }))
        throw Error('Backpressure')
    }
    try {
      const m = JSON.parse(body)
      if (m.type === 'csns-offer') {
        if (--budget < 0 || (sessions.size >= 100 && !s) || (s && now - s.start < 450)) return
        const { state, answer } = respond(m, key, from, privateKey, 'csns-guest-1')
        remove(from)
        s = {
          state,
          line,
          id: m.id,
          start: now,
          until: now + 6000,
          offset: 0,
          version: pub.beacon.seq,
          avatar: 'g-' + randomBytes(12).toString('hex'),
          last: 0,
          wave: 0,
        }
        sessions.set(from, s)
        return send(answer)
      }
      if (!s || s.line !== line || s.id !== m.id || m.type !== 'secure') return
      if (s.until < now || now - s.start > 30 * 60_000 || typeof m.data !== 'string')
        return remove(from)
      const req = JSON.parse(s.state.open(Buffer.from(m.data, 'base64url')))
      const answer = (value, stillAllowed) => {
        const frame = {
          type: 'secure',
          id: s.id,
          data: s.state.seal(Buffer.from(JSON.stringify(value))).toString('base64url'),
        }
        if (!upload) return send(frame)
        const bytes = Buffer.byteLength(
          JSON.stringify({ type: 'guest', to: from, body: JSON.stringify(frame) }),
        )
        s.block = new AbortController()
        upload(bytes, s.block.signal)
          .then(() => {
            if (sessions.get(from) !== s) return
            const next = current()
            if (
              !next.visible ||
              next.beacon.gate !== 'open' ||
              next.beacon.facade.space?.hash !== s.hash
            )
              return remove(from)
            if (stillAllowed && !stillAllowed()) return remove(from)
            s.block = null
            send(frame)
          })
          .catch(() => {
            if (sessions.get(from) === s) remove(from)
          })
      }
      if (req.type === 'leave') return remove(from)
      // Consume the encrypted sequence, but keep only one reply in the queue.
      if (s.block) return
      if (!s.ready) {
        if (
          req.type !== 'visit' ||
          req.seq !== s.version ||
          req.seq !== pub.beacon.seq ||
          req.offset !== s.offset ||
          Object.keys(req).length !== 3
        )
          return remove(from)
        const bytes = Buffer.from(pub.space ?? '')
        if (bytes.length > 64000) return remove(from)
        // Browser protocol v1 requires exactly 24,000 bytes except at the end.
        const part = bytes.subarray(s.offset, s.offset + chunk)
        answer({
          type: 'space',
          offset: s.offset,
          size: bytes.length,
          part: part.toString('base64'),
        })
        s.offset += part.length
        s.ready = s.offset === bytes.length
        s.until = now + 12000
        s.hash = pub.beacon.facade.space?.hash
        return
      }
      if (s.hash !== pub.beacon.facade.space?.hash) return remove(from)
      if (req.type === 'flight/1' && guests.flight) {
        const reply = guests.flight.handle(s, req)
        if (reply.op === 'frame') {
          s.until = now + 12000
          s.paired = true
          return answer(reply, () => guests.flight.holds(s))
        }
        return answer(reply)
      }
      if (s.paired) return remove(from)
      if (req.type === 'greet' && Object.keys(req).length === 1) {
        if (!s.here || now - s.last > 3000 || now - s.wave < 5000 || --waves < 0) return
        s.wave = now
        return guests.show({ ...s.here, greet: true })
      }
      if (req.type !== 'pose' || Object.keys(req).length !== 3 || !pose(req)) return remove(from)
      if (now - s.last < 90) return
      s.last = now
      s.until = now + 12000
      s.here = { id: s.avatar, position: req.position, direction: req.direction }
      guests.show(s.here)
      const others = []
      const host = guests.here()
      if (host && pose(host))
        others.push({ id: 'g-host', position: host.position, direction: host.direction })
      for (const v of sessions.values())
        if (v !== s && v.here && now - v.last < 3000)
          others.push({ ...v.here, greet: now - v.wave < 1200 })
      others.sort((a, b) => distance(a.position, req.position) - distance(b.position, req.position))
      answer({ type: 'people', people: others.slice(0, 32) })
    } catch {
      if (s?.line === line) remove(from)
    }
  }
  return { receive, lost, sweep }
}
