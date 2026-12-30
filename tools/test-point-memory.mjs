// Tests what the program remembers from a meeting point, with distinct loopback-only programs
// that share no discovery ports or identity.
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { accept } from '../src/node/csns/wire.mjs'
import { pointCore } from '../src/node/csns/point.mjs'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { startPoint } from '../src/node/csns/meet.mjs'
import { remember } from '../src/node/remember.mjs'
import { visitCard } from './visit-card.mjs'
import { lab, until } from './test-program.mjs'

const root = resolve(import.meta.dirname, '../_temp')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'point-memory-'))
const { privateKey } = generateKeyPairSync('ed25519')
const open = () => startPoint({ privateKey, dir, port: 17800 })
const find = async (p, name) => (await p.get('/world.json')).nodes.find((n) => n.title === name)
const away = async (p, name) => {
  const n = await find(p, name)
  if (n?.away && n.via && !n.here && n.open === false) return n
}
const live = async (p, name) => {
  const n = await find(p, name)
  return n?.via && !n.away && n.open && n
}

async function testPoint() {
  let point = await open()
  try {
    await lab(dir, async ({ node }) => {
      const value = point.info.url + '#' + point.info.key
      async function program(port, name) {
        const p = await node(port, name)
        if (name) assert.equal((await p.post('/points', { action: 'add', value })).status, 200)
        await until(async () => (await p.get('/far')).points.length === 1)
        return p
      }
      const a = await program(17802, 'Lake')
      let b = await program(17804, 'Hill')
      const first = await until(() => live(a, 'Hill'))
      assert((await visitCard(a.port, first)).text.includes('Hill'))
      assert.equal(point.totals().online, 2)
      await b.stop()
      const left = await until(() => away(a, 'Hill'))
      assert.equal(left.via, first.via)
      assert.equal(point.totals().online, 1)
      console.log('PASS left, dark with via, one online')
      await a.stop()
      await until(() => point.totals().online === 0)
      const old = remember(a.dir).get(first.key)
      assert(old?.via && old.met)
      assert.equal(remember(a.dir).share(() => false).length, 0)
      point.stop()
      await wait(250)
      point = await open()
      assert.equal(point.totals().online, 0)
      const c = await program(17806, 'Bay')
      const remembered = await until(() => away(c, 'Hill'))
      assert.equal(remembered.via, first.via)
      assert.equal(await visitCard(c.port, remembered), null)
      assert.equal(point.totals().online, 1)
      console.log('PASS point restart, newcomer sees only a dark card and no remote description')
      b = await program(17804)
      await until(() => live(c, 'Hill'))
      const me = (await b.get('/world.json')).me
      assert.equal((await b.post('/me', { text: me.text, online: false })).status, 200)
      await until(async () => !(await find(c, 'Hill')) && point.totals().online === 1)
      await wait(600)
      await b.stop()
      await c.stop()
      await until(() => point.totals().online === 0)
      point.stop()
      await wait(250)
      point = await open()
      const back = await program(17802)
      await until(async () => !(await find(back, 'Hill')) && !!(await away(back, 'Bay')))
      await wait(1400)
      const copy = remember(a.dir)
      assert(!copy.get(first.key))
      assert(!copy.put(old.beacon))
      assert(!copy.hear([{ beacon: old.beacon, ago: 0 }], '127.0.0').length)
      console.log(
        'PASS withdrawn, absent program learns signed proof after restart, old copy refused',
      )
    })
  } finally {
    point.stop()
  }
}
async function legacy() {
  let delivered = 0
  const core = pointCore({
    privateKey,
    accept(...args) {
      const line = accept(...args)
      const send = line.send.bind(line)
      line.send = (m) => {
        if (m.type === 'welcome') delete m.memory
        if (m.type === 'gone') {
          delivered++
          return send({ type: 'gone', key: m.key })
        }
        return send(m)
      }
      return line
    },
  })
  const server = http.createServer((req, res) => {
    res.writeHead(404)
    res.end()
  })
  server.on('upgrade', core.upgrade)
  server.listen(17810, '127.0.0.1')
  await once(server, 'listening')
  try {
    await lab(dir, async ({ node }) => {
      const a = await node(17812, 'One'),
        b = await node(17814, 'Two')
      const value = 'http://127.0.0.1:17810#' + core.key
      for (const client of [a, b])
        assert.equal((await client.post('/points', { action: 'add', value })).status, 200)
      const card = await until(() => live(a, 'Two'))
      await b.stop()
      await until(async () => delivered > 0 && !(await find(a, 'Two')))
      await a.stop()
      assert(!remember(a.dir).get(card.key))
      console.log('PASS older point, no reason, both programs forget on departure')
    })
  } finally {
    core.stop()
    server.close()
  }
}
async function outage() {
  const options = { privateKey, dir: join(dir, 'outage'), port: 17820 }
  let hub = await startPoint(options)
  try {
    await lab(dir, async ({ node }) => {
      const sender = await node(17822, 'Dune'),
        listener = await node(17824, 'Sky')
      const value = hub.info.url + '#' + hub.info.key
      for (const client of [sender, listener])
        assert.equal((await client.post('/points', { action: 'add', value })).status, 200)
      const card = await until(() => live(listener, 'Dune'))
      hub.stop()
      hub = null
      await until(() => away(listener, 'Dune'))
      const text = (await sender.get('/world.json')).me.text
      assert.equal((await sender.post('/me', { text, online: false })).status, 200)
      await until(() => remember(sender.dir).pending().length === 1)
      await sender.stop()
      hub = await startPoint(options)
      await until(async () => !!(await away(listener, 'Dune')) && hub.totals().online === 1)
      const invisible = await node(17822)
      await until(async () => !(await find(listener, 'Dune')))
      assert.equal(hub.totals().online, 1)
      assert.equal(hub.totals().visits24, 1)
      await until(() => !remember(sender.dir).pending().length)
      assert.equal((await invisible.get('/far')).points.length, 0)
      await listener.stop()
      assert(!remember(listener.dir).get(card.key))
      console.log(
        'PASS missed withdrawal retried after both restarts, confirmed, no registration or visit by hidden owner',
      )
    })
  } finally {
    hub?.stop()
  }
}

await testPoint()
await legacy()
await outage()
