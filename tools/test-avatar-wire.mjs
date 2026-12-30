// Avatar transfer over a real loopback LAN and meeting point, with in-memory test identities
// and a substitute avatar store. No discovery, external network or profile.
import assert from 'node:assert/strict'
import http from 'node:http'
import { EventEmitter, once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { keyId, publication, signed, encode } from '../src/node/net/protocol.mjs'
import { talkNetwork, verifyTalk } from '../src/node/net/talk.mjs'
import { digest } from '../src/node/net/hash.mjs'
import { addressOf } from '../src/node/csns/cards.mjs'
import { connect } from '../src/node/csns/client.mjs'
import { startPoint } from '../src/node/csns/meet.mjs'
import { attachTalk, talk } from '../src/node/talk.mjs'

const root = process.argv[2]
assert.ok(root && isAbsolute(root), 'Supply an absolute scratch directory')
const dir = mkdtempSync(join(root, 'avatar-wire-'))
const host = '127.0.0.1',
  fresh = () => generateKeyPairSync('ed25519').privateKey
const hash = (b) => createHash('sha256').update(b).digest('hex')
const bytes = Buffer.from('<avatar name="UnitExample"><ball color="#76bacc"/></avatar>')
const full = Buffer.from(
  bytes.toString().replace('</avatar>', ' '.repeat(16384 - bytes.length) + '</avatar>'),
)
const meta = (b) => (b ? { hash: hash(b), size: b.length } : { hash: null, size: 0 })
const pulse = (place = 'central') => ({
  action: 'presence',
  place,
  avatar: 'vwire',
  position: [1, 2, 3],
  direction: [0, 0, -1],
})
const until = async (fn) => {
  for (let i = 0; i < 200; i++) {
    if (fn()) return
    await wait(10)
  }
  throw Error('Local test timed out')
}
const traffic = [],
  relay = [],
  closing = [],
  nodes = new Map()
function terminal(title, port) {
  const privateKey = fresh(),
    key = keyId(privateKey),
    current = () => pub
  const space = Buffer.from('<node name="' + title + '"/>')
  const pub = publication(
    { privateKey, next: () => 1 },
    title,
    {},
    { bytes: space, hash: digest(space) },
  )
  nodes.set(key, { title, address: addressOf(key) })
  const core = Object.assign(new EventEmitter(), { connected: true })
  const ipc = Object.assign(new EventEmitter(), { connected: true })
  const t = {
    key,
    peer: { beacon: pub.beacon, address: host, port },
    routes: [],
    reads: 0,
    asset: null,
    arrivals: [],
  }
  const home = () => ({ peers: t.routes })
  const network = talkNetwork({ privateKey, current, home, point: () => t.point, ipc })
  for (const [a, b] of [
    [core, ipc],
    [ipc, core],
  ])
    a.send = (m, done) => {
      if (m.type === 'talk-receive') t.arrivals.push({ kind: m.body.kind, via: m.via })
      queueMicrotask(() => b.emit('message', structuredClone(m)))
      done()
    }
  t.api = attachTalk(core, {
    dir,
    nodes,
    self: () => key,
    visible: () => true,
    verify: verifyTalk,
    model: () => meta(t.asset),
    activeAvatar: (h) => {
      t.reads++
      return t.asset && hash(t.asset) === h ? t.asset : null
    },
  })
  closing.push(() => core.emit('exit'))
  t.open = async () => {
    const server = http.createServer((req, res) => {
      req.on('data', (d) => traffic.push(d.toString()))
      const send = (status, body = Buffer.alloc(0)) => {
        traffic.push(body.toString())
        res.writeHead(status).end(body)
      }
      if (req.url !== '/talk' || req.method !== 'POST') return send(404)
      network.incoming(req, send).catch(() => send(400))
    })
    await once(server.listen(port, host), 'listening')
    closing.push(() => {
      server.closeAllConnections()
      server.close()
    })
  }
  t.join = (point) => {
    t.routes = []
    t.point = connect({
      points: [point],
      privateKey,
      current,
      home,
      receiveTalk: network.receiveTalk,
    })
    closing.push(() => t.point.stop())
  }
  return t
}
try {
  const a = terminal('Sender', 17657),
    b = terminal('Reader', 17658)
  a.routes = [b.peer]
  b.routes = [a.peer]
  await a.open()
  await b.open()
  await Promise.all([a.api.act(pulse()), b.api.act(pulse())])
  await until(() => a.api.state().visitors.length && b.api.state().visitors.length)
  async function change(asset, via) {
    const start = performance.now()
    const old = a.asset
    a.asset = asset
    a.api.modelChanged()
    await until(() => b.api.state().visitors[0]?.model.hash === meta(asset).hash)
    if (old) assert.equal(b.api.mayFetch(a.key, hash(old)), false)
    if (!asset) return
    const h = hash(asset),
      pending = b.api.fetchAvatar(a.key, h)
    assert.equal(b.api.fetchAvatar(a.key, h), pending)
    assert.deepEqual(await pending, asset)
    const elapsed = Math.round(performance.now() - start)
    assert.ok(elapsed < 2000, 'offer and encrypted transfer within two seconds')
    assert.ok(b.arrivals.some((m) => m.kind === 'avatar-chunk' && m.via === via))
    const local = JSON.stringify(b.api.state())
    assert.ok(!local.includes('UnitExample') && !local.includes('avatar-chunk'))
    console.log('PASS', via, asset.length, 'bytes, activation to verified buffer ms', elapsed)
  }
  await change(bytes, 'lan')
  await change(full, 'lan')
  assert.equal(a.reads, 2)
  await change(null, 'lan')
  await assert.rejects(b.api.fetchAvatar(a.key, hash(full)))
  assert.equal(
    (await b.api.act({ action: 'avatar-get', hash: hash(bytes), to: a.key })).error,
    'invalid',
  )

  const point = await startPoint({
    port: 17659,
    privateKey: fresh(),
    observe: (m) => relay.push(m),
  })
  closing.push(() => point.stop())
  a.join(point.info)
  b.join(point.info)
  await until(() => a.point.snapshot().via.length && b.point.snapshot().via.length)
  await a.point.lookup(b.key)
  await b.point.lookup(a.key)
  await change(full, 'point')
  for (const frames of [traffic, relay]) {
    const wire = frames.join('')
    assert.ok(wire.includes('secure'))
    for (const word of [
      'UnitExample',
      'avatar-chunk',
      'avatar-get',
      hash(bytes),
      hash(full),
      full.toString('base64url'),
    ])
      assert.ok(!wire.includes(word))
  }
  console.log(
    'PASS encrypted activation, replacement, withdrawal, coalescing, no path or payload on talk state or relay',
  )
} finally {
  for (const close of closing.reverse()) close()
}

// Deterministic tests of room, consent, size, hash and deadline, with real signatures and a
// deliberately held reply, entirely inside this process.
let clock = Date.now(),
  visible = true,
  reads = 0,
  served = bytes
const owners = Array.from({ length: 4 }, fresh),
  keys = owners.map(keyId)
const known = new Map(keys.map((k, i) => [k, { title: 'Unit ' + i, address: addressOf(k) }]))
const code = createHash('sha256').update('near/1/central').digest('base64url')
const proof = (from, to, b) =>
  signed(
    {
      v: 1,
      type: 'n0-talk',
      key: keys[from],
      to: keys[to],
      id: randomUUID(),
      time: clock,
      hash: digest(encode(b)),
    },
    owners[from],
  )
const sent = [],
  local = talk({
    dir,
    nodes: known,
    self: () => keys[0],
    visible: () => visible,
    now: () => clock,
    verify: verifyTalk,
    model: () => meta(bytes),
    activeAvatar: (h) => {
      reads++
      assert.equal(h, hash(bytes))
      return served
    },
    send: async (to, b) => {
      sent.push(b)
      return true
    },
  })
const intro = (i, asset = bytes) => ({
  kind: 'presence',
  code,
  avatar: 'vwire',
  card: {
    name: known.get(keys[i]).title,
    address: addressOf(keys[i]),
    ...meta(asset),
  },
})
const deliver = (b, i = 1, signer = i) => local.receive(keys[i], b, proof(signer, 0, b))
const want = { kind: 'avatar-get', hash: hash(bytes), code, token: 'e'.repeat(32) }
const fetchOne = (i = 1) => local.fetchAvatar(keys[i], hash(bytes))
const denied = async () => {
  assert.equal(local.mayFetch(keys[1], hash(bytes)), false)
  await assert.rejects(fetchOne())
}
await denied()
await local.act(pulse())
await denied()
for (const i of [1, 2, 3]) assert.ok(deliver(intro(i), i))
for (const b of [
  { ...want, code: 'elsewhere' },
  { ...want, path: '/files/other' },
  { ...want, hash: '../other' },
  { ...want, hash: hash(full) },
  { ...want, token: 'bad' },
])
  assert.equal(deliver(b), false)
assert.equal(deliver(want, 1, 2), false)
assert.equal(reads, 0)
served = Buffer.alloc(bytes.length)
assert.equal(deliver(want), false)
assert.equal(reads, 1)
served = bytes
const first = fetchOne(),
  req = sent.at(-1),
  second = fetchOne(2)
await assert.rejects(fetchOne(3))
const chunk = { ...req, kind: 'avatar-chunk', offset: 0, data: bytes.toString('base64url') }
for (const b of [
  { ...chunk, offset: 1 },
  { ...chunk, token: '0'.repeat(32) },
  { ...chunk, data: chunk.data + '=' },
  { ...chunk, path: 'private' },
  { ...chunk, code: 'elsewhere' },
])
  assert.equal(deliver(b), false)
assert.equal(deliver(chunk, 2), false)
assert.equal(deliver(chunk, 1, 2), false)
assert.equal(deliver({ ...chunk, data: Buffer.alloc(bytes.length).toString('base64url') }), false)
await assert.rejects(first)
clock += 6001
local.state()
await assert.rejects(second)
clock += 5000
await local.act(pulse())
assert.ok(deliver(intro(1, Buffer.alloc(16385))))
assert.equal(local.mayFetch(keys[1], hash(Buffer.alloc(16385))), false)
assert.ok(deliver(intro(1)))
const withdrawn = fetchOne()
assert.ok(deliver(intro(1, null)))
await assert.rejects(withdrawn)
await denied()
assert.ok(deliver(intro(1)))
const moved = fetchOne()
await local.act(pulse('central/3-042'))
await assert.rejects(moved)
await denied()
await local.act(pulse())
assert.ok(deliver(intro(1)))
const ignored = fetchOne()
await local.act({ action: 'ignore', to: keys[1], value: true })
await assert.rejects(ignored)
await denied()
assert.equal(deliver(want), false)
await local.act({ action: 'ignore', to: keys[1], value: false })
await local.act({ action: 'mode', value: 'known' })
assert.equal(deliver(intro(1)), false)
await denied()
await local.act({ action: 'known', to: keys[1], value: true })
assert.ok(deliver(intro(1)))
assert.ok(local.mayFetch(keys[1], hash(bytes)))
visible = false
await denied()
visible = true
await local.act({ action: 'mode', value: 'quiet' })
await denied()
await local.act({ action: 'mode', value: 'all' })
await local.act(pulse())
assert.ok(deliver(intro(1)))
await local.act({ action: 'guest', value: true })
const count = sent.length
local.modelChanged()
assert.equal(sent.length, count)
assert.equal(deliver(want), false)
await denied()
console.log(
  'PASS room, privacy, two reads, timeout, withdrawal, peer, proof, fields, token, length, offset and hash checks',
)

// Simulate the future binary limit with an explicit opt-in. This tests the byte transport only,
// independent of the model parser and of rendering.
const large = Buffer.alloc(1048576, 71),
  pair = [],
  pairDir = mkdtempSync(join(root, 'avatar-parts-'))
let parts = 0
for (const i of [0, 1])
  pair.push(
    talk({
      dir: pairDir,
      nodes: new Map([...known].slice(0, 2)),
      self: () => keys[i],
      visible: () => true,
      verify: verifyTalk,
      now: () => clock,
      avatarLimit: 1048576,
      model: () => meta(i ? large : null),
      activeAvatar: (h) => (i && h === hash(large) ? large : null),
      send: async (to, b) => {
        if (b.kind === 'avatar-chunk') {
          parts++
          assert.ok(encode(b).length < 40000)
        }
        const j = 1 - i
        return to === keys[j] && pair[j].receive(keys[i], b, proof(i, j, b))
      },
    }),
  )
await pair[0].act(pulse())
await pair[1].act(pulse())
assert.deepEqual(await pair[0].fetchAvatar(keys[1], hash(large)), large)
assert.equal(parts, 43)
assert.ok((await pair[1].act({ action: 'chat', text: 'after transfer' })).ok)
const flood = { ...want, hash: hash(large) }
// An earlier read occupied one of the six slots per peer, even with a new token.
for (let i = 0; i < 5; i++) {
  const b = { ...flood, token: String(i).padStart(32, '0') }
  assert.ok(pair[1].receive(keys[0], b, proof(0, 1, b)))
  await wait(0)
}
assert.equal(pair[1].receive(keys[0], flood, proof(0, 1, flood)), false)
console.log(
  'PASS opt-in byte test 1 MiB, 43 sequential signed parts, chat budget unaffected, request flood refused',
)
