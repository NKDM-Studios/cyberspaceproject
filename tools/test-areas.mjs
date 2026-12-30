// Tests of the name areas. Public lists and disposable operators exist in memory only.
// No real book key is used.
import assert from 'node:assert/strict'
import { validSignature } from '../src/node/net/protocol.mjs'
import {
  areas,
  labels,
  areaFile,
  signAreas,
  verifyAreas,
  languages,
} from '../src/node/names/areas.mjs'
import { parseAddress, formatAddress } from '../src/node/names/address.mjs'

const fresh = () => crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const id = async (pair) =>
  'ed25519:' +
  Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
const root = await fresh(),
  operator = await fresh(),
  other = await fresh()
const pin = await id(root),
  first = await id(operator),
  second = await id(other)
assert.equal(root.privateKey.extractable, false)
const rows = areas.map((a) => ({ ...a, key: a.id === 'company' ? second : first }))
const doc = await signAreas(rows, root)
const file = areaFile(doc)
const accepted = await verifyAreas(file, pin)
assert.ok(validSignature(doc), 'canonical wire format')
assert.ok(
  Object.isFrozen(accepted) && Object.isFrozen(accepted[0]) && Object.isFrozen(accepted[0].labels),
)
assert.deepEqual(accepted, rows)
assert.deepEqual(await verifyAreas(JSON.stringify(doc), pin), rows)
assert.deepEqual(await verifyAreas(file.replaceAll('\n', '\r\n'), pin), rows)
assert.equal(file.trim().split('\n').length, rows.length + 2)
assert.deepEqual(
  accepted.filter((a) => a.open).map((a) => a.id),
  ['me', 'company', 'games', 'play'],
)
assert.equal(accepted.find((a) => a.id === 'company').proof, 'domain')
assert.equal(accepted.find((a) => a.id === 'company').key, second)
assert.equal(accepted.find((a) => a.id === 'play').days, 30)
assert.ok(accepted.every((row) => Object.keys(row.labels).length === languages.length))
assert.ok(!accepted.some((a) => ['central', 'city', 'land', 'home'].includes(a.id)))

// A new entry signed by the authority takes effect immediately in the same parser.
const garden = {
  id: 'garden',
  open: true,
  who: 'everyone',
  days: 30,
  proof: 'none',
  key: second,
  labels: labels('garden|Garten|jardin|jardín|jardim|giardino|ogród|bahçe|сад|庭|花园|बगीचा|حديقة'),
}
const next = await signAreas([...rows, garden], root, 2)
const updated = await verifyAreas(areaFile(next), pin, doc)
assert.equal(parseAddress('garden/test'), null)
assert.equal(parseAddress('Garten/Mühle', updated).url, 'cyber://garden/muehle')
assert.equal(formatAddress({ area: '花园', name: 'test' }, updated), 'cyber://garden/test')
assert.deepEqual(await verifyAreas(next, pin, next), updated)

let refusals = 0
async function refused(promise) {
  await assert.rejects(promise)
  refusals++
}
await refused(verifyAreas(doc, second))
await refused(verifyAreas(doc, pin, next))
await refused(verifyAreas(await signAreas(rows, root, 2), pin, next))
await refused(verifyAreas(await signAreas(rows, other), pin))
await refused(verifyAreas({ ...doc, key: second }, second))
await refused(verifyAreas({ ...doc, seq: 4 }, pin))
await refused(verifyAreas({ ...doc, sig: doc.sig.slice(0, -1) }, pin))
await refused(verifyAreas({ ...doc, debug: true }, pin))
await refused(verifyAreas(file.replace('"seq":1', '"seq":2,"seq":1'), pin))
await refused(verifyAreas(file.slice(0, 100), pin))
await refused(verifyAreas(' '.repeat(524289), pin))
for (const update of [
  { key: second },
  { open: false },
  { proof: 'date' },
  { days: 30 },
  { who: 'host' },
  { labels: { ...rows[0].labels, de: 'Mein' } },
]) {
  const altered = [{ ...rows[0], ...update }, ...rows.slice(1)]
  await refused(verifyAreas({ ...doc, areas: altered }, pin))
}
for (const update of [
  { id: 'me' },
  { id: 'city' },
  { id: 'home' },
  { id: 'home.example' },
  { id: 'aaaa-bbbb-cccc-dddd' },
  { open: 'yes' },
  { days: 0 },
  { days: 1.5 },
  { days: 999999 },
  { proof: 'never' },
  { who: 'nobody' },
  { key: 'invalid' },
  { labels: { ...garden.labels, de: 'Stadt' } },
  { labels: { ...garden.labels, uk: 'саd' } }, // Mixed scripts.
  { labels: { ...garden.labels, uk: 'сад\u200b' } },
  { labels: { ...garden.labels, hi: '' } },
  { labels: { en: 'garden' } },
]) {
  await refused(signAreas([...rows, { ...garden, ...update }], root, 2))
}
console.log(
  'PASS',
  rows.length,
  'area rules,',
  rows.filter((a) => a.open).length,
  'open,',
  languages.length,
  'languages,',
  Buffer.byteLength(file),
  'bytes, compatible signature, +1 signed line,',
  refusals,
  'refusals',
)
