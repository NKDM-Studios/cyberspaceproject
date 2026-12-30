// Isolated tests of the name book. All signing keys exist only in this process. No files,
// network, real directory or real names. --quick skips the load test.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { keyId, signed } from '../src/node/net/protocol.mjs'
import { areas, signAreas, verifyAreas } from '../src/node/names/areas.mjs'
import { FULL_LIMIT, accept } from '../src/node/names/book.mjs'
import { MatureBook as Book } from './test-name-age.mjs'

const fresh = () => generateKeyPairSync('ed25519').privateKey
const authority = fresh(),
  company = fresh()
const root = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const pin =
  'ed25519:' +
  Buffer.from(await crypto.subtle.exportKey('raw', root.publicKey)).toString('base64url')
const list = await signAreas(
  areas.map((a) => ({ ...a, key: keyId(a.id === 'company' ? company : authority) })),
  root,
)
const rows = await verifyAreas(list, pin)
const create = () => new Book(rows)
const day = 86_400_000,
  now = Date.now()
const claim = (book, name, key = fresh(), at = now, spare = keyId(fresh()), area = 'me') =>
  book.request({ op: 'claim', area, name, spare }, key, at)
const ms = (start) => Math.round(performance.now() - start)
const send = (to, from, name) => to.apply(from.proof('me', name, to.head('me')), now, 'me', name)

function measure() {
  const b = create(),
    start = performance.now()
  function fill(n) {
    for (let i = b.size; i < n; i++) b.issue(claim(b, 'sample-' + i), authority, now)
  }
  fill(10_000)
  const write = ms(start),
    json = JSON.stringify(b.dump()),
    loadStart = performance.now()
  const copy = create()
  copy.load(JSON.parse(json), now)
  const startup = ms(loadStart)
  assert.deepEqual(copy.head(), b.head())
  assert.equal(copy.size, 10_000)
  const lookupStart = performance.now()
  for (let i = 0; i < 10_000; i++)
    assert.equal(copy.lookup('me', 'sample-' + i, now).status, 'active')
  console.log(
    'PASS 10000 distinct grants, bytes',
    Buffer.byteLength(json),
    'issue incl ephemeral keygen ms',
    write,
    'startup JSON+full verification ms',
    startup,
    '10000 lookups ms',
    ms(lookupStart),
  )
  const damaged = JSON.parse(json)
  damaged[1].opening.name = 'different'
  const refused = create()
  assert.throws(() => refused.load(damaged, now), { code: 'opening' })
  assert.equal(refused.size, 0)

  fill(FULL_LIMIT)
  assert.equal(b.delta(copy.head(), 'me', 'sample-0').type, 'delta')
  fill(FULL_LIMIT + 1)
  const idle = create(),
    checkpoint = b.delta(idle.head())
  assert.equal(checkpoint.type, 'lookup')
  assert.ok(!JSON.stringify(checkpoint).includes('sample-'))
  assert.equal(idle.observe(checkpoint, now), true)
  assert.deepEqual(idle.head(), b.head())
  assert.equal(
    idle.apply(b.delta(idle.head(), 'me', 'sample-0'), now, 'me', 'sample-0').status,
    'active',
  )
  const askStart = performance.now(),
    single = b.delta(copy.head('me'), 'me', 'sample-13')
  assert.equal(single.type, 'proof')
  assert.ok(!JSON.stringify(single).includes('"sample-14"'))
  assert.equal(copy.apply(single, now, 'me', 'sample-13').status, 'active')
  const askMS = ms(askStart)
  assert.equal(copy.size, 10_000)
  assert.equal(copy.lookup('me', 'sample-14', now).status, 'unknown')
  const light = create()
  for (const name of ['sample-0', 'sample-21749', 'sample-50000', 'not-registered']) {
    const packet = b.delta(light.head('me'), 'me', name)
    assert.equal(
      light.apply(packet, now, 'me', name).status,
      name === 'not-registered' ? 'free' : 'active',
    )
  }
  assert.deepEqual(light.head('me'), b.head())
  assert.equal(light.size, 0)
  console.log(
    'PASS altered old grant rejected, 50000 delta / 50001 proof, bytes',
    Buffer.byteLength(JSON.stringify(single)),
    'prove+verify ms',
    askMS,
    'total load test ms',
    ms(start),
  )
}
if (!process.argv.includes('--quick')) measure()

let refusals = 0
function refused(code, run) {
  assert.throws(run, (e) => e.code === code, 'Expected ' + code)
  refusals++
}
const alice = fresh(),
  spare = fresh(),
  next = fresh(),
  spareNext = fresh(),
  other = fresh()
const book = create(),
  registered = claim(book, 'example', alice, now, keyId(spare))
const race = claim(book, 'example', other)
// Admission and ownership policy, including simultaneous claims.
refused('area', () => claim(book, 'example', alice, now, keyId(spare), 'home'))
refused('area', () => claim(book, 'example', alice, now, keyId(spare), 'shop'))
refused('name', () => claim(book, 'exаmple')) // Cyrillic a.
refused('name', () => claim(book, 'Example'))
refused('name', () => claim(book, 'ex--ample'))
refused('issuer', () => book.issue(registered, other, now))
refused('opening', () =>
  book.issue(
    { ...registered, opening: { ...registered.opening, name: 'renamed' } },
    authority,
    now,
  ),
)
refused('owner-signature', () => book.issue({ ...registered, spare: keyId(other) }, authority, now))
refused('request', () =>
  book.issue(claim(book, 'sample', alice, now, keyId(alice)), authority, now),
)
for (const offset of [-day, day]) {
  refused('clock', () => book.issue(claim(book, 'sample', alice, now + offset), authority, now))
}
assert.equal(book.size, 0)
book.issue(registered, authority, now)
refused('stale', () => book.issue(race, authority, now))
refused('stale', () => book.issue(registered, authority, now))
refused('taken', () => book.issue(claim(book, 'example', other), authority, now))
refused('area-limit', () => book.issue(claim(book, 'another', alice), authority, now))

const limits = create()
for (const area of ['me', 'games', 'play']) {
  limits.issue(claim(limits, 'owner', alice, now, keyId(spare), area), authority, now)
}
assert.equal(limits.owned(keyId(alice), now).length, 3)
const organizational = limits.request(
  { area: 'company', op: 'claim', name: 'sample', domain: 'sample.test', spare: keyId(spare) },
  alice,
  now,
)
refused('domain', () => limits.issue(organizational, company, now))
limits.issue(organizational, company, now, { domainVerified: true })
// The program counts its three, not the operator.
assert.equal(limits.owned(keyId(alice), now).length, 4)
assert.equal(limits.lookup('play', 'owner', now + 30 * day).status, 'expired')
assert.equal(limits.owned(keyId(alice), now + 30 * day).length, 3)
const after = now + 30 * day
limits.issue(
  limits.request(
    { area: 'company', op: 'renew', name: 'sample', domain: 'sample.test', spare: keyId(spare) },
    alice,
    after,
  ),
  company,
  after,
  { domainVerified: true },
)
assert.equal(limits.lookup('company', 'sample', after).domain, 'sample.test')

// Only verified renewals refresh the clock. The deadline belongs to the new claim. A regular
// move uses both keys from the existing grant.
const change = (book, op, key, at = now, nextKey, newSpare) =>
  book.request({ op, area: 'me', name: 'example', spare: newSpare }, key, at, nextKey)
assert.equal(book.lookup('me', 'example', now + 90 * day - 1).status, 'active')
assert.equal(book.lookup('me', 'example', now + 90 * day).status, 'warning')
assert.equal(book.lookup('me', 'example', now + 120 * day).status, 'expired')
refused('owner', () => book.issue(change(book, 'renew', other), authority, now))
refused('expired', () =>
  book.issue(change(book, 'renew', alice, now + 120 * day), authority, now + 120 * day),
)
const expiration = create()
expiration.load(book.dump(), now)
expiration.issue(claim(expiration, 'example', other, now + 120 * day), authority, now + 120 * day)
assert.equal(expiration.lookup('me', 'example', now + 120 * day).owner, keyId(other))
refused('clock', () => create().load(expiration.dump(), now + 119 * day))
const renewed = now + 92 * day
book.issue(change(book, 'renew', alice, renewed), authority, renewed)
assert.equal(book.lookup('me', 'example', renewed).since, now)
assert.equal(book.lookup('me', 'example', renewed).until, renewed + 120 * day)
refused('request', () =>
  book.issue(
    change(book, 'transfer', alice, renewed, keyId(next), keyId(spareNext)),
    authority,
    renewed,
  ),
)
refused('spare', () =>
  book.issue(change(book, 'renew', alice, renewed, undefined, keyId(next)), authority, renewed),
)
refused('spare', () => book.issue(change(book, 'move', alice, renewed, next), authority, renewed))
const offer = change(book, 'move', alice, renewed, keyId(spare))
refused('acceptance', () => book.issue(offer, authority, renewed))
refused('offer', () => accept(offer, other))
refused('acceptance', () =>
  book.issue(change(book, 'move', alice, renewed, spare, keyId(next)), authority, renewed),
)
book.issue(accept(offer, spare), authority, renewed)
assert.equal(book.owned(keyId(alice), renewed).length, 0)
assert.equal(book.lookup('me', 'example', renewed).owner, keyId(spare))
assert.equal(book.lookup('me', 'example', renewed).since, renewed)
refused('stale', () => book.issue(accept(offer, spare), authority, renewed))
refused('owner', () => book.issue(change(book, 'recover', other, renewed), authority, renewed))
refused('spare', () =>
  book.issue(change(book, 'recover', alice, renewed, undefined, keyId(next)), authority, renewed),
)
book.issue(change(book, 'recover', alice, renewed), authority, renewed)
assert.equal(book.lookup('me', 'example', renewed).owner, keyId(alice))
refused('reason', () => book.freeze('me', 'example', '   ', authority, renewed))
refused('issuer', () => book.freeze('me', 'example', 'Operator dispute', other, renewed))
book.freeze('me', 'example', 'Test dispute', authority, renewed)
assert.equal(book.lookup('me', 'example', renewed).reason, 'Test dispute')
assert.equal(book.lookup('me', 'example', renewed + 500 * day).status, 'frozen')
refused('frozen', () => book.issue(change(book, 'renew', alice, renewed), authority, renewed))
refused('frozen', () =>
  book.issue(claim(book, 'example', other, renewed + 500 * day), authority, renewed + 500 * day),
)
const frozen = create()
frozen.load(JSON.parse(JSON.stringify(book.dump())), renewed)
assert.deepEqual(frozen.lookup('me', 'example', renewed), book.lookup('me', 'example', renewed))
console.log(
  'PASS warning 90d, expiry 120d / play 30d, renewal, move, recovery, freeze,',
  refusals,
  'admission, ownership or clock refusals',
)

// Replicas do not adopt unverified states. A partly valid page must not change any record,
// owner count, root or sequence before the whole page passes.
const left = create(),
  right = create(),
  receiver = create()
left.issue(claim(left, 'sample'), authority, now)
right.load(left.dump(), now)
receiver.load(left.dump(), now)
left.issue(claim(left, 'example', alice), authority, now)
left.issue(claim(left, 'third'), authority, now)
right.issue(claim(right, 'example', other), authority, now)
const broken = structuredClone(left.delta(receiver.head()))
broken.entries[1].body.request.spare = keyId(other)
const original = receiver.head()
refused('owner-signature', () => receiver.apply(broken, now))
assert.deepEqual(receiver.head(), original)
assert.equal(receiver.owned(keyId(alice), now).length, 0)
assert.equal(receiver.lookup('me', 'example', now).status, 'free')
const omitted = structuredClone(left.delta(receiver.head()))
omitted.entries.shift()
refused('chain', () => receiver.apply(omitted, now))
const older = left.delta(receiver.head(), undefined, undefined, 1)
assert.ok(older.more)
receiver.apply(older, now)
const retired = older.entries[0]
const unseen = receiver.head()
receiver.apply(left.delta(unseen), now)
assert.deepEqual(receiver.head(), left.head())
assert.equal(left.delta(receiver.head()).entries.length, 0)
assert.equal(receiver.apply(older, now).seq, 3)
const behind = create()
behind.load(left.dump().slice(0, 2), now)
refused('behind', () => receiver.apply(behind.delta(receiver.head()), now))
assert.equal(receiver.conflicts.length, 0)
refused('conflict', () => receiver.apply(right.delta(receiver.head()), now))
assert.equal(receiver.conflicts.length, 1)

// A real fork is evidence. A reported fork, a damaged signature or an old cursor without a
// signed counterexample cannot trigger a lasting alarm.
const conflict = left.delta(right.head())
assert.equal(conflict.type, 'conflict')
refused('schema', () => right.apply({ type: 'conflict', head: left.head() }, now))
refused('resync', () => right.apply({ type: 'conflict', entry: right.dump()[1] }, now))
const falseAlarm = structuredClone(conflict)
falseAlarm.entry.stamp.root = retired.stamp.prev
refused('issuer-signature', () => right.apply(falseAlarm, now))
assert.equal(right.conflicts.length, 0)
refused('conflict', () => right.apply(conflict, now))
assert.equal(right.conflicts[0].local.seq, 2)
assert.equal(right.conflicts[0].remote.seq, 2)
assert.equal(right.lookup('me', 'example', now).owner, keyId(other))
refused('conflict', () => left.apply(right.delta(), now))
assert.equal(left.lookup('me', 'example', now).owner, keyId(alice))

// A dishonest operator may hold its own signing key but cannot transfer a live grant without
// both owners. Re-signing a header cannot bypass the replay checks.
const oldRoot = structuredClone(left.dump())
const { sig: ignored, ...unsigned } = oldRoot[2].stamp
oldRoot[2].stamp = signed({ ...unsigned, root: retired.stamp.root }, authority)
refused('binding', () => create().load(oldRoot, now))
const inserted = structuredClone(left.dump())
const { opening, ...duplicate } = claim(left, 'example', other)
inserted[2].body.request = duplicate
inserted[2].opening = opening
refused('taken', () => create().load(inserted, now))
const reordered = left.dump().toSpliced(1, 2, ...left.dump().slice(1).reverse())
refused('chain', () => create().load(reordered, now))

// Single-name proofs for membership, absence, separate operators and the continuation of a
// previously observed history.
const light = create(),
  prior = left.proof('me', 'example')
assert.equal(light.apply(prior, now, 'me', 'example').owner, keyId(alice))
assert.equal(send(light, left, 'vacant').status, 'free')
assert.equal(light.lookup('me', 'vacant', now).status, 'free')
assert.equal(light.lookup('me', 'sample', now).status, 'unknown')
refused('target', () => light.apply(prior, now, 'me', 'sample'))
const missing = structuredClone(prior)
missing.body = null
refused('proof', () => create().apply(missing, now, 'me', 'example'))
const wrong = structuredClone(prior)
wrong.path[0][1] = retired.stamp.prev
refused('proof', () => create().apply(wrong, now, 'me', 'example'))
const badAbsence = structuredClone(left.proof('me', 'vacant'))
badAbsence.neighbor[1] = retired.stamp.root
refused('proof', () => create().apply(badAbsence, now, 'me', 'vacant'))
const wrongIssuer = structuredClone(limits.proof('company', 'sample'))
wrongIssuer.area = 'me'
refused('header', () => create().apply(wrongIssuer, after, 'me', 'sample'))
right.issue(claim(right, 'fourth'), authority, now)
refused('conflict', () => light.apply(right.proof('me', 'example'), now, 'me', 'example'))
assert.equal(light.conflicts.length, 1)
assert.equal(light.lookup('me', 'example', now).owner, keyId(alice))
left.issue(claim(left, 'fourth'), authority, now)
const hidden = structuredClone(left.proof('me', 'example', light.head('me')))
hidden.anchor[0] = retired.stamp.root
refused('proof', () => light.apply(hidden, now, 'me', 'example'))
assert.equal(light.conflicts.length, 1)
assert.equal(send(light, left, 'example').owner, keyId(alice))
assert.equal(light.lookup('me', 'vacant', now).status, 'unknown')
refused('behind', () => light.apply(prior, now, 'me', 'example'))
for (let i = 0; i < 64; i++) {
  left.issue(claim(left, 'unique-' + i), authority, now)
  assert.equal(send(light, left, 'unique-' + i).status, 'active')
  assert.equal(send(light, left, 'absent-' + i).status, 'free')
}
assert.equal(left.size, 68)
console.log(
  'PASS atomic replication, conflicting histories detected, proofs for presence and absence,',
  refusals,
  'total refusals',
)
console.log(
  'OPEN 64 eligible disposable identities could register 64 names. A first isolated reader cannot detect a hidden prefix.',
)
