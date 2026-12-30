// Nodes remain listed when their computer is off; only their light goes out. Tests the memory
// alone first, then three real programs on their own channel. About 1.5 min.
//   node tools/test-remember.mjs
import { spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { remember, MOST, HEARD, SHARED } from '../src/node/remember.mjs'
import { neighbourhood } from '../src/node/loading.mjs'
import { publication } from '../src/node/net/protocol.mjs'
import { visitCard } from './visit-card.mjs'

const root = path.resolve(import.meta.dirname, '../_temp')
fs.mkdirSync(root, { recursive: true })
const dir = fs.mkdtempSync(path.join(root, 'remember-')),
  wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
fs.mkdirSync(dir, { recursive: true })

// The memory alone.
const person = () => {
  const { privateKey } = generateKeyPairSync('ed25519')
  let seq = 10
  return (title) =>
    publication({ privateKey, next: () => ++seq }, title, { status: 404 }, null).beacon
}
{
  let time = Date.now()
  const now = () => time,
    folder = path.join(dir, 'alone'),
    a = remember(folder, { now }),
    anna = person(),
    first = anna('Anna')
  ok(
    'a signed card is remembered',
    a.put(first, { block: '192.168.1' }) && a.get(first.key)?.beacon.title === 'Anna',
  )
  ok(
    'a changed card is not',
    !a.put({ ...first, title: 'Eve' }) &&
      !a.put({ ...first, seq: first.seq + 1 }) &&
      !a.put(null) &&
      !a.put(first, { block: '../x' }),
  )
  a.save()
  time += 86400000 * 30
  const later = remember(folder, { now })
  ok(
    'it is there after a restart, long after the card ran out',
    later.get(first.key)?.last <= time - 86400000 * 29,
  )
  later.hide(first.key)
  later.save()
  ok('who hid is gone, also after a restart', !remember(folder, { now }).get(first.key))
  const again = remember(folder, { now })
  ok(
    'and an old card from a neighbour does not bring him back',
    !again.hear([{ beacon: first, ago: 1 }], '192.168.1').length && !again.get(first.key),
  )
  ok('his own newer card does', again.put(anna('Anna')) && !!again.get(first.key))
  const b = remember(path.join(dir, 'many'), { now })
  for (let i = 0; i < MOST + 5; i++) {
    time += 60000
    b.put(person()('N' + i), { block: '10.0.0' })
  }
  ok(
    'the number is limited, the oldest goes first',
    b.keys().length === MOST && b.get(b.keys()[0]).beacon.title === 'N5',
    b.keys().length,
  )
  const list = b.share(() => false)
  ok(
    'a bounded list travels on',
    list.length === SHARED &&
      list[0].beacon.title === 'N' + (MOST + 4) &&
      JSON.stringify(list).length < 300000,
  )
  const c = remember(path.join(dir, 'heard'), { now })
  for (let i = 0; i < 3; i++)
    c.hear(
      Array.from({ length: SHARED }, (_, j) => ({
        beacon: person()(`H${i}/${j}`),
        ago: i * 100 + j,
      })),
      '10.0.0',
    )
  ok(
    'hearsay has its own small place and does not travel on',
    c.keys().length === HEARD && c.share(() => false).length === 0,
    c.keys().length,
  )
  ok(
    'nonsense is not taken',
    !c.hear('x').length &&
      !c.hear(
        [null, {}, { beacon: person()('x'), ago: -1 }, { beacon: person()('x'), ago: 1e12 }],
        '10.0.0',
      ).length,
  )
  fs.writeFileSync(path.join(folder, 'cache', 'known.json'), '{broken')
  const d = remember(folder)
  d.put(first)
  d.save()
  ok(
    'a damaged file is left alone',
    fs.readFileSync(path.join(folder, 'cache', 'known.json'), 'utf8') === '{broken',
  )
  const crowd = Array.from({ length: 200 }, (_, i) => ({
      key: 'k' + i,
      address: String(i).padStart(4, '0'),
      away: i % 3 ? 1 : 0,
      presence: { home: 'art', topic: 'other', shows: [] },
    })),
    page = neighbourhood(crowd)
  ok(
    'who is there comes before who is away, and only he is counted',
    page.nodes.filter((n) => n.away).length === 0 && page.counts.art === 67,
    JSON.stringify(page.counts),
  )
}

// Three programs.
const env = {
  ...process.env,
  N0_CHANNEL: 'test-remember-' + process.pid,
  N0_ONLY: 'loopback',
  N0_TEST_UDP: '17861,17863,17865',
}
const children = new Set()
const A = 17860
const P = { Anna: A, Bernd: A + 2, Clara: A + 4 }
const start = (name) => {
  const p = spawn(
    process.execPath,
    [
      '--no-warnings',
      'src/node/serve.mjs',
      '--port',
      String(P[name]),
      '--dir',
      path.join(dir, name),
      '--test',
      '--name',
      name,
    ],
    { env, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] },
  )
  children.add(p)
  p.on('exit', () => children.delete(p))
  return p
}
const world = (name) =>
  fetch(`http://localhost:${P[name]}/world.json`)
    .then((r) => r.json())
    .catch(() => null)
const sees = async (name, other) => (await world(name))?.nodes.find((n) => n.title === other)
async function until(fn, ms = 12000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await wait(200)
  }
  return null
}
const stop = (p) =>
  new Promise((done) => {
    p.once('exit', done)
    p.kill()
  })
try {
  let anna = start('Anna'),
    bernd = start('Bernd')
  const there = await until(async () => {
    const n = await sees('Anna', 'Bernd')
    return n && (await visitCard(P.Anna, n))
  })
  ok('Anna meets Bernd: there, not away', there && !there.away, JSON.stringify(there))
  await stop(bernd)
  const gone = await until(async () => {
    const n = await sees('Anna', 'Bernd')
    return n?.away && n
  }, 45000)
  ok(
    'his computer goes off: he stays, marked as away',
    gone && gone.address === there.address && !gone.here && gone.open === false,
    JSON.stringify(gone),
  )
  ok(
    'what was seen of his node is still there',
    (await visitCard(P.Anna, gone))?.text === there.text,
  )
  const firstShare = await fetch('http://127.0.0.1:' + (P.Anna + 1) + '/known').then((r) =>
    r.json(),
  )
  ok(
    'the card is already on the neighbour list',
    firstShare.some((item) => item.beacon.key === gone.key),
  )
  start('Clara')
  const told = await until(async () => {
    const n = await sees('Clara', 'Bernd')
    return n?.away && n
  }, 20000)
  ok(
    'Clara never met him and sees his place, told by Anna',
    told?.address === there.address,
    JSON.stringify(told),
  )
  ok('without a description there is nothing to visit', (await visitCard(P.Clara, told)) === null)
  await stop(anna)
  anna = start('Anna')
  ok(
    'Anna starts again: he is there at once',
    (await until(() => sees('Anna', 'Bernd'), 8000))?.away > 0,
  )
  bernd = start('Bernd')
  ok(
    'he comes back: no longer away, for both',
    await until(async () => {
      const a = await sees('Anna', 'Bernd'),
        c = await sees('Clara', 'Bernd')
      return a && !a.away && c && !c.away
    }, 20000),
  )
  const before = await sees('Anna', 'Bernd')
  await wait(1400)
  await stop(anna)
  const text = (await world('Bernd')).me.text
  await fetch(`http://localhost:${P.Bernd}/me`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${P.Bernd}` },
    body: JSON.stringify({ text, online: false }),
  })
  ok(
    'Clara sees the withdrawal while Anna is off',
    await until(async () => !(await sees('Clara', 'Bernd'))),
  )
  await wait(1600)
  await stop(bernd)
  const saved = remember(path.join(dir, 'Anna'))
  const older = saved.get(before.key)?.beacon
  ok('the absent neighbour still has the previous card', !!older)
  anna = start('Anna')
  ok(
    'the witness removes it even when its owner is off',
    await until(async () => {
      const a = await world('Anna')
      return a?.nodes.some((n) => n.title === 'Clara') && !a.nodes.some((n) => n.title === 'Bernd')
    }, 20000),
  )
  await wait(1800)
  const later = remember(path.join(dir, 'Anna'))
  ok(
    'the old card cannot return via hearsay',
    !!older && !later.hear([{ beacon: older, ago: 0 }], '127.0.0').length,
  )
  await wait(3000)
  ok(
    'and does not come back through a neighbour',
    !(await sees('Anna', 'Bernd')) && !(await sees('Clara', 'Bernd')),
  )
} finally {
  await Promise.all([...children].map(stop))
  await wait(500)
  // Keep this isolated run for inspection.
}
if (!bad) await import('./test-point-memory.mjs')
console.log(bad ? `${bad} failed` : 'remember: all passed')
process.exit(bad ? 1 : 0)
