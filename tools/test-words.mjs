// Static coverage and corruption tests of the word files. No browser, network, external parser
// or package is needed.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { languages, t, change, country, number, date, workerWords } from '../src/viewer/words.js'
import { TOOLS } from '../src/node/tools.mjs'
import { EXAMPLE, parse, write, guide } from '../src/viewer/lang.mjs'
import { Script } from 'node:vm'
const root = resolve(import.meta.dirname, '..')
const read = (file) => readFileSync(resolve(root, file), 'utf8')
const words = (code) => JSON.parse(read('src/viewer/words/' + code + '.json'))
const master = words('en')
// The list of scene words is an internal document and missing in the public copy.
// Unused words can only be found with it.
const complete = existsSync(resolve(root, 'docs/SCENE-WORDS.md'))
const files = complete ? ['docs/SCENE-WORDS.md'] : []
for (const dir of ['src/node', 'src/viewer'])
  for (const f of readdirSync(resolve(root, dir)))
    if (/\.(m?js|html)$/.test(f)) files.push(dir + '/' + f)
const source = files.map(read).join('\n')
const used = new Set(
  [...source.matchAll(/(?:['"]| \| )([a-z][A-Za-z0-9]*\.[a-zA-Z0-9]+)(?=['"]| \|)/g)].map(
    (m) => m[1],
  ),
)
for (const m of source.matchAll(/\b(?:trText|t)\('([^']+)'/g))
  assert.ok(Object.hasOwn(master.messages, m[1]), 'undeclared ' + m[1])
const placeholders = (s) =>
  Array.from(s.matchAll(/\{(v\d+|count|[a-z][a-zA-Z]+)\}/g), (m) => m[1])
    .sort()
    .join(',')
const buttons = new Set(
  Array.from(
    read('src/viewer/index.html').matchAll(/<button[^>]*data-word="([^"]+)"/g),
    (m) => m[1],
  ),
)
// Conservative length budgets for single lines in the 390 px layout. Check the rendered button
// boxes in a separate device run as well.
function verify(data, base = master) {
  const text = data.messages
  assert.equal(data.checked, ['en', 'de'].includes(data.code))
  assert.equal(data.dir, data.code === 'ar' ? 'rtl' : 'ltr')
  for (const [key, value] of Object.entries(base.messages)) {
    if (complete) assert.ok(used.has(key), 'unused ' + key)
    assert.ok(Object.hasOwn(text, key), 'missing ' + key)
    const translated = text[key]
    assert.equal(typeof translated, typeof value, key)
    const cases = typeof translated === 'string' ? [translated] : Object.values(translated)
    if (typeof value === 'object') assert.ok(translated.other, key)
    for (const s of cases) {
      assert.ok(typeof s === 'string' && s.trim(), key)
      assert.equal(
        placeholders(s),
        placeholders(typeof value === 'string' ? value : value.other),
        'placeholders ' + key,
      )
      assert.ok(!s.includes('\uFFFD'), key)
      if (buttons.has(key)) {
        const width = [...s].reduce(
          (n, c) =>
            n + (/[\u3000-\u9FFF]/u.test(c) ? 16 : /[MW@]/.test(c) ? 12 : /[il .]/.test(c) ? 4 : 8),
          0,
        )
        const budget = ['page.explore', 'assist.goVisible'].includes(key) ? 330 : 180
        assert.ok(width <= budget, 'button overflow ' + data.code + ' ' + key + ' ' + width)
      }
    }
  }
  for (const key of Object.keys(text)) assert.ok(Object.hasOwn(base.messages, key), 'extra ' + key)
}
const sample = write(parse('<node name="桜の庭 · نور"><text value="Hallo &amp; Hi"/></node>'))
for (const code of languages) {
  const data = words(code)
  verify(data)
  await change(code)
  assert.equal(write(parse(sample)), sample)
  assert.ok(country('DE') && number(1234.5) && date(new Date(0)))
  assert.ok(t('page.nodes', { count: 3 }).includes('3'))
}
await change('en')
assert.equal(t('page.nodes', { count: 1 }), '1 node')
assert.equal(TOOLS.length, 16)
assert.ok(TOOLS.every((tool) => tool.description.length > 40))
assert.ok(guide().includes('<node>'))
assert.equal(parse(EXAMPLE).tag, 'node')
new Script(workerWords() + read('src/viewer/maker.js'))
for (const [what, mutate] of [
  ['missing', (x) => delete x['page.share']],
  ['extra', (x) => (x['extra.key'] = 'X')],
  ['placeholders', (x) => (x['page.share'] = 'X {v4}')],
  ['button overflow', (x) => (x['page.share'] = 'W'.repeat(100))],
]) {
  const copy = structuredClone(master)
  mutate(copy.messages)
  assert.throws(() => verify(copy), new RegExp(what))
}
const extra = structuredClone(master)
extra.messages['unused.marker'] = 'unused'
if (complete) assert.throws(() => verify(extra, extra), /unused/)
console.log(
  'PASS',
  languages.length,
  'languages,',
  Object.keys(master.messages).length,
  'keys, 5 negative controls, XML, Intl, 16 tools, worker',
)
