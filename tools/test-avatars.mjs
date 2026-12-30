// node tools/test-avatars.mjs <absolute disposable test directory>
// No network, private identity, active program or browser required.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { parse, write } from '../src/viewer/lang.mjs'
import { parseAvatar, AVATAR_BYTES, AVATAR_PARTS } from '../src/viewer/avatar-text.mjs'
import { avatars } from '../src/node/avatars.mjs'

const root = process.argv[2]
assert.ok(root && isAbsolute(root), 'Supply an absolute disposable directory')
const own = join(root, 'avatar-proof', 'own'),
  guest = join(root, 'avatar-proof', 'guest')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const text = (name, body = '<ball/>') => '<avatar name="' + name + '">' + body + '</avatar>'
const piece = (body) => text('Komet', body)
const core = piece(
  '<define id="fin"><shape points="0 0 1 1 1 0"/></define><group color="#78ccde">' +
    '<repeat on="ring" count="4"><use of="fin"/></repeat><line end="0 1 0"/><box/><tube/><ring/></group>',
)
const doc = parseAvatar(core)
assert.equal(doc.tag, 'avatar')
assert.equal(doc.attrs.name, 'Komet')
assert.equal(parseAvatar(write(doc)).children[1].children.length, 5)
assert.equal(parseAvatar(piece('<ball color="#ffffff"/>')).children[0].attrs.color, '#cccccc')
assert.throws(() => parse(core))
assert.ok(parse('<node name="Local"><service name="Public"/></node>'))
const exact = Buffer.byteLength(text('星'))
assert.ok(parseAvatar(text('星') + ' '.repeat(AVATAR_BYTES - exact)))
assert.ok(parseAvatar(piece('<ball/>'.repeat(AVATAR_PARTS))))
assert.ok(parseAvatar(piece('<repeat count="200"><box/><ball/></repeat>')))
const bad = [
  '<node/>',
  '<avatar/>',
  '<avatar name="No"/>',
  text('   '),
  text('../hidden'),
  text('https://example.test'),
  text('No\u202e'),
  text('樹') + ' '.repeat(AVATAR_BYTES - exact + 1),
  text('ok') + text('other'),
  piece('<service/>'),
  piece('<link/>'),
  piece('<place id="room"/>'),
  piece('<text value="no"/>'),
  piece('<on event="start"><say value="hello"/></on>'),
  piece('<say value="no"/>'),
  piece('<model file="a.glb"/>'),
  piece('<image file="a.png"/>'),
  piece('<swarm/>'),
  piece('<line to="0 1 0"/>'),
  piece('<ball to="#room"/>'),
  piece('<ball file="bad"/>'),
  piece('<ball color="#ffb765"/>'),
  piece('<group color="#f0c522"><ball/></group>'),
  piece('<ball spin="2"/>'),
  piece('<ball show="me"/>'),
  piece('<ball onload="bad"/>'),
  piece('<ball/><script/>'),
  piece('<!-- hidden --><box/>'),
  piece('<ball/><ball r="NaN"/>'),
  piece('<ball r="42"/>'),
  piece('<ball r="1" r="2"/>'),
  piece('<ball/>'.repeat(401)),
  piece('<repeat count="200"><ball/><ring/></repeat><tube/>'),
  piece('<repeat count="1.1"><ball/></repeat>'),
  piece('<use of="away"/>'),
  piece('<define id="a"><use of="a"/></define><use of="a"/>'),
  piece('<define id="a"><ball/></define><define id="a"><box/></define><use of="a"/>'),
  piece(
    '<define id="a"><repeat count="21"><ring/></repeat></define><repeat count="20"><use of="a"/></repeat>',
  ),
  piece('<repeat count="200"><repeat count="200"><group/></repeat></repeat><ball/>'),
]
for (const source of bad) assert.throws(() => parseAvatar(source), undefined, source.slice(0, 100))

const host = avatars(own),
  none = { hash: null, size: 0 }
assert.deepEqual(host.activate(null), none)
const a = host.save('alpha', text('Alpha')),
  b = host.save('bravo', text('Bravo'))
assert.deepEqual(host.model(), none)
assert.equal(host.active(a.hash), null)
assert.equal(host.read('bravo'), text('Bravo'))
assert.equal(host.list().active, null)
assert.deepEqual(host.activate('alpha'), { hash: a.hash, size: a.size })
assert.equal(host.active(a.hash).toString(), text('Alpha'))
assert.equal(host.active(b.hash), null)
assert.throws(() => host.save('alpha', bad[0]))
assert.equal(host.model().hash, a.hash)
assert.throws(() => host.activate('absent'))
assert.equal(avatars(own).list().active, 'alpha')
const c = host.save('alpha', text('Gamma'))
assert.equal(host.active(a.hash), null)
assert.equal(host.active(c.hash).toString(), text('Gamma'))
host.activate('bravo')
assert.equal(host.active(c.hash), null)
assert.equal(host.active(b.hash).toString(), text('Bravo'))
assert.equal(host.active('../bravo'), null)
assert.ok(!fs.existsSync(join(own, 'public')))
for (const invalid of [
  '../test',
  'foo/bar',
  'foo\\bar',
  'file:stream',
  'CON',
  'nul',
  '.',
  'x'.repeat(49),
]) {
  assert.throws(() => host.save(invalid, text('No')))
  assert.throws(() => host.read(invalid))
}
const active = join(own, 'avatars', 'active')
fs.writeFileSync(active, '../bravo')
assert.deepEqual(host.model(), none)
assert.equal(host.active(b.hash), null)
host.activate('bravo')
fs.writeFileSync(join(own, 'avatars', 'bravo.xml'), bad[0])
assert.deepEqual(host.model(), none)
assert.equal(host.active(b.hash), null)
assert.equal(
  host.list().items.find((i) => i.id === 'bravo'),
  undefined,
)
host.save('bravo', text('Bravo'))
assert.deepEqual(host.activate(''), none)

const samples = ['Alpha', 'Bravo', 'Gamma'].map((n) => Buffer.from(text(n)))
const [x, y, z] = samples.map(hash)
const cacheBytes = samples[0].length * 2
assert.throws(() => avatars(guest, { cacheBytes: 200000001 }))
const reader = avatars(guest, { cacheBytes })
for (const data of samples.slice(0, 2)) reader.cachePut(hash(data), data)
assert.deepEqual(reader.cacheGet(x), samples[0]) // Promote the oldest across a restart.
const again = avatars(guest, { cacheBytes })
again.cachePut(z, samples[2])
assert.equal(again.cacheGet(y), null)
assert.deepEqual(again.cacheGet(x), samples[0])
assert.deepEqual(again.cacheGet(z), samples[2])
const cache = join(guest, 'cache', 'avatars')
assert.equal(
  fs.readdirSync(cache).reduce((s, f) => s + fs.statSync(join(cache, f)).size, 0),
  cacheBytes,
)
fs.writeFileSync(join(cache, x), samples[1])
assert.equal(again.cacheGet(x), null, 'same size, wrong hash')
assert.throws(() => again.cachePut(x, samples[1]))
assert.equal(again.cacheGet('../other'), null)
assert.throws(() => again.cachePut('../other', samples[0]))
for (const item of [Buffer.from(bad[0]), Buffer.from([0xff]), Buffer.alloc(AVATAR_BYTES + 1)]) {
  assert.throws(() => again.cachePut(hash(item), item))
}
console.log(
  'PASS avatars:',
  AVATAR_BYTES,
  'UTF-8 bytes,',
  AVATAR_PARTS,
  'expanded parts,',
  bad.length,
  'rejections, private selection, restart, digest on read and persisted LRU',
)
