// Tests of pictures and models: what is read, what is refused and what is removed.
//   node tools/test-files.mjs
import assert from 'node:assert/strict'
import { localized } from '../src/viewer/words.js'
import { imageInfo, cleanImage, readGlb, writeGlb, cleanGlb, MODEL } from '../src/viewer/glb.mjs'
import { png, glb } from './samples.mjs'

const pic = png(300, 200, undefined, { Author: 'Secret Name', GPS: '52.1' })
assert.deepEqual(
  [imageInfo(pic).type, imageInfo(pic).width, imageInfo(pic).height],
  ['png', 300, 200],
)
assert(pic.includes('Secret') && !Buffer.from(cleanImage(pic)).includes('Secret'))
assert.equal(imageInfo(cleanImage(pic)).width, 300)
for (const [what, b] of Object.entries({
  text: Buffer.from('hello world, this is no picture at all, really not'),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
  empty: Buffer.alloc(0),
  cut: pic.subarray(0, 60),
  huge: (() => {
    const p = Buffer.from(pic)
    p.writeUInt32BE(50000, 16)
    return p
  })(),
}))
  assert.throws(() => imageInfo(b), Error, what)
const jpg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 34]),
    Buffer.from('Exif\0\0'),
    Buffer.from([77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]),
    Buffer.from([0xff, 0xfe, 0, 8]),
    Buffer.from('Secret'),
    Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 100, 0, 150, 1, 1, 17, 0, 0xff, 0xda, 0, 2, 1, 2, 3]),
  ]),
  clean = Buffer.from(cleanImage(jpg))
assert.deepEqual([imageInfo(jpg).width, imageInfo(jpg).height], [150, 100])
assert(!clean.includes('Secret'))
assert.equal(clean[4 + 2 + 6 + 8 + 2 + 9], 6, 'turned picture stays turned')

const m = glb(),
  r = readGlb(m)
assert.equal(r.triangles, 482)
assert.equal(r.clips.length, 1)
assert.equal(r.images[0].width, 64)
const back = readGlb(writeGlb(r))
assert.deepEqual(back.meshes[0][0].position, r.meshes[0][0].position)
assert.deepEqual(back.nodes, r.nodes)
// A file that carries more information than it should.
const patch = (b, fn) => {
  const n = b.readUInt32LE(12),
    j = JSON.parse(b.subarray(20, 20 + n))
  fn(j)
  let t = Buffer.from(JSON.stringify(j))
  t = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 32)])
  const h = Buffer.from(b.subarray(0, 20))
  h.writeUInt32LE(20 + t.length + b.length - 20 - n, 8)
  h.writeUInt32LE(t.length, 12)
  return Buffer.concat([h, t, b.subarray(20 + n)])
}
const talk = patch(m, (j) => {
  j.asset.generator = 'Secret Tool'
  j.nodes[0].name = 'Secret House'
  j.extras = { path: 'C:/Secret' }
})
assert(talk.includes('Secret'))
assert(!Buffer.from(cleanGlb(talk)).includes('Secret'))
const bad = {
  draco: (j) => {
    j.extensionsRequired = ['KHR_draco_mesh_compression']
  },
  outside: (j) => {
    j.images[0] = { uri: 'https://example.org/x.png' }
  },
  buffer: (j) => {
    j.buffers[0].uri = 'x.bin'
  },
  circle: (j) => {
    j.nodes[0].children = [1]
    j.nodes[1].children = [0]
  },
  far: (j) => {
    j.accessors[0].byteOffset = 1e9
  },
  count: (j) => {
    j.accessors[0].count = 1e9
  },
  index: (j) => {
    j.accessors[0].count = 3
  },
  minus: (j) => {
    j.bufferViews[0].byteOffset = -4
  },
  empty: (j) => {
    j.meshes = []
    j.nodes = []
    j.scenes = []
    j.animations = []
  },
  step: (j) => {
    j.bufferViews[0].byteStride = 1
  },
  again: (j) => {
    j.nodes = Array.from({ length: 400 }, () => ({ mesh: 0 }))
    j.scenes = [{ nodes: j.nodes.map((_, i) => i) }]
    j.animations = []
  },
}
for (const [k, fn] of Object.entries(bad)) assert.throws(() => readGlb(patch(m, fn)), Error, k)
const tells = []
for (const code of ['en', 'de'])
  await localized(code, () => {
    for (const b of [bad.draco, bad.again])
      assert.throws(
        () => readGlb(patch(m, b)),
        (e) => !!tells.push(e.message),
      )
  })
assert.match(tells[0], /compression/)
assert.match(tells[1], /60,?000 triangles/)
assert.match(tells[2], /komprimiert/)
assert.match(tells[3], /60\.?000 Dreiecke/)
let s = 7,
  thrown = 0
const rnd = (n) => (s = (s * 48271) % 2147483647) % n,
  t0 = performance.now()
for (let i = 0; i < 1500; i++) {
  const b = Buffer.from(i % 2 ? m : pic)
  for (let k = 0; k < 1 + (i % 4); k++)
    b[i % 3 ? rnd(Math.min(b.length, 2600)) : rnd(b.length)] = rnd(256)
  try {
    i % 2 ? cleanGlb(b) : cleanImage(b)
  } catch (e) {
    thrown++
    assert(e.name !== 'AssertionError')
  }
}
console.log(
  `files: all passed (1500 damaged files, ${thrown} refused, ${Math.round(performance.now() - t0)} ms, none hung)`,
)
