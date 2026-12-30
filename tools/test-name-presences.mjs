// Names of several presences: an isolated program with four additional presences and one
// loopback issuer. All keys are disposable. Only the test issuer simulates the passing of a week.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { isAbsolute, join } from 'node:path'
import { lab, until } from './test-program.mjs'
import { mature } from './test-name-age.mjs'
import { keyId } from '../src/node/net/protocol.mjs'
import { signAreas, areas } from '../src/node/names/areas.mjs'
import { Book } from '../src/node/names/book.mjs'

const tmp = process.argv[2]
assert(
  isAbsolute(tmp) && tmp.split(/[\\/]/).includes('_temp') && process.env.N0_ONLY === 'loopback',
)
const fresh = () => generateKeyPairSync('ed25519').privateKey,
  signer = fresh()
const rows = areas.map((a) => ({ ...a, key: keyId(signer) }))
const doc = await signAreas(
  rows,
  await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']),
)
const book = new Book(rows),
  sent = []
const url = 'http://127.0.0.1:17870'
let failure
const server = createServer(async (req, res) => {
  const reply = (status, packet) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(packet))
  }
  try {
    assert.equal(req.method, 'POST')
    assert.equal(req.url, '/names/claim')
    let body = ''
    for await (const part of req) body += part
    sent.push(body)
    const { request, base, age } = JSON.parse(body)
    book.issue(request, signer, Date.now(), { age })
    reply(200, book.delta(base, request.area, request.opening.name))
  } catch (e) {
    if (e.code === 'young') return reply(409, { status: 'young', age: e.age })
    failure = e
    reply(400, {})
  }
})
server.listen(17870, '127.0.0.1')
await once(server, 'listening')
try {
  await lab(tmp, async ({ node }) => {
    const ports = [17850, 17852, 17854, 17856, 17858]
    let app = await node(17850, 'Private host', ports)
    const machine = app.world.nodes.find((n) => n.own).key
    await app.stop()
    const write = (dir, file, value) => writeFileSync(join(dir, file), JSON.stringify(value))
    mkdirSync(join(app.dir, 'names'), { recursive: true })
    write(app.dir, 'name-root.json', { authority: doc.key })
    write(app.dir, 'names/areas.json', doc)
    app = await node(17850, null, ports)
    const presence = async (action, options) => {
      const response = await app.post('/presences', { action, ...options })
      assert.equal(response.status, 200)
      return response.json()
    }
    const group = []
    for (let i = 0; i < 4; i++) {
      const added = await presence('create', {
        text: '<node name="Test ' + i + '"><ball r="1"/></node>',
      })
      const { id, key } = added.entries.find((e) => e.id === added.created),
        dir = join(app.dir, 'presences', id)
      write(dir, 'name-enrol.json', { spare: keyId(fresh()), operators: { me: url } })
      await presence('set', { id, enabled: true, scope: 'home' })
      group.push({ id, key, dir })
    }
    const submit = async (i, action = 'claim') =>
      (
        await (
          await app.post('/names', {
            action,
            presence: group[i].id,
            name: 'tester-' + i,
            area: 'me',
            keys: [],
            machine,
            age: mature(group[i].key, signer),
          })
        ).json()
      ).status
    assert.equal(await submit(0), 'young')
    assert.equal(book.size, 0)
    for (const { dir, key } of group)
      write(dir, 'name-age.json', { v: 1, receipts: [mature(key, signer)] })
    for (let i = 0; i < 3; i++) {
      assert.equal(await submit(i), 'active')
      assert.equal(book.lookup('me', 'tester-' + i).owner, group[i].key)
    }
    await presence('set', { id: group[0].id, enabled: false, scope: 'closed' })
    const count = sent.length
    assert.equal(await submit(3), 'limit')
    assert.equal(sent.length, count)
    await app.stop()
    app = await node(17850, null, ports)
    await until(
      async () => (await app.get('/presences')).entries.filter((r) => r.running).length === 3,
    )
    assert.equal(await submit(3), 'limit')
    assert.equal(sent.length, count)
    assert.equal(await submit(1, 'renew'), 'active')
    assert.equal(await submit(1, 'release'), 'released')
    assert.equal(await submit(3), 'active')
    assert.equal(book.lookup('me', 'tester-3').owner, group[3].key)
    for (const raw of sent) {
      const { request } = JSON.parse(raw)
      assert(!raw.includes(machine))
      for (const row of group) if (row.key !== request.owner) assert(!raw.includes(row.key))
    }
    assert(!JSON.stringify(book.dump()).includes(machine))
    assert(!/tester-/.test(readFileSync(join(app.dir, 'name-quota.json'), 'utf8')))
    assert.equal(failure, undefined)
    console.log(
      'PASS four signed presences, seven-day gate, local three including offline ' +
        'and restart, return frees a slot, no machine or sibling transmission',
    )
  })
} finally {
  server.close()
  server.closeAllConnections()
}
