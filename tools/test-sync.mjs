// Tests the synchronisation of name books between a program and an operator.
//   node tools/test-sync.mjs <absolute test folder>
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import assert from 'node:assert/strict'
import { lab, until } from './test-program.mjs'
import { startPoint } from '../src/node/csns/meet.mjs'
import { keyId } from '../src/node/net/protocol.mjs'
import { signAreas, areas } from '../src/node/names/areas.mjs'
import { MatureBook as Book } from './test-name-age.mjs'
import { replica } from '../src/node/names/sync.mjs'
import { parse, visible, write } from '../src/viewer/lang.mjs'
assert.ok(isAbsolute(process.argv[2]))
const root = mkdtempSync(join(process.argv[2], 'names-')),
  secret = () => generateKeyPairSync('ed25519').privateKey
const trust = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const issuer = secret(),
  owner = secret(),
  spare = keyId(secret()),
  rows = areas.map((a) => ({ ...a, key: keyId(issuer) }))
const doc = await signAreas(rows, trust),
  authority = doc.key
const publish = (dir, b) => {
  mkdirSync(dir, { recursive: true })
  for (const [name, value] of [
    ['areas', doc],
    ['entries', b.dump()],
  ])
    writeFileSync(join(dir, name + '.json'), JSON.stringify(value))
}
const master = new Book(rows),
  other = new Book(rows)
function issue(book, name, op = 'claim') {
  book.issue(book.request({ op, area: 'me', name, spare }, owner), issuer)
}
issue(master, 'wol.ke')
issue(other, 'wind')
const first = join(root, 'origin'),
  copy = join(root, 'mirror'),
  client = join(root, 'client'),
  bad = join(root, 'different')
publish(first, master)
publish(bad, other)
const sources = []
const source = await replica({ dir: first, authority, period: 0 })
const r = await replica({ dir: copy, authority, sources: () => sources, period: 0 })
const points = []
const open = async (port, registry) => {
  const p = await startPoint({ port, registry, privateKey: secret() })
  points.push(p)
  return p.info
}
try {
  const a = await open(17263, source)
  sources.push(a)
  await r.sync()
  const b = await open(17264, r)
  assert.equal((await r.resolve('Ich/wolke')).key, keyId(owner))
  assert.equal((await r.resolve('Ich/wol-ke')).name, 'wol.ke')
  assert.equal(r.directory([keyId(owner)]).items[0].name, 'wol.ke')
  const proof = r.serve(new URL('http://127.0.0.1/names/visit?area=me&name=wol.ke'))
  assert.equal(new Book(rows).apply(proof, Date.now(), 'me', 'wol.ke').owner, keyId(owner))
  assert.throws(() => r.serve(new URL('http://127.0.0.1/names/visit?area=me&name=wol..ke')))
  const reader = await replica({ dir: client, authority, sources: () => [b], period: 0 })
  await reader.sync()
  const old = reader.state().head
  assert.equal(old.seq, 1)
  issue(master, 'wolke', 'renew')
  publish(first, master)
  const updated = await replica({ dir: first, authority, period: 0 })
  const c = await open(17265, updated)
  sources.push(c)
  await r.sync()
  const packet = r.serve(new URL('http://127.0.0.1/names/delta?' + new URLSearchParams(old)))
  assert.equal(packet.entries.length, 1)
  await reader.sync()
  assert.equal(reader.state().head.seq, 2)
  reader.stop()
  const cold = await replica({ dir: client, authority, period: 0 })
  assert.equal((await cold.resolve('me/wolke')).key, keyId(owner))
  assert.equal((await cold.resolve('me/wol.ke')).name, 'wol.ke')
  assert.equal((await cold.resolve('home/wolke')).status, 'invalid')
  cold.stop()
  const text = write(
    visible(
      parse(
        '<node name="Test"><link name="local" to="cyber://home/wolke"/><link name="public" to="cyber://Ich/Wölke"/></node>',
      ),
    ),
  )
  assert.ok(!text.includes('home/') && text.includes('cyber://me/woelke'))
  console.log(
    'PASS 2 verified point replicas, 1 new record sent, offline restart, local name redacted',
  )
  await lab(root, async ({ node }) => {
    const seed = await node(17270, 'Reading')
    await seed.stop()
    writeFileSync(join(seed.dir, 'name-root.json'), JSON.stringify({ authority }))
    const program = await node(17270)
    assert.equal(
      (await program.post('/points', { action: 'add', value: b.url + '#' + b.key })).status,
      200,
    )
    await until(async () => (await program.get('/names')).head?.seq === 2)
    const result = async () =>
      await (await program.post('/names', { address: 'cyber://Ich/Wolke' })).json()
    assert.equal((await result()).key, keyId(owner))
    assert.equal(
      (await program.post('/names', { address: 'home/wolke' }, 'http://foreign.invalid')).status,
      403,
    )
    console.log(
      'PASS running program, verified public trust anchor, local address lookup and origin check',
    )
    const d = await open(17266, await replica({ dir: bad, authority, period: 0 }))
    const e = await program.post('/points', { action: 'add', value: d.url + '#' + d.key })
    assert.equal(e.status, 200)
    // Divergent history of equal height, and also a concurrent shorter prefix.
    await until(async () => (await program.get('/names')).status === 'conflict', 7000)
    assert.equal((await result()).status, 'conflict')
    console.log('PASS running program exposes conflict and refuses name resolution')
  })
  // The reader was offline during a renewal, two pages of unrelated registrations and a return.
  // Only the missing pages may be delivered.
  const lagging = join(root, 'lagging'),
    resumed = join(root, 'resumed')
  const changing = new Book(rows)
  issue(changing, 'wiese.haus')
  publish(lagging, changing)
  const oldCopy = readFileSync(join(lagging, 'entries.json'), 'utf8')
  const peer = await replica({ dir: lagging, authority, period: 0 })
  const receipt = changing.dump()[0].opening.salt
  issue(changing, 'wiese-haus', 'renew')
  for (let i = 0; i < 130; i++) {
    const request = changing.request(
      { area: 'me', name: 'other-' + i, op: 'claim', spare: keyId(secret()) },
      secret(),
    )
    changing.issue(request, issuer)
  }
  issue(changing, 'wiesehaus', 'release')
  let pages = 0
  while (peer.book.head().seq !== changing.head().seq) {
    const p = changing.delta(peer.book.head(), undefined, undefined, 64)
    peer.acceptGrant(p)
    if (p.more) assert.equal((await peer.resolve('me/wiese.haus')).status, 'unknown')
    pages++
  }
  assert.equal(pages, 3)
  const ledger = join(lagging, 'entries.json'),
    written = readFileSync(ledger, 'utf8')
  assert.doesNotMatch(written, /wiese[.-]?haus/)
  assert.ok(!written.includes(receipt) && !existsSync(join(lagging, 'entries.pending')))
  const latest = await replica({ dir: lagging, authority, period: 0 })
  assert.equal((await latest.resolve('me/wiesehaus')).status, 'free')
  assert.deepEqual(latest.book.head(), changing.head())
  // Controlled fixture of a replacement that was interrupted after the write.
  publish(resumed, new Book(rows))
  const save = (file, data) => writeFileSync(join(resumed, file), data)
  save('entries.json', oldCopy)
  save('erasure.json', readFileSync(join(lagging, 'erasure.json')))
  await assert.rejects(replica({ dir: resumed, authority, period: 0 }), /Stale name snapshot/)
  save('entries.pending', written)
  const repaired = await replica({ dir: resumed, authority, period: 0 })
  assert.equal((await repaired.resolve('me/wiesehaus')).status, 'free')
  assert.equal(readFileSync(join(resumed, 'entries.json'), 'utf8'), written)
  assert.ok(!existsSync(join(resumed, 'entries.pending')))
  console.log(
    'PASS 3 pages after offline return, no spelling or old salt on disk, stale backup refused, interrupted write recovered',
  )
} finally {
  for (const p of points) p.stop()
}
