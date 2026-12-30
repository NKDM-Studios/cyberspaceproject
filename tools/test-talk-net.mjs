// Talk over the network: in-memory owners, real loopback HTTP and a real CSNS point. No
// application profile, key files, discovery, OS multicast, external network or stored messages.
import assert from 'node:assert/strict'
import http from 'node:http'
import { EventEmitter, once } from 'node:events'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { talkNetwork, verifyTalk } from '../src/node/net/talk.mjs'
import { keyId, publication, signed } from '../src/node/net/protocol.mjs'
import { digest } from '../src/node/net/hash.mjs'
import { connect } from '../src/node/csns/client.mjs'
import { startPoint } from '../src/node/csns/meet.mjs'

const key = () => generateKeyPairSync('ed25519').privateKey
const host = '127.0.0.1',
  wire = [],
  packets = [],
  closing = []
const marker = 'Private-' + randomUUID()
const body = { kind: 'note', text: marker, room: 'central/3-042' }
const owner = (privateKey, name) => {
  const bytes = Buffer.from('<node name="' + name + '"/>')
  return publication({ privateKey, next: () => 1 }, name, {}, { bytes, hash: digest(bytes) })
}

function actor(name, port) {
  const privateKey = key(),
    pub = owner(privateKey, name)
  const ipc = Object.assign(new EventEmitter(), { connected: true })
  const peer = { beacon: pub.beacon, address: host, port }
  const a = {
    privateKey,
    key: keyId(privateKey),
    pub,
    ipc,
    peer,
    received: [],
    peers: [],
    allow: true,
  }
  const current = () => a.pub,
    home = () => ({ peers: a.peers })
  const adapter = (a.adapter = talkNetwork({
    privateKey,
    current,
    home,
    point: () => a.point,
    ipc,
  }))
  ipc.send = (item, done) => {
    if (item.type === 'talk-receive') {
      a.received.push(structuredClone(item))
      setImmediate(() => ipc.emit('message', { type: 'talk-ack', id: item.id, ok: a.allow }))
    } else ipc.emit('result', item)
    done()
  }
  a.send = async (target, content = body, id = randomUUID()) => {
    const outcome = once(ipc, 'result', { signal: AbortSignal.timeout(10_000) })
    ipc.emit('message', { type: 'talk-send', id, to: target.key, body: content })
    const [result] = await outcome
    assert.equal(result.type, 'talk-sent')
    assert.equal(result.id, id)
    return result
  }
  a.open = async () => {
    const server = http.createServer((req, res) => {
      req.on('data', (d) => wire.push(d.toString()))
      const send = (status, bytes = Buffer.alloc(0)) => {
        wire.push(bytes.toString())
        res.writeHead(status).end(bytes)
      }
      adapter.incoming(req, send).catch(() => send(400))
    })
    await once(server.listen(port, host), 'listening')
    closing.unshift(() => {
      server.closeAllConnections()
      server.close()
    })
  }
  a.join = (p) => {
    a.point = connect({ points: [p], privateKey, current, home, receiveTalk: adapter.receiveTalk })
    closing.unshift(() => a.point.stop())
  }
  return a
}

async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return
    await wait(50)
  }
  throw Error('Timed out waiting for the local meeting point')
}
function inspect(src, dest, via) {
  const item = dest.received.at(-1)
  assert.equal(item.from, src.key)
  assert.equal(item.via, via)
  assert.deepEqual(item.body, body)
  assert.ok(verifyTalk(item.proof, body, src.key, dest.key))
  assert.ok(
    verifyTalk(
      item.proof,
      { text: body.text, room: body.room, kind: body.kind },
      src.key,
      dest.key,
    ),
  )
  assert.ok(!verifyTalk(item.proof, { ...body, text: 'changed' }, src.key, dest.key))
  assert.ok(!verifyTalk(item.proof, body, src.key, src.key))
  assert.ok(!verifyTalk(item.proof, body, dest.key, src.key))
  for (const [k, v] of Object.entries({
    v: 2,
    type: 'other',
    id: randomUUID(),
    time: 1,
    hash: 'changed',
    sig: '',
    key: dest.key,
    to: src.key,
    extra: 1,
  })) {
    assert.ok(!verifyTalk({ ...item.proof, [k]: v }, body, src.key, dest.key))
  }
}

try {
  const a = actor('A', 17840),
    b = actor('B', 17850)
  a.peers = [b.peer]
  b.peers = [a.peer]
  await a.open()
  await b.open()
  const id = randomUUID()
  assert.deepEqual(await a.send(b, body, id), { type: 'talk-sent', id, ok: true, via: 'lan' })
  inspect(a, b, 'lan')
  assert.equal((await a.send(b, body, id)).ok, false)
  assert.equal(b.received.length, 1)
  b.allow = false
  assert.equal((await a.send(b)).ok, false)
  b.allow = true
  b.pub.visible = false
  assert.equal((await a.send(b)).ok, false)
  assert.equal((await b.send(a)).ok, false)
  b.pub.visible = true
  assert.equal((await a.send(a)).ok, false)
  assert.equal((await a.send(b, { text: 'x'.repeat(40_001) })).ok, false)
  assert.equal((await a.send(b, body, 'bad-id')).ok, false)
  assert.equal(b.received.length, 2)
  assert.ok(wire.length >= 12 && !wire.join('').includes(marker))
  assert.ok(wire.some((m) => m.includes('csns-offer')) && wire.some((m) => m.includes('secure')))
  assert.equal(
    (
      await fetch('http://127.0.0.1:17850/talk', {
        method: 'POST',
        headers: { origin: 'http://127.0.0.1:17850', 'content-type': 'application/octet-stream' },
        body: '{}',
      })
    ).status,
    403,
  )
  console.log(
    'PASS LAN, signed notes, encrypted receipts, altered proofs, replay, owner denial, hidden nodes, size and origin bounds',
  )

  // Remove the LAN routes. The receiver starts without a local directory sample, so that the
  // incoming encrypted message triggers a lookup.
  a.peers = []
  b.peers = []
  const point = await startPoint({
    port: 17860,
    privateKey: key(),
    observe: (frame) => packets.push(frame),
  })
  closing.unshift(() => point.stop())
  a.join(point.info)
  b.join(point.info)
  await until(() => a.point.snapshot().via.length && b.point.snapshot().via.length)
  await a.point.lookup(b.key)
  const peer = b.point,
    previous = b.point.snapshot
  let lookups = 0
  b.point = {
    snapshot: () => (lookups ? previous() : { peers: [] }),
    async lookup(query) {
      lookups++
      return peer.lookup(query)
    },
    talk: peer.talk,
    stop: peer.stop,
  }
  const sent = await a.send(b)
  assert.ok(sent.ok)
  assert.equal(sent.via, 'point')
  inspect(a, b, 'point')
  assert.equal(lookups, 1)
  assert.ok((await b.send(a)).ok)
  inspect(b, a, 'point')
  const last = b.received.at(-1)
  assert.equal(await b.adapter.receiveTalk(a.key, last), false)
  const { sig, ...claims } = last.proof
  const stale = signed({ ...claims, time: Date.now() - 180_000, id: randomUUID() }, a.privateKey)
  assert.ok(verifyTalk(stale, body, a.key, b.key)) // Valid at rest, too old for a new delivery.
  assert.equal(await b.adapter.receiveTalk(a.key, { body, proof: stale }), false)
  assert.equal(
    await b.adapter.receiveTalk(a.key, { body: { ...body, text: 'changed' }, proof: last.proof }),
    false,
  )
  b.allow = false
  assert.equal((await a.send(b)).ok, false)
  assert.ok(packets.length >= 12 && !packets.join('').includes(marker))
  assert.ok(packets.some((m) => m.includes('secure')) && !packets.some((m) => m.includes('/talk')))
  console.log(
    'PASS CSNS, reply after reverse lookup, exclusive recipient, stale and altered messages rejected,',
    packets.length,
    'relay frames without message or path',
  )
} finally {
  for (const close of closing) await close()
}
