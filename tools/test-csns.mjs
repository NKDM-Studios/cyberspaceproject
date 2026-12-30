// Meeting points on this computer only: two points and five nodes, all real processes.
// About 25 s.
//   node tools/test-csns.mjs [--functional] [--isolated | --worker]
// The last two options select the loopback ports 17488..17491 for the process or the Worker.
// The first part tests the protocol, the second part (csns/harden.mjs) hostile input and
// regressions.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { once } from 'node:events'
import { LIMIT } from '../src/node/csns/meet.mjs'
import { addressOf, authentic, keyId, join, signed, random } from '../src/node/csns/cards.mjs'
import { acceptKey, dial } from '../src/node/csns/wire.mjs'
import { vectors } from './csns/vectors.mjs'
import { harden } from './csns/harden.mjs'

const mode = process.argv.includes('--worker')
  ? 'worker'
  : process.argv.includes('--isolated')
    ? 'node'
    : ''
let testPort = 17488
if (mode) console.log('Point transport:', mode, 'on 127.0.0.1')
const timed = !process.argv.includes('--functional')
const start = () => (timed ? performance.now() : 0)
const elapsed = (t) => (timed ? (performance.now() - t).toFixed(1) + ' ms' : '')
const pass = (label, t) => console.log(('PASS ' + label + ' ' + elapsed(t)).trim())
const children = new Set(),
  connections = new Set()
let serial = 0
async function processFor(role) {
  const child = fork(
    new URL('./csns/fixture.mjs', import.meta.url),
    mode ? [role, String(role === 'point' ? testPort++ : 0), mode] : [role],
    { windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
  )
  children.add(child)
  const pending = new Map(),
    listeners = new Map()
  child.on('exit', () => {
    children.delete(child)
    for (const wait of pending.values()) wait.reject(Error('Child exited: ' + role))
  })
  const info = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.on('message', (m) => {
      if (m.ready) return resolve(m.ready)
      if (m.event) return listeners.get(m.event)?.(m)
      const waiter = pending.get(m.id)
      if (!waiter) return
      pending.delete(m.id)
      if (m.error) waiter.reject(Error(m.error))
      else waiter.resolve(m.result)
    })
  })
  return {
    info,
    child,
    on: (event, fn) => listeners.set(event, fn),
    call(cmd, ...args) {
      return new Promise((resolve, reject) => {
        const id = ++serial
        pending.set(id, { resolve, reject })
        child.send({ id, cmd, args })
      })
    },
  }
}
async function until(label, fn, ms = 6000) {
  const end = Date.now() + ms
  do {
    if (await fn()) return
    await sleep(20)
  } while (Date.now() < end)
  throw Error('Timeout: ' + label)
}
async function get(p, path = '/status', code = 200) {
  const answer = await fetch(p.url + path, { signal: AbortSignal.timeout(3000) })
  assert.equal(answer.status, code)
  return answer.json()
}
const makeKey = () => generateKeyPairSync('ed25519').privateKey
function card(sk, seq = 1) {
  return signed(
    {
      v: 0,
      key: keyId(sk),
      seq,
      names: [],
      title: 'fixture',
      line: '',
      tags: ['fixture'],
      color: '#225599',
      size: 1,
      hubs: [],
      radius: 20,
      facade: { icon: 'node' },
      gate: 'open',
      doors: [],
      expires: new Date(Date.now() + 300_000).toISOString(),
    },
    sk,
  )
}
const message = (line) =>
  new Promise((resolve, reject) => {
    function closed() {
      reject(Error('Unexpected close'))
    }
    line.once('close', closed)
    line.once('message', (m) => {
      line.off('close', closed)
      resolve(m)
    })
  })
async function fresh(point) {
  const line = await dial(point.url, LIMIT)
  connections.add(line)
  line.once('close', () => connections.delete(line))
  const hello = await message(line)
  assert.ok(authentic(hello, point.key, LIMIT.handshake))
  line.nonce = hello.nonce
  return line
}
async function register(point, sk = makeKey(), n = 1) {
  const line = await fresh(point),
    reg = join(sk, card(sk, n), point.key, line.nonce)
  line.send(reg)
  assert.equal((await message(line)).type, 'welcome')
  return { line, reg }
}
async function fail(point, build, reason) {
  const line = await fresh(point)
  line.send(build(line.nonce))
  assert.deepEqual(await message(line), { type: 'reject', reason })
  line.close()
}
async function malicious(p) {
  const sk = makeKey(),
    honest = card(sk, 1)
  await fail(p, (n) => join(sk, { ...honest, title: 'not signed' }, p.key, n), 'signature')
  await fail(p, (n) => join(sk, honest, p.key, n, addressOf(p.key)), 'address')
  const { line, reg } = await register(p, sk, 2)
  const closed = once(line, 'close')
  line.close()
  await closed
  await fail(p, (n) => join(sk, honest, p.key, n), 'sequence')
  await fail(p, () => reg, 'challenge')
}
async function fixturePeer(hub) {
  const sk = makeKey(),
    key = keyId(sk)
  await hub.call('point', { url: hub.info.url, key }, true)
  const line = await fresh(hub.info)
  line.send(
    signed({ type: 'federate', key, to: hub.info.key, nonce: line.nonce, challenge: random() }, sk),
  )
  assert.equal((await message(line)).type, 'federated')
  return { line, key }
}
async function checkPeer(hub) {
  const { line, key } = await fixturePeer(hub)
  const sk = makeKey(),
    node = keyId(sk)
  const announce = (card) => line.send({ type: 'add', reg: join(sk, card, key, random()) })
  announce(card(sk, 2))
  announce(card(sk, 1))
  await until('delayed card', async () => (await get(hub.info)).cards === 6)
  assert.equal((await get(hub.info, '/lookup?q=' + node)).seq, 2)
  const closed = once(line, 'close')
  announce({ ...card(sk, 3), title: 'fabricated' })
  await closed
  await until('bad point removed', async () => (await get(hub.info)).cards === 5)
}

async function watchAndRoute(hub) {
  const p = hub.info,
    startCount = (await get(p)).registered
  const observer = await register(p),
    seen = []
  observer.line.on('message', (m) => seen.push(m))
  const dropped = (k) => seen.some((m) => m.type === 'gone' && m.key === k)
  const early = await register(p)
  await until('early delivery', () =>
    seen.some((m) => m.type === 'seen' && m.beacon.key === early.reg.key),
  )
  const more = []
  for (let n = 0; n < 65; n++) more.push(await register(p))
  early.line.close()
  await until('early card gone after growth', () => dropped(early.reg.key))
  const keys = more.map((x) => x.reg.key)
  observer.line.send({ type: 'watch', keys: keys.slice(0, 64) })
  await until('64 subscriptions', () => seen.some((m) => m.beacon?.key === keys[63]))
  seen.length = 0
  observer.line.send({ type: 'watch', keys: [keys[64]] })
  await until(
    'oldest replaced',
    () => dropped(keys[0]) && seen.some((m) => m.beacon?.key === keys[64]),
  )
  more[64].line.close()
  await until('replacement withdrawn', () => dropped(keys[64]))
  for (const { line } of more) line.close()
  observer.line.close()
  await until('subscriptions cleaned up', async () => (await get(p)).registered === startCount)

  const sk = makeKey(),
    direct = await register(p, sk),
    node = keyId(sk)
  const peer = await fixturePeer(hub)
  const revision = card(sk, 2)
  peer.line.send({ type: 'add', reg: join(sk, revision, peer.key, random()) })
  await until('newer other route', async () => (await get(p, '/lookup?q=' + node)).seq === 2)
  peer.line.send({ type: 'drop', key: node })
  await until('old route cannot revive card', async () => (await get(p)).cards === startCount)
  await get(p, '/lookup?q=' + node, 404)
  direct.line.send(join(sk, revision, p.key, direct.line.nonce))
  await until('current direct route restored', async () => (await get(p)).cards === startCount + 1)
  assert.equal((await get(p, '/lookup?q=' + node)).seq, 2)
  direct.line.close()
  peer.line.close()
  await until('test routes gone', async () => (await get(p)).lines === startCount)
}

// 2,000 real authenticated WebSockets, including the five nodes. 8,000 further distinct,
// revalidated signed registrations arrive over a single pinned, simulated federation link,
// without an in-memory shortcut.
async function benchmark(hub) {
  const begin = start()
  const p = hub.info,
    initial = await get(p)
  assert.equal(initial.registered, 5)
  const sample = []
  for (let i = initial.registered; i < 2000; i += 25) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(25, 2000 - i) }, () => register(p)),
    )
    sample.push(batch[0].reg.key)
  }
  const status = await get(p)
  assert.equal(status.registered, 2000)
  assert.equal(status.lines, 2000)
  const memory = await hub.call('memory')
  pass('2000 idle registered WebSockets, server RSS ' + memory + ' MiB, setup', begin)
  const { line, key } = await fixturePeer(hub)
  for (let i = 0; i < 8000; i++) {
    const sk = makeKey(),
      reg = join(sk, card(sk), key, random())
    if (i % 100 === 0) sample.push(reg.key)
    if (!line.send({ type: 'add', reg })) throw Error('Load point disconnected')
    if (i % 50 === 49) {
      await until('point backlog', async () => (await get(p)).cards >= 2000 + i + 1, 5000)
      await sleep(20)
    }
  }
  const loaded = await get(p)
  assert.equal(loaded.registered, 2000)
  assert.equal(loaded.cards, 10000)
  const memoryAll = await hub.call('memory')
  const times = []
  for (const k of sample) {
    const from = start()
    const result = await get(p, '/lookup?q=' + addressOf(k))
    times.push(performance.now() - from)
    assert.equal(result.key, k)
  }
  times.sort((a, b) => a - b)
  const stat = (q) => times[Math.floor(q * times.length)].toFixed(2)
  console.log(
    'PASS 10000 verified cards (2000 direct + 8000 via one test point), RSS ' +
      memoryAll +
      ' MiB, ' +
      times.length +
      ' HTTP address lookups p50 ' +
      stat(0.5) +
      ' ms / p95 ' +
      stat(0.95) +
      ' ms',
  )
}

const watchdog = setTimeout(() => {
  for (const c of children) c.kill()
  throw Error('Watchdog')
}, 120_000)
try {
  const t0 = start()
  vectors()
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
  pass(
    'Cacophony Noise NN, signed roles, wrong session, altered ciphertext, replay and RFC 6455 handshake',
    t0,
  )
  const h1 = await processFor('point'),
    h2 = await processFor('point')
  const [a, b, c, d, e] = await Promise.all(['A', 'B', 'C', 'D', 'E'].map(processFor))
  const nodes = [a, b, c, d, e],
    points = [h1.info, h2.info]
  const snapshots = () => Promise.all(nodes.map((n) => n.call('snapshot')))
  const found = async () =>
    (await snapshots()).every(
      (s, i) =>
        s.peers.length === 4 &&
        ['A', 'B', 'C', 'D', 'E'].every(
          (name, j) => i === j || s.peers.some(([title]) => title === name),
        ),
    )
  const t1 = start()
  await Promise.all(nodes.map((n, i) => n.call('open', [points[i < 3 ? 0 : 1]])))
  await until(
    'islands',
    async () => (await get(h1.info)).cards === 3 && (await get(h2.info)).cards === 2,
  )
  await Promise.all([h1.call('point', h2.info), h2.call('point', h1.info)])
  await until('all nodes across two points', found)
  pass(
    '2 point processes + 5 node processes, 3/2 isolated then all 20 directed neighbours via federation',
    t1,
  )
  const t2 = start()
  const addr = 'cyber://' + addressOf(e.info.key)
  assert.equal(await a.call('lookup', addr), e.info.key)
  const beacon = await get(h1.info, '/lookup?q=' + encodeURIComponent(e.info.key))
  assert.equal(beacon.title, 'E')
  await a.call('lan', beacon)
  const local = (await a.call('snapshot')).peers.filter(([name]) => name === 'E')
  assert.equal(local.length, 1)
  assert.equal(local[0][2], 'LAN')
  await a.call('lan', null)
  for (const order of ['new', 'random']) {
    const page = await get(h1.info, '/cards?order=' + order + '&limit=2')
    const more = await get(h1.info, '/cards?order=' + order + '&limit=2&cursor=' + page.cursor)
    assert.equal(new Set([...page.cards, ...more.cards].map((c) => c.key)).size, 4)
  }
  assert.equal((await get(h1.info, '/cards?tag=E')).cards.length, 1)
  assert.match(await a.call('get', e.info.key, '/space'), /CSNS_PUBLIC_SENTINEL/)
  await assert.rejects(a.call('get', e.info.key, '/../node.xml'), /Not public/)
  pass(
    'address-only and key lookup, signed pages/new/random/tag, home wins, cross-point /space, private path denied',
    t2,
  )
  const t3 = start()
  await malicious(h1.info)
  await checkPeer(h1)
  pass(
    'bad signature, wrong address, stale seq, registration replay rejected; delayed revision tolerated, dishonest peer dropped',
    t3,
  )
  const t4 = start()
  await c.call('set', false)
  await until(
    'invisible',
    async () =>
      (await get(h1.info)).cards === 4 &&
      (await get(h2.info)).cards === 4 &&
      (await snapshots()).every((s, i) =>
        i === 2 ? !s.via.length : s.peers.every(([n]) => n !== 'C'),
      ),
  )
  assert.equal(await c.call('lookup', addr), e.info.key)
  assert.equal((await c.call('snapshot')).via.length, 0)
  pass('invisible removed at both points, anonymous lookup without registration', t4)
  await c.call('set', true)
  await until('visible again', found)
  await Promise.all(nodes.map((n) => n.call('open', points)))
  await until(
    'two links per node',
    async () => (await snapshots()).every((s) => s.via.length === 2) && (await found()),
  )
  const dual = start()
  await c.call('set', false)
  await until(
    'dual registration removed',
    async () =>
      (await get(h1.info)).cards === 4 &&
      (await get(h2.info)).cards === 4 &&
      (await snapshots()).every((s, i) =>
        i === 2 ? !s.via.length : s.peers.every(([n]) => n !== 'C'),
      ),
  )
  await c.call('set', true)
  await until(
    'dual registration restored',
    async () => (await snapshots()).every((s) => s.via.length === 2) && (await found()),
  )
  await c.call('set', true)
  await until('new revision', async () =>
    (await snapshots()).every(
      (s, i) => i === 2 || s.peers.some(([name, seq]) => name === 'C' && seq === 6),
    ),
  )
  pass('dual registration withdrawn, restored, then updated live', dual)
  const traffic = async () => Promise.all([h1.call('traffic'), h2.call('traffic')])
  const beforeTraffic = mode === 'worker' ? await traffic() : null
  const t5 = start(),
    delays = [],
    poseStart = Date.now()
  for (let i = 0; i < 10; i++) {
    const time = Date.now()
    const call = a.call('pose', e.info.key, 'visitor', time)
    await Promise.all([call, sleep(Math.max(0, poseStart + 100 * (i + 1) - Date.now()))])
    const shot = (await e.call('snapshot')).poses[i]
    assert.equal(shot.id, 'visitor')
    assert.equal(shot.from, a.info.key)
    assert.equal(shot.position[0], time % 1000000)
    if (timed) delays.push(shot.at - time)
  }
  pass(
    '10/10 poses at 10 Hz' +
      (timed
        ? ', one-way mean ' +
          (delays.reduce((a, b) => a + b) / 10).toFixed(1) +
          ' ms, max ' +
          Math.max(...delays) +
          ' ms, test window'
        : ''),
    t5,
  )
  if (beforeTraffic) {
    const end = await traffic()
    console.log(
      '10 poses, incoming/outgoing WebSocket messages and JSON bytes',
      ...['in', 'out', 'inBytes', 'outBytes'].map((k) =>
        end.reduce((n, x, i) => n + x[k] - beforeTraffic[i][k], 0),
      ),
    )
  }
  const timeFile = start()
  const full = await a.call('fetch', e.info.key, false)
  assert.equal(full.offset, 3_000_000)
  assert.equal(full.hash, e.info.asset.hash)
  const views = await Promise.all([h1.call('view'), h2.call('view')])
  assert.ok(views.every((v) => v.clear === 0 && v.sealed > 0))
  assert.ok(views[0].sealed > full.chunks)
  pass(
    '3000000 bytes streamed, BLAKE3 verified, ' +
      full.chunks +
      ' chunks, opaque encrypted payload at both points',
    timeFile,
  )
  let killOffset, died
  a.on('chunk', (m) => {
    killOffset = m.offset
    died = start()
    h1.child.kill('SIGKILL')
  })
  const resumed = await a.call('fetch', e.info.key, true)
  assert.equal(killOffset, 3 * 32_768)
  assert.deepEqual(resumed, full)
  await until(
    'one surviving line',
    async () => (await snapshots()).every((s) => s.via.length === 1) && (await found()),
  )
  if (timed) assert.ok(performance.now() - died < 4000)
  pass(
    'point killed mid-stream after ' +
      killOffset +
      ' bytes, continued with exact offsets and hash, visitor recovery',
    died,
  )
  const baseline = start()
  for (let i = 0; i < 4; i++) await a.call('get', e.info.key, '/space')
  pass('baseline four visits', baseline)
  const flood = await register(h2.info)
  const before = await get(h2.info)
  const tf = start()
  for (let i = 0; i < 400; i++)
    flood.line.send({ type: 'relay', to: e.info.key, body: 'bounded local test' })
  for (let i = 0; i < 4; i++) await a.call('get', e.info.key, '/space')
  const after = await get(h2.info)
  assert.ok(after.busy > before.busy)
  if (timed) assert.ok(performance.now() - tf < 1000)
  pass(
    'four visits during local excess traffic, ' + (after.busy - before.busy) + ' frames limited',
    tf,
  )
  flood.line.close()
  await until('fixture closed', async () => (await get(h2.info)).registered === 5)
  // The short burst above includes the time the driver needs to submit 400 frames. Also measure
  // single round trips of two independent clients while another node keeps sending small batches
  // to one of their destinations.
  if (timed) {
    const extra = await register(h2.info)
    async function visits(loaded) {
      const startAt = start(),
        same = [],
        other = []
      const visit = async (client, destination, times) => {
        const from = start()
        const xml = await client.call('get', destination.info.key, '/space')
        times.push(performance.now() - from)
        assert.match(xml, /CSNS_PUBLIC_SENTINEL/)
      }
      for (let i = 0; i < 32; i++) {
        const calls = [visit(a, e, same), visit(b, d, other)]
        if (loaded)
          for (let n = 0; n < 12; n++)
            assert.ok(
              extra.line.send({ type: 'relay', to: e.info.key, body: 'bounded local test' }),
            )
        await Promise.all(calls)
        await sleep(Math.max(0, startAt + 25 * (i + 1) - start()))
      }
      const summary = (values) => {
        assert.equal(values.length, 32)
        values.sort((a, b) => a - b)
        assert.ok(values.at(-1) < 1000)
        return [values[15], values[30], values[31]].map((t) => t.toFixed(2)).join('/')
      }
      console.log(
        'PASS 64/64 visits ' +
          (loaded ? 'during 384 frames' : 'without extra frames') +
          ', p50/p95/max ms same target ' +
          summary(same) +
          ', other target ' +
          summary(other),
      )
    }
    await visits(false)
    const sent = (await get(h2.info)).passed
    await visits(true)
    assert.ok((await get(h2.info)).passed > sent + 64 * 4)
    extra.line.close()
    await until('second fixture closed', async () => (await get(h2.info)).registered === 5)
  }
  const watchTime = start()
  await watchAndRoute(h2)
  pass(
    'withdrawal after growth past 24, 65th watch replaces oldest, older route cannot revive withdrawn card',
    watchTime,
  )
  if (timed) await benchmark(h2)
  else console.log('SKIP load and timing in functional mode')
  await harden(mode)
  pass('CSNS total', t0)
} finally {
  clearTimeout(watchdog)
  for (const l of connections) l.socket.destroy()
  for (const child of children) child.kill()
}
