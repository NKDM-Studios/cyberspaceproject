// Route authenticated registrations, departures and relayed messages.
// meet.mjs supplies the connections. Leave encrypted application traffic to the peers.
import { wireRange, notice, range } from '../net/versions.mjs'
// CSNS-1 transport-independent meeting point. Its adapter owns network IO,
// identity provisioning and timers.
import { setImmediate, clearImmediate } from 'node:timers'
import { turns } from './turns.mjs'
import { history } from './history.mjs'
import { endpoint } from './endpoint.mjs'
import { pointTotals } from './totals.mjs'
import {
  Directory,
  authentic,
  challenge,
  keyId,
  keyPattern,
  locator,
  signed,
  validSignature,
} from './cards.mjs'
import { guestOriginOf, guestPoint, sourceIP, sourceNetwork } from './guest-point.mjs'

// Size on the wire, kept beside a queued message and never sent.
const wireBytes = Symbol('bytes')

export const LIMIT = Object.freeze({
  frame: 128 * 1024,
  fragments: 32,
  backlog: 512 * 1024,
  handshake: 8000,
  heartbeat: 15_000,
  clock: 120_000,
  control: 20,
  updates: 4,
  pageCost: 8,
  maxLife: 3600_000,
  cards: 25_000,
  page: 16,
  neighbours: 8,
  preview: 24,
  lines: 4096,
  linesPerBlock: 256,
  loopbackLines: 2500,
  header: 8192,
  headersMs: 5000,
  perSecond: 500,
  perLineBytes: 8_000_000,
  perBlockBytes: 32_000_000,
  blockBits: 24,
  perPairBytes: 6_000_000,
  perPairFrames: 260,
  pairsPerLine: 32,
  queuedPerPair: 8,
  queuedPerLine: 64,
  queuedBytes: 16_000_000,
  relayChars: 64_000,
  tick: 10,
  turns: 64,
  queriesPerBlock: 240,
  registrationsPerBlock: 128,
  blockRecords: 4096,
  watch: 64,
  exchangeBurst: 8,
  reconnect: 2000,
  peerOps: 2048,
  peerBytes: 32_000_000,
})

// Fixed one-second budgets. No request-derived IP headers are trusted by
// default. With a trusted proxy the web server must replace X-Real-IP.
function spend(owner, field, units, cap) {
  const window = Math.floor(Date.now() / 1000)
  if (owner.window !== window) {
    owner.window = window
    owner.used = {}
  }
  const total = (owner.used[field] ?? 0) + units
  if (total > cap) return false
  owner.used[field] = total
  return true
}
function blockOf(req, proxy) {
  const raw = proxy ? req.headers['x-real-ip'] : req.socket.remoteAddress
  // an IPv4 address in IPv6 form counts as IPv4
  const ip = typeof raw === 'string' ? sourceIP(raw) : undefined
  if (!ip) return null
  if (!ip.includes(':'))
    return ip
      .split('.')
      .slice(0, LIMIT.blockBits / 8)
      .join('.')
  return sourceNetwork(ip)
}

export function pointCore({
  privateKey,
  proxy = false,
  observe,
  guestOrigin,
  names,
  known = new Map(),
  accept,
  acceptGuest,
  dial,
  limits = LIMIT,
  cluster,
  versions = wireRange,
  archive = cluster?.archive ?? history(),
}) {
  const origin = guestOriginOf(guestOrigin)
  const key = keyId(privateKey),
    directory = new Directory(limits)
  const active = new Set(),
    direct = new Map(),
    allies = new Map(),
    hints = new Map()
  const guests =
    origin &&
    guestPoint({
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
    })
  const blocks = new Map(),
    ready = new Set(),
    watches = new Map()
  const counts = pointTotals(),
    siblings = new Map()
  function totals() {
    // Both direct and federated routes are held under one verified key.
    // Exclude expired cards even in the interval before the next sweep.
    const now = Date.now()
    let online = 0
    for (const k of directory.keys.keys()) if (directory.high.get(k)?.until > now) online++
    return counts.summary(online)
  }
  let queuedBytes = 0,
    stopped = false,
    passed = 0,
    refused = 0,
    busy = 0,
    scheduler
  function source(req) {
    const id = blockOf(req, proxy)
    if (!id || (!blocks.has(id) && blocks.size >= limits.blockRecords)) return
    if (!blocks.has(id))
      blocks.set(id, { lines: 0, window: Math.floor(Date.now() / 1000), used: {} })
    return blocks.get(id)
  }
  function status() {
    return {
      lines: active.size,
      registered: direct.size,
      cards: directory.keys.size,
      points: allies.size,
      candidates: hints.size,
      passed,
      refused,
      busy,
      queuedBytes,
      ...guests?.status(),
      ...(names ? { names: names.state() } : {}),
    }
  }
  function request(req, reply) {
    const block = source(req)
    // A page walks through the whole directory and costs accordingly.
    const cost =
      req.url.startsWith('/cards') || req.url === '/totals'
        ? limits.pageCost
        : cluster && req.url.startsWith('/status')
          ? cluster.width
          : 1
    if (!block || !spend(block, 'http', cost, limits.queriesPerBlock)) return reply(429, {})
    if (req.method !== 'GET') return reply(405, {})
    try {
      const u = new URL(req.url, 'http://127.0.0.1')
      if (u.pathname === '/status') return reply(200, status())
      if (req.url === '/totals') return reply(200, totals())
      if (names && ['/names/areas', '/names/delta', '/names/visit'].includes(u.pathname)) {
        if (!spend(block, 'names', 1, 32)) return reply(429, {})
        if (u.pathname === '/names/visit') {
          if (!guests) return reply(503, {})
          const nonce = u.searchParams.get('nonce')
          if (!/^[a-f0-9]{32}$/.test(nonce ?? '')) return reply(400, {})
          const proof = names.serve(u)
          if (proof?.type !== 'proof') return reply(503, {})
          const owner = proof.body?.request?.owner
          const beacon =
            owner && !proof.body.reason && proof.body.until > Date.now()
              ? (guests?.beacon(owner) ?? null)
              : null
          return reply(
            200,
            signed(
              { type: 'name-visit/1', key, nonce, time: Date.now(), proof, beacon },
              privateKey,
            ),
          )
        }
        const result = names.serve(u)
        return result ? reply(200, result) : reply(404, {})
      }
      if (u.pathname === '/point') return reply(200, challenge(key, privateKey, versions))
      if (u.pathname === '/lookup') {
        const card = directory.lookup(locator(u.searchParams.get('q') ?? ''))?.card
        return card ? reply(200, card) : reply(404, {})
      }
      if (u.pathname === '/cards')
        return reply(200, directory.page(Object.fromEntries(u.searchParams)))
      reply(404, {})
    } catch {
      reply(400, {})
    }
  }
  function reject(line, reason) {
    refused++
    line.send({ type: 'reject', reason })
    line.close(1008)
  }
  function forget(line, k, notify = true) {
    if (line.watching.delete(k)) cluster?.watch(line)
    const listeners = watches.get(k)
    listeners?.delete(line)
    if (!listeners?.size) watches.delete(k)
    if (notify) {
      const proof = archive.proof(k)
      line.send({
        type: 'gone',
        key: k,
        reason: proof ? 'withdrawn' : 'left',
        ...(proof && { proof }),
      })
    }
  }
  function follow(line, k) {
    // A new explicit interest can replace the oldest one. Tell the client
    // which card lost its subscription before it receives the next one.
    if (!line.watching.delete(k) && line.watching.size >= limits.watch)
      forget(line, line.watching.values().next().value)
    if (!watches.has(k)) watches.set(k, new Set())
    line.watching.add(k)
    cluster?.watch(line)
    watches.get(k).add(line)
  }
  function show(k) {
    const beacon = directory.lookup(k)?.card
    // Even in small groups record every delivery. Subsequent withdrawals
    // must reach those viewers after the group exceeds the preview limit.
    const targets = new Set(watches.get(k))
    if (beacon && directory.keys.size <= limits.preview)
      for (const line of direct.values()) targets.add(line)
    for (const line of targets)
      if (line.key !== k) {
        if (!beacon) forget(line, k)
        else {
          if (!line.watching.has(k)) follow(line, k)
          line.send({ type: 'seen', beacon })
        }
      }
  }
  function retire(proof, source) {
    const k = proof?.key,
      row = directory.keys.get(k)
    if (!k || row?.card.seq >= proof.seq || !archive.retire(proof)) return false
    // An earlier visitor might no longer be watching this registration.
    for (const line of direct.values()) if (line.key !== k) forget(line, k)
    if (source !== 'mirror') cluster?.retire(proof)
    for (const peer of allies.values())
      if (peer !== source) peer.send({ type: 'drop', key: k, proof })
    if (row) for (const route of [...row.routes.keys()]) withdraw(route, k)
    return true
  }
  function withdraw(line, k) {
    if (!line.owns.has(k)) return
    const prior = directory.keys.get(k)?.routes.get(line)
    const gone = directory.remove(line, k)
    if (prior) cluster?.drop(line, prior, gone ? directory.high.get(k) : null)
    if (gone) {
      counts.seen(k)
      if (prior && !archive.proof(k) && !line.legacyBye) archive.leave(prior.beacon)
    }
    if (!line.peer && direct.get(k) === line) direct.delete(k)
    if ((!line.peer || (line.mirror && line.key === key)) && !localRoute(k))
      for (const peer of allies.values()) peer.send({ type: 'drop', key: k })
    if (gone && !archive.proof(k)) {
      if (line.legacyBye) {
        for (const client of direct.values()) {
          forget(client, k, false)
          client.send({ type: 'gone', key: k })
        }
      } else show(k)
    }
    guests?.changed(k)
  }
  function remove(line) {
    if (!active.delete(line)) return
    visits.leave(line)
    if (line.block) line.block.lines--
    cluster?.closed(line)
    if (allies.get(line.key) === line) allies.delete(line.key)
    for (const k of line.owns) withdraw(line, k)
    for (const k of line.watching) forget(line, k, false)
    ready.delete(line)
    queuedBytes -= line.bytes
    line.bytes = 0
    line.pairs.clear()
  }
  function learn(line, reg) {
    // Extra signed fields must not turn a bounded card into a 128 KiB row.
    if (!reg || Buffer.byteLength(JSON.stringify(reg)) > 8192) return reject(line, 'registration')
    const error = directory.validate(reg, line.peer ? line.key : key)
    // Two independently authenticated paths can race after an update.
    // Never serve or propagate the older revision. A stale copy from a
    // previously authenticated neighbour is harmless, unlike a forgery.
    if (line.peer && error === 'sequence' && reg.beacon.seq < directory.high.get(reg.key)?.seq)
      return
    if (error) return reject(line, error)
    if (!archive.accepts(reg.beacon)) return line.peer ? undefined : reject(line, 'retired')
    if (!directory.keys.has(reg.key) && !archive.room(directory.keys.size))
      return reject(line, 'history')
    if (cluster && !cluster.room(line, reg)) return reject(line, 'capacity')
    guests?.evict(reg.key)
    // The key was proven again on this line, so an older one is a leftover:
    // the connection of the node broke before this point could notice.
    const before = line.peer ? null : direct.get(reg.key)
    archive.arrive(reg.beacon)
    const changed = directory.add(reg, line)
    cluster?.add(line, reg)
    counts.seen(reg.key, !line.peer && !before && line.seq === undefined)
    if (!line.peer) {
      line.seq = reg.beacon.seq
      direct.set(reg.key, line)
      for (const peer of allies.values()) peer.send({ type: 'add', reg })
      if (before && before !== line) {
        before.close()
        remove(before)
      }
    }
    if (line.mirror && line.key === key) {
      for (const peer of allies.values()) peer.send({ type: 'add', reg })
    }
    if (changed) show(reg.key)
    guests?.changed(reg.key)
  }
  function exchange(line) {
    if (allies.has(line.key)) return reject(line, 'duplicate')
    line.peer = true
    allies.set(line.key, line)
    line.send({ type: 'points', points: [...known.values()].filter((p) => p.key !== line.key) })
    // Current direct routes only. Never recirculate a remote announcement.
    const keys = cluster ? [...directory.keys.keys()] : [...direct.keys()]
    function sendNext() {
      if (line.ended || !keys.length) return
      for (let i = 0; i < limits.exchangeBurst && keys.length; i++) {
        const k = keys.pop(),
          reg = directory.onRoute(k, localRoute(k))
        if (reg) line.send({ type: 'add', reg })
      }
      setTimeout(sendNext, limits.tick).unref?.()
    }
    sendNext()
  }
  // Mirror routes are private calls between a fixed number of objects of
  // this very point. They are never exposed as peer URLs or user-selected.
  function localRoute(k) {
    const l = direct.get(k)
    if (!cluster || directory.onRoute(k, l)) return l
    for (const route of directory.lookup(k)?.routes.keys() ?? [])
      if (route.mirror && route.key === key && directory.onRoute(k, route)) return route
  }
  function sibling(slot, point) {
    const name = slot + '/' + point
    if (!siblings.has(name)) {
      if (!cluster || !keyPattern.test(point) || siblings.size >= cluster.maxRoutes) return
      const line = {
        mirror: true,
        slot,
        key: point,
        owns: new Set(),
        peer: true,
        send: (m) => m.type === 'relay' && cluster.pass(slot, point, m),
        close() {},
      }
      siblings.set(name, line)
    }
    return siblings.get(name)
  }
  function mirror(slot, { add, drop, restoring = false }) {
    const r = add ?? drop
    const l = r && sibling(slot, r.point)
    if (!l) return
    if (add) {
      if (restoring && !archive.accepts(add.beacon)) return
      if (restoring) directory.add(add, l)
      else learn(l, add)
    } else if (directory.keys.get(r.key)?.routes.get(l)?.nonce === r.nonce) withdraw(l, r.key)
  }
  function deliver(slot, point, target, item) {
    if (
      !cluster ||
      item?.type !== 'relay' ||
      typeof item.body !== 'string' ||
      item.body.length > limits.relayChars
    )
      return false
    const route = siblings.get(slot + '/' + point)
    if (!route || !directory.onRoute(item.from, route)) return false
    const line = target === key ? direct.get(item.to) : point === key ? allies.get(target) : null
    if (!line || !directory.onRoute(item.to, line)) return false
    if (line.send(item)) {
      passed++
      return true
    }
    return false
  }
  function subscribe(line, keys) {
    if (!Array.isArray(keys) || keys.length > limits.watch) return reject(line, 'watch')
    for (const k of keys) {
      if (!keyPattern.test(k)) return reject(line, 'watch')
      if (k === line.key) continue
      // Re-read after the HTTP lookup to close the subscribe/withdraw race.
      const beacon = directory.lookup(k)?.card
      if (!beacon) forget(line, k)
      else {
        follow(line, k)
        line.send({ type: 'seen', beacon })
      }
    }
  }

  // Distinct per-line queues, then distinct per-pair queues. A busy sender
  // gets one slot per rotation. It can neither take a whole block's budget
  // nor use the receiver as an unbounded write buffer.
  const visits = turns(
    queue,
    (t) => directory.onRoute(t.line.key, t.line) && !!directory.lookup(t.to),
  )
  function queue(line, msg) {
    const { to, body } = msg,
      from = line.peer ? msg.from : line.key
    if (
      !line.owns.has(from) ||
      !keyPattern.test(to) ||
      to === from ||
      typeof body !== 'string' ||
      body.length > limits.relayChars
    )
      return reject(line, 'relay')
    const size = Buffer.byteLength(JSON.stringify(body))
    if (size > limits.frame - 2048) return reject(line, 'relay')
    if (!directory.lookup(to)) return
    if (!line.peer && msg.turn !== undefined) return visits.join(line, to, msg.turn, body)
    visits.touch(line, to)
    const id = from + '/' + to
    if (!line.pairs.has(id)) {
      if (line.pairs.size >= limits.pairsPerLine) {
        busy++
        return
      }
      line.pairs.set(id, { items: [] })
    }
    const pair = line.pairs.get(id)
    if (
      line.pending >= limits.queuedPerLine ||
      pair.items.length >= limits.queuedPerPair ||
      queuedBytes + body.length > limits.queuedBytes ||
      !spend(pair, 'frames', 1, limits.perPairFrames) ||
      !spend(pair, 'bytes', body.length, limits.perPairBytes)
    ) {
      busy++
      return
    }
    pair.items.push({ type: 'relay', to, from, body, [wireBytes]: size })
    if (!pair.active) {
      pair.active = true
      line.order.push(pair)
    }
    line.pending++
    line.bytes += body.length
    queuedBytes += body.length
    ready.add(line)
    scheduler ??= setImmediate(flush)
  }
  function flush() {
    scheduler = undefined
    let count = limits.turns
    while (count-- && ready.size) {
      const line = ready.values().next().value
      ready.delete(line)
      const pair = line.order.shift(),
        item = pair.items.shift()
      if (pair.items.length) line.order.push(pair)
      else pair.active = false
      if (--line.pending) ready.add(line)
      line.bytes -= item.body.length
      queuedBytes -= item.body.length
      if (!directory.onRoute(item.from, line)) continue
      const next = directory.relay(item.to, localRoute(item.to), line.peer)
      if (!next || next === line) continue
      if (line.block && !spend(line.block, 'relay', item.body.length, limits.perBlockBytes)) {
        busy++
        continue
      }
      if (!next.mirror && next.socket?.writableLength + item[wireBytes] > limits.backlog / 2) {
        busy++
        continue
      }
      observe?.(item.body)
      if (
        next.mirror
          ? cluster.pass(next.slot, next.key, item, line.peer ? line.key : key)
          : next.send(item)
      )
        passed++
    }
    if (ready.size) scheduler = setImmediate(flush)
  }

  // A retry is bound to this point's fresh challenge. No registration,
  // count, redisplay or new history entry for an unknown owner is needed.
  function receipt(line, msg) {
    const { proof } = msg
    if (!proof || msg.key !== proof.key || msg.point !== key || !validSignature(msg))
      return reject(line, 'receipt')
    if (!archive.known(msg.key) && !directory.keys.has(msg.key)) return reject(line, 'unknown')
    if (!retire(proof, line) && archive.proof(msg.key)?.sig !== proof.sig)
      return reject(line, 'proof')
    line.send(
      signed({ type: 'retired', nonce: line.nonce, key, to: msg.key, seq: proof.seq }, privateKey),
    )
    remove(line)
    line.close()
  }
  function attach(line, block, outbound, saved) {
    active.add(line)
    if (block) block.lines++
    const hello = saved ?? challenge(key, privateKey, versions)
    Object.assign(line, {
      nonce: hello.nonce,
      owns: new Set(),
      watching: new Set(),
      pairs: new Map(),
      order: [],
      pending: 0,
      bytes: 0,
      block,
      deadline: saved?.deadline ?? Date.now() + limits.handshake,
    })
    line.on('close', () => remove(line))
    line.on('message', (msg, size) => {
      if (
        !spend(line, 'ops', 1, line.peer ? limits.peerOps : limits.perSecond) ||
        !spend(line, 'data', size, line.peer ? limits.peerBytes : limits.perLineBytes)
      )
        return reject(line, 'rate')
      if (msg?.type === 'turn-end' && line.key && !line.peer) return visits.done(line, msg.id)
      if (typeof msg?.type !== 'string') return reject(line, 'format')
      if (
        ![
          'join',
          'challenge',
          'federate',
          'federated',
          'relay',
          'add',
          'drop',
          'points',
          'guest',
          'watch',
          'bye',
          'past',
        ].includes(msg.type)
      )
        return
      if (!line.key) {
        if (Date.now() > line.deadline) return reject(line, 'expired')
        if (outbound && !line.sent) {
          if (!authentic(msg, outbound.key, limits.clock)) return reject(line, 'peer-key')
          line.sent = true
          return line.send(
            signed(
              { type: 'federate', key, to: outbound.key, nonce: msg.nonce, challenge: line.nonce },
              privateKey,
            ),
          )
        }
        if (msg.nonce !== line.nonce) return reject(line, 'challenge')
        if (
          !outbound &&
          msg.type === 'bye' &&
          spend(block, 'receipts', 1, limits.registrationsPerBlock)
        )
          return receipt(line, msg)
        if (outbound || msg.type === 'federate') {
          if (
            msg.type !== (outbound ? 'federated' : 'federate') ||
            msg.to !== key ||
            !known.has(msg.key) ||
            (outbound && outbound.key !== msg.key) ||
            !validSignature(msg)
          )
            return reject(line, 'point')
          line.key = msg.key
          if (!outbound)
            line.send(
              signed({ type: 'federated', key, to: msg.key, nonce: msg.challenge }, privateKey),
            )
          return exchange(line)
        }
        if (
          msg.type !== 'join' ||
          !spend(block, 'join', 1, proxy ? limits.registrationsPerBlock : limits.loopbackLines)
        )
          return reject(line, 'join')
        if (!range(msg)) return reject(line, 'range')
        if (notice(versions, msg)) {
          if (msg.point !== key || !validSignature(msg)) return reject(line, 'join')
          return line.send(
            signed(
              { type: 'version', v: 0, versions, key, to: msg.key, nonce: line.nonce },
              privateKey,
            ),
          )
        }
        line.key = msg.key
        learn(line, msg)
        if (!line.ended) {
          const cards = directory.page().cards.filter((b) => b.key !== line.key)
          for (const b of cards) follow(line, b.key)
          line.send({
            type: 'welcome',
            v: 0,
            versions,
            cards,
            memory: 1,
            ...(origin ? { guestOrigin: origin } : {}),
          })
        }
        return
      }
      if (msg.type === 'relay') return queue(line, msg)
      if (line.peer) {
        if (msg.type === 'add') return learn(line, msg.reg)
        if (msg.type === 'drop') {
          if (msg.proof?.key === msg.key && msg.proof) return retire(msg.proof, line)
          return withdraw(line, msg.key)
        }
        if (
          msg.type === 'points' &&
          Array.isArray(msg.points) &&
          msg.points.length <= limits.neighbours
        ) {
          for (const p of msg.points)
            if (hints.size < limits.neighbours && keyPattern.test(p.key) && p.key !== key)
              hints.set(p.key, endpoint(p.url)) // hints never grant dial permission
          return
        }
        return reject(line, 'exchange')
      }
      if (msg.type === 'guest' && guests) return guests.reply(line, msg)
      if (msg.type === 'past') {
        if (!spend(line, 'pages', 1, 32)) return reject(line, 'rate')
        const page = archive.page(msg)
        return page ? line.send(page) : reject(line, 'history')
      }
      if (msg.type === 'watch') return subscribe(line, msg.keys)
      if (msg.key !== line.key || msg.nonce !== line.nonce || msg.point !== key)
        return reject(line, 'binding')
      if (msg.type === 'bye' && validSignature(msg)) {
        if (msg.proof) {
          if (msg.proof.seq <= line.seq) return reject(line, 'proof')
          return receipt(line, msg)
        } else line.legacyBye = true
        remove(line)
        return line.close()
      }
      // Every change goes to all who watch this card.
      if (msg.type === 'join' && msg.beacon?.seq > line.seq)
        return spend(line, 'join', 1, limits.updates) ? learn(line, msg) : reject(line, 'rate')
      return reject(line, 'sequence')
    })
    if (saved) {
      if (saved.reg) {
        if (!archive.accepts(saved.reg.beacon)) return line.close(1008)
        line.key = saved.reg.key
        line.seq = saved.reg.beacon.seq
        direct.set(line.key, line)
        directory.add(saved.reg, line)
      }
      return
    }
    if (!outbound) line.send(hello)
    if (cluster && line.session) return cluster.open(line)
    const timeout = setTimeout(() => {
      if (!line.key) line.close(1008)
    }, limits.handshake)
    timeout.unref?.()
    line.once('close', () => clearTimeout(timeout))
  }
  function upgrade(req, socket, head) {
    if (req.url === '/guest') return guests ? guests.accept(req, socket, head) : socket.destroy()
    const block = source(req)
    if (
      !block ||
      active.size >= limits.lines ||
      block.lines >= (proxy ? limits.linesPerBlock : limits.loopbackLines)
    )
      return socket.destroy()
    if (proxy && !spend(block, 'upgrade', 1, limits.registrationsPerBlock)) return socket.destroy()
    const line = accept(req, socket, head, limits)
    if (line) attach(line, block)
  }
  function addPeer(p, passive = false) {
    if (!keyPattern.test(p.key) || key === p.key || known.size >= limits.neighbours)
      throw Error('Invalid peer')
    const other = { key: p.key, url: endpoint(p.url) }
    if (known.has(p.key)) return
    guests?.evict(p.key)
    known.set(p.key, other)
    if (names) void names.sync()
    for (const line of allies.values()) line.send({ type: 'points', points: [other] })
    if (passive || key > other.key) return // one long-lived, mutually pinned connection
    async function open() {
      if (stopped) return
      const retry = () => {
        if (!stopped) setTimeout(open, limits.reconnect).unref?.()
      }
      try {
        const line = await dial(other.url, limits)
        if (stopped) return line.close()
        line.once('close', retry)
        attach(line, null, other)
      } catch {
        retry()
      }
    }
    open()
  }
  function sweep() {
    directory.expire(withdraw)
    archive.sweep()
    guests?.sweep()
    visits.sweep()
    for (const l of active) {
      for (const [k, p] of l.pairs)
        if (!p.active && p.window < Math.floor(Date.now() / 1000)) l.pairs.delete(k)
      if (l.key && !l.peer && !l.owns.size) l.close()
      if (!l.key && Date.now() >= l.deadline) l.close(1008)
    }
    for (const [k, b] of blocks)
      if (!b.lines && b.window < Math.floor(Date.now() / 1000)) blocks.delete(k)
  }
  function heartbeat() {
    guests?.heartbeat()
    for (const line of active)
      if (!line.alive) line.socket.destroy()
      else if (!line.applicationHeartbeat) line.ping()
      else if (line.peer) line.ping({ type: 'points', points: [] })
      else if (line.key) {
        // The Workers API does not expose RFC 6455 ping frames. Returning
        // the line's own current card is already a no-op on existing clients.
        const current = directory.onRoute(line.key, line)
        if (current) line.ping({ type: 'seen', beacon: current.beacon })
      }
  }
  function restore(req, line, saved) {
    if (!cluster) throw Error('Missing cluster')
    attach(line, source(req), null, saved)
  }
  function resumeWatches(line, list) {
    if (!cluster || !line.key || !list) return
    for (const address of list.match(/.{19}/g) ?? []) {
      const k = directory.lookup(address)?.card.key
      if (k) follow(line, k)
    }
  }
  function resumeFloor(k, floor) {
    if (cluster && floor.until > Date.now() && floor.seq > (directory.high.get(k)?.seq ?? -1))
      directory.high.set(k, floor)
  }
  return {
    key,
    retire,
    request,
    upgrade,
    addPeer,
    status,
    totals,
    sweep,
    heartbeat,
    restore,
    resumeFloor,
    resumeWatches,
    mirror,
    deliver,
    stop() {
      stopped = true
      guests?.stop()
      clearImmediate(scheduler)
      for (const line of [...active]) {
        if (!cluster) remove(line)
        line.close()
      }
      names?.stop()
    },
  }
}
