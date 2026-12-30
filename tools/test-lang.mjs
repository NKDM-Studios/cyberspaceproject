// Tests of the description language: parsing, writing, limits and visibility.
//   node tools/test-lang.mjs
import assert from 'node:assert/strict'
import { change } from '../src/viewer/words.js'
await change('de')
import {
  parse,
  write,
  visible,
  starter,
  weigh,
  notes,
  survey,
  guide,
  order,
  answer,
  EXAMPLE,
  ELEMENTS,
  LIMIT,
} from '../src/viewer/lang.mjs'
const ok = `<!-- a comment -->
<node name="Tom &amp; Co" form="crystal" color="#FFB765">
  <service name="Seite" to="https://example.org/a?b=1&amp;c=2"/>
  <service name="Werkstatt" to="https://secret.example" show="hint"/>
  <service name="SSH" show="me"/>
  <group at="0 4 0" show="me"><ball r="1"/></group>
  <repeat count="12" on="ring" r="8"><box size="1 1 1"/></repeat>
</node>`
const t = parse(ok),
  out = write(visible(t))
assert.equal(t.attrs.name, 'Tom & Co')
assert.equal(t.attrs.color, '#ffb765')
assert.equal(write(parse(write(t))), write(t))
for (const secret of ['Werkstatt', 'secret.example', 'SSH', 'ball'])
  assert(!out.includes(secret), secret + ' leaked')
assert(out.includes('<service show="hint"/>') && out.includes('Seite'))
assert.equal(parse(write(starter('x'))).attrs.form, 'sphere')
const bad = {
  script: '<node><script/></node>',
  attr: '<node onclick="x"/>',
  js: '<node><service to="javascript:alert(1)"/></node>',
  http: '<node><service to="http://192.168.1.1/"/></node>',
  file: '<node><service to="file:///c:/"/></node>',
  twice: '<node/><node/>',
  open: '<node><group></node>',
  number: '<node size="99"/>',
  nan: '<node size=""/>',
  proto: '<node __proto__="x"/>',
  ctor: '<node><constructor/></node>',
  text: '<node>hello</node>',
  empty: '',
  depth: '<node>' + '<group>'.repeat(20) + '</group>'.repeat(20) + '</node>',
  big: '<node name="' + 'x'.repeat(LIMIT.bytes) + '"/>',
  many: '<node><repeat count="200"><repeat count="200"><ball/></repeat></repeat></node>',
  quote: '<node name="a"b"/>',
}
for (const [k, v] of Object.entries(bad)) assert.throws(() => parse(v), { name: 'Error' }, k)
assert.deepEqual(
  parse('<node name="n" future="1"><hologram a="1"><ball/></hologram><ball r="2"/></node>', {
    strict: false,
  }).children.map((c) => c.tag),
  ['ball'],
)
assert.throws(() => parse('<node>\n<group>\n<foo/></group></node>'), /Zeile 3/)
// Templates, places, behaviour and files.
const e = parse(EXAMPLE)
assert.equal(write(parse(write(e))), write(e))
assert.deepEqual(notes(e), [])
assert.equal(weigh(e).length, 2)
assert.equal(
  parse('<node><line to="0 3 0"/></node>').children[0].attrs.end.join(),
  '0,3,0',
  'the first draft still reads',
)
assert.equal(parse('<node><text value="a&#10;b"/></node>').children[0].attrs.value, 'a\nb')
const wrong = {
  '<node><sphere/></node>': /ball/,
  '<node><ball radius="1"/></node>': /Gemeint ist wohl: r/,
  '<node><on event="near"><go to="#x"/></on></node>': /touch/,
  '<node><image/></node>': /file/,
  '<node><image file="../x.png"/></node>': /ohne Ordner/,
  '<node><image file="x.svg"/></node>': /Dateinamen/,
  '<node><place name="x"/></node>': /id/,
  '<node><ball to="javascript:x"/></node>': /https/,
  '<node><ball><box/></ball></node>': /kann nicht in <ball>/,
  '<node><define id="a"><use of="a"/></define></node>': /enthält sich selbst/,
}
for (const [text, says] of Object.entries(wrong)) assert.throws(() => parse(text), says, text)
assert.throws(
  () =>
    parse(
      '<node>' +
        Array.from(
          { length: 9 },
          (_, i) =>
            `<define id="a${i}"><repeat count="200"><use of="a${i + 1}"/></repeat></define>`,
        ).join('') +
        '<define id="a9"><ball/></define><use of="a0"/></node>',
    ),
  /verschachtelt|zeichnet/,
)
const secret = write(
  visible(
    parse(
      '<node><place id="keller" name="Keller" show="me"><ball/></place><place ' +
        'id="tor" name="Tor" show="hint"/><ball id="b" to="#keller"><on ' +
        'event="touch"><set part="weg"/><go to="#keller"/></on></ball><group ' +
        'id="weg" show="me"/><define id="d" show="me"><ball/></define><use of="d"/>' +
        '</node>',
    ),
  ),
)
for (const w of ['keller', 'Keller', 'Tor', 'tor', 'weg', '"d"', '<go', '<on'])
  assert(!secret.includes(w), w + ' leaked: ' + secret)
assert.equal(
  survey(parse('<node><image file="a.png"/><place id="x"><model file="b.glb"/></place></node>'))
    .files.size,
  2,
)
for (const tag of Object.keys(ELEMENTS)) assert(guide().includes(`<${tag}>`), tag)
assert(guide().length < 14000, 'the guide grows too long: ' + guide().length)
assert.equal(answer('Gern!\n```xml\n<node name="x">\n</node>\n```'), '<node name="x">\n</node>')
assert(order('blau', '<node/>', ['a.png']).includes('a.png'))
// Altitude in kilometres; negative values are below sea level.
for (const km of [-12, -0.035, 0, 0.4, 550, 35786, 50000]) {
  const h = parse(`<node name="n" height="${km}"/>`)
  assert.equal(h.attrs.height, km)
  assert.equal(parse(write(visible(h))).attrs.height, km, 'the height travels')
}
for (const v of ['-12.1', '50001', 'hoch', '', '550 km', '1e9', 'NaN']) {
  assert.throws(() => parse(`<node height="${v}"/>`), { name: 'Error' }, 'height ' + v)
  assert.equal(
    parse(`<node name="n" height="${v}"/>`, { strict: false }).attrs.height,
    undefined,
    'a wrong height of others falls away',
  )
}
assert.equal(parse('<node name="n"/>').attrs.height, undefined, 'nothing said, nothing shown')
assert(!write(parse('<node name="n"/>')).includes('height'))
assert.deepEqual(
  parse('<node name="n" heights="5" altitude="7"/>', { strict: false }).attrs,
  { name: 'n' },
  'what a program does not know falls away: that is how older ones read a height',
)
const t0 = performance.now()
try {
  parse('<node name="' + 'a '.repeat(7000))
} catch {}
try {
  parse('<node' + ' a="1"'.repeat(2500))
} catch {}
assert(performance.now() - t0 < 200, 'slow input')
// A link that no browser can open, or that carries a password, is rejected.
for (const to of ['https://[', 'https://:99999', 'https://user:pw@example.org/']) {
  assert.throws(() => parse(`<node><ball to="${to}"/></node>`), to)
  assert.equal(
    parse(`<node><ball to="${to}"/></node>`, { strict: false }).children[0].attrs.to,
    undefined,
  )
}
assert.equal(
  parse('<node><ball to="https://Example.org/A?b=1"/></node>').children[0].attrs.to,
  'https://Example.org/A?b=1',
)
console.log('language: all passed')
