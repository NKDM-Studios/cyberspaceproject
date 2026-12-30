// Tests of the gallery. Takes a disposable absolute directory. No browser, original photos
// or external requests.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { Store } from '../src/node/store.mjs'
import { draftGallery, galleryLimit } from '../src/node/gallery.mjs'
import { allowance, fit, labelOf, doorTo } from '../src/viewer/gallery-plan.mjs'
import { parse, write, survey, walk } from '../src/viewer/lang.mjs'
import { png } from './samples.mjs'

const root = process.argv[2]
assert.ok(root && isAbsolute(root), 'Give an absolute disposable folder')
fs.mkdirSync(root, { recursive: true })
const dir = fs.mkdtempSync(join(root, 'gallery-')),
  store = new Store(join(dir, 'presences', 'first'))
store.save(
  '<node name="Existing" form="ring"><text value="Keep"/><place id="gallery" name="Old"/></node>',
  true,
)
const old = store.shown
store.change(
  '<node name="My draft" form="ring"><text value="Keep"/><place id="gallery" name="Old"/></node>',
)
const previous = store.text,
  base = write(parse(previous))
const pictures = Array.from({ length: 20 }, (_, i) => {
  const [width, height] = fit(i % 2 ? 6000 : 4000, i % 2 ? 4000 : 6000, 20)
  const data = png(width, height, (x, y) => [16 + x * 156, 28 + y * 206, 60 + i * 7], {
    Author: 'private-note',
  }).toString('base64')
  return {
    label: labelOf('private-folder/Ähre_' + (i + 1) + '.png', i),
    href: i === 1 ? 'https://example.invalid/art?one=1&two=2' : '',
    data,
  }
})
const request = { base, title: 'Places & light', images: pictures }
assert.ok(Buffer.byteLength(JSON.stringify(request)) < galleryLimit)
assert.equal(doorTo('HTTPS://Example.invalid/a'), 'https://example.invalid/a')
for (const url of [
  'http://example.invalid',
  'file:///c:/x',
  '//a.example',
  'javascript:alert(1)',
  'https://user@a.example',
  'https://a.example:8080',
  'https://127.0.0.1',
  'https://[::1]',
  'https://localhost',
  'https://test.local',
  'https://a.example/%0d%0a',
  'https://a.example\\@evil.invalid',
  'https://a.example/"',
  'https://a.example/\u202e',
])
  assert.throws(() => doorTo(url))
assert.equal(labelOf('C:\\Private\\Sea_\u202eset.JPEG', 1), 'Sea set')
for (const n of [1, 10, 20, 24]) {
  const [w, h] = fit(6000, 4000, n),
    caps = allowance(n)
  assert.ok(w * h <= caps.pixels && caps.bytes * n <= 2_800_000 && w * h * 4 * 1.334 * n <= 30e6)
}
assert.throws(() => fit(50000, 50000, 1))
for (const update of [
  { base: 'outdated' },
  { images: [] },
  { images: Array(25).fill(pictures[0]) },
  { images: [pictures[0], { ...pictures[1], data: 'damaged' }] },
  { images: [pictures[0], { ...pictures[1], href: 'javascript:alert(1)' }] },
]) {
  assert.throws(() => draftGallery(store, { ...request, ...update }))
  assert.equal(store.text, previous)
  assert.deepEqual(store.files.names(), [])
}
const start = performance.now()
const result = draftGallery(store, request)
const ms = Math.round(performance.now() - start)
assert.equal(result.count, 20)
assert.equal(result.id, 'gallery-2')
assert.ok(result.bytes < 2_800_000)
assert.equal(store.shown, old)
assert.equal(store.draft, result.text)
assert.deepEqual(fs.readdirSync(join(store.public, 'files')), [])
const doc = parse(result.text),
  scene = survey(doc),
  room = scene.places.get(result.id)
assert.equal(scene.places.size, 2)
assert.equal(scene.files.size, 20)
assert.equal(room.children.length, 20)
assert.equal(doc.children[0].attrs.value, 'Keep')
assert.equal(doc.attrs.name, 'My draft')
assert.ok(!/private-folder|private-note/.test(result.text))
let captions = 0,
  images = 0,
  doors = 0
walk(room, (part) => {
  if (part.tag === 'text' && part.attrs.value.startsWith('Ähre ')) captions++
  if (part.tag === 'image') images++
  if (part.attrs.to) {
    doors++
    assert.equal(part.attrs.to, pictures[1].href)
  }
  assert.notEqual(part.tag, 'on')
})
assert.deepEqual([captions, images, doors], [20, 20, 2])
for (const name of scene.files) assert.ok(!store.files.get(name).includes('private-note'))
assert.throws(() => draftGallery(store, request), /conflict/)
assert.equal(store.files.names().length, 20)
assert.equal(new Store(store.dir).draft, result.text)
console.log(
  'PASS 20 local PNGs, private draft persists, 20 captions, 1 HTTPS door, no opening, no publish',
)
console.log(
  'PASS node import',
  ms,
  'ms,',
  result.bytes,
  'bytes. Browser conversion and folder selection excluded.',
)
console.log(
  'PASS old room preserved, changed draft conflict, metadata stripped, unsafe links, file and memory limits',
)
if (process.argv.includes('--http')) {
  const { lab } = await import('./test-program.mjs')
  await lab(dir, async ({ node }) => {
    const port = Number(process.env.N0_GALLERY_PORT ?? 17480)
    assert(
      Number.isInteger(port) &&
        port >= 17000 &&
        port <= 17997 &&
        process.env.N0_ONLY === 'loopback' &&
        process.env.N0_CHANNEL?.startsWith('test-') &&
        !process.env.N0_TEST_BINARY,
    )
    const host = await node(port, 'Local', [port], port, { ask: true })
    const before = (await host.get('/world.json')).me
    const input = { ...request, base: write(parse(before.text)) }
    assert.equal((await host.post('/gallery', input, 'https://different.invalid')).status, 403)
    const response = await host.post('/gallery', input)
    assert.equal(response.status, 200)
    assert.equal((await response.json()).count, 20)
    const world = await host.get('/world.json')
    assert.match(world.me.draft, /gallery-/)
    assert.equal(world.me.text, before.text)
    assert.equal(world.me.files.length, 20)
    assert.ok(!world.nodes.some((n) => n.text?.includes('gallery-')))
    assert.equal((await host.post('/gallery', input)).status, 409)
    console.log(
      'PASS actual owner endpoint, foreign origin refused, no public changes, stale draft rejected',
    )
  })
}
