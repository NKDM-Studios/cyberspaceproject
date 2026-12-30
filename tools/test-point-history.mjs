// Tests the archive of a meeting point: which nodes left, for how long, and what a withdrawal
// removes. Local, without network or files.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { history } from '../src/node/csns/history.mjs'
import { publication, signed, encode } from '../src/node/net/protocol.mjs'
import { retirement, proofEnd } from '../src/node/net/retirement.mjs'

const initial = Date.now(),
  day = 86400_000
let clock = initial
const now = () => clock
const key = () => generateKeyPairSync('ed25519').privateKey
const make = (privateKey, i = 1, seq = 1) =>
  publication({ privateKey, next: () => seq }, 'Example ' + i, { status: 404 }, null).beacon
const owner = key(),
  card = make(owner),
  archive = history({ now })
assert(archive.leave(card))
assert(!archive.leave({ ...card, title: 'Modified' }))
const { sig, ...body } = card
const exact = signed({ ...body, line: 'x'.repeat(4096 - encode(card).length) }, owner)
assert.equal(encode(exact).length, 4096)
assert(history({ now }).leave(exact))
assert(!history({ now }).leave(signed({ ...body, line: exact.line + 'x' }, owner)))
assert(!history({ now }).leave(signed({ ...body, description: 'Private draft' }, owner)))
const proof = retirement(owner, 2, initial)
assert(!archive.retire({ ...proof, seq: 3 }))
assert(archive.retire(proof))
assert(!archive.leave(card))
assert.equal(archive.page({ kind: 'cards', offset: 0 }).rows.length, 0)
const copy = history({ now })
assert(copy.restore(card.key, { proof }))
assert(!copy.accepts(card))
assert(copy.accepts(make(owner, 1, 3)))
clock = proofEnd(proof) - 1
assert.equal(copy.page({ kind: 'proofs', offset: 0 }).rows.length, 1)
clock += 1
assert.equal(copy.page({ kind: 'proofs', offset: 0 }).rows.length, 0)
assert(!copy.leave(card, clock))
clock = initial
assert(archive.leave(make(owner, 1, 3)))
clock += 90 * day - 1
assert.equal(archive.page({ kind: 'cards', offset: 0 }).rows.length, 1)
clock += 1
assert.equal(archive.page({ kind: 'cards', offset: 0 }).rows.length, 0)
console.log(
  'PASS 4096/4097 bytes, signed withdrawal and higher revision, exact 90 days, no age reset or private field',
)

const full = history({ now: () => initial })
let oldest
for (let i = 0; i <= 2000; i++) {
  const beacon = make(key(), i)
  oldest ??= beacon.key
  assert(full.leave(beacon, initial - 3000 + i))
}
const titles = []
for (let offset = 0; offset < 2016; offset += 16)
  titles.push(...full.page({ kind: 'cards', offset }).rows.map((r) => r.beacon.title))
assert.equal(titles.length, 2000)
assert.equal(titles[0], 'Example 2000')
assert(!titles.includes('Example 0') && oldest)
console.log('PASS 2000 cards on all pages, the oldest one makes room')
