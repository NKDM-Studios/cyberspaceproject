// Exercise discovery, public files and expiry with temporary network cores.
// The checkout test suite starts this script. Keep the fixtures off the normal discovery channel.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import dgram from 'node:dgram'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes, generateKeyPairSync } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { checkBeacon, encode, signed, keyId } from './protocol.mjs'
import { digest } from './hash.mjs'
import { facadeReader } from './files.mjs'

const root = path.resolve(import.meta.dirname, '../../../_temp')
fs.mkdirSync(root, { recursive: true })
const testDir = fs.mkdtempSync(path.join(root, 'net-'))
const channel = 'test-' + randomBytes(12).toString('hex')
const children = new Set()
const events = []
const channelEnv = {
  ...process.env,
  N0_CHANNEL: channel,
  N0_ONLY: 'loopback',
  N0_TEST_UDP: '17021,17025,17029,17033',
}
const now = () => performance.now()
const ms = (start) => (now() - start).toFixed(1) + ' ms'
function fixture(label) {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: label } }))
  const bytes = Buffer.alloc(20 + Math.ceil(json.length / 4) * 4, 32)
  bytes.write('glTF')
  bytes.writeUInt32LE(2, 4)
  bytes.writeUInt32LE(bytes.length, 8)
  bytes.writeUInt32LE(bytes.length - 20, 12)
  bytes.write('JSON', 16)
  json.copy(bytes, 20)
  return bytes
}
async function start(name, requestedPort) {
  const dir = path.join(testDir, name)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'facade.glb')
  if (fs.existsSync(file)) assert.equal(facadeReader(dir)().status, 200)
  fs.writeFileSync(file, fixture('initial'))
  const args = [path.join(import.meta.dirname, 'node.mjs'), '--name', name, '--dir', dir]
  args.push('--port', String(requestedPort ?? { A: 17021, B: 17025, C: 17029 }[name]))
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    env: channelEnv,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  const [data] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw new Error('Node ' + name + ' exited before startup')
    }),
  ])
  const { port, stats } = JSON.parse(data)
  return { name, child, file, port, stats, url: 'http://127.0.0.1:' + port }
}
async function read(node, route = '/peers.json') {
  const r = await fetch(node.url + route)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), null)
  // No web page may read the core: not through CORS, not as a browser on this computer, not through
  // its own host name.
  for (const headers of [
    { origin: 'https://web.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { host: 'web.invalid' },
  ]) {
    const status = await new Promise((resolve, reject) =>
      http
        .get(node.url + route, { headers }, (res) => {
          res.resume()
          resolve(res.statusCode)
        })
        .on('error', reject),
    )
    assert.equal(status, 403)
  }
  return r.json()
}
async function until(label, fn, timeout = 8000) {
  const t = now()
  do {
    if (await fn()) return
    await sleep(40)
  } while (now() - t < timeout)
  throw new Error('Timeout: ' + label)
}
const initial = now()
const rawStatus = (node, url) =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: node.port, path: url }, (res) => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on('error', reject)
  })
async function invalid(node, beacon, reason) {
  const prior = (await read(node)).rejected[reason] ?? 0
  const ipv4 = true
  const socket = dgram.createSocket(ipv4 ? 'udp4' : 'udp6')
  const dst = node.stats.udp4.replyPort
  socket.bind(17034, '127.0.0.1')
  await once(socket, 'listening')
  const packet = encode({
    channel,
    v: 0,
    key: beacon.key,
    port: node.port,
    nonce: '0'.repeat(32),
    type: 'reply',
    beacon,
  })
  try {
    await new Promise((resolve, reject) =>
      socket.send(packet, dst, ipv4 ? '127.0.0.1' : '::1', (error) =>
        error ? reject(error) : resolve(),
      ),
    )
    await until(reason, async () => (await read(node)).rejected[reason] > prior, 1500)
  } finally {
    socket.close()
  }
}
function checkFiles() {
  const blocked = path.join(testDir, 'blocked')
  fs.mkdirSync(blocked, { recursive: true })
  const outside = path.join(testDir, 'outside.glb')
  if (!fs.existsSync(outside)) fs.writeFileSync(outside, fixture('outside'), { flag: 'wx' })
  const link = path.join(blocked, 'facade.glb')
  if (!fs.existsSync(link)) fs.linkSync(outside, link)
  assert.equal(facadeReader(blocked)().status, 403)
  const alias = path.join(testDir, 'alias')
  if (!fs.existsSync(alias)) fs.symlinkSync(path.join(testDir, 'A'), alias, 'junction')
  assert.equal(facadeReader(alias)().status, 403)
  if (process.platform === 'win32') {
    const hidden = path.join(testDir, 'hidden')
    fs.mkdirSync(hidden, { recursive: true })
    const file = path.join(hidden, 'facade.glb')
    if (!fs.existsSync(file)) fs.writeFileSync(file, fixture('hidden'), { flag: 'wx' })
    assert.equal(fs.lstatSync(file).isFile(), true)
    assert.equal(fs.lstatSync(file).nlink, 1)
    const api = process.getBuiltinModule('node:ffi').dlopen('kernel32.dll', {
      SetFileAttributesW: { arguments: ['buffer', 'uint32'], return: 'int32' },
    })
    assert.ok(api.functions.SetFileAttributesW(Buffer.from(file + '\0', 'utf16le'), 2))
    assert.equal(facadeReader(hidden)().status, 403)
  }
}
const watchdog = setTimeout(() => {
  for (const c of children) c.kill()
  throw new Error('Probe timeout')
}, 60_000)
try {
  // Published BLAKE3 hash mode vectors, first 32 bytes, input byte i % 251.
  for (const [size, expected] of [
    [0, 'af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262'],
    [2049, '5f4d72f40d7a5f82b15ca2b2e44b1de3c2ef86c426c95c1af0b6879522563030'],
    [102400, 'bc3e3d41a1146b069abffad3c0d44860cf664390afce4d9661f7902e7943e085'],
  ])
    assert.equal(
      digest(Buffer.from(Array.from({ length: size }, (_, i) => i % 251))),
      'blake3:' + expected,
    )
  console.log('PASS BLAKE3 vectors, 0/2049/102400 bytes')
  const a = await start('A')
  const stream = await fetch(a.url + '/events')
  const reader = stream.body.getReader()
  const listen = (async () => {
    let pending = ''
    const decoder = new TextDecoder()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      pending += decoder.decode(value, { stream: true })
      const parts = pending.split('\n\n')
      pending = parts.pop()
      for (const text of parts) {
        if (text.startsWith(':')) continue
        const [type, data] = text.split('\n')
        events.push({ type: type.slice(7), data: JSON.parse(data.slice(6)) })
      }
    }
  })()
  listen.catch(() => {})
  const b = await start('B'),
    c = await start('C')
  const nodes = [a, b, c]
  const beacons = await Promise.all(nodes.map((n) => read(n, '/beacon.json')))
  for (const beacon of beacons) assert.equal(checkBeacon(beacon, new Map()), null)
  assert.equal(new Set(beacons.map((v) => v.key)).size, 3)
  const snapshots = () => Promise.all(nodes.map((n) => read(n)))
  try {
    await until('all peers', async () =>
      (await snapshots()).every(
        (s, i) =>
          s.peers.length === 2 &&
          beacons.every(
            (v, j) =>
              i === j || s.peers.some((p) => p.beacon.key === v.key && p.port === nodes[j].port),
          ),
      ),
    )
  } catch (error) {
    console.error((await snapshots()).map((s) => s.stats))
    throw error
  }
  const hasEvent = (type, title) =>
    events.some((e) => e.type === type && e.data.beacon?.title === title)
  await until('come events', () => hasEvent('come', 'B') && hasEvent('come', 'C'))
  console.log('PASS three nodes, six directed neighbours in', ms(initial))
  const changedAt = now()
  const changed = fixture('updated')
  fs.writeFileSync(b.file, changed)
  const newHash = digest(changed)
  await until('changed asset and SSE', async () => {
    const [left, right] = await Promise.all([read(a), read(c)])
    return (
      [left, right].every((s) =>
        s.peers.some(
          ({ beacon: v }) =>
            v.key === beacons[1].key && v.seq > beacons[1].seq && v.facade.full?.hash === newHash,
        ),
      ) && hasEvent('change', 'B')
    )
  })
  assert.deepEqual(Buffer.from(await (await fetch(b.url + '/facade.glb')).arrayBuffer()), changed)
  console.log('PASS changed signed beacon at both neighbours and matching GLB in', ms(changedAt))
  const negative = now()
  const current = await read(b, '/beacon.json')
  const fakeKey = generateKeyPairSync('ed25519').privateKey
  const { sig, ...body } = current
  const fresh = { ...body, key: keyId(fakeKey) }
  await invalid(a, { ...current, title: 'forged', seq: current.seq + 1 }, 'signature')
  await invalid(a, beacons[1], 'sequence')
  await invalid(
    a,
    signed({ ...fresh, expires: new Date(Date.now() - 1000).toISOString() }, fakeKey),
    'expiry',
  )
  await invalid(a, signed({ ...fresh, line: 'x'.repeat(3700) }, fakeKey), 'size')
  await invalid(a, signed(fresh, fakeKey), 'proof')
  const inspected = await read(a)
  assert.equal(inspected.peers.length, 2)
  assert.deepEqual(inspected.peers.find((p) => p.beacon.key === current.key).beacon, current)
  console.log(
    'PASS forged, stale, expired, oversized and unsolicited UDP rejected and counted in',
    ms(negative),
  )
  const paths = now()
  checkFiles()
  for (const route of [
    '/../outside.glb',
    '/%2e%2e/outside.glb',
    '/..%5coutside.glb',
    '/.private',
    '/.n0-A/identity.pem',
    '/facade.glb:stream',
    '/other.glb',
    '//facade.glb',
    '/facade.glb%00',
  ]) {
    assert.equal(await rawStatus(a, route), 404)
  }
  console.log('PASS raw path, hidden file, hard link and linked directory refused in', ms(paths))
  const started = now()
  const first = { id: 'first', position: [1, 2, 3], direction: [0, 0, 1] }
  const second = { id: 'second', position: [4, 5, 6], direction: [0, 1, 0] }
  const post = (v, origin) =>
    fetch(a.url + '/pose', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify(v),
    })
  assert.equal((await post(first, 'https://foreign.invalid')).status, 403)
  assert.equal((await post({ ...first, direction: [0, 0, 0] })).status, 400)
  assert.equal((await post(first)).status, 200)
  assert.equal((await post(first)).status, 429)
  assert.deepEqual(await (await post(second)).json(), [first, second])
  await sleep(110)
  const moved = { ...first, position: [7, 8, 9] }
  assert.deepEqual(await (await post(moved)).json(), [moved, second])
  assert.deepEqual(await read(a, '/pose'), [moved, second])
  assert.deepEqual(await read(b, '/pose'), [])
  await until('pose event', () => events.some((e) => e.type === 'pose' && e.data.id === second.id))
  console.log(
    'PASS two visitors, position and direction, room isolation, SSE, origin and 10 Hz cap in',
    ms(started),
  )
  for (const family of ['udp4']) {
    const info = (await snapshots()).map((s) => s.stats[family])
    console.log(
      family,
      'calls/replies/errors per node:',
      info.map((s) => [s.calls, s.replies, s.errors].join('/')).join(' '),
    )
    assert.ok(
      info.every((s) => s.calls && s.replies && !s.errors),
      family + ' isolated discovery',
    )
    console.log('IPv4 loopback unicast only. Multicast and IPv6 not measured.')
  }
  const killed = now()
  const exited = once(c.child, 'exit')
  c.child.kill('SIGKILL')
  await exited
  await sleep(25_000)
  assert.equal((await read(a)).peers.length, 2)
  assert.deepEqual(await read(a, '/pose'), [])
  await until('30 second neighbour timeout', async () => {
    const states = await Promise.all([read(a), read(b)])
    return (
      hasEvent('go', 'C') &&
      states.every((s, i) => s.peers.length === 1 && s.peers[0].beacon.key === beacons[1 - i].key)
    )
  })
  const silence = events.find((e) => e.type === 'go' && e.data.beacon.title === 'C').data.silentMs
  assert.ok(silence >= 30_000 && silence < 31_000)
  console.log(
    'PASS killed node gone at A and B, SSE go, after kill',
    ms(killed),
    'silence at A',
    silence,
    'ms',
  )
  const restart = now()
  const again = await start('C', c.port)
  assert.equal(again.port, c.port)
  const restored = await read(again, '/beacon.json')
  assert.equal(restored.key, beacons[2].key)
  assert.ok(restored.seq > beacons[2].seq)
  await until('return', async () =>
    (await read(a)).peers.some((p) => p.beacon.key === restored.key),
  )
  console.log('PASS restart with --port, same key and increasing sequence in', ms(restart))
  await reader.cancel()
  await listen
  console.log('PASS N0 total', ms(initial))
} finally {
  clearTimeout(watchdog)
  for (const c of children) c.kill()
}
