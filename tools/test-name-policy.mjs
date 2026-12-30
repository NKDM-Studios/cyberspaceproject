// Tests of the name policy with public test inputs and disposable keys only. No sockets or
// local identity.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { keyId } from '../src/node/net/protocol.mjs'
import { areas } from '../src/node/names/areas.mjs'
import { accept } from '../src/node/names/book.mjs'
import { MatureBook as Book } from './test-name-age.mjs'
import { nameKey } from '../src/node/names/address.mjs'

const fresh = () => generateKeyPairSync('ed25519').privateKey
const issuer = fresh(),
  owner = fresh(),
  spare = fresh(),
  other = fresh(),
  last = fresh(),
  reserve = fresh()
const rows = areas.map((a) => ({ ...a, key: keyId(issuer) }))
const create = () => new Book(rows),
  book = create(),
  area = 'me',
  name = 'stern.garten'
const day = 86_400_000,
  now = Date.now(),
  renewAt = now + 91 * day,
  back = renewAt + day,
  drawAt = back + 90 * day
const request = (book, op, key, at, alias = name, more = {}) =>
  book.request(
    {
      op,
      name: alias,
      area,
      ...(['claim', 'apply'].includes(op) ? { spare: keyId(spare) } : {}),
      ...more,
    },
    key,
    at,
  )
const issue = (book, op, key, at, alias = name, more = {}) =>
  book.issue(request(book, op, key, at, alias, more), issuer, at)
let refusals = 0
function refused(code, run) {
  assert.throws(run, (e) => e.code === code, 'Expected ' + code)
  refusals++
}

// A display label may be anything. It never becomes a book identifier.
assert.equal(nameKey('北京'), null)
const first = issue(book, 'claim', owner, now)
const oldHead = book.head()
const copy = create()
copy.apply(book.delta(), now)
for (const alias of [name, 'stern-garten', 'sterngarten', 'st.ern-gar.ten']) {
  const found = book.lookup(area, alias, now)
  assert.equal(found.name, name)
  assert.equal(found.owner, keyId(owner))
  refused('taken', () => issue(book, 'claim', other, now, alias))
  const light = create(),
    p = book.proof(area, alias)
  assert.equal(light.apply(p, now, area, alias).name, name)
  assert.equal(light.lookup(area, name, now).owner, keyId(owner))
  assert.equal(light.owned(keyId(owner), now)[0].name, name)
}
const wrong = structuredClone(book.proof(area, 'sterngarten'))
wrong.opening.name = 'stern-garten'
refused('opening', () => create().apply(wrong, now, area, 'sterngarten'))
refused('spare', () => issue(book, 'renew', owner, now, name, { spare: keyId(other) }))
const move = book.request({ op: 'move', area, name }, owner, now, keyId(other))
refused('spare', () => book.issue(accept(move, other), issuer, now))
refused('request', () =>
  book.issue(
    book.request({ op: 'transfer', area, name, spare: keyId(reserve) }, owner, now, keyId(other)),
    issuer,
    now,
  ),
)
refused('owner', () => issue(book, 'recover', other, now))
refused('spare', () => issue(book, 'recover', spare, now, name, { spare: keyId(other) }))
const legitimate = create()
legitimate.load(book.dump(), now)
legitimate.issue(legitimate.request({ op: 'move', area, name }, owner, now, spare), issuer, now)
assert.equal(legitimate.lookup(area, name, now).owner, keyId(spare))
refused('spare', () => issue(legitimate, 'recover', owner, now, name, { spare: keyId(other) }))
issue(legitimate, 'recover', owner, now)
assert.equal(legitimate.lookup(area, name, now).owner, keyId(owner))
assert.equal(legitimate.lookup(area, name, now).spare, keyId(spare))
console.log(
  'PASS one folded identity and one owner spelling, fixed key pair, dual consent for move, no direct transfer',
)

// Presence, reading a proof and ordinary refreshes never renew a grant.
for (let i = 0; i < 120; i++) {
  const t = now + i * day
  assert.equal(book.lookup(area, name, t).status, i < 90 ? 'active' : 'warning')
  assert.equal(book.lookup(area, name, t).until, now + 120 * day)
  assert.equal(book.owned(keyId(owner), t)[0].name, name)
}
assert.equal(book.lookup(area, name, now + 120 * day).status, 'expired')
assert.deepEqual(book.head(), oldHead)
const renewed = issue(book, 'renew', owner, renewAt, 'stern-garten')
assert.equal(renewed.opening.name, name)
assert.equal(renewed.body.since, now)
assert.equal(renewed.body.until, renewAt + 120 * day)
assert.equal(book.lookup(area, name, renewAt + 90 * day).status, 'warning')
assert.equal(book.lookup(area, name, renewAt + 120 * day).status, 'expired')
assert.notEqual(first.opening.salt, renewed.opening.salt)
assert.notEqual(first.body.request.commitment, renewed.body.request.commitment)
for (const { body, stamp, opening } of [first, renewed]) {
  assert.ok(Buffer.from(opening.salt, 'base64url').length >= 16)
  assert.ok(!JSON.stringify({ body, stamp }).includes(name))
  assert.ok(!JSON.stringify({ body, stamp }).includes(opening.salt))
}
const omitted = structuredClone(book.dump())
omitted[1].opening = null
refused('missing-opening', () => create().load(omitted, renewAt))
const edited = structuredClone(book.dump())
edited[0].opening.salt = renewed.opening.salt
refused('opening', () => create().load(edited, renewAt))
const cache = create()
cache.apply(book.proof(area, name), renewAt, area, name)
const idle = create()
idle.apply(book.proof(area, name), renewAt, area, name)
const before = book.dump().map((e) => e.stamp)
const mirror = create()
mirror.load(book.dump(), renewAt)
const present = mirror.head()
refused('owner', () => issue(book, 'release', other, back))
refused('spare', () => issue(book, 'release', owner, back, name, { spare: keyId(last) }))
const returned = issue(book, 'release', owner, back, 'sterngarten')
const update = book.checkpoint(idle.head())
const badUpdate = structuredClone(update)
badUpdate.stamp.sig = first.stamp.sig
refused('issuer-signature', () => idle.observe(badUpdate, back))
assert.equal(idle.lookup(area, name, back).owner, keyId(owner))
assert.equal(idle.observe(update, back), true)
assert.equal(idle.lookup(area, name, back).status, 'unknown')
assert.equal(idle.owned(keyId(owner), back).length, 0)
assert.equal(idle.observe(book.checkpoint(idle.head()), back), false)
const withoutSecrets = (entries) => {
  const serialized = JSON.stringify(entries)
  for (const token of [
    name,
    'sterngarten',
    'stern-garten',
    first.opening.salt,
    renewed.opening.salt,
  ])
    assert.equal(serialized.includes(token), false, 'a retired opening must be gone')
}
assert.deepEqual(
  book
    .dump()
    .slice(0, 2)
    .map((e) => e.stamp),
  before,
)
withoutSecrets(book.dump())
assert.equal(returned.opening, null)
assert.equal(book.lookup(area, name, back).status, 'free')
assert.deepEqual(book.owned(keyId(owner), back), [])
assert.equal(book.proof(area, name).neighbor, null)
cache.apply(book.proof(area, name, cache.head(area)), back, area, name)
assert.equal(cache.lookup(area, name, back).status, 'free')
withoutSecrets(cache.snapshot())
const pins = create()
pins.load(cache.snapshot(), back)
assert.deepEqual(pins.head(area), cache.head(area))
assert.equal(pins.lookup(area, name, back).status, 'unknown')
const page = book.delta(present)
assert.equal(page.entries.length, 1)
mirror.apply(page, back)
withoutSecrets(mirror.snapshot())
assert.deepEqual(mirror.head(), book.head())
// The aligned prefix still has the old grant but missed the renewal.
copy.apply(book.delta(oldHead), back)
withoutSecrets(copy.snapshot())
const cold = create()
cold.load(JSON.parse(JSON.stringify(book.snapshot())), back)
assert.deepEqual(cold.head(), book.head())
const staged = create()
staged.apply(book.delta(undefined, area, name, 1), back)
assert.equal(staged.lookup(area, name, back).status, 'unknown')
refused('missing-opening', () => staged.snapshot())
staged.apply(book.delta(staged.head()), back)
assert.deepEqual(staged.head(), book.head())
console.log(
  'PASS daily reads do not extend 90+30 days, fresh salts, release erases old openings, signed roots and cold, lagging and light replicas',
)

// The issuer checks a private comparison for each random return. Its public copies carry no
// plain name, old salt or public spelling hash.
refused('lottery', () => issue(cold, 'claim', last, back, 'stern-garten'))
refused('lottery', () => issue(cold, 'claim', last, drawAt - 1, 'sterngarten'))
refused('deadline', () => cold.draw(area, name, issuer, drawAt - 1))
refused('deadline', () => issue(cold, 'apply', other, back, 'different'))
const entered = issue(cold, 'apply', other, back, 'sterngarten')
refused('duplicate', () => issue(cold, 'apply', other, back, 'stern-garten'))
issue(cold, 'apply', last, drawAt - 1, 'stern-garten')
withoutSecrets(cold.snapshot())
refused('deadline', () => issue(cold, 'apply', reserve, drawAt))
refused('lottery', () => issue(cold, 'claim', last, drawAt))
const restart = create()
restart.load(cold.snapshot(), drawAt)
assert.deepEqual(restart.drawDue(issuer, drawAt - 1), [])
const awards = restart.drawDue(issuer, drawAt)
assert.equal(awards.length, 1)
assert.deepEqual(restart.drawDue(issuer, drawAt), [])
const [award] = awards
const winner = [other, last].find((p) => keyId(p) === award.body.request.owner)
assert.ok(winner)
assert.equal(award.body.until, drawAt + 30 * day)
withoutSecrets(restart.snapshot())
refused('deadline', () => restart.draw(area, name, issuer, drawAt))
refused('lottery', () => issue(restart, 'claim', winner === last ? other : last, drawAt))
refused('opening', () =>
  restart.issue({ ...entered.body.request, opening: first.opening }, issuer, drawAt),
)
const drawn = create()
drawn.load(restart.snapshot(), drawAt)
issue(drawn, 'claim', winner, drawAt, 'stern-garten')
assert.equal(drawn.lookup(area, name, drawAt).owner, keyId(winner))
assert.equal(drawn.lookup(area, name, drawAt).name, 'stern-garten')
const noApplicants = create()
noApplicants.load(book.snapshot(), drawAt)
assert.equal(noApplicants.draw(area, name, issuer, drawAt), null)
issue(noApplicants, 'claim', other, drawAt)
const noRedemption = create()
noRedemption.load(restart.snapshot(), drawAt)
issue(noRedemption, 'claim', reserve, drawAt + 30 * day)
console.log(
  'PASS 90-day rest, two distinct signed applications, one entry per key, draw and restart, winner only, empty and unredeemed rounds',
)

// A bad last entry undoes both an erasure and earlier applications in the same page. Applying
// a correct page again cannot restore deleted openings.
const checkpoint = create()
checkpoint.load([first, renewed], renewAt)
const pageWithDraw = restart.delta(checkpoint.head())
const damaged = structuredClone(pageWithDraw)
damaged.entries.at(-1).stamp.sig = first.stamp.sig
refused('issuer-signature', () => checkpoint.apply(damaged, drawAt))
assert.equal(checkpoint.lookup(area, name, drawAt).owner, keyId(owner))
assert.equal(checkpoint.dump()[0].opening.salt, first.opening.salt)
checkpoint.apply(pageWithDraw, drawAt)
withoutSecrets(checkpoint.snapshot())
checkpoint.apply(pageWithDraw, drawAt)
withoutSecrets(checkpoint.snapshot())
assert.deepEqual(checkpoint.head(), restart.head())
const freshReader = create()
const together = structuredClone(restart.delta())
together.entries[0] = first
together.entries[1] = renewed
together.entries.at(-1).stamp.sig = first.stamp.sig
refused('issuer-signature', () => freshReader.apply(together, drawAt))
assert.equal(freshReader.size, 0)
assert.deepEqual(freshReader.dump(), [])
freshReader.apply(restart.delta(), drawAt)
assert.deepEqual(freshReader.head(), restart.head())
const disputed = create()
disputed.load([first], now)
disputed.freeze(area, name, 'Case 468', issuer, now)
issue(disputed, 'release', owner, back)
withoutSecrets(disputed.snapshot())
const disputeCopy = create()
disputeCopy.load(disputed.snapshot(), back)
refused('frozen', () => issue(disputeCopy, 'claim', other, drawAt))
refused('frozen', () => issue(disputeCopy, 'apply', other, drawAt))
console.log(
  'PASS atomic rollback, correct replay and no reintroduction of erased openings,',
  refusals,
  'refusals',
)
