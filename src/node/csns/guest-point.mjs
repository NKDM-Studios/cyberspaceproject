// The /guest endpoint, off unless the operator supplies one web origin with --guestOrigin. Guests
// are never routed, searchable, federated or published. Contents stay opaque to the point.

// The origin is https://host without path, slash or credentials. TLS ends at the reverse proxy,
// and --proxy requires it to REPLACE X-Real-IP. Plain HTTP and the larger single-address test
// allowance apply to IPv4/IPv6 loopback only. Only a direct, current, open registration signed
// with guest:1 opts a node in. The point forwards opaque strings and never interprets or logs a
// guest's content. The sender must still authenticate and encrypt the payload end to end.

import { isIP } from 'node:net'
import { challenge, keyPattern, validSignature } from './cards.mjs'
import { endpoint } from './endpoint.mjs'
import { setImmediate, clearImmediate } from 'node:timers'

const KiB = 1024,
  MiB = KiB * KiB
// Rates per second per direction, including the complete UTF-8 envelope.
// Queues are shared between the two directions of each guest.
const personal = { frames: 64, bytes: 512 * KiB, queue: 256 * KiB }
const address = { frames: 512, bytes: 4 * MiB, queue: 2 * MiB, lines: 24, joins: 48 }
const point = { frames: 16_384, bytes: 64 * MiB, queue: 8 * MiB, lines: 1024, joins: 1024 }
const local = { ...point, lines: 512, joins: 640 }
const contactLifetime = 45_000
const validKey = (k) => typeof k === 'string' && keyPattern.test(k)
const publicAddress = (s) =>
  typeof s === 'string' &&
  /^(?:[0123456789abcdefghjkmnpqrstvwxyz]{4}-){3}[0123456789abcdefghjkmnpqrstvwxyz]{4}$/.test(s)
const exact = (msg, keys) =>
  Object.keys(msg).length === keys.length && keys.every((k) => Object.hasOwn(msg, k))
const packet = (msg) =>
  msg.type === 'guest' &&
  exact(msg, ['type', 'to', 'body']) &&
  validKey(msg.to) &&
  typeof msg.body === 'string' &&
  msg.body.length > 0 &&
  Buffer.byteLength(msg.body) <= 64000
const live = (line) => line && !line.ended && !line.socket.destroyed && line.socket.writable

// Collapse equivalent IPv6 spellings and IPv4-mapped addresses before
// assigning a budget. A proxy must supply one bare address, never a list.
export function sourceIP(raw) {
  if (isIP(raw) === 4) return raw
  if (isIP(raw) !== 6 || raw.includes('%')) return
  const ip = new URL('http://[' + raw + ']/').hostname.slice(1, -1)
  if (!/^::ffff:[\da-f]{1,4}:[\da-f]{1,4}$/.test(ip)) return ip
  return ip
    .slice(7)
    .split(':')
    .flatMap((part) => {
      const n = parseInt(part, 16)
      return [n >> 8, n & 255]
    })
    .join('.')
}

// The part of an address that counts as one source: an IPv4 address, or an IPv6 /64.
export function sourceNetwork(ip) {
  if (!ip?.includes(':')) return ip
  const [a, b] = ip.split('::')
  const lead = a ? a.split(':') : [],
    tail = b ? b.split(':') : []
  return [...lead, ...Array(8 - lead.length - tail.length).fill('0'), ...tail].slice(0, 4).join(':')
}

export function guestOriginOf(origin) {
  if (origin === undefined) return
  if (typeof origin !== 'string' || origin !== endpoint(origin))
    throw Error('Expected one exact guest web origin')
  return origin
}

export function guestPoint({
  origin,
  proxy,
  privateKey,
  key,
  direct,
  directory,
  known,
  limits,
  spend,
  acceptGuest,
}) {
  const tabs = new Map(),
    lines = new Set(),
    sources = new Map(),
    ready = new Set()
  const network = { queued: 0 },
    protocol = { ...limits, compact: true, backlog: 256 * KiB, control: 8 }
  const perIP = !proxy && origin.startsWith('http://') ? local : address
  let passed = 0,
    busy = 0,
    refused = 0,
    runner,
    refresh
  function status() {
    return {
      guests: tabs.size,
      guestPending: lines.size - tabs.size,
      guestQueuedBytes: network.queued,
      guestPassed: passed,
      guestBusy: busy,
      guestRefused: refused,
    }
  }

  function remove(g) {
    if (!lines.delete(g)) return
    clearTimeout(g.expiry)
    if (tabs.get(g.key) === g) tabs.delete(g.key)
    const ip = g.ip
    ip.lines--
    ip.ready.delete(g)
    if (!ip.ready.size) ready.delete(ip)
    ip.queued -= g.queued
    network.queued -= g.queued
    g.items.length = 0
    g.queued = 0
    g.contacts.clear()
  }
  function close(g, code = 1008) {
    if (code === 1008) refused++
    remove(g)
    g.line.close(code)
  }
  function evict(id) {
    // A real, independently verified registration always takes precedence.
    const g = tabs.get(id)
    if (g) close(g)
  }
  function route(id) {
    const line = direct.get(id)
    if (!live(line)) return
    const reg = directory.onRoute(id, line)
    if (reg?.guest === 1 && reg.beacon.gate === 'open') return { line, beacon: reg.beacon }
  }
  function index() {
    const next = new Map()
    for (const id of direct.keys()) {
      const offer = route(id)
      if (offer) next.set(id, offer)
      if (next.size === 16) break
    }
    return next
  }
  // A named destination may be beyond the first 16. Give it one of those
  // slots for this tab only. The same direct, open opt-in still applies.
  function preferred(base, target) {
    if (!target || base.has(target)) return base
    const offer = route(target)
    if (!offer) return base
    return new Map([[target, offer], ...[...base].slice(0, 15)])
  }

  // Membership changes are coalesced once per event-loop turn. The first
  // sixteen eligible direct lines stay in order. A vacancy admits the next
  // line only after its predecessor has been withdrawn.
  function notify(g, msg) {
    const n = Buffer.byteLength(JSON.stringify(msg))
    if (
      !spend(g, 'news', n, personal.bytes) ||
      !spend(g.ip, 'news', n, perIP.bytes) ||
      !spend(network, 'news', n, point.bytes) ||
      !g.line.send(msg)
    ) {
      busy++
      close(g, 1013)
      return false
    }
    return true
  }
  function update() {
    refresh = undefined
    const base = index()
    for (const g of tabs.values()) {
      const next = preferred(base, g.target)
      for (const [id, old] of g.shown) {
        const fresh = next.get(id)
        if (old.line !== fresh?.line) g.contacts.delete(id)
        if (!fresh) {
          if (g.departed.size >= 16) g.departed.delete(g.departed.keys().next().value)
          g.departed.set(id, Date.now() + 2000)
          if (!notify(g, { type: 'gone', key: id })) break
        }
      }
      if (!tabs.has(g.key)) continue
      for (const [id, { beacon }] of next) {
        if (beacon.seq !== g.shown.get(id)?.beacon.seq && !notify(g, { type: 'seen', beacon }))
          break
      }
      g.shown = next
    }
  }
  function changed(id) {
    if (!tabs.size) return
    // A revocation and immediate new opt-in in the same event-loop turn
    // must not reopen an old return route.
    if (!route(id)) for (const g of tabs.values()) g.contacts.delete(id)
    refresh ??= setImmediate(update)
  }
  function open(g, msg, size) {
    const fields = ['type', 'key', 'point', 'nonce', 'sig']
    if (Object.hasOwn(msg, 'target') && (validKey(msg.target) || publicAddress(msg.target)))
      fields.push('target')
    if (
      size > 768 ||
      Date.now() > g.deadline ||
      !exact(msg, fields) ||
      msg.type !== 'guest' ||
      msg.nonce !== g.nonce ||
      msg.point !== key ||
      !validKey(msg.key) ||
      msg.key === key ||
      known.has(msg.key) ||
      directory.high.has(msg.key) ||
      tabs.has(msg.key) ||
      !validSignature(msg)
    )
      return close(g)
    clearTimeout(g.expiry)
    g.key = msg.key
    tabs.set(g.key, g)
    // Resolve only against the point's verified, unexpired directory.
    // preferred() still requires a direct, open guest registration.
    g.target = publicAddress(msg.target) ? directory.lookup(msg.target)?.card.key : msg.target
    g.shown = preferred(index(), g.target)
    notify(g, { type: 'welcome', cards: [...g.shown.values()].map((row) => row.beacon) })
  }

  // One turn per address, then one per tab. The registered node's normal
  // write buffer is never allowed to overflow on a guest's behalf.
  function take(set) {
    const item = set.values().next().value
    set.delete(item)
    return item
  }
  function allowed(g, id, node, reply) {
    if (!live(g.line) || !live(node) || g.shown.get(id)?.line !== node || route(id)?.line !== node)
      return false
    if (!reply) return true
    const visit = g.contacts.get(id)
    return visit?.node === node && Date.now() - visit.at < contactLifetime
  }
  function flush() {
    runner = undefined
    for (let i = 0; i < 64 && ready.size; i++) {
      const ip = take(ready),
        g = take(ip.ready)
      const { id, node, reply, out, n } = g.items.shift()
      network.queued -= n
      ip.queued -= n
      g.queued -= n
      if (g.items.length) ip.ready.add(g)
      if (ip.ready.size) ready.add(ip)
      if (!allowed(g, id, node, reply)) continue
      const dest = reply ? g.line : node
      if (dest.socket.writableLength + n + 10 > dest.limits.backlog || !dest.send(out)) {
        busy++
        if (reply) close(g, 1013)
        continue
      }
      if (!reply) g.contacts.set(id, { node, at: Date.now() })
      passed++
    }
    if (ready.size) runner = setImmediate(flush)
  }
  function queue(g, id, node, reply, body) {
    const out = { type: 'guest', from: reply ? id : g.key, to: reply ? g.key : id, body }
    const n = Buffer.byteLength(JSON.stringify(out)),
      field = reply ? 'down' : 'up'
    const ip = g.ip
    if (
      n > limits.frame ||
      g.items.length >= 16 ||
      g.queued + n > personal.queue ||
      ip.queued + n > perIP.queue ||
      network.queued + n > point.queue ||
      !spend(g, field, 1, personal.frames) ||
      !spend(g, field + 'Bytes', n, personal.bytes) ||
      !spend(ip, field, 1, perIP.frames) ||
      !spend(ip, field + 'Bytes', n, perIP.bytes) ||
      !spend(network, field, 1, point.frames) ||
      !spend(network, field + 'Bytes', n, point.bytes)
    ) {
      busy++
      return
    }
    network.queued += n
    ip.queued += n
    g.queued += n
    g.items.push({ id, node, reply, out, n })
    ip.ready.add(g)
    ready.add(ip)
    runner ??= setImmediate(flush)
  }
  function receive(g, msg, n) {
    if (!lines.has(g)) return
    if (!g.key) return open(g, msg, n)
    if (
      !packet(msg) ||
      !spend(g, 'input', 1, personal.frames) ||
      !spend(g, 'inputBytes', n, personal.bytes) ||
      !spend(g.ip, 'input', 1, perIP.frames) ||
      !spend(g.ip, 'inputBytes', n, perIP.bytes) ||
      !spend(network, 'input', 1, point.frames) ||
      !spend(network, 'inputBytes', n, point.bytes)
    )
      return close(g)
    const id = msg.to,
      node = direct.get(id)
    if (!allowed(g, id, node, false)) {
      // A packet already in flight when a host departs is simply discarded.
      if (g.shown.has(id) || g.departed.get(id) > Date.now()) {
        refused++
        return
      }
      return close(g)
    }
    queue(g, id, node, false, msg.body)
  }
  function reply(node, msg) {
    const g = tabs.get(msg.to)
    if (!g || !packet(msg) || !allowed(g, node.key, node, true)) {
      refused++
      return
    }
    queue(g, node.key, node, true, msg.body)
  }

  function accept(req, socket, head) {
    const ip = sourceNetwork(sourceIP(proxy ? req.headers['x-real-ip'] : socket.remoteAddress))
    if (
      !ip ||
      req.headers.origin !== origin ||
      lines.size >= point.lines ||
      (!sources.has(ip) && sources.size >= limits.blockRecords)
    ) {
      refused++
      return socket.destroy()
    }
    const source = sources.get(ip) ?? { lines: 0, queued: 0, ready: new Set() }
    sources.set(ip, source)
    if (
      source.lines >= perIP.lines ||
      !spend(source, 'joins', 1, perIP.joins) ||
      !spend(network, 'joins', 1, point.joins)
    ) {
      refused++
      return socket.destroy()
    }
    const line = acceptGuest(req, socket, head, protocol, origin)
    if (!line) {
      refused++
      return
    }
    const hello = challenge(key, privateKey)
    const g = {
      line,
      ip: source,
      items: [],
      queued: 0,
      contacts: new Map(),
      departed: new Map(),
      nonce: hello.nonce,
      deadline: Date.now() + limits.handshake,
    }
    lines.add(g)
    source.lines++
    g.expiry = setTimeout(() => close(g), limits.handshake)
    g.expiry.unref?.()
    line.once('close', () => remove(g))
    line.on('message', (msg, n) => receive(g, msg, n))
    line.send(hello)
  }
  function sweep() {
    for (const [ip, state] of sources)
      if (!state.lines && state.window < Math.floor(Date.now() / 1000)) sources.delete(ip)
    for (const g of tabs.values())
      for (const [id, v] of g.contacts)
        if (Date.now() - v.at >= contactLifetime) g.contacts.delete(id)
  }
  function heartbeat() {
    for (const { line } of lines)
      if (!line.alive) line.socket.destroy()
      else line.ping()
  }
  function stop() {
    clearImmediate(runner)
    clearImmediate(refresh)
    for (const g of lines) close(g, 1000)
  }
  return {
    status,
    accept,
    reply,
    evict,
    changed,
    sweep,
    heartbeat,
    stop,
    beacon: (id) => route(id)?.beacon ?? null,
  }
}
