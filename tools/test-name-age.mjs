// Test fixture for name age: artificial time and signing keys exist only here. The product has
// no age override, backdating switch or clock controlled by the claimant.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { keyId, signed } from '../src/node/net/protocol.mjs'
import { Book, KEY_WAIT, validAge } from '../src/node/names/book.mjs'
import { areas } from '../src/node/names/areas.mjs'

export function mature(owner, issuer, time = Date.now()) {
  return signed({ type: 'name-age/1', owner, at: time - KEY_WAIT, key: keyId(issuer) }, issuer)
}

// Builds eligible operators in memory for older test cases and runs the real admission checks.
export class MatureBook extends Book {
  issue(input, issuer, at = Date.now(), options = {}) {
    return super.issue(input, issuer, at, { age: mature(input.owner, issuer, at), ...options })
  }
}

if (import.meta.main) {
  const fresh = () => generateKeyPairSync('ed25519').privateKey
  const issuer = fresh(),
    alice = fresh(),
    bob = fresh(),
    spare = keyId(fresh()),
    other = fresh()
  const rows = areas.map((a) => ({ ...a, key: keyId(issuer) })),
    book = new Book(rows)
  const now = Date.now(),
    owner = keyId(alice)
  const request = (at, privateKey = alice, area = 'me') =>
    book.request({ op: 'claim', area, name: 'fenster', spare }, privateKey, at)
  let receipt
  assert.throws(
    () => book.issue(request(now), issuer, now),
    (error) => {
      receipt = error.age
      return error.code === 'young' && validAge(receipt, owner, keyId(issuer), now)
    },
  )
  assert.equal(book.size, 0)
  assert.equal(receipt.at, now)
  assert.equal(Object.keys(receipt).sort().join(' '), 'at key owner sig type')
  for (const [age, key] of [
    [receipt, bob],
    [{ ...receipt, at: now - KEY_WAIT }, alice],
    [mature(owner, other), alice],
    [{ ...receipt, host: owner }, alice],
  ]) {
    assert.throws(() => book.issue(request(now, key), issuer, now, { age }), { code: 'age' })
  }
  assert.throws(() => book.issue(request(now - KEY_WAIT), issuer, now), { code: 'clock' })
  const almost = now + KEY_WAIT - 1
  assert.throws(
    () => book.issue(request(almost), issuer, almost, { age: receipt }),
    (error) => error.code === 'young' && error.age.at === now,
  )
  assert.equal(book.size, 0)
  const eligible = now + KEY_WAIT
  book.issue(request(eligible), issuer, eligible, { age: receipt })
  assert.equal(book.size, 1)
  assert(!JSON.stringify(book.dump()).includes('name-age/1'))
  const copy = new Book(rows)
  copy.load(book.dump(), eligible)
  assert.equal(copy.lookup('me', 'fenster', eligible).owner, owner)
  assert.throws(
    () => book.issue(request(eligible, bob, 'games'), issuer, eligible, { age: receipt }),
    { code: 'age' },
  )
  console.log(
    'PASS seven full days per signed key, false dates, foreign receipts, no machine fields, unchanged public book',
  )
}
