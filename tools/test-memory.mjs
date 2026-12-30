// Tests the memory with one local test program, two independent simulated browser stores and a
// restart.
//   node tools/test-memory.mjs <absolute disposable directory>
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { lab, until } from './test-program.mjs'
import { first, prefs, preferences, store, viewOf } from '../src/viewer/prefs.js'
import { change, locale } from '../src/viewer/words.js'

Object.assign(process.env, { N0_CHANNEL: 'test-16', N0_ONLY: 'loopback', N0_TEST_UDP: '17601' })
const port = 17600,
  endpoint = '/settings',
  webFetch = globalThis.fetch
const getTime = () => performance.now()
const nativeInterval = globalThis.setInterval
let poll
// Exercise the real memory client. No installed browser, browser profile or global storage is
// read. A separate browser acceptance test covers the UI.
async function client(node, copy, host = '127.0.0.1') {
  clearInterval(poll)
  const events = new EventTarget()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { classList: { toggle() {} } },
    querySelector() {
      return null
    },
  })
  globalThis.setInterval = (...args) => (poll = nativeInterval(...args).unref())
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => copy.get(key) ?? null,
      setItem: (key, value) => copy.set(key, String(value)),
      removeItem: (key) => copy.delete(key),
    },
  })
  Object.assign(globalThis, {
    window: events,
    document: doc,
    location: { hostname: host },
    addEventListener: events.addEventListener.bind(events),
  })
  globalThis.fetch = (path, options) => {
    if (path !== endpoint) return webFetch(path, options)
    assert.equal(host, '127.0.0.1', 'a guest should not contact the settings service')
    return webFetch(node.url + path, {
      ...options,
      headers: { ...options.headers, Origin: node.url },
    })
  }
  await change(copy.get('node-language') || 'en')
  Object.assign(prefs, preferences(JSON.parse(copy.get('cyberspace-prefs') || '{}')))
  const memory = await import('../src/viewer/memory.js?browser=' + getTime())
  await memory.restore()
  return memory
}

await lab(process.argv[2], async ({ node }) => {
  const a = await node(port, 'Memory')
  const file = join(a.dir, 'settings.json'),
    disk = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  const url = a.url + endpoint
  assert.equal((await a.get(endpoint)).fresh, true)
  assert.ok(!fs.existsSync(file))
  const p = first()
  p.speed = 2.5
  p.keys.level = ['KeyY']
  p.theme = 'day'
  const view = {
    crowd: 1000,
    order: 'earth',
    names: false,
    links: true,
    example: false,
    emptied: true,
    cities: false,
    picked: true,
  }
  const cacheA = new Map([
    ['node-language', 'de'],
    ['cyberspace-prefs', JSON.stringify(p)],
    ['cyberspace', JSON.stringify(view)],
    ['cyberspace-rings', '43.23'],
    ['larger', 'true'],
    ['web-sites', '0'],
    [
      'cyberspace-bookmarks',
      JSON.stringify([
        'cyber://central',
        'central',
        'https://invalid',
        'land/de',
        'cyber://city/DE/',
        'city/fr/7-028',
        'city/fr/8-001',
      ]),
    ],
    ['draft', 'private text must stay in the browser'],
  ])
  const one = await client(a, cacheA),
    init = disk()
  assert.deepEqual(init, {
    version: 1,
    language: 'de',
    prefs: p,
    view,
    larger: true,
    webSites: false,
    best: 43.23,
    bookmarks: ['central', 'land/de', 'city/de', 'city/fr/7-028'].map((address) => ({
      address,
      name: address,
    })),
  })
  assert.ok(!fs.existsSync(join(a.dir, 'public', 'settings.json')))
  assert.equal((await fetch(a.url + '/settings.json')).status, 404)
  assert.equal((await fetch(url)).headers.get('cache-control'), 'no-store')
  assert.equal(
    (await a.post(endpoint, { migrate: true, settings: { language: 'en' } })).status,
    200,
  )
  assert.deepEqual(disk(), init)
  console.log(
    'PASS private settings, one-time migration, language, keys, view, time, bookmarks and web filter',
  )

  prefs.keys.level.splice(0, 1, 'KeyU')
  store()
  cacheA.set('cyberspace-rings', '41.06')
  cacheA.set('web-sites', '1')
  await change('fr')
  window.dispatchEvent(new Event('wordschange'))
  const nextView = { ...view, crowd: 100, order: 'domain' },
    marks = [
      { name: 'Central', address: 'central/3-042' },
      { name: 'Test', address: a.address + '/room' },
      { name: 'Berlin', address: 'city/de' },
      { name: 'Paris', address: 'city/fr/7-028' },
    ]
  one.remember({ view: nextView, larger: false, bookmarks: marks })
  await until(
    () => disk().webSites && disk().best === 41.06 && disk().prefs.keys.level[0] === 'KeyU',
    4000,
  )
  assert.equal(disk().language, 'fr')
  assert.deepEqual(disk().view, nextView)
  assert.deepEqual(disk().bookmarks, marks)
  one.remember({ larger: true })
  window.dispatchEvent(new Event('pagehide'))
  await until(() => disk().larger)
  const before = disk()
  const cacheB = new Map([
    ['node-language', 'pl'],
    ['cyberspace-rings', '8.11'],
    ['web-sites', '0'],
  ])
  const two = await client(a, cacheB)
  assert.equal(locale, 'fr')
  assert.deepEqual(prefs, before.prefs)
  assert.deepEqual(two.saved('view'), nextView)
  assert.equal(cacheB.get('cyberspace-rings'), '41.06')
  assert.equal(cacheB.get('web-sites'), '1')
  assert.equal(cacheB.get('larger'), 'true')
  assert.deepEqual(JSON.parse(cacheB.get('cyberspace-bookmarks')), marks)
  assert.deepEqual(disk(), before)
  assert.equal(await two.flush(), true)
  console.log(
    'PASS debounced edits, nested keys, pagehide and replacement of stale second browser cache',
  )

  const guest = await client(a, new Map(), 'guest.invalid')
  guest.remember({ larger: false, view: viewOf() })
  await guest.flush()
  assert.deepEqual(disk(), before)
  assert.equal((await webFetch(url, { headers: { Origin: 'http://localhost:17610' } })).status, 403)
  assert.equal((await webFetch(url, { method: 'POST', body: '{}' })).status, 403)
  assert.equal(
    (await webFetch(url, { method: 'POST', headers: { Origin: a.url }, body: '{}' })).status,
    415,
  )
  assert.equal((await webFetch(url, { method: 'DELETE' })).status, 405)
  assert.equal(
    (
      await webFetch(url, {
        method: 'POST',
        headers: { Origin: a.url, 'Content-Type': 'application/json' },
        body: '{',
      })
    ).status,
    400,
  )
  assert.equal((await a.post(endpoint, { settings: { payload: 'x'.repeat(50000) } })).status, 413)
  const bad = [
    { language: 'zz' },
    { best: -1 },
    { webSites: '0' },
    { larger: 0 },
    { view: { ...view, order: 'constructor' } },
    { prefs: { ...p, speed: 45 } },
    { prefs: { ...p, keys: { ...p.keys, up: ['ControlLeft'] } } },
    { bookmarks: [{ address: 'https://invalid', name: 'x' }] },
    { bookmarks: [marks[0], marks[0]] },
    ...['city/fra', 'city/de/8-001', 'city/de/1-001/extra', 'central/6-010'].map((address) => ({
      bookmarks: [{ address, name: 'x' }],
    })),
    { bookmarks: [{ address: 'central', name: 'x\u202e' }] },
    { bookmarks: [{ address: 'central', name: 'A', script: 'x' }] },
    {
      bookmarks: Array.from({ length: 101 }, (_, i) => ({
        address: 'central/3-' + String(i + 1).padStart(3, '0'),
        name: 'A',
      })),
    },
    { version: 2 },
    JSON.parse('{"__proto__":{"unsafe":true}}'),
    { unrelated: 'x' },
  ]
  for (const settings of bad) assert.equal((await a.post(endpoint, { settings })).status, 422)
  assert.deepEqual(disk(), before)
  await Promise.all(
    [{ language: 'ja' }, { larger: false }, { best: 99 }].map((settings) =>
      a.post(endpoint, { settings }),
    ),
  )
  assert.deepEqual(disk(), { ...before, language: 'ja', larger: false })
  console.log(
    'PASS guest, origin, methods, request and schema limits, ' +
      bad.length +
      ' invalid edits, parallel edits and best time',
  )

  const saved = disk()
  await a.stop()
  const b = await node(port, 'Memory')
  assert.deepEqual((await b.get(endpoint)).settings, saved)
  for (const damaged of ['{broken', JSON.stringify({ ...saved, language: 4 })]) {
    fs.writeFileSync(file, damaged)
    const result = await b.get(endpoint)
    assert.ok(result.recovered && !result.fresh)
    assert.deepEqual(result.settings, {
      version: 1,
      language: 'en',
      prefs: first(),
      view: viewOf(),
      larger: false,
      webSites: true,
      best: null,
      bookmarks: [],
    })
    assert.deepEqual(disk(), result.settings)
    assert.ok(
      fs
        .readdirSync(a.dir)
        .filter((s) => /^settings-damaged-/.test(s))
        .some((s) => fs.readFileSync(join(a.dir, s), 'utf8') === damaged),
    )
    await b.post(endpoint, { migrate: true, settings: { language: 'de' } })
    assert.equal(disk().language, 'en')
  }
  const extra = { ...saved, prefs: { ...saved.prefs, later: { value: 8 } }, later: 'next' }
  delete extra.prefs.glow
  fs.writeFileSync(file, JSON.stringify(extra))
  assert.deepEqual((await b.get(endpoint)).settings, {
    ...saved,
    prefs: { ...saved.prefs, glow: first().glow },
  })
  assert.deepEqual(JSON.parse(fs.readFileSync(join(a.dir, 'settings-additions.json'))), {
    later: 'next',
    prefs: { later: { value: 8 } },
  })
  assert.deepEqual(Object.keys(disk()).sort(), Object.keys(saved).sort())
  console.log(
    'PASS missing preference defaulted, unknown values retained separately, strict v1 file retained',
  )
  const future = JSON.stringify({ ...saved, version: 2 })
  fs.writeFileSync(file, future)
  assert.equal((await webFetch(url)).status, 503)
  assert.equal(fs.readFileSync(file, 'utf8'), future)
  console.log(
    'PASS restart, two damaged files preserved, defaults without reimport, future version untouched',
  )
})
