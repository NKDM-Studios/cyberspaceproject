// Test-only subprocesses, controlled through the private fork pipe, not over HTTP. No keys are
// written to disk, there is no multicast, and the network supplies no node addresses.
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { startPoint as nodePoint } from '../../src/node/csns/meet.mjs'
import { adapterPoint } from './adapter.mjs'
import { connect } from '../../src/node/csns/client.mjs'
import { keyId, signed, digest } from '../../src/node/csns/cards.mjs'

const label = process.argv[2]
const privateKey = generateKeyPairSync('ed25519').privateKey
const key = keyId(privateKey)
function keepAlive(handlers) {
  process.on('disconnect', () => process.exit(0))
  process.on('message', async ({ id, cmd, args }) => {
    try {
      const result = await handlers[cmd](...args)
      process.send({ id, result })
    } catch (e) {
      process.send({ id, error: e.stack })
    }
  })
}
if (label === 'point') {
  const count = { clear: 0, sealed: 0, handshake: 0 }
  const mode = process.argv[4],
    port = Number(process.argv[3])
  if (mode && (!Number.isInteger(port) || port < 17488 || port > 17489))
    throw Error('Test port required')
  const startPoint = mode === 'worker' ? await adapterPoint() : nodePoint
  const hub = await startPoint({
    privateKey,
    ...(mode ? { port, distributed: true } : {}),
    observe: (body) => {
      if (
        body.includes('CSNS_PUBLIC_SENTINEL') ||
        body.includes('/space') ||
        body.includes('/facade.glb') ||
        body.includes('/pose')
      )
        count.clear++
      try {
        const msg = JSON.parse(body)
        if (
          msg.type === 'secure' &&
          Object.keys(msg).sort().join(',') === 'data,id,type' &&
          /^[A-Za-z0-9_-]+$/.test(msg.data)
        )
          count.sealed++
        else if (msg.type === 'csns-offer' || msg.type === 'csns-answer') count.handshake++
      } catch {}
    },
  })
  keepAlive({
    point: (p, passive) => hub.addPeer(p, passive),
    status: hub.status,
    view: () => count,
    traffic: hub.traffic,
    memory: () => Math.round(process.memoryUsage.rss() / 1048576),
  })
  process.send({ ready: hub.info })
} else {
  let seq = 1,
    active = true,
    p,
    local = []
  const file = label === 'E' ? randomBytes(3_000_000) : null
  if (file) {
    const bodyStart = 256
    const json = JSON.stringify({
      asset: { version: '2.0', generator: 'CSNS_PUBLIC_SENTINEL' },
      buffers: [{ byteLength: file.length - bodyStart }],
    })
    file.write('glTF')
    file.writeUInt32LE(2, 4)
    file.writeUInt32LE(file.length, 8)
    file.writeUInt32LE(bodyStart - 28, 12)
    file.write('JSON', 16)
    file.write(json.padEnd(bodyStart - 28), 20)
    file.writeUInt32LE(file.length - bodyStart, bodyStart - 8)
    file.write('BIN\0', bodyStart - 4)
  }
  const asset = file ? { bytes: file.length, hash: digest(file) } : null
  function publish() {
    const space = '<node name="' + label + '" line="CSNS_PUBLIC_SENTINEL ' + seq + '"/>'
    const facade = {
      icon: 'node',
      space: { bytes: Buffer.byteLength(space), hash: digest(Buffer.from(space)) },
    }
    if (asset) facade.full = asset
    const beacon = signed(
      {
        v: 0,
        key,
        seq,
        names: [],
        title: label,
        line: '',
        tags: ['node', label],
        color: '#2e82b1',
        size: 1,
        hubs: [],
        radius: 20,
        facade,
        gate: 'open',
        doors: [],
        expires: new Date(Date.now() + 300_000).toISOString(),
      },
      privateKey,
    )
    return { visible: active, beacon, space }
  }
  let pub = publish()
  const events = [],
    poses = []
  const notify = (type, data) => {
    if (type === 'pose')
      poses.push({ id: data.id, at: Date.now(), position: data.position, from: data.from })
    else events.push([type, data.beacon.title])
  }
  const summary = () => ({
    peers: p.snapshot().peers.map((n) => [n.beacon.title, n.beacon.seq, n.via ?? 'LAN']),
    via: p.snapshot().via,
    events,
    poses,
  })
  keepAlive({
    open: (points) => {
      p?.stop()
      p = connect({
        points,
        privateKey,
        current: () => pub,
        publicFile: (path) => (path === '/facade.glb' ? file : null),
        notify,
        home: () => local,
      })
    },
    snapshot: summary,
    set: (visible) => {
      active = visible
      seq++
      pub = publish()
      p.prompt()
    },
    lan: (beacon) => {
      local = beacon ? [{ beacon, address: '127.0.0.1', port: 0 }] : []
      p.prompt()
    },
    lookup: async (address) => (await p.lookup(address))?.key,
    get: async (other, path) => (await p.request(other, path)).toString(),
    fetch: async (other, trigger) => {
      let offset = 0,
        chunks = 0
      const result = await p.request(other, '/facade.glb', {
        onChunk: (chunk, end) => {
          if (offset + chunk.length !== end) throw Error('Discontinuous stream')
          offset = end
          if (++chunks === 3 && trigger) process.send({ event: 'chunk', offset })
        },
      })
      return { offset, chunks, hash: digest(result) }
    },
    pose: async (other, id, at) => {
      await p.request(other, '/pose', {
        body: { id, position: [at % 1000000, 2, 3], direction: [0, 0, 1] },
      })
    },
    stop: () => p.stop(),
  })
  process.send({ ready: { key, asset } })
}
