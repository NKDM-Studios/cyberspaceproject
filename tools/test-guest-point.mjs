// Standalone integration test of guests with real Node WebSockets, ephemeral in-memory
// identities and loopback only. No user directories, port discovery or files.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { startPoint, LIMIT } from '../src/node/csns/meet.mjs'
import { authentic, join, keyId, signed } from '../src/node/csns/cards.mjs'
import { dial } from '../src/node/csns/wire.mjs'

const guestOrigin = 'http://127.0.0.1:17840'
const privateKey = () => generateKeyPairSync('ed25519').privateKey
const wsSet = new Set(),
  active = new Set(),
  points = new Set()
const cases = []
async function until(label, read, ms = 8000) {
  const end = Date.now() + ms
  do {
    const reply = read()
    if (reply) return reply
    await wait(8)
  } while (Date.now() < end)
  throw Error('Timeout ' + label)
}
async function point(port, options = {}) {
  const p = await startPoint({ port, privateKey: privateKey(), ...options })
  points.add(p)
  return p
}
function take(list, type) {
  const i = list.findIndex((m) => m.type === type)
  if (i >= 0) return list.splice(i, 1)[0]
}
function beacon(sk, seq, gate = 'open') {
  return signed(
    {
      v: 0,
      key: keyId(sk),
      seq,
      names: [],
      title: 'Local ' + seq,
      line: '',
      tags: [],
      color: '#487b9a',
      size: 1,
      hubs: [],
      radius: 20,
      facade: { icon: 'node' },
      gate,
      doors: [],
      expires: new Date(Date.now() + 300000).toISOString(),
    },
    sk,
  )
}
async function register(p, publicGuest = true, sk = privateKey(), gate = 'open') {
  const line = await dial(p.info.url, LIMIT)
  active.add(line)
  const inbox = []
  const next = (type) => until(type, () => take(inbox, type))
  line.on('message', (m) => inbox.push(m))
  line.once('close', () => active.delete(line))
  const hello = await next('challenge')
  assert.ok(authentic(hello, p.info.key, LIMIT.handshake))
  const send = (seq, enabled = true) =>
    line.send(join(sk, beacon(sk, seq, gate), p.info.key, hello.nonce, undefined, enabled))
  send(1, publicGuest)
  await next('welcome')
  return { line, key: keyId(sk), sk, inbox, next, send }
}
function connect(p, { origin = guestOrigin, path = '/guest', ip } = {}) {
  const ws = new WebSocket(p.info.url.replace('http:', 'ws:') + path, {
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(ip ? { 'X-Real-IP': ip } : {}),
    },
  })
  wsSet.add(ws)
  const c = {
    ws,
    inbox: [],
    next: (type) => until(type, () => take(c.inbox, type)),
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
  }
  ws.onopen = () => (c.open = true)
  ws.onmessage = (e) => c.inbox.push(JSON.parse(e.data))
  ws.onclose = () => {
    c.closed = true
    wsSet.delete(ws)
  }
  ws.onerror = () => (c.failed = true)
  return c
}
async function fresh(p, options) {
  const c = connect(p, options)
  const hello = await c.next('challenge')
  assert.ok(authentic(hello, p.info.key, LIMIT.handshake))
  c.sk = privateKey()
  c.key = keyId(c.sk)
  c.request = { type: 'guest', key: c.key, nonce: hello.nonce, point: p.info.key }
  return c
}
async function guest(p, options) {
  const c = await fresh(p, options)
  c.signed = signed(c.request, c.sk)
  c.send(c.signed)
  c.cards = (await c.next('welcome')).cards
  assert.ok(c.cards.length <= 16)
  return c
}
async function rejected(label, c, handshake = false) {
  await until(label, () => c.closed || c.failed)
  if (handshake) assert.ok(!c.open)
  assert.ok(!c.inbox.some((m) => m.type === 'welcome' || m.type === 'guest'))
  cases.push(label)
}
async function badProof(p, label, build) {
  const c = await fresh(p)
  c.send(build(c))
  await rejected(label, c)
}
async function badPacket(p, label, msg) {
  const c = await guest(p)
  c.send(typeof msg === 'function' ? msg(c) : msg)
  await rejected(label, c)
}
const route = (to, body = 'opaque') => ({ type: 'guest', to, body })
const stop = (p) => {
  p.stop()
  points.delete(p)
}
try {
  const off = await point(17850)
  await rejected('off by default', connect(off), true)
  stop(off)
  for (const origin of [
    '',
    '*',
    'null',
    'https://local.invalid/',
    'http://local.invalid',
    'https://user@local.invalid',
    guestOrigin + '/path',
  ]) {
    await assert.rejects(startPoint({ port: 17850, guestOrigin: origin, privateKey: privateKey() }))
  }
  const p = await point(17851, { guestOrigin }),
    q = await point(17852)
  for (const [label, options] of [
    ['missing origin', { origin: null }],
    ['null origin', { origin: 'null' }],
    ['other port', { origin: 'http://127.0.0.1:17841' }],
    ['origin suffix', { origin: guestOrigin + '.invalid' }],
    ['wrong scheme', { origin: 'https://127.0.0.1:17840' }],
    ['path', { path: '/guest?x' }],
    ['browser on node path', { path: '/line' }],
  ])
    await rejected(label, connect(p, options), true)
  const a = await register(p),
    b = await register(p),
    old = await register(p, false),
    locked = await register(p, true, privateKey(), 'invited')
  const remote = await register(q)
  p.addPeer(q.info)
  q.addPeer(p.info)
  await until('two points', () => p.status().cards === 5 && q.status().cards === 5)
  const tab = await guest(p)
  assert.deepEqual(
    tab.cards.map((b) => b.key),
    [a.key, b.key],
  )
  assert.equal(p.status().registered, 4)
  assert.equal(p.status().cards, 5)
  assert.equal(q.status().registered, 1)
  assert.equal(p.status().guests, 1)
  assert.equal((await fetch(p.info.url + '/lookup?q=' + encodeURIComponent(tab.key))).status, 404)
  const payload = 'opaque / + _= ä'
  const initial = p.status().guestRefused
  assert.ok(a.line.send(route(tab.key, 'unsolicited')))
  await until('unsolicited reply refused', () => p.status().guestRefused > initial)
  assert.ok(!tab.inbox.some((m) => m.type === 'guest'))
  tab.send(route(a.key, payload))
  assert.deepEqual(await a.next('guest'), { ...route(a.key, payload), from: tab.key })
  b.line.send(route(tab.key, 'different node'))
  a.line.send(route(tab.key, 'accepted'))
  assert.deepEqual(await tab.next('guest'), { ...route(tab.key, 'accepted'), from: a.key })
  a.send(2)
  assert.equal((await tab.next('seen')).beacon.seq, 2)
  a.send(3, false)
  assert.equal((await tab.next('gone')).key, a.key)
  const revoked = p.status().guestRefused
  tab.send(route(a.key, 'already in flight'))
  await until('late guest packet dropped', () => p.status().guestRefused > revoked)
  a.send(4, true)
  assert.equal((await tab.next('seen')).beacon.key, a.key)
  const before = p.status().guestRefused
  a.line.send(route(tab.key, 'stale contact'))
  await until('stale contact refused', () => p.status().guestRefused > before)
  assert.ok(!tab.inbox.some((m) => m.type === 'guest'))
  console.log(
    'PASS direct opt-in, update, revoke, stale reply denied, peer and private cards excluded, guest not registered',
  )
  for (const [label, make] of [
    ['invalid signature', (c) => signed(c.request, privateKey())],
    ['unsigned', (c) => c.request],
    ['challenge replay', () => tab.signed],
    ['point substitution', (c) => signed({ ...c.request, point: q.info.key }, c.sk)],
    ['duplicate tab', (c) => signed({ ...c.request, key: tab.key }, tab.sk)],
    ['node key as tab', (c) => signed({ ...c.request, key: a.key }, a.sk)],
    ['spoofed tab field', (c) => signed({ ...c.request, from: a.key }, c.sk)],
    ['node join', (c) => join(c.sk, beacon(c.sk, 1), p.info.key, c.request.nonce)],
    ['bad role', (c) => signed({ ...c.request, type: 'federate' }, c.sk)],
    ['payload before proof', () => route(a.key)],
    [
      'duplicate field',
      (c) => JSON.stringify(signed(c.request, c.sk)).replace('{', '{"key":"ignored",'),
    ],
  ])
    await badProof(p, label, make)
  for (const [label, msg] of [
    ['overwrite from', { ...route(a.key), from: b.key }],
    ['node relay', { ...route(a.key), type: 'relay' }],
    ['subscribe', { type: 'watch', keys: [a.key] }],
    ['publish', { type: 'join' }],
    ['guest-to-guest', route(tab.key)],
    ['self', (c) => route(c.key)],
    ['remote node', route(remote.key)],
    ['legacy node', route(old.key)],
    ['locked node', route(locked.key)],
    ['non-string', route(a.key, { data: 'no' })],
    ['empty', route(a.key, '')],
    ['oversize', route(a.key, 'x'.repeat(64001))],
    ['utf8 limit', route(a.key, 'ä'.repeat(32001))],
    ['unexpected path', { ...route(a.key), url: 'local' }],
  ])
    await badPacket(p, label, msg)
  assert.ok(cases.length >= 20)
  assert.ok(!a.inbox.some((m) => m.type === 'guest') && !old.inbox.some((m) => m.type === 'guest'))
  assert.equal(p.status().registered, 4)
  a.line.send({ type: 'relay', to: old.key, body: 'node relay unaffected' })
  assert.equal((await old.next('relay')).body, 'node relay unaffected')
  console.log('PASS', cases.length, 'rejections:', cases.join(', '))

  const more = []
  for (let i = 0; i < 16; i++) more.push(await register(p))
  const last = await guest(p)
  assert.equal(last.cards.length, 16)
  assert.ok(!last.cards.some((c) => c.key === more.at(-1).key))
  a.line.close()
  assert.equal((await last.next('gone')).key, a.key)
  assert.equal((await last.next('seen')).beacon.key, more[14].key)
  const firstFromGuest = await guest(p)
  const becoming = await register(p, true, firstFromGuest.sk)
  await until('guest becomes regular node', () => firstFromGuest.closed)
  assert.ok(!becoming.line.ended)
  console.log('PASS 16-card cap, departure, refill, authenticated node supersedes tab')
  stop(p)
  stop(q)
  await until('first batch closed', () => active.size === 0 && wsSet.size === 0)

  const proxy = await point(17853, { guestOrigin, proxy: true })
  const ip = '127.0.0.3'
  await rejected('missing proxy address', connect(proxy), true)
  await rejected('malformed proxy address', connect(proxy, { ip: 'not-an-ip' }), true)
  await Promise.all(Array.from({ length: 24 }, () => guest(proxy, { ip })))
  await rejected('per-IP limit', connect(proxy, { ip }), true)
  await rejected('same IPv4-mapped address', connect(proxy, { ip: '::ffff:127.0.0.3' }), true)
  const another = await guest(proxy, { ip: '127.0.0.4' })
  assert.deepEqual(another.cards, [])
  assert.equal(proxy.status().guests, 25)
  stop(proxy)
  await until('proxy batch closed', () => wsSet.size === 0)
  console.log(
    'PASS proxy with replaced X-Real-IP, cap at 24 including mapped IPv4, next address admitted',
  )

  const load = await point(17854, { guestOrigin })
  const node = await register(load),
    pool = []
  for (let i = 0; i < 10; i++)
    pool.push(...(await Promise.all(Array.from({ length: 50 }, () => guest(load)))))
  assert.equal(load.status().guests, 500)
  assert.equal(load.status().lines, 1)
  assert.equal(load.status().registered, 1)
  assert.equal(load.status().cards, 1)
  assert.equal(new Set(pool.map((g) => g.key)).size, 500)
  assert.ok(
    pool.every((g) => g.cards.length === 1 && g.cards[0].key === node.key && g.ws.readyState === 1),
  )
  const received = new Set()
  node.line.on('message', (msg) => {
    if (msg.type !== 'guest') return
    received.add(msg.from)
    node.line.send(route(msg.from, msg.body))
  })
  // Stay within the ordinary node's budget of 500 messages/s, including its own join.
  for (const g of pool.slice(0, 250)) g.send(route(node.key))
  await until('250 round trips', () =>
    pool.slice(0, 250).every((g) => g.inbox.some((m) => m.type === 'guest')),
  )
  await wait(1050)
  for (const g of pool.slice(250)) g.send(route(node.key))
  await until('500 round trips', () => pool.every((g) => g.inbox.some((m) => m.type === 'guest')))
  assert.equal(received.size, 500)
  assert.equal(load.status().guestPassed, 1000)
  assert.equal(load.status().guests, 500)
  assert.equal(load.status().guestQueuedBytes, 0)
  assert.ok(
    pool.every((g) =>
      g.inbox.some((m) => m.from === node.key && m.to === g.key && m.body === 'opaque'),
    ),
  )
  console.log(
    'PASS 500 simultaneous WebSockets, 500 distinct signed guests, 1000 deliveries, 1 registered node, queue drained',
  )

  for (let i = 0; i < 150; i++) pool[0].send(route(node.key, 'burst'))
  pool[1].send(route(node.key, 'still fair'))
  await until('rate limit', () => pool[0].closed)
  await until('second guest', () => pool[1].inbox.some((m) => m.body === 'still fair'))
  assert.ok(load.status().guestBusy > 0)
  assert.equal(load.status().guests, 499)
  for (const g of pool.slice(1)) g.ws.close()
  await until('all guests removed', () => !load.status().guests && !load.status().guestPending)
  assert.equal(load.status().guestQueuedBytes, 0)
  console.log('PASS bounded burst, sender closed, other guest unaffected, all guests gone')
} finally {
  for (const socket of wsSet) if (socket.readyState === 1) socket.close()
  for (const p of points) p.stop()
  for (const line of active) line.close()
}
