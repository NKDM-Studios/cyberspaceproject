// node tools/test-avatar-glb.mjs <absolute scratch directory>
// Only two fixed loopback ports. No discovery, browser or personal data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { registerHooks } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { generateKeyPairSync, hash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { writeGlb } from '../src/viewer/glb.mjs'
import { parseAvatarGlb, cleanAvatarGlb, AVATAR_GLB_BYTES } from '../src/viewer/avatar-glb.mjs'
import { avatars } from '../src/node/avatars.mjs'
import { wardrobe } from '../src/node/wardrobe.mjs'
import { attachTalk } from '../src/node/talk.mjs'
import { keyId, publication } from '../src/node/net/protocol.mjs'
import { talkNetwork, verifyTalk } from '../src/node/net/talk.mjs'
import { addressOf } from '../src/node/csns/cards.mjs'
import { digest } from '../src/node/net/hash.mjs'

const root = process.argv[2]
assert.equal(process.env.N0_ONLY, 'loopback')
assert.match(process.env.N0_CHANNEL ?? '', /^(?:test-[\w-]+|oa-c\d+)$/)
assert.ok(
  root && isAbsolute(root) && root.split(/[\\/]/).includes('_temp'),
  'Absolute scratch directory required',
)
const dir = join(root, 'glb-proof')
mkdirSync(dir, { recursive: true })
const sha = (bytes) => hash('sha256', bytes, 'hex')
const be = (x) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(x)
  return b
}
function chunk(type, bytes) {
  const block = Buffer.concat([Buffer.from(type), bytes])
  return Buffer.concat([be(bytes.length), block, be(crc32(block))])
}
function image(width = 64, height = 64) {
  const header = Buffer.concat([be(width), be(height), Buffer.from([8, 2, 0, 0, 0])])
  const pixels = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + 3 * x
      pixels.set((x + y) % 23 < 4 ? [224, 254, 255] : [42, 168, 216], i)
    }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function fixture({ picture = true, n = 96, m = 16, width = 64, height = 64 } = {}) {
  const position = [],
    index = [],
    uv = []
  const tau = Math.PI * 2
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      const u = (i * tau) / n,
        v = (j * tau) / m,
        r = 0.17 + 0.06 * Math.sin(3 * u)
      const radius = 0.68 + 0.12 * Math.sin(3 * u) + r * Math.cos(v)
      position.push(
        radius * Math.cos(u),
        radius * Math.sin(u),
        0.23 * Math.cos(3 * u) + r * Math.sin(v),
      )
      uv.push(i / n, j / m)
      const a = i * (m + 1) + j,
        b = a + m + 1
      if (i < n && j < m) index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const primitive = {
    position: Float32Array.from(position),
    index: Uint32Array.from(index),
    uv: Float32Array.from(uv),
    material: 0,
  }
  const material = {
    color: [0.64, 0.9, 1],
    opacity: 1,
    rough: 0.4,
    metal: 0.34,
    glow: [0, 0, 0],
    power: 1,
    map: picture ? 0 : undefined,
  }
  return Buffer.from(
    writeGlb({
      roots: [0],
      nodes: [{ t: [4, -2, 7], r: [0, 0, 0, 1], s: [2, 2, 2], mesh: 0, children: [] }],
      meshes: [[primitive]],
      materials: [material],
      images: picture ? [{ type: 'png', bytes: image(width, height) }] : [],
    }),
  )
}

const glb = fixture(),
  plain = fixture({ picture: false }),
  doc = parseAvatarGlb(glb)
assert.equal(doc.triangles, 3072)
assert.equal(doc.images.length, 1)
assert.ok(glb.length > 24 * 1024)
assert.ok(glb.equals(cleanAvatarGlb(glb)))
assert.equal(parseAvatarGlb(fixture({ n: 100, m: 50, width: 512, height: 512 })).triangles, 10000)
writeFileSync(join(dir, 'preview.glb'), glb)
writeFileSync(join(dir, 'plain.glb'), plain)
console.log(
  'PASS GLB fixture:',
  glb.length,
  'bytes,',
  doc.triangles,
  'triangles, 1 PNG, maximum triangles and texture allowed',
)

function edit(change) {
  const at = 20 + glb.readUInt32LE(12)
  const json = JSON.parse(glb.subarray(20, at).toString('utf8')),
    binary = Buffer.from(glb.subarray(at))
  change(json, binary)
  const text = Buffer.from(JSON.stringify(json)),
    header = Buffer.from(glb.subarray(0, 20))
  const pad = Buffer.alloc((4 - (text.length % 4)) % 4, 32)
  header.writeUInt32LE(20 + text.length + pad.length + binary.length, 8)
  header.writeUInt32LE(text.length + pad.length, 12)
  return Buffer.concat([header, text, pad, binary])
}
const malformed = [
  ['overflow', Buffer.concat([glb, Buffer.alloc(AVATAR_GLB_BYTES)])],
  ['truncated', glb.subarray(0, -1)],
  ['magic', Buffer.alloc(4096)],
  ['source triangles', fixture({ n: 101, m: 50 })],
  ['width', fixture({ width: 513 })],
  ['height', fixture({ height: 513 })],
  [
    'instance triangles',
    edit((d) => {
      for (let i = 1; i < 4; i++) {
        d.nodes.push({ mesh: 0 })
        d.scenes[0].nodes.push(i)
      }
    }),
  ],
  ['second image', edit((d) => d.images.push(d.images[0]))],
  ['remote image', edit((d) => (d.images[0].uri = 'https://invalid.test/image'))],
  ['external buffer', edit((d) => (d.buffers[0].uri = 'file:///invalid'))],
  ['bare data URL', edit((d) => (d.buffers[0].uri = 'data:,invalid'))],
  ['spoofed mime', edit((d) => (d.images[0].mimeType = 'image/jpeg'))],
  ['animated', edit((d) => (d.animations = [{ channels: [] }]))],
  ['light', edit((d) => (d.extensionsUsed = ['KHR_lights_punctual']))],
  ['program', edit((d) => (d.nodes[0].extras = { script: 'invalid' }))],
  ['unknown extension', edit((d) => (d.extensions = { OTHER: {} }))],
  ['glow', edit((d) => (d.materials[0].emissiveFactor = [1, 1, 1]))],
  ['gold', edit((d) => (d.materials[0].pbrMetallicRoughness.baseColorFactor = [1, 0.72, 0.03, 1]))],
  [
    'color overflow',
    edit((d) => (d.materials[0].pbrMetallicRoughness.baseColorFactor = [1, 3, 7, 1])),
  ],
  ['bad vector', edit((d) => (d.nodes[0].translation = [0, 1, null]))],
  ['degenerate scale', edit((d) => (d.nodes[0].scale = [0, 1, 1]))],
  ['cycle', edit((d) => (d.nodes[0].children = [0]))],
  ['duplicate root', edit((d) => (d.scenes[0].nodes = [0, 0]))],
  ['orphan node', edit((d) => d.nodes.push({ mesh: 0 }))],
  ['secret second scene', edit((d) => d.scenes.push({ nodes: [0] }))],
  ['camera', edit((d) => (d.cameras = [{}]))],
  ['view boundary', edit((d) => (d.bufferViews[0].byteOffset = 2_000_000))],
  ['accessor length', edit((d) => (d.accessors[0].count = 40_000))],
  ['broken stride', edit((d) => (d.bufferViews[0].byteStride = 2))],
  ['nan', edit((_, b) => b.writeFloatLE(NaN, 8))],
  ['sparse', edit((d) => (d.accessors[0].sparse = {}))],
  ['morph', edit((d) => (d.meshes[0].primitives[0].targets = []))],
  ['not triangles', edit((d) => (d.meshes[0].primitives[0].mode = 1))],
  ['missing UV', edit((d) => delete d.meshes[0].primitives[0].attributes.TEXCOORD_0)],
  [
    'index out of range',
    edit((d, b) =>
      b.writeUInt16LE(
        65535,
        8 + d.bufferViews[d.accessors[d.meshes[0].primitives[0].indices].bufferView].byteOffset,
      ),
    ),
  ],
  ['partial face', edit((d) => d.accessors[d.meshes[0].primitives[0].indices].count--)],
]
const own = avatars(join(dir, 'own')),
  guest = avatars(join(dir, 'guest'))
for (const [what, b] of malformed) {
  assert.throws(() => parseAvatarGlb(b), undefined, what)
  assert.throws(() => own.saveGlb('refused', b), undefined, what)
  assert.throws(() => guest.cachePut(sha(b), b), undefined, what)
}
const tagged = edit((d) => {
  d.nodes[0].name = 'local metadata'
  d.asset.generator = 'private label'
})
assert.ok(!Buffer.from(cleanAvatarGlb(tagged)).includes('local metadata'))
assert.throws(() => guest.cachePut(sha(tagged), tagged))
own.activate(null)
guest.activate(null)
const item = own.saveGlb('model', tagged)
assert.equal(item.format, 'glb')
assert.equal(item.hash, sha(glb))
assert.equal(own.active(item.hash), null)
assert.throws(() => own.read(item.id))
assert.throws(() => own.save(item.id, '<avatar name="X"><box/></avatar>'))
assert.throws(() => own.saveGlb('../not-here', glb))
assert.deepEqual(own.readGlb(item.id), glb)
assert.deepEqual(own.activate(item.id), { hash: item.hash, size: glb.length })
assert.deepEqual(avatars(join(dir, 'own')).active(item.hash), glb)
const spare = own.saveGlb('hidden', plain)
assert.equal(own.active(spare.hash), null)
guest.cachePut(item.hash, glb)
assert.deepEqual(guest.cacheGet(item.hash), glb)
writeFileSync(join(dir, 'guest', 'cache', 'avatars', item.hash), plain)
assert.equal(guest.cacheGet(item.hash), null)
console.log(
  'PASS GLB rejection:',
  malformed.length,
  'cases at import, receipt and cache, cleaned publication, SHA-256, private selection',
)

const nodes = new Map(),
  close = [],
  wire = []
let chunks = 0
async function terminal(title, port, store) {
  const privateKey = generateKeyPairSync('ed25519').privateKey,
    key = keyId(privateKey)
  const space = Buffer.from('<node name="' + title + '"/>')
  const card = publication(
    { privateKey, next: () => 1 },
    title,
    {},
    { bytes: space, hash: digest(space) },
  )
  const peer = { beacon: card.beacon, address: '127.0.0.1', port },
    peers = []
  nodes.set(key, { title, address: addressOf(key) })
  const core = Object.assign(new EventEmitter(), { connected: true })
  const ipc = Object.assign(new EventEmitter(), { connected: true })
  const network = talkNetwork({
    privateKey,
    current: () => card,
    home: () => ({ peers }),
    point: () => null,
    ipc,
  })
  for (const [sender, target] of [
    [core, ipc],
    [ipc, core],
  ])
    sender.send = (msg, done) => {
      if (msg.type === 'talk-receive' && msg.body.kind === 'avatar-chunk' && msg.via === 'lan')
        chunks++
      queueMicrotask(() => target.emit('message', structuredClone(msg)))
      done()
    }
  const api = attachTalk(core, {
    dir: join(dir, title),
    nodes,
    self: () => key,
    visible: () => true,
    verify: verifyTalk,
    model: store.model,
    activeAvatar: store.active,
    avatarLimit: AVATAR_GLB_BYTES,
  })
  const server = createServer((req, res) => {
    req.on('data', (part) => wire.push(part.toString()))
    const send = (status, bytes = Buffer.alloc(0)) => {
      wire.push(bytes.toString())
      res.writeHead(status).end(bytes)
    }
    if (req.url !== '/talk' || req.method !== 'POST') return send(404)
    network.incoming(req, send).catch(() => send(400))
  })
  await once(server.listen(port, peer.address), 'listening')
  close.push(() => {
    core.emit('exit')
    server.closeAllConnections()
    server.close()
  })
  return { api, key, peer, peers }
}
let leftKey
try {
  const a = await terminal('own', 17630, own),
    b = await terminal('guest', 17631, guest)
  leftKey = a.key
  a.peers.push(b.peer)
  b.peers.push(a.peer)
  const pulse = () => ({
    action: 'presence',
    place: 'central',
    avatar: 'vwire',
    position: [1, 2, 3],
    direction: [0, 0, -1],
  })
  await Promise.all([a.api.act(pulse()), b.api.act(pulse())])
  for (
    let i = 0;
    i < 200 && (!a.api.state().visitors.length || !b.api.state().visitors.length);
    i++
  )
    await wait(10)
  assert.equal(b.api.mayFetch(leftKey, item.hash), true)
  assert.equal(b.api.mayFetch(leftKey, spare.hash), false)
  assert.equal(a.api.mayFetch(b.key, item.hash), false)
  const handler = wardrobe({
    dir,
    store: guest,
    owner: () => true,
    body: (req) => req.body,
    changed: () => {},
    conversation: b.api,
  })
  async function request(body, origin = 'http://127.0.0.1:17602') {
    const req = {
      body,
      method: 'POST',
      socket: { remoteAddress: '127.0.0.1', localPort: 17602 },
      headers: { origin, host: '127.0.0.1:17602', 'content-type': 'application/json' },
    }
    return handler(req, (status, bytes, type) => ({
      status,
      bytes,
      type,
      data: type === 'application/json' ? JSON.parse(bytes) : null,
    }))
  }
  const captured = await request({ action: 'fetch', key: leftKey, hash: item.hash })
  assert.equal(captured.status, 200)
  assert.equal(captured.type, 'model/gltf-binary')
  assert.deepEqual(captured.bytes, glb)
  assert.deepEqual(guest.cacheGet(item.hash), glb)
  assert.equal(chunks, Math.ceil(glb.length / 24576))
  assert.ok(wire.join('').includes('secure'))
  for (const hidden of [
    'avatar-chunk',
    'avatar-get',
    item.hash,
    glb.subarray(0, 200).toString('base64url'),
  ])
    assert.ok(!wire.join('').includes(hidden))
  assert.equal((await request({ action: 'saveGlb', glb: 'bad!' })).status, 422)
  assert.equal(
    (await request({ action: 'saveGlb', glb: glb.toString('base64') }, 'http://invalid.test'))
      .status,
    403,
  )
  const upload = await request({ action: 'saveGlb', id: 'example', glb: glb.toString('base64') })
  assert.equal(upload.status, 200)
  assert.equal(upload.data.saved.hash, item.hash)
  assert.equal((await request({ action: 'activate', id: 'example', hash: spare.hash })).status, 409)
  assert.equal((await request({ action: 'activate', id: 'example', hash: item.hash })).status, 200)
  assert.equal(
    (await request({ action: 'readGlb', id: 'example' })).data.glb,
    glb.toString('base64'),
  )
  console.log(
    'PASS GLB transport:',
    chunks,
    'encrypted signed LAN chunks, wardrobe request handler, hash-guarded activation, private fetch and cache',
  )
} finally {
  for (const stop of close.reverse()) stop()
}

// Resolve the same two local vendor files as the import map of the viewer. These assertions
// exercise geometry, material, fitting, scheduling and release. Browser bitmap decoding, shader
// compilation and pixels need a browser.
const vendor = new URL('../src/viewer/vendor/three/', import.meta.url)
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === 'three') return { shortCircuit: true, url: new URL('three.module.js', vendor).href }
    if (id === 'three/addons/utils/BufferGeometryUtils.js')
      return { shortCircuit: true, url: new URL('jsm/utils/BufferGeometryUtils.js', vendor).href }
    return next(id, context)
  },
})
const T = await import('three')
const { Models, buildGlbAvatar, buildAvatar, disposeAvatar } =
  await import('../src/viewer/models.js')
const { geometryFor } = await import('../src/viewer/avatar-mesh.js')
hooks.deregister()
const imageShape = geometryFor(doc)
assert.equal(imageShape.getAttribute('mapped').count, doc.triangles * 3)
assert.ok(imageShape.getAttribute('mapped').array.every((v) => v === 1))
assert.ok(imageShape.getAttribute('uv').array.every(Number.isFinite))
imageShape.dispose()
for (const mesh of [
  await buildGlbAvatar(plain),
  buildAvatar('<avatar name="Check"><ball/></avatar>'),
]) {
  assert.ok(mesh.isMesh)
  const { center, radius } = mesh.geometry.boundingSphere
  assert.ok(center.length() < 1e-4 && Math.abs(radius - 1.55) < 1e-4)
  assert.ok(mesh.geometry.getAttribute('normal').array.every(Number.isFinite))
  assert.equal(mesh.material.uniforms.wave.value, 0)
  disposeAvatar(mesh)
}
const eye = new T.Vector3(),
  scene = new T.Scene()
const person = {
  body: new T.Object3D(),
  key: leftKey,
  model: { hash: sha(plain), size: plain.length },
}
person.body.position.set(0, 0, -12)
const actors = new Models(scene, {
  request: async () => new Response(plain, { headers: { 'content-type': 'model/gltf-binary' } }),
})
actors.update(0.1, eye, [person])
assert.equal(actors.placeholder(person), person.body)
for (let i = 0; i < 100 && actors.stats.loading; i++) await wait(5)
assert.equal(actors.stats.failed, 0)
actors.update(0.4, eye, [person])
assert.equal(actors.placeholder(person), null)
assert.equal(scene.children.length, 1)
assert.ok(scene.children[0].visible)
assert.equal(scene.children[0].geometry.getAttribute('position').count / 3, doc.triangles)
actors.configure({ blocked: [leftKey] })
assert.equal(scene.children.length, 0)
actors.dispose()
console.log(
  'PASS GLB display: Three.js geometry, single draw, 1.55 radius, UVs, XML regression, placeholder, near fetch and per-person hiding',
)
