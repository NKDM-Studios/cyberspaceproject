// Exchange signed discovery messages with peers on the selected interfaces.
// The network core starts discovery. Keep isolated test traffic on its own channel.
import dgram from 'node:dgram'
import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { BlockList } from 'node:net'
import { randomBytes } from 'node:crypto'
import { digest } from './hash.mjs'
import { verified } from './retirement.mjs'
import { encode, signed, validSignature, checkBeacon } from './protocol.mjs'

const PORT = 45473
const groups = { udp4: '239.255.73.1', udp6: 'ff12::730:1' }
export const HELLO = 140_000 // a full description, written as JSON
const channel = process.env.N0_CHANNEL || 'cyberspace-n0'
const interfaces = { udp4: [], udp6: [] }
// loopback: tests of a new program, restricted to this computer, so no firewall prompt appears.
// alone: the owner has not yet agreed to join the home network; nothing calls or listens outside
// this computer. Meeting points on the internet work as before.
export const only = ['loopback', 'alone'].includes(process.env.N0_ONLY) ? '127.0.0.1' : undefined
const alone = process.env.N0_ONLY === 'alone'
const CLOCK = 120_000 // tests: behaves as if a firewall blocked all inbound connections
// tests: behaves as if a firewall blocked inbound connections
const deaf = channel !== 'cyberspace-n0' && !!process.env.N0_CLOSED
let lan,
  looked = -1e9
function look() {
  // The networks of this computer can change while the program runs.
  if (performance.now() - looked < 5000) return lan
  looked = performance.now()
  lan = new BlockList()
  lan.addSubnet('127.0.0.0', 8)
  lan.addAddress('::1', 'ipv6')
  for (const nic of only ? [] : Object.values(networkInterfaces()).flat()) {
    const prefix = Number(nic.cidr?.split('/')[1])
    if (!nic.internal && prefix)
      lan.addSubnet(nic.address.split('%')[0], prefix, nic.family.toLowerCase())
  }
  return lan
}
for (const [name, addresses] of only ? [] : Object.entries(networkInterfaces())) {
  for (const nic of addresses) {
    if (nic.internal || !Number(nic.cidr?.split('/')[1])) continue
    if (nic.family === 'IPv4') interfaces.udp4.push(nic.address)
    if (nic.family === 'IPv6' && nic.scopeid) {
      interfaces.udp6.push('::%' + (process.platform === 'win32' ? nic.scopeid : name))
    }
  }
}
if (!interfaces.udp4.length) interfaces.udp4.push('127.0.0.1')
if (!interfaces.udp6.length) interfaces.udp6.push('::')
export function local(address) {
  if (!address) return false
  if (deaf && !address.endsWith('127.0.0.1')) return false
  const ip = address.split('%')[0].replace(/^::ffff:(?=\d+\.)/i, '')
  return look().check(ip, ip.includes(':') ? 'ipv6' : 'ipv4')
}

function bind(socket, port, address) {
  return new Promise((resolve, reject) => {
    socket.once('error', reject)
    socket.bind(port, address, () => {
      socket.removeListener('error', reject)
      resolve()
    })
  })
}

// here(): the owner is at this computer and has the space open. This is sent with every answer, so
// that other nodes can show it.
import { wireRange, notice, range } from './versions.mjs'
export async function discover({
  port,
  privateKey,
  current,
  notify,
  home,
  lines,
  here = () => false,
  versions = wireRange,
}) {
  let warned = 0
  const mismatch = (value) => {
    if (Date.now() > warned) {
      warned = Date.now() + 60_000
      notify('compatibility', value)
    }
  }
  const active = new Map(),
    high = new Map(),
    challenges = new Map()
  const key = current().beacon.key
  const rejected = Object.create(null)
  const stats = {}
  const radios = []
  let pending,
    announce = false
  let allowance = 256
  const fail = (why) => {
    rejected[why] = (rejected[why] ?? 0) + 1
  }
  const sign = () => (here() ? { here: true } : {})
  const wire = (msg) =>
    encode(signed({ ...msg, channel, key, port, v: versions[1], versions }, privateKey))
  // Home names stay in the signed outer envelope of a direct LAN reply.
  // Multicast only signals a change. Never modify a shared beacon or peer.
  function direct(msg) {
    const claim = home?.claim()
    return wire(claim ? { ...msg, home: claim } : msg)
  }
  function prompt(changed = false) {
    if (changed === true) announce = true
    pending ??= setTimeout(() => {
      pending = undefined
      call()
    }, 100)
  }
  let lastProof
  function call(retired) {
    if (current().visible || (lastProof && !verified(lastProof))) lastProof = undefined
    const proof = lastProof
    retired = proof?.seq ?? retired
    const nonce = randomBytes(16).toString('hex')
    const packet = wire({
      type: 'call',
      hash: current().hash,
      nonce,
      time: Date.now(),
      ...(announce && current().visible ? { changed: true } : {}),
      ...(retired && { retired }),
      ...(proof && { proof }),
    })
    announce = false
    challenges.set(nonce, { deadline: performance.now() + 4500, seen: new Set() })
    for (const radio of radios) radio.broadcast(packet)
  }
  function receive(buffer, source, radio, isCall) {
    if (deaf ? isCall : !local(source.address) || source.port < 1024) return
    if (--allowance < 0) return fail('rate')
    if (buffer.length > (isCall ? 768 : 4800)) return fail('size')
    try {
      const msg = JSON.parse(buffer.toString('utf8'))
      if (msg.channel !== channel || (isCall && msg.key === key)) return
      if (
        !Number.isSafeInteger(msg.v) ||
        !range(msg) ||
        !encode(msg).equals(buffer) ||
        !/^[0-9a-f]{32}$/.test(msg.nonce) ||
        !Number.isInteger(msg.port) ||
        msg.port < 1024 ||
        msg.port > 65535
      )
        return fail('format')
      if (!isCall && msg.type === 'version') {
        const pending = challenges.get(msg.nonce),
          why = notice(versions, msg)
        if (why && pending?.deadline >= performance.now() && msg.to === key && validSignature(msg))
          mismatch(why)
        return
      }
      if (isCall) {
        if (
          msg.type !== 'call' ||
          !/^blake3:[0-9a-f]{64}$/.test(msg.hash) ||
          !Number.isSafeInteger(msg.time) ||
          Math.abs(Date.now() - msg.time) > CLOCK ||
          !validSignature(msg)
        )
          return fail('call')
        const why = notice(versions, msg)
        if (why) {
          mismatch(why)
          if (current().visible)
            radio.unicast(wire({ type: 'version', nonce: msg.nonce, to: msg.key }), source)
          return
        }
        // A signed withdrawal retires only an older, already known card. No event stream is opened
        // just to receive a departure.
        const oldPeer = active.get(msg.key)
        if (msg.proof) {
          if (msg.proof.key !== msg.key || msg.proof.seq !== msg.retired || !verified(msg.proof))
            return fail('withdrawal')
          if ((high.get(msg.key)?.seq ?? 0) < msg.retired) notify('retired', { proof: msg.proof })
        }
        if (
          oldPeer &&
          Number.isSafeInteger(msg.retired) &&
          msg.retired > oldPeer.peer.beacon.seq &&
          msg.retired > (high.get(msg.key)?.seq ?? 0)
        ) {
          active.delete(msg.key)
          high.set(msg.key, {
            seq: msg.retired,
            hash: msg.hash,
            until: Date.parse(oldPeer.peer.beacon.expires),
          })
          home?.peer(msg.key, null)
          lines?.drop(msg.key)
          notify('go', { ...oldPeer.peer, silentMs: 0, withdrawn: true, proof: msg.proof })
        }
        if (!current().visible) return // invisible: hears calls, never answers
        radio.stats.calls++
        // Reply only to the actual local source. Neither beacons nor
        // datagrams can supply a third-party host, URL or target port.
        const reply = direct({
          type: 'reply',
          nonce: msg.nonce,
          beacon: current().beacon,
          ...sign(),
        })
        radio.unicast(reply, source)
        if (msg.changed === true || !active.has(msg.key) || high.get(msg.key)?.hash !== msg.hash)
          prompt()
        return
      }
      if (msg.v !== 0 && notice(versions, msg)) return fail('format')
      if (
        msg.type !== 'reply' ||
        msg.key !== msg.beacon?.key ||
        ![undefined, true].includes(msg.here)
      )
        return fail('format')
      const b = msg.beacon
      const why = checkBeacon(b, high)
      if (why) return fail(why)
      if (msg.key === key) return fail('self')
      const challenge = challenges.get(msg.nonce)
      if (!challenge || challenge.deadline < performance.now() || !validSignature(msg))
        return fail('proof')
      const route = radio.type + '/' + source.address + '/' + msg.key
      if (challenge.seen.has(route)) return fail('replay')
      challenge.seen.add(route)
      if (!high.has(msg.key) && high.size >= 2048) return fail('capacity')
      if (!active.has(msg.key) && active.size >= 256) return fail('capacity')
      radio.stats.replies++
      const old = active.get(msg.key)
      const peer = { beacon: b, address: source.address, port: msg.port, here: msg.here === true }
      const change = !old
        ? 'come'
        : old.peer.beacon.seq !== b.seq ||
            old.peer.port !== msg.port ||
            old.peer.open === false ||
            old.peer.here !== peer.here
          ? 'change'
          : null
      // Prefer IPv4 for a browser URL where available. A scoped link-local
      // IPv6 route remains usable by a native client.
      if (
        old &&
        old.last4 + 6000 > performance.now() &&
        radio.type === 'udp6' &&
        old.peer.port === msg.port
      ) {
        peer.address = old.peer.address
      }
      high.set(msg.key, { seq: b.seq, hash: digest(encode(b)), until: Date.parse(b.expires) })
      active.set(msg.key, {
        peer,
        seen: performance.now(),
        last4: radio.type === 'udp4' ? performance.now() : old?.last4,
      })
      home?.peer(msg.key, msg.home)
      if (change) notify(change, peer)
      if (change && selfOpen !== true) soon()
    } catch {
      fail('format')
    }
  }

  // A node behind an inbound firewall can find others, but they cannot find it. It introduces
  // itself to every node it found: signed, addressed to one receiver, at most two minutes old. The
  // receiver answers whether it can reach the caller. If it cannot and offers a line, the caller
  // opens one (see line.mjs).
  let selfOpen
  const reach = (host, p) =>
    new Promise((done) => {
      const req = http.get({ host, port: p, path: '/pose', timeout: 1500 }, (r) => {
        r.resume()
        done(r.statusCode === 200)
      })
      req.on('timeout', () => req.destroy())
      req.on('error', () => done(false))
    })
  // A closed node can call out but cannot accept /space. Ask on its next
  // signed introduction only while a visitor is actually waiting.
  const waiting = new Map()
  async function admit(buffer, address) {
    if (--allowance < 0 || buffer.length > HELLO) return null
    const msg = JSON.parse(buffer.toString('utf8'))
    if (
      !encode(msg).equals(buffer) ||
      msg.type !== 'hello' ||
      msg.channel !== channel ||
      msg.to !== key ||
      msg.key === key ||
      msg.key !== msg.beacon?.key ||
      !Number.isInteger(msg.port) ||
      msg.port < 1024 ||
      msg.port > 65535 ||
      !Number.isSafeInteger(msg.time) ||
      Math.abs(Date.now() - msg.time) > CLOCK ||
      !validSignature(msg)
    ) {
      fail('hello')
      return null
    }
    const why = checkBeacon(msg.beacon, high)
    if (why) {
      fail(why)
      return null
    }
    if (
      msg.space !== undefined &&
      (typeof msg.space !== 'string' ||
        digest(Buffer.from(msg.space)) !== msg.beacon.facade.space?.hash)
    ) {
      fail('space')
      return null
    }
    const old = active.get(msg.key)
    if ((!old && active.size >= 256) || (!high.has(msg.key) && high.size >= 2048)) {
      fail('capacity')
      return null
    }
    const open = await reach(address, msg.port)
    if (open) {
      lines?.drop(msg.key, false)
      return { reachable: true }
    } // the normal way finds it
    const peer = {
      beacon: msg.beacon,
      address,
      port: msg.port,
      open: false,
      space: msg.space,
      here: msg.here === true,
      ...(lines?.has(msg.key) && { line: true }),
    }
    high.set(msg.key, {
      seq: msg.beacon.seq,
      hash: digest(encode(msg.beacon)),
      until: Date.parse(msg.beacon.expires),
    })
    active.set(msg.key, { peer, seen: performance.now() })
    home?.peer(msg.key, msg.home)
    if (
      !old ||
      old.peer.beacon.seq !== msg.beacon.seq ||
      old.peer.open !== false ||
      old.peer.by ||
      old.peer.here !== peer.here
    )
      notify(old ? 'change' : 'come', peer)
    const requests = waiting.get(msg.key)
    if (requests && msg.space !== undefined) for (const done of [...requests]) done(msg.space)
    return {
      reachable: false,
      ...(lines && { line: 1 }),
      ...(requests?.size && { wantSpace: msg.beacon.facade.space?.hash }),
    }
  }
  function introduce() {
    if (!current().visible) return
    for (const { peer } of [...active.values()].slice(0, 16)) if (peer.open !== false) hello(peer)
  }
  function hello(peer, reply = false) {
    const offer = current()
    if (!offer.visible || active.get(peer.beacon.key)?.peer !== peer) return
    const packet = direct({
      type: 'hello',
      to: peer.beacon.key,
      time: Date.now(),
      beacon: offer.beacon,
      ...(reply && offer.space ? { space: offer.space } : {}),
      ...sign(),
    })
    const req = http.request(
      {
        host: peer.address,
        port: peer.port,
        path: '/hello',
        method: 'POST',
        timeout: 4000,
        headers: { 'Content-Type': 'application/json', 'Content-Length': packet.length },
      },
      async (res) => {
        try {
          let text = ''
          for await (const part of res) if ((text += part).length > 200) return
          const { reachable, wantSpace, line } = JSON.parse(text)
          if (
            !reply &&
            reachable === false &&
            wantSpace &&
            wantSpace === current().beacon.facade.space?.hash
          )
            hello(peer, true)
          if (typeof reachable === 'boolean' && reachable !== selfOpen)
            notify('self', { open: (selfOpen = reachable) })
          if (reachable === false && line === 1) lines?.call(peer)
        } catch {}
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => {})
    req.end(packet)
  }
  // Two unreachable nodes never hear each other. A node that met them forwards their signed cards
  // for as long as they keep introducing themselves to it. Only directly met cards are forwarded: a
  // card travels one hop, so no node survives on hearsay.
  const met = () =>
    [...active.values()]
      .filter((a) => a.peer.open === false && !a.peer.by)
      .slice(0, 64)
      .map((a) => ({
        beacon: a.peer.beacon,
        here: a.peer.here,
        ...(a.peer.line && { line: true }),
        ago: Math.floor(performance.now() - a.seen),
      }))
  function said(id, signal) {
    const p = active.get(id)?.peer
    if (p?.open !== false || p.by || signal?.aborted || !p.beacon.facade.space?.hash) return
    if (p.space !== undefined) return p.space
    if (!waiting.has(id) && waiting.size >= 64) return
    const requests = waiting.get(id) ?? new Set()
    if (requests.size >= 8) return
    waiting.set(id, requests)
    return new Promise((resolve) => {
      const cancel = () => done()
      const timer = setTimeout(cancel, 11000)
      function done(space) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        requests.delete(done)
        if (!requests.size) waiting.delete(id)
        resolve(space)
      }
      signal?.addEventListener('abort', cancel, { once: true })
      requests.add(done)
    })
  }
  const cards = ({ address, port }) =>
    new Promise((done) => {
      const req = http.get({ host: address, port, path: '/met', timeout: 3000 }, async (res) => {
        try {
          if (res.statusCode !== 200) {
            res.resume()
            return done([])
          }
          const parts = []
          let length = 0
          for await (const part of res) {
            if ((length += part.length) > 400_000) {
              req.destroy()
              return done([])
            }
            parts.push(part)
          }
          const list = JSON.parse(Buffer.concat(parts).toString('utf8'))
          done(Array.isArray(list) ? list.slice(0, 64) : [])
        } catch {
          done([])
        }
      })
      req.on('timeout', () => req.destroy())
      req.on('error', () => done([]))
    })
  async function ask() {
    for (const { peer } of [...active.values()].filter((a) => a.peer.open !== false).slice(0, 8)) {
      for (const { beacon: b, ago, here: there, line } of await cards(peer))
        try {
          if (b?.key === key || !Number.isFinite(ago) || ago < 0 || ago >= 30_000) continue
          const old = active.get(b?.key)
          if (old && !old.peer.by) continue // known at first hand
          const why = checkBeacon(b, high)
          if (why) {
            fail(why)
            continue
          }
          if ((!old && active.size >= 256) || (!high.has(b.key) && high.size >= 2048)) {
            fail('capacity')
            continue
          }
          const way =
            old && active.has(old.peer.by)
              ? old.peer
              : { address: peer.address, port: peer.port, by: peer.beacon.key }
          const next = {
            beacon: b,
            address: way.address,
            port: way.port,
            open: false,
            by: way.by,
            here: there === true,
            ...((way.by === peer.beacon.key ? line === true : old.peer.line) && { line: true }),
          }
          high.set(b.key, { seq: b.seq, hash: digest(encode(b)), until: Date.parse(b.expires) })
          active.set(b.key, {
            peer: next,
            seen: Math.max(old?.seen ?? -Infinity, performance.now() - ago),
          })
          if (
            !old ||
            old.peer.beacon.seq !== b.seq ||
            old.peer.by !== next.by ||
            old.peer.here !== next.here ||
            old.peer.line !== next.line
          )
            notify(old ? 'change' : 'come', next)
        } catch {
          fail('format')
        }
    }
  }
  let near
  function soon() {
    near ??= setTimeout(() => {
      near = undefined
      introduce()
      setTimeout(ask, 700)
    }, 300)
  } // a new node, or new information to report
  if (!alone) {
    setTimeout(introduce, 1500)
    setInterval(introduce, 8000)
    setInterval(ask, 5000)
  }

  for (const type of alone ? [] : only ? ['udp4'] : ['udp4', 'udp6']) {
    const result = (stats[type] = { joined: 0, calls: 0, replies: 0, errors: 0 })
    const incoming = dgram.createSocket({ type, reuseAddr: true, ipv6Only: type === 'udp6' })
    const outgoing = dgram.createSocket({ type, ipv6Only: type === 'udp6' })
    const issue = (error) => {
      if (!error) return
      result.errors++
      result.lastError = error.code ?? error.message
    }
    incoming.on('error', issue)
    outgoing.on('error', issue)
    try {
      // Isolated integration tests use an explicit list of local core ports.
      // No multicast group, ephemeral UDP listener or shared discovery port.
      if (only && channel !== 'cyberspace-n0' && process.env.N0_TEST_UDP) {
        const peers = process.env.N0_TEST_UDP.split(',').map(Number)
        const allowed = (n) => Number.isInteger(n) && n >= 17000 && n < 17999
        if (!allowed(port) || !peers.every(allowed) || peers.length > 16)
          throw Error('Expected test ports')
        await bind(incoming, port, only)
        await bind(outgoing, port + 1, only)
        result.replyPort = port + 1
        const radio = {
          type,
          stats: result,
          unicast(packet, src) {
            outgoing.send(packet, src.port, only, issue)
          },
          async broadcast(packet) {
            for (const target of peers)
              if (target !== port) outgoing.send(packet, target, only, issue)
          },
        }
        for (const socket of [incoming, outgoing])
          socket.on('message', (buf, src) => {
            if (src.address === only && peers.includes(src.port - 1))
              receive(buf, src, radio, socket === incoming)
          })
        radios.push(radio)
        continue
      }
      await bind(incoming, PORT, only)
      // TCP and UDP have distinct port reservations, notably on Windows.
      // The signed envelope advertises HTTP. Let the OS choose a UDP port.
      await bind(outgoing, 0, only)
      result.replyPort = outgoing.address().port
      outgoing.setMulticastLoopback(true)
      if (type === 'udp4') outgoing.setMulticastTTL(1)
      const members = []
      for (const iface of new Set(interfaces[type])) {
        try {
          incoming.addMembership(groups[type], iface)
          members.push(iface)
          result.joined++
        } catch (error) {
          issue(error)
        }
      }
      if (!members.length) throw new Error('No multicast membership')
      const radio = {
        type,
        stats: result,
        unicast(packet, { address, port }) {
          outgoing.send(packet, port, address, issue)
        },
        async broadcast(packet) {
          for (const iface of members) {
            try {
              outgoing.setMulticastInterface(iface)
              const zone = type === 'udp6' ? iface.slice(2) : ''
              // dgram resolves even numeric destinations asynchronously.
              // Finish the send before selecting another interface.
              await new Promise((done) =>
                outgoing.send(packet, PORT, groups[type] + zone, (error) => {
                  issue(error)
                  done()
                }),
              )
            } catch (error) {
              issue(error)
            }
          }
        },
      }
      incoming.on('message', (buf, src) => receive(buf, src, radio, true))
      outgoing.on('message', (buf, src) => receive(buf, src, radio, false))
      radios.push(radio)
    } catch (error) {
      issue(error)
      incoming.close()
      outgoing.close()
    }
  }
  if (!radios.length && !alone)
    console.error('No way to call into the home network: ' + JSON.stringify(stats))
  setInterval(() => {
    allowance = 256
  }, 1000)
  setInterval(() => {
    const now = performance.now()
    for (const [nonce, c] of challenges) if (now >= c.deadline) challenges.delete(nonce)
    for (const [id, { peer, seen }] of active) {
      if (now - seen >= 30_000 || Date.parse(peer.beacon.expires) <= Date.now()) {
        active.delete(id)
        home?.peer(id, null)
        lines?.drop(id)
        notify('go', { ...peer, silentMs: Math.floor(now - seen) })
      }
    }
    for (const [id, item] of high) if (item.until <= Date.now()) high.delete(id)
  }, 100)
  setInterval(call, 3000 + Math.floor(Math.random() * 500))
  call()
  const peer = (id) => active.get(id)?.peer
  function mark(id, line) {
    // The line to an unreachable node has appeared or gone.
    const known = peer(id)
    if (!known || known.by || !!known.line === line) return
    const next = { ...known } // a new object, so holders of the old one can detect the change
    if (line) next.line = true
    else delete next.line
    active.get(id).peer = next
    notify('change', next)
  }
  return {
    withdraw(proof) {
      if (current().visible) return
      if (proof?.key === key && verified(proof)) lastProof = proof
      call(current().beacon.seq)
    },
    prompt() {
      prompt()
      if (selfOpen !== true && !alone) soon()
    },
    admit,
    met,
    said,
    peer,
    mark,
    snapshot: () => ({
      self: { open: selfOpen },
      peers: Array.from(active.values(), (a) => a.peer),
      rejected,
      stats,
    }),
  }
}
