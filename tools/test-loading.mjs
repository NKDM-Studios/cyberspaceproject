// Local integration tests and deterministic traffic measurements of loading. No outside hosts,
// browser or installed profile. --offline runs only the large fixture.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { Workshop } from '../src/node/workshop.mjs'
import { approach } from '../src/viewer/approach.js'
import { digest } from '../src/node/net/hash.mjs'
import { shelf, transfers, visits, neighbourhood, NEIGHBOURS } from '../src/node/loading.mjs'
import { lab, until } from './test-program.mjs'
import { visitCard } from './visit-card.mjs'
import { png } from './samples.mjs'

const root = process.argv[2]
assert.ok(root && isAbsolute(root), 'Give an absolute disposable folder')
fs.mkdirSync(root, { recursive: true })
const dir = fs.mkdtempSync(join(root, 'loading-'))
const fixture = join(dir, 'fixture')
fs.mkdirSync(fixture)
const sum = (b) => createHash('sha256').update(b).digest('hex')
const bytes = (o) => Buffer.byteLength(JSON.stringify(o))
const address = (i) => ('0000000000000000' + i.toString(32)).slice(-16).match(/.{4}/g).join('-')
const nodes = new Map(),
  descriptions = new Map()
let oldBytes = 0
for (let i = 0; i < 10000; i++) {
  const key = 'card-' + i,
    title = 'Fixture ' + i
  const body = Buffer.from(
    '<node name="' + title + '" form="ring">' + '<ball r="1" at="0 1 2"/>'.repeat(90) + '</node>',
  )
  oldBytes += body.length
  descriptions.set(key, body)
  nodes.set(key, {
    key,
    address: address(i),
    title,
    color: '#336699',
    presence: { v: 1, home: i % 2 ? 'games' : 'me', topic: 'other', shows: [] },
    hash: digest(body),
    bytes: body.length,
  })
}
let received = 0,
  opened = 0
const access = () =>
  visits({
    dir: fixture,
    nodes,
    door: (n) => ({ key: n.key }),
    read: async (route) => {
      const b = descriptions.get(route.key)
      opened++
      received += b.length
      return b
    },
  })
const service = access()
const target = nodes.get('card-9999')
const page = neighbourhood(nodes.values(), {
  focus: address(240),
  target: target.address,
  space: 'me',
})
assert.equal(received, 0)
assert.equal(page.nodes.length, NEIGHBOURS)
assert.ok(
  page.nodes.includes(target) && page.nodes.every((n) => n === target || n.presence.home === 'me'),
)
assert.equal(page.counts.games, 5000)
assert.equal(page.topics.me.other, 5000)
assert.ok(!JSON.stringify(page).includes('<node'))
console.log(
  'PASS 10000 generated cards, all-list JSON',
  bytes([...nodes.values()]),
  'window with target',
  bytes(page),
  'cards',
  page.nodes.length,
  'old eager description bytes',
  oldBytes,
  'new initial description bytes',
  received,
)

let clock = 0,
  loaded = 0
const browserNode = (n) => ({ real: true, key: n.address, hash: n.hash, bytes: n.bytes, card: n })
const goal = browserNode(target)
const controller = approach({
  receive() {},
  loaded: (n, text) => {
    loaded++
    n.text = text
  },
  now: () => clock,
  request: async (url, { signal }) => {
    assert.equal(url, 'description/' + target.address)
    const body = await service.describe(target, signal)
    assert.ok(body)
    return new Response(body)
  },
})
for (let i = 0; i < 200; i++) {
  const pass = browserNode(nodes.get('card-' + i))
  controller.update([pass], { fast: true, destination: goal })
  clock += 400
  if (i === 5) await wait(10)
}
await until(() => loaded === 1, 1500)
assert.equal(opened, 1)
assert.ok(goal.text.includes('Fixture 9999'))
assert.equal(received, descriptions.get(target.key).length)
console.log('PASS 200 fly-bys plus destination, remote requests', opened, 'bytes', received)
await access().describe(target)
assert.equal(opened, 1)
const xml = join(fixture, 'cache', 'visits', target.hash.slice(7) + '.xml')
fs.writeFileSync(xml, 'corrupt')
await access().describe(target)
assert.equal(opened, 2)

const workshop = Object.create(Workshop.prototype)
workshop.nodes = () => []
workshop.readNode = async (address) =>
  address === target.address ? service.describe(target) : null
const read = await workshop.do_read({ node: 'cyber://' + target.address })
assert.match(read, /untrustedDescription/)
assert.match(read, /Fixture 9999/)
assert.equal(opened, 2)
assert.match(
  Workshop.prototype.do_read.call(
    { nodes: () => [{ address: target.address, text: 'existing' }] },
    { node: target.address },
  ),
  /existing/,
)
console.log('PASS explicit MCP visit outside the page, untrusted description framing, old readers')
const queued = transfers()
let busy = 0,
  peak = 0
const calls = Array.from({ length: 8 }, (_, i) =>
  queued('job' + i, null, async () => {
    peak = Math.max(peak, ++busy)
    await wait(8)
    busy--
    return i
  }),
)
assert.deepEqual(await Promise.all(calls), [0, 1, 2, 3, 4, 5, 6, 7])
assert.equal(peak, 2)
const a = new AbortController(),
  b = new AbortController()
let aborted = 0
const blocked = (signal) =>
  new Promise((resolve) =>
    signal.addEventListener(
      'abort',
      () => {
        aborted++
        resolve(null)
      },
      { once: true },
    ),
  )
const one = queued('shared', a.signal, blocked),
  two = queued('shared', b.signal, blocked)
await wait(1)
a.abort()
assert.equal(aborted, 0)
b.abort()
await Promise.all([one, two])
assert.equal(aborted, 1)
const stop = approach({
  receive() {},
  loaded() {
    assert.fail()
  },
  request: (_, x) => blocked(x.signal),
})
const leaving = browserNode(target)
stop.visit(leaving)
await wait(5)
stop.clear()
assert.equal(aborted, 2)
assert.equal(leaving.loading, null)
console.log('PASS at most two active loads, shared cancellation, departure aborted browser fetch')

const tab = approach({
  receive() {},
  loaded() {},
  now: () => clock,
  request: (_, x) => blocked(x.signal),
})
const near = Array.from({ length: 12 }, (_, i) => browserNode(nodes.get('card-' + i)))
tab.update(near)
clock += 400
tab.update(near)
assert.equal(near.filter((n) => n.loading).length, 2)
tab.clear()
assert.ok(near.every((n) => !n.loading))
console.log('PASS tab starts two requests out of 12, clears immediately on departure')

const separate = join(dir, 'cache-test')
fs.mkdirSync(separate)
const disk = shelf(separate, { limit: 16 })
const data = ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC'].map((s) => Buffer.from(s)),
  ids = data.map((b) => sum(b).slice(0, 40) + '.png')
disk.put(ids[0], data[0])
disk.put(ids[1], data[1])
assert.deepEqual(disk.get(ids[0]), data[0])
disk.put(ids[2], data[2])
assert.equal(disk.get(ids[1]), null)
assert.equal(disk.size, 16)
assert.equal(disk.get('../not-an-address'), null)
const restart = shelf(separate, { limit: 16 })
assert.deepEqual(restart.get(ids[0]), data[0])
fs.writeFileSync(join(separate, 'cache', 'visits', ids[0]), 'ZZZZZZZZ')
assert.equal(restart.get(ids[0]), null)
console.log(
  'PASS disk cache across restart, LRU bound and integrity checks for descriptions and files',
)

if (!process.argv.includes('--offline'))
  await lab(dir, async ({ node }) => {
    const ports = [17480, 17484]
    const visitor = await node(ports[0], 'Visitor', ports),
      owner = await node(ports[1], 'Owner', ports)
    const upload = await fetch(owner.url + '/file?name=tile.png', {
      method: 'POST',
      headers: { Origin: owner.url, 'Content-Type': 'application/octet-stream' },
      body: png(64, 40),
    })
    assert.equal(upload.status, 200)
    const text =
      '<node name="On demand" form="ring"><image file="tile.png" width="3" at="4 0 0"/></node>'
    assert.equal((await owner.post('/me', { text, online: true })).status, 200)
    const find = (v) =>
      until(async () =>
        (await v.get('/world.json')).nodes.find(
          (n) => n.address === owner.address && n.title === 'On demand',
        ),
      )
    const card = await find(visitor)
    assert.equal(card.text, null)
    assert.ok(card.hash)
    const near = await visitor.get('/near?target=' + card.address)
    assert.ok(near.nodes.find((n) => n.address === card.address && n.text === null))
    const cache = join(visitor.dir, 'cache', 'visits')
    assert.equal(fs.existsSync(cache), false, 'No eager cache')
    const visit = await visitCard(visitor.port, card)
    assert.match(visit.text, /On demand/)
    assert.ok(card.published <= Date.now() && card.published > 0)
    assert.ok(!JSON.stringify(near).includes('tile.png'))
    const image = /file="([0-9a-f]{40}\.png)"/.exec(visit.text)[1]
    const media = '/files/' + card.address + '/' + image
    const read = async (client) => {
      const response = await fetch(client.url + media, { redirect: 'error' })
      assert.equal(response.status, 200)
      const b = Buffer.from(await response.arrayBuffer())
      assert.equal(sum(b).slice(0, 40) + '.png', image)
      return b
    }
    const bytes = await read(visitor)
    assert.equal(visit.fileBytes[image], bytes.length)
    assert.equal((await owner.get('/world.json')).me.fileBytes['tile.png'], bytes.length)
    assert.deepEqual(fs.readFileSync(join(cache, image)), bytes)
    await visitor.stop()
    const back = await node(ports[0], null, ports)
    const again = await find(back)
    assert.equal((await visitCard(back.port, again)).text, visit.text)
    assert.deepEqual(await read(back), bytes)
    fs.writeFileSync(join(cache, image), 'bad')
    assert.deepEqual(await read(back), bytes)
    assert.deepEqual(fs.readFileSync(join(cache, image)), bytes)
    console.log(
      'PASS two real programs, light before description, image bytes',
      bytes.length,
      'restart, damaged cache fetched again',
    )
  })
