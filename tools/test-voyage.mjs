// Public project descriptions are plain, copyable documents. The fixtures exercise occupancy
// decisions in memory and are never published as people.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { languages, localized, t } from '../src/viewer/words.js'
import { description, stations } from '../src/viewer/project-places.js'
import { company, wordsOf } from '../src/viewer/voyage.js'
import { parse, write, visible } from '../src/viewer/lang.mjs'

const mine = { real: true, own: true, here: 1 }
const other = { real: true, own: false, here: 1 }
assert.equal(company(null, [], 0), '')
assert.equal(company({ own: true, here: 0 }, [], 0), '')
assert.equal(company(mine, [mine], 0), 'voyage.alone')
assert.equal(company(mine, [mine, { example: true, here: 2 }], 0), 'voyage.alone')
assert.equal(company(mine, [mine], 1), '')
assert.equal(company(mine, [mine, other], 0), 'voyage.shared')
assert.equal(company({ ...mine, here: 2 }, [mine, other], 1), 'voyage.together')
assert.equal(wordsOf(null), '')
assert.deepEqual(stations, ['origin', 'network', 'build', 'wishes'])
let total = 0
for (const code of languages) {
  const translations = JSON.parse(
    readFileSync(new URL('../src/viewer/words/' + code + '.json', import.meta.url), 'utf8'),
  ).messages
  const keys = Object.keys(translations).filter((k) => k.startsWith('voyage.'))
  assert.equal(keys.length, 15, code)
  await localized(code, () => {
    for (const k of keys)
      assert.ok(t(k) && t(k) === translations[k] && !t(k).includes('\uFFFD'), code + k)
    assert.equal(wordsOf(mine), t('voyage.here'))
    assert.equal(wordsOf(other), t('main.someoneIn'))
    assert.equal(wordsOf({ ...mine, here: 2 }), t('voyage.together'))
    const forms = new Set()
    for (const id of stations) {
      const doc = description(id)
      assert.equal(doc.tag, 'node')
      assert.equal(doc.attrs.name, t('voyage.' + id))
      assert.ok(doc.attrs.line)
      forms.add(doc.attrs.form)
      const copy = write(visible(doc))
      assert.doesNotMatch(copy, /https?:|cyber:|<(?:on|link|file|service|operator|model)\b/)
      assert.equal(write(parse(copy)), copy)
      assert.equal(copy, write(doc))
      if (id === 'build') {
        assert.match(copy, /count="8"/)
        assert.match(write(parse(copy.replace('count="8"', 'count="9"'))), /count="9"/)
      }
      total++
    }
    assert.equal(forms.size, 4)
  })
}
console.log(
  'PASS',
  languages.length,
  'languages,',
  total,
  'project documents, exact public copies, editable example, real occupancy states',
)
