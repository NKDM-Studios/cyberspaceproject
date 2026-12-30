// node tools/test-address.mjs. Table rows are [input, kind, expected path].
// Rows that contain only an input must be refused. All examples are test data.
import assert from 'node:assert/strict'
import { parseAddress, formatAddress, normalizeName, nameKey } from '../src/node/names/address.mjs'
import { areas, places, languages } from '../src/node/names/areas.mjs'

const table = [
  ['cyber://central', 'central', 'central'],
  ['CYBER://CENTRAL/3-042', 'central', 'central/3-042'],
  ['Zentrale/2-015', 'central', 'central/2-015'],
  ['land/DE', 'land', 'land/de'],
  ['country/jp', 'land', 'land/jp'],
  ['city/DK', 'city', 'city/dk'],
  ['Stadt/DE/3-042', 'city', 'city/de/3-042'],
  ['cyber://home/Werkstatt', 'name', 'home/werkstatt'],
  ['Zuhause/Mühle-2', 'name', 'home/muehle-2'],
  ['Me/Straße', 'name', 'me/strasse'],
  ['ICH/A\u0308nderung', 'name', 'me/aenderung'],
  ['company/ÖL-Äther', 'name', 'company/oel-aether'],
  ['Spiele/Grüße/Übung', 'name', 'games/gruesse/uebung'],
  ['games/abc', 'name', 'games/abc'],
  ['games/abc.def', 'name', 'games/abc.def'],
  ['Ich/Wölke.Baum/Raum-2', 'name', 'me/woelke.baum/raum-2'],
  ['home/a.b.c', 'name', 'home/a.b.c'],
  ['company/site.test', 'name', 'company/site.test'],
  ['games/999', 'name', 'games/999'],
  ['games/' + 'a'.repeat(32), 'name', 'games/' + 'a'.repeat(32)],
  ['games/' + 'ö'.repeat(16), 'name', 'games/' + 'oe'.repeat(16)],
  ['games/Schach/Tisch-1', 'name', 'games/schach/tisch-1'],
  ['games/central', 'name', 'games/central'],
  ['Buehne/echo', 'name', 'stage/echo'],
  ['cyber://Spielwiese/Probe', 'name', 'play/probe'],
  ['ŞİRKET/TEST', 'name', 'company/test'],
  ['ігри/schach', 'name', 'games/schach'],
  ['遊び場/demo', 'name', 'play/demo'],
  ['游戏/abc', 'name', 'games/abc'],
  ['खेल/abc', 'name', 'games/abc'],
  ['ألعاب/demo', 'name', 'games/demo'],
  ['cyber://aaaa-bbbb-cccc-dddd', 'address', 'aaaa-bbbb-cccc-dddd'],
  ['0123-4567-89ab-cdef/Room', 'address', '0123-4567-89ab-cdef/room'],
  ['WWWW-ZZZZ-HJKM-NPQR', 'address', 'wwww-zzzz-hjkm-npqr'],
  ['cyber://games.example', 'domain', 'games.example'],
  ['chess.games', 'domain', 'chess.games'],
  ['HTTP.EXAMPLE/Test', 'domain', 'http.example/test'],
  ['Bücher.example', 'domain', 'xn--bcher-kva.example'],
  ['a.b.example/raum', 'domain', 'a.b.example/raum'],
  ['central.example/Raum-1', 'domain', 'central.example/raum-1'],
  [null],
  [undefined],
  [42],
  [{}],
  [''],
  ['  '],
  ['cyber://'],
  ['cyber:/games/test'],
  ['http://games/test'],
  ['//games/test'],
  ['cyber:///games/test'],
  ['games'],
  ['games/'],
  ['games/a'],
  ['games/ab'],
  ['games/-abc'],
  ['games/abc-'],
  ['games/bad--name'],
  ['games/abc_xyz'],
  ['games/abc..def'],
  ['games/.abc'],
  ['games/abc.'],
  ['games/abc.-def'],
  ['games/abc-.def'],
  ['games/abc/room.part'],
  ['site.test/room.part'],
  ['home/..'],
  ['me/ab.c' + 'z'.repeat(29)],
  ['games/abc xyz'],
  ['games/abc/'],
  ['games//name'],
  ['games/name//room'],
  ['games/name/a/b'],
  ['games/name/42'],
  ['games/name/' + 'z'.repeat(32)],
  ['games/name#secret'],
  ['games/name?x=1'],
  ['games/a%2fb'],
  ['games/..'],
  ['games/name/..'],
  ['games\\abc'],
  ['unknown/abc'],
  ['games/ábč'],
  ['games/аbc'], // Cyrillic a.
  ['gаmes/schach'],
  ['games/gοal'], // Greek omicron.
  ['games/Knoten'],
  ['games/Ａbc'],
  ['games/ta\u200bg'],
  ['games/test\u202e'],
  ['games/test\n'],
  ['games/' + 'a'.repeat(33)],
  ['games/' + 'ß'.repeat(17)],
  ['x'.repeat(10000)],
  ['user@example.org'],
  ['example.org:443'],
  ['.example'],
  ['a..example'],
  ['a.example.'],
  ['a.-example'],
  ['bad-.example'],
  ['foo_bar.example'],
  ['127.0.0.1'],
  ['[::1]'],
  ['a.1'],
  ['a.b'],
  ['a.example/a/b'],
  ['a'.repeat(64) + '.example'],
  ['a.еxample'], // Cyrillic e.
  ['aaaa-bbbb-cccc-iiii'],
  ['aaaa-bbbb-cccc-oo00'],
  ['aaaa-bbbb-cccc-dddd/a/b'],
  ['land'],
  ['land/de/3-042'],
  ['city'],
  ['city/usa'],
  ['city/33'],
  ['city/de/0-001'],
  ['city/de/bad'],
  ['central/3-000'],
  ['central/3-42'],
  ['central/de/3-042'],
]
for (const [input, kind, path] of table) {
  const found = parseAddress(input),
    label = JSON.stringify(input)?.slice(0, 90)
  if (!kind) {
    assert.equal(found, null, label)
    continue
  }
  assert.equal(found?.kind, kind, label)
  assert.equal(found.path, path)
  assert.equal(found.url, 'cyber://' + path)
  assert.equal(formatAddress(found), found.url)
  assert.deepEqual(parseAddress(found.url), found)
}
assert.deepEqual(parseAddress('spiele/Schach/Tisch-1'), {
  kind: 'name',
  area: 'games',
  name: 'schach',
  room: 'tisch-1',
  path: 'games/schach/tisch-1',
  url: 'cyber://games/schach/tisch-1',
})
assert.equal(normalizeName('GRÜẞE'), 'gruesse')
assert.equal(normalizeName('test-2'), 'test-2')
assert.equal(normalizeName('bad/name'), null)
for (const name of ['Wölke.Baum', 'woelke-baum', 'woelkebaum'])
  assert.equal(nameKey(name), 'woelkebaum')
assert.equal(nameKey('abc..def'), null)
assert.equal(nameKey('me/abc'), null)
assert.equal(nameKey('cyrilliс'), null) // Cyrillic c.
assert.equal(
  formatAddress({ area: 'games', name: 'Straße', room: 'Tor' }),
  'cyber://games/strasse/tor',
)
assert.equal(formatAddress({ area: 'games', name: 'abc/def' }), null)
assert.equal(formatAddress({ kind: 'domain', name: 'central' }), null)
assert.equal(formatAddress({ kind: 'land', name: 'de', room: 'door' }), null)
let aliases = 0
for (const area of [...places, ...areas]) {
  const suffix =
    area.id === 'central' ? '/3-042' : ['city', 'land'].includes(area.id) ? '/de' : '/name'
  for (const lang of languages) {
    const addr = parseAddress(area.labels[lang] + suffix)
    assert.equal(addr?.path, area.id + suffix, area.id + ' ' + lang)
    aliases++
  }
}
console.log(
  'PASS',
  table.length,
  'address cases,',
  aliases,
  'localized area spellings in',
  languages.length,
  'languages, round trips and mixed scripts',
)
