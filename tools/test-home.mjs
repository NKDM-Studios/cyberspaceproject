// Four computers in one home network, simulated by four programs on this one. Each starts
// without arguments, and three of them have a firewall that admits no incoming connection
// (N0_CLOSED). They use the real network of this computer on their own channel, without a
// meeting point. About 3 min.      node tools/test-home.mjs
import { visitCard } from './visit-card.mjs'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { networkInterfaces } from 'node:os'
import http from 'node:http'
import { generateKeyPairSync } from 'node:crypto'
import { homeLines, LINE } from '../src/node/net/line.mjs'
import { dial } from '../src/node/csns/wire.mjs'
import { signed, keyId } from '../src/node/net/protocol.mjs'

const dir = path.resolve(`_temp/test-home-${process.pid}`),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  ip = Object.values(networkInterfaces())
    .flat()
    .find((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))?.address
if (!ip) {
  console.log('home: no network on this computer, nothing tested')
  process.exit(1)
}
const free = (p) =>
    new Promise((ok) => {
      const s = net
        .createServer()
        .once('error', () => ok(false))
        .listen(p, '0.0.0.0', () => s.close(() => ok(true)))
    }),
  reach = (host, p) =>
    new Promise((done) => {
      const s = net.connect({ host, port: p }),
        end = (v) => {
          s.destroy()
          done(v)
        }
      s.setTimeout(1500, () => end(false))
      s.on('connect', () => end(true)).on('error', () => end(false))
    })
let A = 17820
while (!(await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((i) => free(A + i)))).every(Boolean)) A += 8
const NAMES = ['Anna', 'Bernd', 'Clara', 'David'],
  P = NAMES.map((_, i) => A + i * 2),
  children = []
let bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
const start = (i) => {
  const p = spawn(
    process.execPath,
    [
      '--no-warnings',
      'src/node/app.mjs',
      '--no-open',
      '--test',
      '--port',
      String(P[i]),
      '--dir',
      path.join(dir, NAMES[i]),
    ],
    {
      env: { ...process.env, N0_CHANNEL: 'cs-home-' + process.pid, ...(i && { N0_CLOSED: '1' }) },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  p.log = ''
  for (const s of [p.stdout, p.stderr])
    s.on('data', (d) => {
      p.log += d
    })
  p.over = new Promise((done) => p.once('exit', done))
  children.push(p)
  return p
}
const world = (port, host = 'localhost') =>
  fetch(`http://${host}:${port}/world.json`)
    .then((r) => r.json())
    .catch(() => null)
const post = (port, p, body, { host = 'localhost', origin } = {}) =>
  fetch(`http://${host}:${port}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin ?? `http://${host}:${port}` },
    body: JSON.stringify(body),
  })
    .then(async (r) => ({ code: r.status, body: await r.json().catch(() => null) }))
    .catch((e) => ({ code: 0, body: e.message }))
async function until(fn, ms = 9000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await wait(150)
  }
  return null
}
const ownKey = async (i) =>
  fetch(`http://127.0.0.1:${P[i] + 1}/beacon.json`)
    .then((r) => r.json())
    .then((b) => b.key)
const sees = async (i) => {
    const page = await world(P[i])
    if (!page) return 'nothing'
    const visits = await Promise.all(
      page.nodes.filter((n) => !n.own && !n.away).map((n) => visitCard(P[i], n)),
    )
    return visits
      .filter(Boolean)
      .map((n) => n.title)
      .sort()
      .join()
  },
  all = (i) => NAMES.filter((_, j) => j !== i).join()
const listen = async (port) => {
  const got = [],
    stop = new AbortController()
  fetch(`http://localhost:${port}/live`, { signal: stop.signal })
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
  await wait(300)
  return { got, stop: () => stop.abort() }
}
// Only the holder of the key may open a connection, from its own address and with the number
// of that connection. No network and no program involved.
async function doorman() {
  const pair = () => {
      const k = generateKeyPairSync('ed25519').privateKey
      return { k, id: keyId(k) }
    },
    open = pair(),
    shut = pair(),
    other = pair(),
    marks = []
  let known = { open: false, address: '127.0.0.1' },
    seen = true
  const lines = homeLines({
    privateKey: open.k,
    channel: 'test',
    visible: () => seen,
    peer: (id) => (id === shut.id ? known : undefined),
    mark: (id, on) => marks.push(on),
    limits: { ...LINE, handshake: 700 },
  })
  const server = http.createServer().on('upgrade', (q, s, h) => lines.accept(q, s, h))
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const knock = async (who, change = (x) => x, claim = who) => {
    const line = await dial('http://127.0.0.1:' + server.address().port, LINE)
    let proof
    const answer = await new Promise((done) => {
      line.once('close', () => done('closed'))
      line.on('message', (m) => {
        if (m.type === 'challenge') {
          proof = signed(
            change({ type: 'line', channel: 'test', key: claim.id, to: open.id, nonce: m.nonce }),
            who.k,
          )
          line.send(proof)
        } else done(m.type)
      })
    })
    return { line, answer, proof }
  }
  const no = async (...x) => (await knock(...x)).answer === 'closed'
  ok('a stranger gets no line', await no(other))
  ok('nobody opens one with the key of another', await no(other, (x) => x, shut))
  ok(
    'nor with a proof for another receiver, channel or number',
    (await no(shut, (x) => ({ ...x, to: other.id }))) &&
      (await no(shut, (x) => ({ ...x, channel: 'x' }))) &&
      (await no(shut, (x) => ({ ...x, nonce: '0'.repeat(32) }))),
  )
  known = { open: true, address: '127.0.0.1' }
  ok('an open one needs no line and gets none', await no(shut))
  known = { open: false, address: '192.0.2.1' }
  ok('not from another address', await no(shut))
  known = { open: false, address: '127.0.0.1' }
  const good = await knock(shut)
  ok('the holder of the key gets it', good.answer === 'ready' && lines.has(shut.id), good.answer)
  const again = await dial('http://127.0.0.1:' + server.address().port, LINE)
  const replay = await new Promise((done) => {
    again.once('close', () => done('closed'))
    again.on('message', (m) => {
      if (m.type === 'challenge') again.send(good.proof)
      else done(m.type)
    })
  })
  ok('the same proof opens no second line', replay === 'closed' && lines.has(shut.id), replay)
  const silent = await dial('http://127.0.0.1:' + server.address().port, LINE),
    t = Date.now()
  await new Promise((done) => silent.once('close', done))
  ok('who says nothing is let go', Date.now() - t < 3000)
  const asked = lines.ask({ beacon: { key: shut.id } }, 'pose', {})
  lines.close()
  ok(
    'closing ends the line and what waited on it',
    (await asked) === null && !lines.has(shut.id) && marks.at(-1) === false,
  )
  seen = false
  ok(
    'invisible: no line at all',
    await dial('http://127.0.0.1:' + server.address().port, LINE).then(
      () => false,
      () => true,
    ),
  )
  server.closeAllConnections()
  server.close()
}
// Presence, wave, chat and note between two programs, both directions, in the room of the second.
const social = async (i) => await fetch(`http://localhost:${P[i]}/talk`).then((r) => r.json())
async function talks(x, y, what) {
  const addr = [(await world(P[x])).me.address, (await world(P[y])).me.address],
    key = async (i, j) => (await of(i, NAMES[j])).key,
    place = 'node/' + addr[1],
    X = await key(y, x),
    Y = await key(x, y)
  const near = () =>
    until(async () => {
      for (const i of [x, y])
        await post(P[i], '/talk', {
          action: 'presence',
          place,
          avatar: 'v' + P[i],
          position: [5, 9, 25],
          direction: [0, 0, -1],
        })
      await wait(1100)
      return (
        (await social(x)).visitors.some((v) => v.key === Y) &&
        (await social(y)).visitors.some((v) => v.key === X)
      )
    }, 25000)
  ok(
    what + ': both are there for each other',
    await near(),
    JSON.stringify([(await social(x)).visitors, (await social(y)).visitors]),
  )
  for (const [from, to, sender] of [
    [x, y, X],
    [y, x, Y],
  ]) {
    const target = from === x ? Y : X
    await near()
    const hello = await post(P[from], '/talk', { action: 'hello', to: target }),
      chat = await post(P[from], '/talk', { action: 'chat', text: 'from ' + NAMES[from] }),
      note = await post(P[from], '/talk', {
        action: 'note',
        to: target,
        text: 'note from ' + NAMES[from],
      })
    const got = await until(async () => {
      const s = await social(to)
      return (
        s.events.some((e) => e.from === sender && e.kind === 'hello') &&
        s.events.some((e) => e.from === sender && e.text === 'from ' + NAMES[from]) &&
        s.notes.some((n) => n.from === sender)
      )
    }, 8000)
    ok(
      `${what}: wave, chat and note from ${NAMES[from]} arrive`,
      got && [hello, chat, note].every((r) => r.code === 200),
      JSON.stringify([hello.code, chat.code, note.code, (await social(to)).events]),
    )
  }
}
const of = async (i, name) => (await world(P[i])).nodes.find((n) => n.title === name)
try {
  await doorman()
  const [a, b, c, d] = NAMES.map((_, i) => start(i))
  ok(
    'four programs run',
    (await Promise.all(P.map((p) => until(() => world(p).then((w) => w?.me?.address))))).every(
      Boolean,
    ),
    a.log + b.log + c.log + d.log,
  )
  const first = (await world(P[0])).me
  ok(
    'nobody has been asked yet',
    first.network.asks && first.network.home === null && !first.network.guests && !first.online,
  )
  ok(
    'nothing listens to the home network',
    !(await reach(ip, P[0])) && !(await reach(ip, P[0] + 1)),
  )
  await wait(4000)
  ok(
    'and nobody sees anybody',
    (await Promise.all(P.map((_, i) => sees(i)))).every((s) => s === ''),
  )
  ok(
    'the word of a foreign page does not count',
    (await post(P[0], '/network', { home: true }, { origin: 'https://example.org' })).code ===
      403 && (await world(P[0])).me.network.home === null,
  )
  const t = Date.now(),
    yes = await Promise.all(P.map((p) => post(p, '/network', { home: true })))
  ok(
    'yes to the home network',
    yes.every((r) => r.code === 200 && r.body.network.home === true && r.body.address),
    JSON.stringify(yes),
  )
  ok('the same address as before', yes[0].body.address === first.address)
  await wait(4500)
  ok(
    'part of it, but invisible until one says so',
    (await Promise.all(P.map((_, i) => sees(i)))).every((s) => s === ''),
  )
  for (const i of [0, 1, 2])
    await post(P[i], '/me', { text: `<node name="${NAMES[i]}" form="ring"/>`, online: true })
  const t0 = Date.now()
  ok(
    'three see each other, two of them closed',
    await until(
      async () =>
        (await sees(0)) === 'Bernd,Clara' &&
        (await sees(1)) === 'Anna,Clara' &&
        (await sees(2)) === 'Anna,Bernd',
      25000,
    ),
    JSON.stringify(await Promise.all(P.map((_, i) => sees(i)))),
  )
  console.log(`     ${Date.now() - t0} ms after they became visible`)
  ok(
    'the fourth, invisible, sees them and is not seen',
    (await until(async () => (await sees(3)) === 'Anna,Bernd,Clara', 15000)) &&
      !(await sees(0)).includes('David'),
    await sees(3),
  )
  await post(P[3], '/me', { text: '<node name="David" form="cube"/>', online: true })
  const t1 = Date.now()
  ok(
    'all four see all four',
    await until(
      async () => (await Promise.all(P.map((_, i) => sees(i)))).every((s, i) => s === all(i)),
      25000,
    ),
    JSON.stringify(await Promise.all(P.map((_, i) => sees(i)))),
  )
  console.log(`     ${Date.now() - t1} ms after the last one became visible`)
  ok(
    'closed ones are marked as closed, the open one is open',
    (await of(1, 'Clara')).open === false &&
      (await of(1, 'Anna')).open === true &&
      (await until(async () => (await world(P[1])).me.reachable === false, 9000)),
  )
  {
    const lit = async (v) =>
        (await Promise.all([0, 2, 3].map((i) => of(i, 'Bernd')))).every((n) => !!n?.here === v),
      t = Date.now()
    ok('nobody has the space open: no light anywhere', await lit(false))
    const window1 = new AbortController()
    fetch(`http://localhost:${P[1]}/live`, { signal: window1.signal })
      .then(async (r) => {
        for await (const _ of r.body);
      })
      .catch(() => {})
    ok(
      'one opens it: a light for all the others, open and closed',
      await until(() => lit(true), 25000),
      JSON.stringify(await Promise.all([0, 2, 3].map(async (i) => (await of(i, 'Bernd'))?.here))),
    )
    console.log(`     ${Date.now() - t} ms`)
    const t3 = Date.now()
    window1.abort()
    ok('he closes it: the light goes out', await until(() => lit(false), 25000))
    console.log(`     ${Date.now() - t3} ms`)
  }
  {
    const ear = await Promise.all([0, 2].map((i) => listen(P[i]))),
      room = (await of(1, 'Anna')).key
    for (let i = 0; i < 5; i++) {
      await post(P[1], '/pose', {
        node: room,
        id: 'bernd',
        position: [i, 0, 0],
        direction: [0, 0, 1],
      })
      await wait(150)
    }
    await wait(400)
    ok(
      'a traveller from a closed one is seen by the open and by another closed one',
      ear.every((e) => e.got.some((p) => p.id === 'bernd' && p.node === room)),
      JSON.stringify(ear.map((e) => e.got.length)),
    )
    ear.forEach((e) => e.stop())
  }
  {
    ok(
      'each closed one has its line into the open one, and the other closed ones know it',
      await until(
        async () =>
          (await of(0, 'Bernd')).line &&
          (await of(0, 'Clara')).line &&
          (await of(1, 'Clara')).line &&
          (await of(2, 'Bernd')).line,
        30000,
      ),
    )
    const at = async (from, to, id) => {
      const ear = await listen(P[to]),
        here = await listen(P[from]),
        node = (await of(from, NAMES[to])).key
      await post(P[to], '/pose', {
        node: await ownKey(to),
        id: 'host-' + id,
        position: [1, 0, 0],
        direction: [0, 0, 1],
      })
      await wait(200)
      const sent = await post(P[from], '/pose', {
          node,
          id,
          position: [2, 0, 0],
          direction: [0, 0, 1],
        }),
        t = Date.now()
      const heard = await until(() => ear.got.some((p) => p.id === id), 4000)
      await wait(300)
      ok(
        `a traveller of ${NAMES[from]} at ${NAMES[to]} is seen there and sees who is there`,
        sent.code === 200 &&
          heard &&
          here.got.some((p) => p.id === 'host-' + id && p.node === node),
        JSON.stringify([sent.code, !!heard, here.got]),
      )
      ear.stop()
      here.stop()
    }
    await at(0, 1, 'fromopen')
    await at(2, 1, 'fromclosed')
    await at(1, 0, 'toopen')
    await talks(0, 1, 'open and closed, no meeting point')
    await talks(2, 1, 'two closed through the open one')
    await post(P[1], '/me', { text: '<node name="Bernd" form="ring"/>', online: false })
    ok(
      'a closed one that hides ends its line at once',
      await until(async () => !(await of(0, 'Bernd'))?.line, 3000),
    )
    await post(P[1], '/me', { text: '<node name="Bernd" form="ring"/>', online: true })
    ok(
      'and opens it again when it shows itself',
      await until(async () => (await of(0, 'Bernd'))?.line && (await of(2, 'Bernd'))?.line, 30000),
    )
  }
  await post(P[2], '/me', { text: '<node name="Clara" form="ring" line="neu"/>', online: true })
  ok(
    'a change of a closed one arrives at the other closed ones',
    await until(
      async () =>
        (await visitCard(P[1], await of(1, 'Clara')))?.text.includes('neu') &&
        (await visitCard(P[3], await of(3, 'Clara')))?.text.includes('neu'),
      20000,
    ),
  )
  ok('phones stay outside until the owner wants them', !(await reach(ip, P[0])))
  await post(P[0], '/network', { guests: true })
  const guest = await until(() => world(P[0], ip))
  ok(
    'then they look in, but own nothing',
    guest?.nodes.length === 4 &&
      guest.me === null &&
      (await post(P[0], '/network', { home: false }, { host: ip })).code === 403 &&
      (await post(P[0], '/stop', {}, { host: ip })).code === 403,
    JSON.stringify(guest),
  )
  await post(P[0], '/network', { guests: false })
  ok('and the door closes again', !(await reach(ip, P[0])))
  await wait(9000)
  ok(
    'it stays like that',
    (await Promise.all(P.map((_, i) => sees(i)))).every((s, i) => s === all(i)),
  )
  await post(P[2], '/stop', {})
  await c.over
  const t2 = Date.now()
  ok(
    'ended: both doors are free',
    await until(
      async () => !(await reach('127.0.0.1', P[2])) && !(await reach('127.0.0.1', P[2] + 1)),
      4000,
    ),
  )
  ok(
    'a closed one that left is gone everywhere',
    await until(
      async () =>
        (await sees(0)) === 'Bernd,David' &&
        (await sees(1)) === 'Anna,David' &&
        (await sees(3)) === 'Anna,Bernd',
      45000,
    ),
    JSON.stringify(await Promise.all([0, 1, 3].map(sees))),
  )
  console.log(`     after ${Date.now() - t2} ms`)
  d.kill('SIGKILL')
  await d.over
  ok(
    'killed hard: its core goes too',
    await until(async () => !(await reach('127.0.0.1', P[3] + 1)), 5000),
  )
  start(3)
  ok(
    'the next start remembers the word and the node',
    await until(async () => {
      const w = await world(P[3])
      return w?.me?.network.home === true && w.me.online && (await sees(3)) === 'Anna,Bernd'
    }, 20000),
    await sees(3),
  )
  await post(P[1], '/network', { home: false })
  ok(
    'no again: alone at once, and gone for the others',
    (await sees(1)) === '' &&
      (await until(
        async () => !(await sees(0)).includes('Bernd') && !(await sees(3)).includes('Bernd'),
        45000,
      )),
    (await sees(1)) + '|' + (await sees(0)) + '|' + (await sees(3)),
  )
  const lies = fs.readdirSync(path.join(dir, 'Anna')).sort().join()
  ok(
    'what it leaves on the disk is known',
    lies === '.n0-public,cache,log.txt,network.json,presences,primary.json,public,workshop.token',
    lies,
  )
  const primaryId = JSON.parse(fs.readFileSync(path.join(dir, 'Anna', 'primary.json'), 'utf8')).id
  if (!/^[a-f0-9]{32}$/.test(primaryId)) throw Error('Missing primary')
  const held = fs
    .readdirSync(path.join(dir, 'Anna', 'presences', primaryId))
    .sort()
    .join()
  ok(
    'private content belongs to the primary presence',
    held ===
      '.n0-public,avatars,files,made,node.xml,presence.json,public,references,talk.json,versions',
    held,
  )
} finally {
  for (const p of children) p.kill()
  await wait(1200)
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  } catch (e) {
    console.log('left behind: ' + e.message)
  }
}
console.log(bad ? `${bad} failed` : 'home: all passed')
process.exit(bad ? 1 : 0)
