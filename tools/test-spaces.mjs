// Tests the grouping of nodes into spaces. No network.
// These fixtures never enter the viewer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  members,
  totals,
  destinations,
  groupFor,
  positions,
  exhibition,
  spaceKeys,
  topicKeys,
} from '../src/viewer/spaces.mjs'
import { topics, presenceCard } from '../src/viewer/presence-card.mjs'
import { constellation, silhouettes, oldSigns } from '../src/viewer/web-signs.js'
import * as THREE from '../src/viewer/vendor/three/three.module.js'

const now = 1_900_000_000_000,
  day = 86400000
const rows = [
  { id: 'me', open: true },
  { id: 'games', open: true },
  { id: 'newarea', open: true },
]
function group(n, topic = 'art', home = 'me') {
  return Array.from({ length: n }, (_, i) => ({
    real: true,
    id: 'test-' + topic + i,
    presence: { home, topic, shows: [] },
  }))
}
for (const n of [4, 5, 6]) {
  const nodes = [...group(n), ...group(14 - n, 'nature')]
  const data = totals(nodes),
    dest = destinations(rows, true, data)
  const grouped = members(nodes, 'me', dest, data)
  assert.equal(groupFor(data, 'me', 'art'), n < 5 ? 'other' : 'art')
  assert.equal(grouped.get(n < 5 ? 'other' : 'art').length, n)
  assert.equal(positions(grouped, { x: 0, y: 0, z: 0 }).length, nodes.length)
}
for (const n of [11, 12, 13]) {
  const nodes = group(n),
    data = totals(nodes),
    areas = destinations(rows, true, data)
  assert.equal(areas.get('me').open, n >= 12)
  assert.equal(destinations(rows, false, data).get('me').open, false)
  assert.equal(destinations([], true, data).get('me').open, false)
  assert.equal(members(nodes, 'central', areas, data).get('other')?.length ?? 0, n < 12 ? n : 0)
  assert.equal(members(nodes, 'me', areas, data).size, n >= 12 ? 1 : 0)
}
for (const [id, names] of Object.entries(topics)) {
  assert.ok(Object.hasOwn(spaceKeys, id))
  for (const name of names) assert.ok(Object.hasOwn(topicKeys, name))
}
const future = (home, topic = 'other') =>
  presenceCard({ v: 1, home, topic, shows: [] }, { strict: true })
for (const bad of [
  '__proto__',
  'prototype',
  'constructor',
  'home',
  'web',
  'earth',
  'central',
  'city',
  'land',
  '-id',
  'abc--def',
  'id-',
  'abc/def',
  'abcd-abcd-abcd-abcd',
  '?',
  'a'.repeat(25),
])
  assert.equal(future(bad), null)
assert.equal(future('newarea', 'learning'), null)
assert.equal(future('newarea').home, 'newarea')
assert.equal(future('play', 'prototype').topic, 'prototype')
const playCard = { ...future('play', 'prototype'), shows: [{ space: 'me', topic: 'art' }] }
assert.equal(presenceCard(playCard, { strict: true }), null)
assert.deepEqual(presenceCard(playCard).shows, [])
const extra = group(12, 'other', 'newarea')
assert.equal(destinations(rows, true, totals(extra)).get('newarea').open, true)
assert.equal(destinations(rows, false, {}).get('web').open, true)
assert.equal(destinations([], false, {}).get('earth').open, true)
const p = {
  home: 'company',
  ageVerified: now - 7 * day,
  started: now - 20 * day,
  published: now - 90000,
  shows: [{ space: 'me', topic: 'art', room: 'hall' }],
}
const show = (changes, hidden = new Set()) =>
  exhibition({ ...p, ...changes }, 'sender', 'me', hidden, now)
assert.deepEqual(show({}), {
  room: 'hall',
  topic: 'art',
  origin: 'company',
  published: now - 90000,
})
for (const b of [
  { home: 'play' },
  { ageVerified: false },
  { ageVerified: now - 7 * day + 1 },
  { published: 0 },
  { published: now + 7 * day },
  { ageVerified: null },
])
  assert.equal(show(b), null)
assert.ok(show({ started: null }))
const publicRows = [
  ...group(12),
  { real: true, id: 'sender', published: p.published, presence: { ...p, published: undefined } },
]
const near = totals(publicRows),
  space = destinations(rows, true, near)
assert.equal(
  members(publicRows, 'me', space, near, new Set(), now)
    .get('art')
    .filter((m) => m.show).length,
  1,
)
assert.equal(
  members(publicRows, 'me', space, near, new Set(['sender']), now)
    .get('art')
    .filter((m) => m.show).length,
  0,
)
assert.equal(show({}, new Set(['sender'])), null)
const places = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../web/places.json'), 'utf8'),
).places.map((p) => ({ tld: p.domain.slice(p.domain.lastIndexOf('.')) }))
assert.equal(places.length, 1000)
let seed = 18
const map = constellation(places, () => (seed = (seed * 16807) % 2147483647) / 2147483647)
assert.equal(map.labels.length, new Set(places.map((p) => p.tld)).size)
const pair = ['one.net', 'two.net', 'three.net'].map((domain) => ({ domain, tld: '.net' }))
const front = constellation(
  pair,
  () => 0.9,
  (host) => host === 'three.net',
)
assert.equal(front.labels[0].first, 2)
assert.equal(new Set(map.slots.map((p) => [p.x, p.y, p.z].join(' '))).size, 1000)
assert.ok(map.signs.every((n) => n > 0))
const counts = silhouettes().map((m) => m.length / 3)
assert.equal(counts.length, 6)
assert.ok(counts.every((n) => n > 0 && n < 500))
const g = oldSigns(THREE, map)
assert.ok(g.geometry.isInstancedBufferGeometry)
assert.equal(g.geometry.instanceCount, 1000)
assert.equal(g.geometry.groups.length, 0)
assert.equal(g.material.transparent, false)
console.log(
  'PASS 4/5/6 topics, 11/12/13 members, offline and signed rows, shows, ' +
    map.labels.length +
    ' spirals, one mesh × 1000, triangles ' +
    counts.join('/'),
)
