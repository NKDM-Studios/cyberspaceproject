// Sends malformed and excessive input to the meeting point and to the program. Local only, with
// one meeting point on the loopback address and files in a new folder in _temp. About 5 s.
//   node tools/test-hostile.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { LIMIT, startPoint } from '../src/node/csns/meet.mjs'
import { history } from '../src/node/csns/history.mjs'
import { sourceIP, sourceNetwork } from '../src/node/csns/guest-point.mjs'
import { transfers } from '../src/node/csns/transfer.mjs'
import { digest, join, signed } from '../src/node/csns/cards.mjs'
import { homeLines } from '../src/node/net/line.mjs'
import { keyId } from '../src/node/net/protocol.mjs'
import { retirement } from '../src/node/net/retirement.mjs'
import { accept, dial } from '../src/node/csns/wire.mjs'
import { ownerCheck, knownHost } from '../src/node/caller.mjs'
import { Store } from '../src/node/store.mjs'

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const secret = () => generateKeyPairSync('ed25519').privateKey
const pass = (text) => console.log('PASS', text)
for (const event of ['uncaughtException', 'unhandledRejection'])
  process.on(event, (e) => {
    console.error(e)
    process.exit(1)
  })
setTimeout(() => {
  console.error('Timeout')
  process.exit(1)
}, 30_000)

const card = (sk, seq = 1) =>
  signed(
    {
      v: 0,
      key: keyId(sk),
      seq,
      names: [],
      title: 'x',
      line: '',
      tags: [],
      color: '#225599',
      size: 1,
      hubs: [],
      radius: 20,
      facade: { icon: 'node' },
      gate: 'open',
      doors: [],
      expires: new Date(Date.now() + 300_000).toISOString(),
    },
    sk,
  )
const first = (line) => new Promise((done) => line.once('message', done))
async function joined(info) {
  const sk = secret(),
    line = await dial(info.url, LIMIT),
    hello = await first(line)
  line.send(join(sk, card(sk), info.key, hello.nonce))
  assert.equal((await first(line)).type, 'welcome')
  return { line, key: keyId(sk) }
}

const point = await startPoint({ privateKey: secret() })
const { port } = new URL(point.info.url)
const alive = async () =>
  assert.equal((await fetch(point.info.url + '/lookup?q=aaaa-bbbb-cccc-dddd')).status, 404)
const raw = (text) =>
  new Promise((done) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(text)
      done(s)
    })
    s.on('error', () => {})
  })
const upgrade = (more = '', version = 13) =>
  [
    'GET /line HTTP/1.1',
    `Host: 127.0.0.1:${port}`,
    'Connection: Upgrade',
    'Upgrade: websocket',
    'Sec-WebSocket-Key: ' + randomBytes(16).toString('base64'),
    `Sec-WebSocket-Version: ${version}`,
  ].join('\r\n') +
  '\r\n' +
  more +
  '\r\n'

for (const more of ['Content-Length: 5\r\n', 'Transfer-Encoding: chunked\r\n']) {
  const s = await raw(upgrade(more))
  await wait(100)
  s.destroy()
}
await alive()
pass('an upgrade with an unfinished body')

for (let i = 0; i < 20; i++) {
  const s = await raw(upgrade('', i % 2 ? 13 : 7))
  s.resetAndDestroy()
}
await wait(200)
await alive()
pass('refused and accepted upgrades that are reset at once')

{
  const s = await raw(upgrade())
  await wait(100)
  let closed = false
  s.once('close', () => {
    closed = true
  })
  s.write(Buffer.from([0xff, 0xff, 1, 2, 3, 4])) // Reserved bits: the connection ends here.
  const more = setInterval(() => {
    if (!s.destroyed) s.write(randomBytes(60_000))
  }, 50)
  await wait(1500)
  clearInterval(more)
  assert(closed)
  s.destroy()
}
await alive()
pass('a line that keeps sending after an error is closed at a fixed time')

{
  const [from, other, to] = [
      await joined(point.info),
      await joined(point.info),
      await joined(point.info),
    ],
    got = []
  to.line.on('message', (m) => {
    if (m.type === 'relay') got.push(m.body.length)
  })
  from.line.send({ type: 'relay', to: to.key, body: '€'.repeat(43_650) })
  await wait(100)
  other.line.send({ type: 'relay', to: to.key, body: 'hello' })
  await wait(400)
  assert(!to.line.ended, 'the receiver lost its line')
  assert.deepEqual(got, [5])
  for (const { line } of [from, other, to]) line.close()
}
await alive()
pass('a relayed message that is too large in bytes does not end the line of the receiver')
point.stop()

{
  const full = history({ floorLimit: 50 })
  for (let i = 0; i < 200; i++) assert(full.retire(retirement(secret(), 2, Date.now())))
  assert(full.room(10))
  const owner = secret()
  assert(full.retire(retirement(owner, 2, Date.now())))
  assert(!full.accepts(card(owner, 1)))
}
pass('many withdrawals do not keep new nodes out')

assert.equal(
  sourceNetwork(sourceIP('2001:db8:1:2::1')),
  sourceNetwork(sourceIP('2001:db8:1:2:ffff::9')),
)
assert.notEqual(
  sourceNetwork(sourceIP('2001:db8:1:2::1')),
  sourceNetwork(sourceIP('2001:db8:1:3::1')),
)
assert.equal(sourceNetwork(sourceIP('::ffff:192.0.2.7')), '192.0.2.7')
pass('one IPv6 network counts as one source')

{
  const a = secret(),
    b = secret(),
    ka = keyId(a),
    kb = keyId(b),
    data = randomBytes(5000)
  let reads = 0
  const name = 'f'.repeat(40) + '.png',
    hash = digest(data)
  const beacon = {
    seq: 1,
    facade: { space: { hash, bytes: data.length }, full: { hash, bytes: data.length } },
  }
  const sides = new Map()
  const make = (key, privateKey, wanted) =>
    transfers({
      key,
      privateKey,
      current: () => ({ visible: true, beacon, space: data }),
      visit: () => [],
      publicFile: () => {
        reads++
        return data
      },
      cardOf: () => wanted,
      route: (to, body) => {
        setImmediate(() => sides.get(to).receive(key, body))
        return {}
      },
    })
  sides.set(kb, make(kb, b, beacon))
  sides.set(
    ka,
    make(ka, a, {
      ...beacon,
      facade: { ...beacon.facade, full: { hash: digest(randomBytes(9)), bytes: data.length } },
    }),
  )
  await assert.rejects(sides.get(ka).request(kb, '/facade.glb'), /Declined/)
  assert.equal(reads, 0)
  await assert.rejects(sides.get(ka).request(kb, '/files/' + name))
  sides.get(ka).stop()
  sides.get(kb).stop()
}
pass('a wrong checksum is refused before the file is read')

for (const nonce of [{ toString: null }, [], null, 7]) {
  const server = http.createServer().listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  server.on('upgrade', (req, socket, head) =>
    accept(req, socket, head, LIMIT)?.send({ type: 'challenge', nonce }),
  )
  const lines = homeLines({
    privateKey: secret(),
    channel: 'test',
    visible: () => true,
    peer: () => undefined,
    handle: () => null,
  })
  lines.call({
    beacon: { key: keyId(secret()) },
    address: '127.0.0.1',
    port: server.address().port,
  })
  await wait(150)
  lines.close()
  server.closeAllConnections()
  server.close()
}
pass('a challenge that is not text')

{
  const request = (headers, remoteAddress = '127.0.0.1') => ({ headers, socket: { remoteAddress } })
  const owner = ownerCheck(),
    host = 'localhost:7300'
  assert(owner(request({ host })))
  assert(!ownerCheck({ disabled: true })(request({ host })))
  assert(!owner(request({ host }, '192.0.2.1')))
  assert(!owner(request({ host: 'example.org' })))
  for (const name of ['x-forwarded-for', 'x-real-ip', 'forwarded', 'via', 'x-node-visitor'])
    assert(!owner(request({ host, [name]: '1' })), name)
  for (const name of [
    'localhost:7300',
    '127.0.0.1',
    '[::1]:7300',
    'desk',
    'desk.local:7300',
    '192.0.2.4:7300',
  ])
    assert(knownHost(name), name)
  for (const name of [undefined, '', 'example.org', 'localhost.example.org:7300', 'a b'])
    assert(!knownHost(name), String(name))
}
pass('proxies, foreign host names and visitors are never the owner')

{
  const dir = fs.mkdtempSync('_temp/test-hostile-'),
    log = dir + '/versions/index.json'
  new Store(dir)
  const lists = [
    'null',
    '[]',
    '{"head":0,"list":{}}',
    '{"head":1,"list":[{"n":"../../x"}]}',
    '{"head":2,"list":[{"n":2},{"n":2}]}',
    '{"head":"../x","list":[{"n":1}]}',
    '{"head":1,"list":[null]}',
  ]
  for (const text of lists) {
    fs.writeFileSync(log, text)
    assert.deepEqual(new Store(dir).log, { head: 0, list: [] }, text)
  }
  fs.writeFileSync(log, '{"head":2,"list":[{"n":1},{"n":2,"from":1}]}')
  assert.equal(new Store(dir).log.head, 2)
  fs.rmSync(dir, { recursive: true })
}
pass('a prepared list of versions never becomes a path')
process.exit(0)
