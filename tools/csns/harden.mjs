// Tests of hostile input to a meeting point or to a node behind it, and of the failures of an
// ordinary home connection. Everything runs in this process on the loopback address.
// Used by tools/test-csns.mjs.
import assert from 'node:assert/strict'
import net from 'node:net'
import { Duplex } from 'node:stream'
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import {
  Directory,
  join,
  signed,
  keyId,
  addressOf,
  random,
  authentic,
  inspect,
  digest,
} from '../../src/node/csns/cards.mjs'
import { LIMIT, startPoint } from '../../src/node/csns/meet.mjs'
import { adapterPoint } from './adapter.mjs'
import { connect } from '../../src/node/csns/client.mjs'
import { accept, dial } from '../../src/node/csns/wire.mjs'
import { initiate } from '../../src/node/csns/noise.mjs'
import { LIMIT as LANG } from '../../src/viewer/lang.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  makeKey = () => generateKeyPairSync('ed25519').privateKey,
  now = () => performance.now()
const card = (sk, seq = 1, more = {}) =>
  signed(
    {
      v: 0,
      key: keyId(sk),
      seq,
      names: [],
      title: 'x',
      line: '',
      tags: [],
      color: '#225599',
      size: 1,
      hubs: [],
      radius: 20,
      facade: { icon: 'node' },
      gate: 'open',
      doors: [],
      expires: new Date(Date.now() + 300_000).toISOString(),
      ...more,
    },
    sk,
  )
const first = (line) =>
  new Promise((done, no) => {
    line.once('message', done)
    line.once('close', () => no(new Error('closed')))
  })
async function register(point, sk = makeKey(), seq = 1) {
  const line = await dial(point.url, LIMIT),
    hello = await first(line)
  line.nonce = hello.nonce
  line.send(join(sk, card(sk, seq), point.key, hello.nonce))
  return { line, sk, key: keyId(sk), m: await first(line) }
}
async function until(what, f, ms = 6000) {
  const t = now()
  while (now() - t < ms) {
    const v = await f()
    if (v) return v
    await wait(20)
  }
  throw new Error('Timeout: ' + what)
}
const pass = (what, more = '') => console.log('PASS', what, more)

// A complete node as the network core builds it, without a home network.
function node(points, name, { files = {}, extra = '', ...more } = {}) {
  const sk = makeKey(),
    poses = []
  let seq = 1,
    shown = true,
    pub
  const publish = () => {
    const text = Buffer.from(`<node name="${name}">${extra}</node>`),
      b = card(sk, seq++, {
        title: name,
        facade: { icon: 'node', space: { hash: digest(text), bytes: text.length } },
      })
    pub = { visible: shown, beacon: b, space: text.toString() }
  }
  publish()
  const c = connect({
    points,
    privateKey: sk,
    current: () => pub,
    publicFile: (p) => files[p.slice(7)] ?? null,
    visit: (p) => {
      poses.push(p)
      return [{ id: 'host', position: [0, 1, 2], direction: [0, 0, 1], place: 'hall' }]
    },
    ...more,
  })
  return {
    ...c,
    key: keyId(sk),
    sk,
    poses,
    files,
    hide() {
      shown = false
      publish()
      c.prompt()
    },
    again() {
      publish()
      c.prompt()
    },
    sees: (other) => c.snapshot().peers.some((p) => p.beacon.key === other.key),
  }
}
const named = (bytes, end) => [
  createHash('sha256').update(bytes).digest('hex').slice(0, 40) + end,
  bytes,
]
class Wire extends Duplex {
  _read() {}
  _write(b, e, done) {
    done()
  }
  setNoDelay() {}
  setTimeout() {}
}

export async function harden(mode = '') {
  {
    // The short address is computed in two places.
    const A = '0123456789abcdefghjkmnpqrstvwxyz',
      ours = (key) => {
        let n = BigInt('0x' + createHash('sha256').update(key).digest('hex').slice(0, 20)),
          s = ''
        for (let i = 0; i < 16; i++) {
          s = A[Number(n & 31n)] + s
          n >>= 5n
        }
        return s.match(/.{4}/g).join('-')
      }
    for (let i = 0; i < 200; i++) {
      const k = keyId(makeKey())
      assert.equal(addressOf(k), ours(k))
    }
    pass('the same short address as in the program')
  }
  {
    // Short-lived identities must not use up the capacity.
    const d = new Directory({ ...LIMIT, cards: 50 }),
      line = { owns: new Set() },
      reg = (sk) => join(sk, card(sk), 'point', random())
    for (let i = 0; i < 120; i++) {
      const r = reg(makeKey())
      assert.equal(d.validate(r, 'point'), null)
      d.add(r, line)
      d.remove(line, r.key)
    }
    for (let i = 0; i < 50; i++) {
      const r = reg(makeKey())
      assert.equal(d.validate(r, 'point'), null)
      d.add(r, line)
    }
    assert.equal(d.validate(reg(makeKey()), 'point'), 'capacity')
    assert(d.high.size <= 50)
    pass('throwaway identities lock nobody out, only living ones count')
  }
  {
    // Pages are complete, free of duplicates and cheap.
    const d = new Directory(LIMIT),
      base = card(makeKey())
    for (let i = 0; i < 25000; i++)
      d.keys.set('k' + i, { card: { ...base, key: 'k' + i }, serial: i + 1, routes: new Map() })
    const t = now()
    for (let i = 0; i < 5; i++) d.page({ order: 'random' })
    const ms = (now() - t) / 5,
      load = (ms * LIMIT.queriesPerBlock) / LIMIT.pageCost / 1000
    assert(load < 0.6, `${load}`)
    const small = new Directory(LIMIT)
    for (let i = 0; i < 100; i++)
      small.keys.set('k' + i, { card: { ...base, key: 'k' + i }, serial: i + 1, routes: new Map() })
    for (const order of ['new', 'random']) {
      const seen = []
      let cursor = ''
      do {
        const p = small.page({ order, cursor })
        seen.push(...p.cards.map((c) => c.key))
        cursor = p.cursor
      } while (cursor)
      assert.equal(new Set(seen).size, 100)
      assert.equal(seen.length, 100)
    }
    assert.notDeepEqual(
      small.page({ order: 'random' }).cards.map((c) => c.key),
      small.page({ order: 'random' }).cards.map((c) => c.key),
    )
    pass(
      'looking around with 25,000 cards',
      `${ms.toFixed(1)} ms a page, at most ${Math.round(load * 100)} % of a core per source`,
    )
  }
  {
    // Clock tolerance and size limits.
    const sk = makeKey(),
      at = (s) =>
        authentic(
          signed(
            { type: 'challenge', key: keyId(sk), time: Date.now() - s * 1000, nonce: random() },
            sk,
          ),
          keyId(sk),
          LIMIT.clock,
        )
    assert(at(60) && at(-60) && !at(300))
    const c = (n) =>
      inspect(
        card(sk, 1, {
          facade: { icon: 'node', space: { hash: digest(Buffer.from('x')), bytes: n } },
        }),
        new Map(),
      )
    assert.equal(c(LANG.bytes), null)
    assert.equal(c(LANG.bytes + 1), 'space')
    pass(
      'a clock one minute off is fine, five are not; descriptions as large as the language allows',
    )
  }
  {
    // Damaged data on the connection.
    let n = 0,
      s = 11
    const rnd = (k) => (s = (s * 48271) % 2147483647) % k,
      head = {
        host: 'x',
        upgrade: 'websocket',
        connection: 'Upgrade',
        'sec-websocket-version': '13',
        'sec-websocket-key': randomBytes(16).toString('base64'),
      }
    const frame = (op, body, mask = true) => {
      const k = randomBytes(4),
        b = Buffer.from(body)
      const h =
        b.length < 126
          ? Buffer.from([128 | op, (mask ? 128 : 0) | b.length])
          : Buffer.from([128 | op, (mask ? 128 : 0) | 126, b.length >> 8, b.length & 255])
      if (mask) for (let i = 0; i < b.length; i++) b[i] ^= k[i & 3]
      return Buffer.concat([h, mask ? k : Buffer.alloc(0), b])
    }
    const crash = (e) => {
      throw e
    }
    process.once('uncaughtException', crash)
    for (let i = 0; i < 4000; i++) {
      const w = new Wire(),
        line = accept({ method: 'GET', url: '/line', headers: head }, w, Buffer.alloc(0), LIMIT)
      let got = 0
      line.on('message', (m) => {
        got++
        if (m.boom) throw new Error('x')
      })
      const good = Buffer.concat([
          frame(1, JSON.stringify({ type: 'x', a: 'ä'.repeat(rnd(200)) })),
          frame(9, 'hi'),
          frame(1, '{"type":"y","boom":1}'),
        ]),
        b = Buffer.from(good)
      for (let k = rnd(4); k > 0; k--) b[rnd(b.length)] = rnd(256)
      for (let o = 0; o < b.length;) {
        const step = 1 + rnd(60)
        line.parse(Buffer.from(b.subarray(o, o + step)))
        o += step
      }
      if (b.equals(good)) assert.equal(got, 2)
      n += got
      w.destroy()
    }
    process.off('uncaughtException', crash)
    assert(n > 1000)
    pass('4,000 damaged streams of frames, none of them brings anything down')
  }
  const local = mode === 'worker' ? await adapterPoint() : startPoint
  const point = mode
      ? await local({ privateKey: makeKey(), port: 17490 })
      : await startPoint({ privateKey: makeKey() }),
    P = point.info
  try {
    {
      // One node that changes all the time and one that only pings.
      const guests = []
      let heard = 0
      for (let i = 0; i < 10; i++) {
        const g = await register(P)
        g.line.on('message', () => heard++)
        guests.push(g)
      }
      const loud = await register(P)
      await wait(100)
      heard = 0
      for (let seq = 2; seq < 60; seq++)
        loud.line.send(join(loud.sk, card(loud.sk, seq), P.key, loud.line.nonce))
      await until('loud line closed', () => loud.line.ended)
      await wait(100)
      assert(heard <= 10 * (2 * LIMIT.updates + 2), `${heard}`)
      const ping = await register(P)
      for (let i = 0; i < 500 && !ping.line.ended; i++) ping.line.write(9, Buffer.alloc(100))
      await until('ping line closed', () => ping.line.ended)
      for (const g of guests) g.line.close()
      pass(
        'a node that changes or pings without end loses its line',
        `${heard} messages to 10 others instead of 580`,
      )
    }
    {
      // The connection is broken and the point has not noticed yet.
      const a = await register(P),
        b = await register(P, a.sk, 2)
      assert.equal(b.m.type, 'welcome')
      await until('old line closed', () => a.line.ended)
      assert.equal(
        (await fetch(`${P.url}/lookup?q=${addressOf(a.key)}`).then((r) => r.json())).seq,
        2,
      )
      const old = join(a.sk, card(a.sk, 3), P.key, a.line.nonce),
        c = await dial(P.url, LIMIT)
      await first(c)
      c.send(old)
      assert.deepEqual(await first(c), { type: 'reject', reason: 'challenge' })
      b.line.close()
      await until(
        'gone',
        async () => (await fetch(`${P.url}/lookup?q=${addressOf(a.key)}`)).status === 404,
      )
      pass('a node that comes back takes over its place at once, a copied registration does not')
    }
    const picture = randomBytes(900_000),
      model = randomBytes(LANG.model),
      many = Object.fromEntries(
        Array.from({ length: 24 }, () => named(randomBytes(40_000), '.png')),
      ),
      files = { ...many, ...Object.fromEntries([named(picture, '.jpg'), named(model, '.glb')]) }
    const host = node([P], 'host', { files, extra: `<text value="${'x'.repeat(50_000)}"/>` }),
      guest = node([P], 'guest')
    await until('both there', () => host.sees(guest) && guest.sees(host))
    {
      // Everything the program requests from another node.
      assert((await guest.request(host.key, '/space')).length > 50_000)
      const all = await Promise.all(
        Object.entries(files).map(async ([name, bytes]) =>
          (await guest.request(host.key, '/files/' + name)).equals(bytes),
        ),
      )
      assert(all.length === 26 && all.every(Boolean))
      for (const p of [
        '/files/' + '0'.repeat(40) + '.png',
        '/files/../node.xml',
        '/node.xml',
        '/files/' + Object.keys(many)[0] + '/x',
        '/peers.json',
        '__proto__',
      ])
        await assert.rejects(guest.request(host.key, p), /Not public|Declined/)
      const others = await guest.request(host.key, '/pose', {
        body: { id: 'me', position: [1, 2, 3], direction: [0, 0, 1], place: 'hall' },
      })
      assert.deepEqual(others, [
        { id: 'host', position: [0, 1, 2], direction: [0, 0, 1], place: 'hall' },
      ])
      assert.deepEqual(host.poses[0], {
        id: 'me',
        position: [1, 2, 3],
        direction: [0, 0, 1],
        place: 'hall',
        from: guest.key,
      })
      pass(
        '50 KB description, 24 pictures, a photo and a 3 MB model at once, rooms, and who else is there; nothing else',
      )
      const [name] = named(Buffer.from('other'), '.png')
      host.files[name] = Buffer.from('forged')
      await assert.rejects(guest.request(host.key, '/files/' + name), /Declined/)
      delete host.files[name]
    }
    {
      // A file is withdrawn while it is being fetched.
      const name = named(model, '.glb')[0]
      let pieces = 0
      const going = guest.request(host.key, '/files/' + name, {
        onChunk() {
          if (++pieces === 5) {
            delete host.files[name]
            host.again()
          }
        },
      })
      await assert.rejects(going, /Declined/)
      assert(pieces < 20)
      host.files[name] = model
      await until('back', () => guest.sees(host))
      pass('taken back in the middle: the rest does not leave', `after ${pieces} of 92 pieces`)
    }
    {
      // Peers that start handshakes and never continue them.
      const bad = []
      for (let i = 0; i < 8; i++) bad.push(await register(P))
      const flood = () => {
        for (const b of bad)
          for (let i = 0; i < 8; i++)
            b.line.send({
              type: 'relay',
              to: host.key,
              body: JSON.stringify(initiate(b.key, host.key, b.sk).offer),
            })
      }
      flood()
      await wait(100)
      const t = now()
      await guest.request(host.key, '/space')
      const ms = now() - t
      assert(ms < 1000, `${ms}`)
      flood()
      await host.request(guest.key, '/space')
      for (const b of bad) b.line.close()
      pass('8 strangers holding 64 openings do not shut a node', `visit in ${Math.round(ms)} ms`)
    }
    {
      // A connection that stops without closing: a router in between forwards nothing more.
      let frozen = false
      const pairs = [],
        hub = net.createServer((a) => {
          const b = net.connect(+new URL(P.url).port, '127.0.0.1')
          pairs.push(a, b)
          for (const [x, y] of [
            [a, b],
            [b, a],
          ]) {
            x.on('data', (d) => {
              if (!frozen) y.write(d)
            })
            x.on('error', () => {})
            x.on('close', () => {
              if (!frozen) y.destroy()
            })
          }
        })
      await new Promise((r) =>
        mode ? hub.listen(17491, '127.0.0.1', r) : hub.listen(0, '127.0.0.1', r),
      )
      const far = node([{ url: `http://127.0.0.1:${hub.address().port}`, key: P.key }], 'far', {
        silence: 1500,
      })
      await until('through the router', () => far.sees(host))
      frozen = true
      const t = now()
      await until('noticed', () => !far.snapshot().via.length, 5000)
      const ms = now() - t
      frozen = false
      await until('back again', () => far.sees(host) && host.sees(far))
      far.stop()
      for (const s of pairs) s.destroy()
      hub.close()
      pass(
        'a line that dies silently is noticed and built anew',
        `after ${(ms / 1000).toFixed(1)} s with a limit of 1.5 s (40 s in the program)`,
      )
    }
    host.hide()
    await until('gone', () => !guest.sees(host))
    assert.equal(host.snapshot().via.length, 0)
    await assert.rejects(guest.request(host.key, '/space'), /No visible route/)
    pass('an invisible node keeps no line')
    host.stop()
    guest.stop()
  } finally {
    point.stop()
  }
}
