// Tests of the update policy without a real mirror or permanent signing keys. Takes an absolute
// private scratch folder under _temp.
//   N0_ONLY=loopback node tools/test-update-policy.mjs <folder>
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { Client, unfit } from '../src/update/client.mjs'
import { announce, check, DAY, envelope, makePack, rootRecord, sha } from '../src/update/pack.mjs'
import { Updates, versionTrial } from '../src/update/desktop.mjs'
import { updateHeaders, updateFiles } from './update-files.mjs'

const tmp = process.argv[2]
assert(
  tmp &&
    path.isAbsolute(tmp) &&
    tmp.split(path.sep).includes('_temp') &&
    process.env.N0_ONLY === 'loopback',
)
const dir = path.join(tmp, 'policy-client'),
  web = path.join(tmp, 'policy-mirror')
const channel = process.platform + '-' + process.arch,
  out = path.join(web, channel)
const base = 'http://127.0.0.1:17859/' + channel
const makeKeys = () =>
  Object.fromEntries(
    ['root', 'release', 'time'].map((k) => [k, generateKeyPairSync('ed25519').privateKey]),
  )
const now = Date.UTC(2032, 0, 1),
  versions = { program: 1, language: 1, protocol: 1, world: 1 }
const a = makeKeys(),
  b = makeKeys(),
  root = rootRecord(1, a, now + 730 * DAY),
  next = rootRecord(2, b, now + 800 * DAY)
const state = path.join(dir, 'state.json')
if (fs.existsSync(state)) fs.unlinkSync(state)
let clock = now
const c = new Client({ dir, root, mirror: base, versions, clock: () => clock, number: 'local' })
const oldFetch = globalThis.fetch
globalThis.fetch = async (url, options) => {
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers['User-Agent'], 'CyberspaceProject-Updater/1')
  assert(url.startsWith(base + '/'))
  const route = new URL(url).pathname
  assert(updateHeaders(route))
  const file = path.join(web, route)
  return fs.existsSync(file)
    ? new Response(fs.readFileSync(file))
    : new Response(null, { status: 404 })
}
const say = (what) => console.log('PASS', what)
try {
  const head = path.join(out, 'head.json')
  const id = makePack({ out, root, releaseKey: a.release, versions, expires: now + 600 * DAY })
  const list = { out, root, timeKey: a.time, id, n: 1, now, percent: 100 }
  const published = announce(list)
  assert.equal(published.expires - now, 90 * DAY)
  assert.equal(await c.look(), 'current')
  clock = now + 90 * DAY - 1
  assert.equal(await c.look(), 'current')
  clock++
  await assert.rejects(c.look(), /expired/)
  assert.equal(c.status().warning, 'old')
  say('90 days by default, expiry at the exact boundary')
  assert.throws(() => announce({ ...list, life: 120 * DAY + 1 }), /announcement/)
  assert.throws(() => announce({ ...list, life: 0 }), /announcement/)
  fs.writeFileSync(
    head,
    envelope('time', { ...published, n: 2, expires: now + 120 * DAY + 1 }, a.time),
  )
  await assert.rejects(c.look(), /expired/)
  announce({ ...list, n: 2, life: 120 * DAY })
  clock = now + 120 * DAY - 1
  assert.equal(await c.look(), 'current')
  fs.writeFileSync(head, envelope('time', { ...published, expires: now + 120 * DAY }, a.time))
  await assert.rejects(c.look(), /rollback/)
  clock = now + 120 * DAY
  await assert.rejects(c.look(), /expired/)
  say('120 days exactly, longer lists refused by signer and client, signed rollback refused')
  const roots = path.join(out, 'roots'),
    file = path.join(roots, '2.json')
  fs.mkdirSync(roots, { recursive: true })
  const transition = { ...next, previous: root }
  const binary = Buffer.from('local test payload')
  const nextId = makePack({
    out,
    root: next,
    releaseKey: b.release,
    versions: { ...versions, program: 2 },
    program: binary,
    expires: clock + 365 * DAY,
    trial: 'stdout-v1',
  })
  const current = { out, root: next, id: nextId, timeKey: b.time, n: 3, now: clock, percent: 100 }
  announce(current)
  fs.writeFileSync(file, envelope('root', transition, a.root))
  await assert.rejects(c.look(), /signature/)
  assert.equal(c.state.root.n, 1)
  assert.throws(() => updateFiles(web))
  fs.writeFileSync(file, envelope('root', { ...transition, release: next.time }, a.root, b.root))
  await assert.rejects(c.look(), /rotation/)
  fs.writeFileSync(file, envelope('root', transition, a.root, b.root))
  const staged = updateFiles(web)
  assert(staged.has(channel + '/roots/2.json'))
  assert.match(staged.get('_headers').toString(), /roots\/\*/)
  assert(!updateHeaders('/' + channel + '/roots/02.json'))
  assert(!updateHeaders('/' + channel + '/roots/../2.json'))
  assert.equal(c.status().mode, 'ask')
  assert.equal(await c.look(), 'program offered')
  assert.equal(c.state.root.n, 2)
  assert.equal(c.status().offer.version, 2)
  assert.equal(c.status().pending, null)
  assert.equal(fs.readdirSync(path.join(dir, 'objects')).length, 0)
  c.mode('off')
  assert.equal(await c.look(true), 'disabled')
  c.mode('ask')
  assert.equal(await c.look(true), 'program staged')
  assert.equal(await c.look(), 'program staged')
  say('by default only the offer is read, off asks nobody, loading needs a request')
  say('two proofs and distinct roles required, validated public bridge staged')
  const restarted = new Client({ dir, root, mirror: base, versions, clock: () => clock })
  assert.equal(restarted.state.root.n, 2)
  const candidate = await restarted.program()
  assert.equal(candidate.trial, 'stdout-v1')
  assert.deepEqual(candidate.content, binary)
  const before = check(
    fs.readFileSync(path.join(out, 'manifests', nextId)),
    'release',
    next.release,
  )
  const unknown = envelope(
    'release',
    { ...before, binary: { ...before.binary, trial: 'unrecognized' } },
    b.release,
  )
  const changed = sha(unknown)
  fs.writeFileSync(path.join(out, 'manifests', changed), unknown)
  announce({ ...current, id: changed, n: 4 })
  await assert.rejects(restarted.look(), /unknown start check/)
  assert.equal(restarted.status().pending, null)
  say('signed trial selection survives restart, unknown trial refused')

  // Requirements of a release: the program says why it does not load.
  assert.equal(unfit(undefined, 1), '')
  assert.equal(unfit({ program: 3 }, 2), 'program')
  assert.equal(unfit({ program: 3 }, 3), '')
  assert.equal(unfit({ system: '10.0.22000' }, 1, '10.0.19045'), 'system')
  assert.equal(unfit({ system: '10.0.17763' }, 1, '10.0.26300'), '')
  assert.equal(unfit({ system: '5.15' }, 1, '6.6.87-generic'), '')
  const releaseOf = (program, more) =>
    makePack({
      out,
      root: next,
      releaseKey: b.release,
      versions: { ...versions, program },
      program: binary,
      expires: clock + 365 * DAY,
      ...more,
    })
  assert.throws(() => releaseOf(3, { requires: { other: 1 } }), /release/)
  assert.throws(() => releaseOf(3, { name: 'next' }), /release/)
  announce({ ...current, id: releaseOf(3, { name: '0.7.0', requires: { program: 2 } }), n: 5 })
  restarted.mode('auto')
  assert.equal(await restarted.look(true), 'program offered')
  assert.equal(restarted.status().offer.unfit, 'program')
  assert.equal(restarted.status().offer.name, '0.7.0')
  assert.equal(restarted.status().pending, null)
  announce({ ...current, id: releaseOf(4, { name: '0.7.1' }), n: 6, stop: true })
  assert.equal(await restarted.look(), 'stopped')
  assert.equal(restarted.status().offer, null)
  say('a release that does not fit is shown with the reason and never loaded')

  // Where the file cannot replace itself, the program shows the offer and refuses the rest.
  announce({ ...current, id: releaseOf(5, { name: '0.8.0' }), n: 7 })
  const shown = new Updates({
    source: { root: next, mirror: base, versions },
    port: 1,
    dir: path.join(tmp, 'policy-shown-' + process.pid),
    name: '0.6.1',
    page: 'https://example.org/',
    swap: false,
  })
  await shown.client.work?.catch(() => {})
  shown.client.clock = () => clock
  const state = await shown.act('check')
  assert.equal(state.offer.name, '0.8.0')
  assert.equal(state.swap, false)
  for (const action of ['load', 'auto', 'apply']) await assert.rejects(shown.act(action), /action/)
  shown.cancel()
  say('without replacement the offer is shown only')
} finally {
  globalThis.fetch = oldFetch
}

if (process.platform === 'win32') {
  // A real process that is not Node, without IPC, server or profile, only its own stdout.
  const child = (script, limit) =>
    versionTrial('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 42, limit)
  const good = await child(
    "if ($env:CYBERSPACE_UPDATE_TRIAL -eq 'stdout-v1') { [Console]::WriteLine(42) }; Start-Sleep -Seconds 5",
  )
  const done = once(good, 'exit')
  good.kill()
  await done
  await assert.rejects(child('[Console]::WriteLine(43)'))
  await assert.rejects(child('[Console]::WriteLine(42)'))
  await assert.rejects(child("[Console]::WriteLine('42 extra')"))
  await assert.rejects(child('Start-Sleep -Seconds 5', 400))
  say('non-Node successor using stdout, wrong number, premature exit, malformed reply and silence')
}
