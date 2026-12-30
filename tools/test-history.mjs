// Tests the historical panels of the places in all languages and the favourite entries of a node.
//   node tools/test-history.mjs <absolute test folder>
import { readFileSync } from 'node:fs'
import { lab } from './test-program.mjs'
import { inFront, historyOf } from '../src/viewer/web-history-list.mjs'
import assert from 'node:assert/strict'
const rows = JSON.parse(readFileSync(new URL('../web/places.json', import.meta.url))).places
const hosts = rows.map((p) => p.domain).filter(inFront)
assert.equal(hosts.length, 40)
for (const host of hosts)
  for (const locale of 'en de fr es pt it pl tr uk ja zh hi ar'.split(' ')) {
    const { text, source, url } = historyOf(host, locale)
    assert.ok(text && source && new URL(url).protocol === 'https:')
    if (locale !== 'en') assert.notEqual(text, historyOf(host, 'en').text)
  }
assert.equal(historyOf('invalid.example', 'en'), null)
console.log('PASS 40 historical panels in 13 languages')
await lab(process.argv[2], async ({ node }) => {
  const a = await node(17564, 'Owner', [17564])
  const read = async () => (await a.get('/world.json')).me
  const send = (host, line, origin) => a.post('/favourite', { host, line }, origin)
  const [one, two] = hosts
  const start = (await read()).text
  assert.ok(!(await send(one, 'Hello', 'https://invalid.example')).ok)
  for (const [host, line] of [
    ['invalid.example', 'word'],
    [one, 'a'.repeat(39)],
    [two, '<tag>'],
  ])
    assert.ok(!(await send(host, line)).ok)
  assert.ok((await send(one, 'A favourite')).ok)
  assert.ok((await read()).draft.includes(one))
  assert.ok((await send(two, 'My choice')).ok)
  const me = await read()
  assert.equal(me.text, start)
  assert.ok(!me.draft.includes(one) && me.draft.includes(two) && me.draft.includes('My choice'))
  assert.ok((await send(two, '')).ok)
  assert.ok(!(await read()).draft?.includes(two))
  assert.equal((await read()).text, start)
  console.log(
    'PASS one local favourite in the private draft, replace, remove, site list, length, origin',
  )
})
