// Two complete nodes in two separate home networks (each with its own channel) that can only
// find each other through meeting points. Everything runs on this computer, with own folders
// in _temp. About 40 s.
//   node tools/test-far.mjs
// Add --isolated or --worker and an absolute N0_TEST_ROOT for a constrained local run.
import { visitCard } from './visit-card.mjs'
// Add --isolated or --worker and an absolute N0_TEST_ROOT for a constrained local run.
import { spawn } from 'node:child_process'
import { fork } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import path from 'node:path'
import { get as localGet } from 'node:http'
import fs from 'node:fs'
import net from 'node:net'
import { networkInterfaces } from 'node:os'
import { png, glb } from './samples.mjs'

const worker = process.argv.includes('--worker'),
  isolated = worker || process.argv.includes('--isolated')
const testRoot = process.env.N0_TEST_ROOT
if (
  isolated &&
  (!testRoot ||
    !path.isAbsolute(testRoot) ||
    !path.resolve(testRoot).split(path.sep).includes('_temp') ||
    process.env.N0_ONLY !== 'loopback' ||
    !process.env.N0_CHANNEL?.startsWith('test-'))
)
  throw Error('Expected isolated test folder, channel and loopback')
const dir = isolated
    ? fs.mkdtempSync(path.join(testRoot, worker ? 'far-worker-' : 'far-node-'))
    : `_temp/test-far-${process.pid}`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  ip = isolated
    ? '127.0.0.2'
    : Object.values(networkInterfaces())
        .flat()
        .find((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
        ?.address,
  children = []
const free = (p) =>
  new Promise((ok) => {
    const s = net
      .createServer()
      .once('error', () => ok(false))
      .listen(p, '0.0.0.0', () => s.close(() => ok(true)))
  })
let A = isolated ? 17480 : 14000 + (process.pid % 200) * 8
while (
  !isolated &&
  !(await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((i) => free(A + i)))).every(Boolean)
)
  A += 8
const B = A + 2,
  C = A + 4,
  P1 = A + 6,
  P2 = A + 7
let bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
const run = (args, home, log = []) => {
  const p = spawn(process.execPath, ['--no-warnings', ...args], {
    env: isolated
      ? {
          ...process.env,
          N0_TEST_UDP: home === 'south' ? '17483' : '17481,17485',
          N0_BROWSER: 'none',
        }
      : { ...process.env, N0_CHANNEL: `far-${home}-${process.pid}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => log.push(String(d)))
  children.push(p)
  p.log = log
  return p
}
const start = (port, name, home) =>
  isolated
    ? run(
        [
          'src/node/serve.mjs',
          '--port',
          String(port),
          '--dir',
          path.join(dir, name),
          '--test',
          '--name',
          name,
        ],
        home,
      )
    : run(
        [
          'src/node/serve.mjs',
          '--port',
          String(port),
          '--dir',
          `${dir}/${name}`,
          '--test',
          '--name',
          name,
          '--lan',
        ],
        home,
      )
const identities = new Map()
// No private test point file. Reopening the same service reuses a temporary key over fork IPC
// only.
function localMeeting(port, name, peer) {
  if (!identities.has(name)) identities.set(name, generateKeyPairSync('ed25519').privateKey)
  const identity = identities.get(name).export({ format: 'der', type: 'pkcs8' }).toString('base64')
  const p = fork(new URL('./csns/process.mjs', import.meta.url), [], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
  children.push(p)
  const [url, key] = peer?.split('#') ?? []
  return new Promise((resolve, reject) => {
    p.once('error', reject)
    p.once('exit', () => reject(Error('Point failed to start')))
    p.once('message', (m) => resolve(Object.assign(p, { entry: m.url + '#' + m.key, url: m.url })))
    p.send({ worker, port, identity, peer: peer && { url, key } })
  })
}
const meet = (port, name, ...more) => {
  if (isolated) return localMeeting(port, name, more[1])
  const p = run(
    ['src/node/csns/meet.mjs', '--port', String(port), '--dir', `${dir}/${name}`, ...more],
    name,
  )
  return new Promise((done, no) => {
    p.stdout.once('data', (d) => {
      const { key, url } = JSON.parse(d)
      done(Object.assign(p, { entry: `${url}#${key}`, url }))
    })
    p.once('exit', () => no(new Error(p.log.join(''))))
  })
}
const json = (port, p, host = 'localhost') =>
  fetch(`http://${host}:${port}${p}`)
    .then(async (r) => ({ code: r.status, body: await r.json().catch(() => null) }))
    .catch(() => ({}))
const visitor = (port, route) =>
  isolated
    ? new Promise((resolve, reject) => {
        localGet(
          {
            host: '127.0.0.1',
            port,
            path: route,
            headers: { Host: ip + ':' + port, 'X-Node-Visitor': '1' },
          },
          (r) => {
            r.resume()
            resolve({ code: r.statusCode })
          },
        ).on('error', reject)
      })
    : json(port, route, ip)
const world = async (port) => (await json(port, '/world.json')).body,
  end = (p) =>
    new Promise((done) => {
      p.once('exit', done)
      p.kill()
    })
const post = (port, p, body) =>
  fetch(`http://localhost:${port}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` },
    body: JSON.stringify(body),
  }).then(async (r) => ({ code: r.status, body: await r.json().catch(() => null) }))
async function until(fn, ms = 9000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await wait(100)
  }
  return null
}
const other = (port, title, test = () => true) =>
  until(() =>
    world(port).then((w) =>
      visitCard(
        port,
        w?.nodes.find((n) => n.title === title),
        test,
      ),
    ),
  )
const poses = (port, ms = 2500) =>
  new Promise((done) => {
    const got = [],
      c = new AbortController()
    fetch(`http://localhost:${port}/live`, { signal: c.signal })
      .then(async (r) => {
        let s = ''
        for await (const x of r.body) {
          s += Buffer.from(x)
          for (let i; (i = s.indexOf('\n\n')) >= 0; s = s.slice(i + 2)) {
            const m = /^event: pose\ndata: (.*)$/.exec(s.slice(0, i))
            if (m) got.push(JSON.parse(m[1]))
          }
        }
      })
      .catch(() => {})
    setTimeout(() => {
      c.abort()
      done(got)
    }, ms)
  })
try {
  let a = start(A, 'Alpha', 'north'),
    b = start(B, 'Bravo', 'south')
  ok('both run', (await other(A, 'Alpha')) && (await other(B, 'Bravo')))
  await wait(4500)
  ok(
    'without a list: two homes stay apart, nothing is entered',
    (await world(A)).nodes.length === 1 &&
      (await world(B)).nodes.length === 1 &&
      JSON.stringify((await json(A, '/far')).body) === '{"points":[],"entered":false}',
  )
  ok(
    'and searching far away says so',
    (await post(A, '/find', { q: 'cyber://aaaa-bbbb-cccc-dddd' })).code === 404,
  )
  await end(a)
  await end(b)

  const one = await meet(P1, 'one'),
    two = await meet(P2, 'two', '--peer', one.entry),
    list = (v) => {
      for (const n of ['Alpha', 'Bravo'])
        fs.writeFileSync(`${dir}/${n}/points.json`, typeof v === 'string' ? v : JSON.stringify(v))
    }
  list('[\n "https://example.invalid"')
  a = start(A, 'Alpha', 'north')
  ok(
    'a broken list: the node runs at home and says why',
    (await other(A, 'Alpha')) &&
      (await until(
        () => a.log.join('').includes('Meeting points ignored, home network only'),
        4000,
      )),
    a.log.join(''),
  )
  await end(a)
  list([(isolated ? 'http://localhost:17486#' : 'http://203.0.113.7#') + one.entry.split('#')[1]])
  a = start(A, 'Alpha', 'north')
  ok(
    'an address without TLS is refused',
    (await other(A, 'Alpha')) &&
      (await until(() => a.log.join('').includes('Plain transport is loopback only'), 4000)),
    a.log.join(''),
  )
  await end(a)

  list([one.entry, two.entry])
  a = start(A, 'Alpha', 'north')
  b = start(B, 'Bravo', 'south')
  const t0 = Date.now(),
    seen = await other(A, 'Bravo', (n) => n.text)
  ok(
    'through meeting points they find each other',
    seen &&
      seen.via &&
      seen.open &&
      seen.block === '0.0.0' &&
      (await other(B, 'Alpha', (n) => n.text)),
    JSON.stringify(seen),
  )
  console.log(`     ${Date.now() - t0} ms after the start`)
  await fetch(`http://localhost:${A}/file?name=bild.png`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Origin: `http://localhost:${A}` },
    body: png(64, 40),
  })
  await fetch(`http://localhost:${A}/file?name=form.glb`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Origin: `http://localhost:${A}` },
    body: glb(),
  })
  const text =
    '<node name="Alpha" form="crystal">\n  <image file="bild.png" width="3" ' +
    'at="4 0 0"/>\n  <place id="innen" name="Innen"><model file="form.glb"/>' +
    '</place>\n  <link name="Geheim" show="me"/>\n</node>'
  ok('publish', (await post(A, '/me', { text, online: true })).body?.online)
  const got = await other(B, 'Alpha', (n) => n.text?.includes('<model')),
    names = [...(got?.text ?? '').matchAll(/file="([^"]+)"/g)].map((m) => m[1])
  ok(
    'a change arrives, without the hidden part',
    names.length === 2 &&
      !got.text.includes('Geheim') &&
      got.address === (await world(A)).me.address,
    JSON.stringify(got),
  )
  const files = await Promise.all(
    names.map((n) =>
      fetch(`http://localhost:${B}/files/${got.address}/${n}`).then(async (r) => ({
        code: r.status,
        type: r.headers.get('content-type'),
        size: (await r.arrayBuffer()).byteLength,
      })),
    ),
  )
  ok(
    'its picture and its model too',
    files
      .map((f) => f.type)
      .sort()
      .join() === 'image/png,model/gltf-binary' &&
      files.every((f) => f.code === 200 && f.size > 500),
    JSON.stringify(files),
  )
  {
    // Both look at Alpha: the owner locally and the guest remotely, in the same room.
    const own = (await world(A)).nodes.find((n) => n.own).key,
      atA = poses(A),
      atB = poses(B)
    await wait(200)
    for (let i = 0; i < 6; i++) {
      await post(A, '/pose', {
        node: own,
        id: 'owner',
        position: [0, 0, i],
        direction: [0, 0, 1],
        place: 'innen',
      })
      const r = await post(B, '/pose', {
        node: got.key,
        id: 'guest',
        position: [i, 0, 0],
        direction: [1, 0, 0],
        place: 'innen',
      })
      if (i === 0) ok('a step near a far node is taken', r.code === 200, r.code)
      await wait(140)
    }
    const g = (await atA).filter((p) => p.id.endsWith('-guest')),
      o = (await atB).filter((p) => p.node === got.key)
    ok(
      'the owner sees the guest in the room',
      g.length >= 4 && g[0].place === 'innen' && g[0].node === own,
      JSON.stringify(g[0]),
    )
    ok(
      'the guest sees the owner, not himself',
      o.some((p) => p.id === 'owner' && p.place === 'innen') &&
        !o.some((p) => p.id.endsWith('guest')),
      JSON.stringify(o[0]),
    )
  }
  {
    // A guest in the home network must not reach far nodes under the owner's key.
    const headers = {
      'Content-Type': 'application/json',
      Origin: `http://localhost:${B}`,
      'X-Node-Visitor': '1',
    }
    const body = JSON.stringify({
      node: got.key,
      id: 'other',
      position: [0, 0, 0],
      direction: [1, 0, 0],
    })
    const r = await fetch(`http://localhost:${B}/pose`, { method: 'POST', headers, body })
    ok('a visitor cannot send over the meeting point of the owner', r.status === 403, r.status)
  }
  ok(
    'found by its address alone',
    (await post(B, '/find', { q: 'cyber://' + got.address })).body?.title === 'Alpha',
  )
  if (ip)
    ok(
      'the way to far nodes is for this computer only',
      (await visitor(A + 1, '/far')).code === 403 &&
        (await fetch(`http://localhost:${A + 1}/far`, { headers: { Origin: 'http://localhost' } }))
          .status === 403 &&
        (await visitor(A, '/far')).code === 404,
    )
  await end(one)
  await wait(1500)
  ok(
    'one meeting point fails: they still see each other',
    (await other(A, 'Bravo')) && (await json(A, '/far')).body.points.length === 1,
  )
  await post(A, '/me', { text, online: false })
  const t1 = Date.now()
  ok(
    'made invisible: gone there too',
    await until(() => world(B).then((w) => w.nodes.length === 1), 5000),
  )
  console.log(`     after ${Date.now() - t1} ms`)
  ok(
    'and no line stays open',
    await until(() => json(A, '/far').then((r) => r.body.points.length === 0), 3000),
  )
  await post(A, '/me', { text, online: true })
  ok('and back', await other(B, 'Alpha', (n) => n.text))
  await end(two)
  ok(
    'no meeting point at all: far nodes stay dark, the own one is there',
    await until(
      () =>
        world(B).then(
          (w) =>
            w.nodes.some((n) => n.own) &&
            w.nodes.length > 1 &&
            w.nodes.every((n) => n.own || (n.away && !n.open)),
        ),
      6000,
    ),
  )
  const three = await meet(P1, 'one')
  ok(
    'it returns under its old key and everybody comes back',
    three.entry === one.entry &&
      (await until(
        () => world(B).then((w) => w.nodes.some((n) => n.title === 'Alpha' && n.via && !n.away)),
        25_000,
      )),
  )
  fs.mkdirSync(`${dir}/Charlie`, { recursive: true })
  fs.writeFileSync(`${dir}/Charlie/points.json`, JSON.stringify([three.entry]))
  start(C, 'Charlie', 'north')
  const near = await other(A, 'Charlie', (n) => n.text && !n.via)
  await wait(1500)
  ok(
    'seen at home and far away: once, and home wins',
    near &&
      near.block !== '0.0.0' &&
      (await world(A)).nodes.filter((n) => n.title === 'Charlie').length === 1 &&
      !(await world(A)).nodes.find((n) => n.title === 'Charlie').via &&
      (await other(B, 'Charlie'))?.via,
    JSON.stringify(near),
  )
} finally {
  for (const p of children) p.kill()
  await wait(500)
  console.log('Retained isolated test folder', dir)
}
console.log(bad ? `${bad} failed` : 'far: all passed')
process.exit(bad ? 1 : 0)
