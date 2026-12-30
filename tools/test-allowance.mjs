// Tests of the file size allowances: download limits of rooms and the exterior of a node.
//   node tools/test-allowance.mjs <absolute directory under _temp>
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { png, glb } from './samples.mjs'
import { parse } from '../src/viewer/lang.mjs'
import { exterior, fit, limits, references, door, cost } from '../src/viewer/allowance.mjs'
import { readGlb } from '../src/viewer/glb.mjs'
import { Store } from '../src/node/store.mjs'
import { sight } from '../src/node/seen.mjs'

const tmp = process.argv[2]
assert(tmp && isAbsolute(tmp) && tmp.split(/[\\/]/).includes('_temp'))
const dir = mkdtempSync(join(tmp, 'allowance-'))
const models = Array.from({ length: 10 }, (_, i) => 'f' + i + '.glb')
const template = '<define id="panel"><image file="outside.png"/></define>'
const room =
  '<place id="room" name="Room">' +
  models.map((f) => '<model file="' + f + '"/>').join('') +
  '<model file="f0.glb"/></place>'
const doc = parse(
  '<node>' + template + '<repeat count="3"><use of="panel"/></repeat>' + room + '</node>',
)
assert.equal(references(doc).get('outside.png'), 3)
assert.equal(references(doc, 'room').size, 10)
for (const phone of [false, true]) {
  const size = Object.fromEntries(models.map((f) => [f, limits(phone).room / 10]))
  assert.deepEqual(door(doc, 'room', size, phone), {
    bytes: limits(phone).room,
    exact: true,
    ask: false,
  })
  size[models[0]]++
  assert.equal(door(doc, 'room', size, phone).ask, true)
  assert.deepEqual(door(doc, 'room', {}, phone), { bytes: 30_000_000, exact: false, ask: true })
}
console.log('PASS room 10 and 25 MB, +1 byte, old descriptions, duplicates and nested definitions')
const outside = png(2048, 2048, () => [1, 2, 3]),
  files = new Map([['outside.png', outside]])
assert.equal(exterior(doc, files).ok, false)
assert.equal(exterior(doc, files).bytes, outside.length)
const shop = new Store(dir)
shop.files.add('outside.png', outside)
assert.throws(
  () => shop.pack(parse('<node><repeat count="3"><image file="outside.png"/></repeat></node>')),
  /3.*64/,
)
shop.pack(
  parse(
    '<node><place id="room" name="Room"><repeat count="3"><image file="outside.png"/></repeat></place></node>',
  ),
)
const sample = readGlb(glb())
assert(cost(sample, 2048) > 64 * 64 * 4)
assert.equal(fit(sample, 2048, 1), null)
const big = png(
  640,
  640,
  (() => {
    let k = 17
    return () => {
      k = (Math.imul(k, 1664525) + 1013904223) >>> 0
      return [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255]
    }
  })(),
)
assert(big.length > 1e6 && big.length <= 1.5e6)
const three = parse('<node><image file="a.png"/><image file="b.png"/><image file="c.png"/></node>')
assert(!exterior(three, new Map(['a.png', 'b.png', 'c.png'].map((f) => [f, big]))).ok)
for (const phone of [false, true]) {
  const cap = limits(phone),
    results = []
  for (let n = 0; n < 100; n++) {
    const bill = { gpu: 0, bytes: 0 }
    for (let i = 0; i < 50; i++) {
      const plan = fit({ width: 2048, height: 2048 }, phone ? 1024 : 2048, cap.gpu - bill.gpu)
      if (!plan) break
      bill.gpu += plan.gpu
    }
    assert(bill.gpu <= cap.gpu)
    results.push(bill.gpu)
  }
  console.log(
    'PASS',
    phone ? 'phone' : 'desktop',
    '100 exteriors, 50 textures each, maximum calculated GPU bytes',
    Math.max(...results),
  )
}
const key = 'ed25519:' + 't'.repeat(43),
  original = { key, presence: { ageVerified: 1 } }
let now = 25 * 86400000
const first = sight(dir, () => now)
assert.equal(first({ ...original }).presence.ageVerified, now)
first.save()
assert(!readFileSync(join(dir, 'cache', 'shows.json'), 'utf8').includes(key))
now += 7 * 86400000
const next = sight(dir, () => now)
assert.equal(next({ ...original }).presence.ageVerified, now - 7 * 86400000)
assert.equal(original.presence.ageVerified, 1)
console.log('PASS independent local observation survives restart without storing public key')
