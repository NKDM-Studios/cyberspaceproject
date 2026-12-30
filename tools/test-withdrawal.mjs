// Tests of withdrawals and connection limits. A duplicate departure must never lower a
// remembered withdrawal.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { publication } from '../src/node/net/protocol.mjs'
import { remember } from '../src/node/remember.mjs'
import http from 'node:http'
import { EventEmitter, once } from 'node:events'
import { connect } from '../src/node/csns/client.mjs'
import { acceptGuest } from '../src/node/csns/wire.mjs'
import { pointCore, LIMIT } from '../src/node/csns/point.mjs'

const root = resolve(import.meta.dirname, '../_temp')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'gone-'))
const { privateKey } = generateKeyPairSync('ed25519')
const card = (seq) =>
  publication({ privateKey, next: () => seq }, 'Example', { status: 404 }, null).beacon
const first = card(10)
const seen = remember(dir)
assert(seen.put(first))
seen.hide(first.key, 12)
seen.hide(first.key)
seen.hide(first.key, 9)
seen.save()
const again = remember(dir)
assert(!again.put(first))
assert(!again.put(card(11)))
assert(again.put(card(13)))
again.hide(first.key, 12)
assert.equal(again.get(first.key)?.beacon.seq, 13)
again.hide(first.key)
assert(!again.get(first.key))
again.save()
console.log('PASS repeated withdrawal, restart, old and new cards, delayed withdrawal')

// More cards than the sequence table holds: old minimum values are dropped and nothing fails.
let served = 0
const pages = http.createServer((req, res) => {
  const cards = Array.from(
    { length: 16 },
    () =>
      publication(
        { privateKey: generateKeyPairSync('ed25519').privateKey, next: () => 1 },
        'Example',
        { status: 404 },
        null,
      ).beacon,
  )
  served += cards.length
  res.end(JSON.stringify({ cards }))
})
pages.listen(0, '127.0.0.1')
await once(pages, 'listening')
const client = connect({
  points: [{ url: 'http://127.0.0.1:' + pages.address().port, key: first.key }],
  privateKey,
  current: () => ({ visible: false, beacon: { seq: 1 } }),
})
while (served <= 4200) await client.browse()
client.stop()
pages.close()
console.log('PASS more than 4096 cards seen')

// A frame that arrives byte by byte, then two in one piece.
const socket = Object.assign(new EventEmitter(), {
  setNoDelay() {},
  pause() {},
  resume() {},
  write: () => true,
  end() {},
  setTimeout() {},
  destroy() {},
  writableLength: 0,
})
const line = acceptGuest(
  {
    url: '/guest',
    method: 'GET',
    headers: {
      origin: 'x',
      host: 'h',
      upgrade: 'websocket',
      connection: 'upgrade',
      'sec-websocket-version': '13',
      'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==',
    },
    headersDistinct: { origin: ['x'] },
  },
  socket,
  Buffer.alloc(0),
  { frame: 128 * 1024, fragments: 32, backlog: 512 * 1024, control: 20 },
  'x',
)
const got = []
line.on('message', (msg) => got.push(msg.text.length))
const framed = (text) => {
  const body = Buffer.from(JSON.stringify({ type: 'x', text })),
    head = Buffer.alloc(body.length < 126 ? 6 : 8)
  head[0] = 0x81
  head[1] = 0x80 | (body.length < 126 ? body.length : 126)
  if (body.length >= 126) head.writeUInt16BE(body.length, 2)
  return Buffer.concat([head, body]) // The mask is all zero.
}
const long = framed('a'.repeat(60_000))
for (const byte of long) line.parse(Buffer.from([byte]))
line.parse(Buffer.concat([framed('bb'), long.subarray(0, 3)]))
line.parse(Buffer.concat([long.subarray(3), framed('ccc'), framed('d').subarray(0, 1)]))
line.parse(framed('d').subarray(1))
assert.deepEqual(got, [60_000, 2, 60_000, 3, 1])
console.log('PASS trickled and joined frames')

// An IPv4 address in IPv6 form uses the budget of its IPv4 block, not one budget for the whole
// IPv4 space.
const point = pointCore({ privateKey, limits: { ...LIMIT, queriesPerBlock: 1 } })
const ask = (address) =>
  new Promise((done) =>
    point.request(
      { url: '/status', method: 'GET', headers: {}, socket: { remoteAddress: address } },
      done,
    ),
  )
assert.equal(await ask('::ffff:192.0.2.1'), 200)
assert.equal(await ask('192.0.2.1'), 429)
assert.equal(await ask('::ffff:198.51.100.1'), 200)
point.stop()
assert(
  (LIMIT.exchangeBurst * 1000) / LIMIT.tick < LIMIT.peerOps,
  'the first exchange stays within what a neighbour takes',
)
console.log('PASS address blocks and exchange rate')
