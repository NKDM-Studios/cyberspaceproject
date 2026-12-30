// Tests of visitors in talk between two identities, without network.
//   node tools/test-visitor.mjs <absolute test folder>
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { keyId, signed, encode } from '../src/node/net/protocol.mjs'
import { digest } from '../src/node/net/hash.mjs'
import { verifyTalk } from '../src/node/net/talk.mjs'
import { talk } from '../src/node/talk.mjs'
const root = process.argv[2]
assert.ok(root && isAbsolute(root))
const secret = () => generateKeyPairSync('ed25519').privateKey
const left = secret(),
  right = secret(),
  a = keyId(left),
  b = keyId(right)
const nodes = new Map([
  [a, { title: 'One', address: '0000-0000-0000-0001' }],
  [b, { title: 'Two', address: '0000-0000-0000-0002' }],
])
const packets = []
let time = Date.now()
function make(self, signer) {
  return talk({
    dir: mkdtempSync(join(root, 'visitor-')),
    nodes,
    self: () => self,
    visible: () => true,
    verify: verifyTalk,
    now: () => time,
    send: async (to, body) => {
      packets.push({ body, to, from: self, signer })
      return true
    },
  })
}
const A = make(a, left),
  B = make(b, right)
const pulse = () => ({
  action: 'presence',
  place: 'central',
  avatar: 'vabc',
  position: [1, 2, 3],
  direction: [0, 0, -1],
})
const proof = (body, sk = left) =>
  signed(
    { v: 1, type: 'n0-talk', key: a, to: b, id: randomUUID(), time, hash: digest(encode(body)) },
    sk,
  )
await A.act(pulse())
await B.act(pulse())
const original = packets[0].body
assert.equal(original.card.name, 'One')
assert.equal(original.card.address, nodes.get(a).address)
for (const extra of [
  { name: 'Two' },
  { address: nodes.get(b).address },
  { size: 1 },
  { hash: 'bad' },
  { extra: 'command' },
]) {
  const body = { ...original, card: { ...original.card, ...extra } }
  assert.equal(B.receive(a, body, proof(body)), false)
}
assert.equal(B.receive(a, original, proof(original, right)), false)
assert.equal(B.receive(a, original, proof(original)), true)
assert.equal(B.state().visitors[0].name, 'One')
time += 1200
await A.act(pulse())
assert(!('card' in packets[2].body))
assert.equal(B.receive(a, packets[2].body, proof(packets[2].body)), true)
await A.act({ action: 'guest', value: true })
time += 2000
await A.act(pulse())
assert.equal(packets.length, 3)
assert(!A.state().online && A.state().settings.guest)
assert.equal((await A.act({ action: 'note', to: b, text: 'X' })).error, 'unavailable')
time += 9000
assert.equal(B.state().visitors.length, 0)
console.log(
  'PASS signed arrival once, false title/address/size/hash/field/signer rejected, no guest profile or chat, expiry',
)
