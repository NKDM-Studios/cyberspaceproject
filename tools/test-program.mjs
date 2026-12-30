// Shared test lab for programs and meeting points. An optional absolute test folder overrides
// the local disposable directory. No multicast or internet.
import { visitCard } from './visit-card.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { join, resolve, isAbsolute } from 'node:path'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { generateKeyPairSync } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { startPoint } from '../src/node/csns/meet.mjs'

export async function until(fn, ms = 12000) {
  const end = Date.now() + ms
  let last
  do {
    try {
      last = await fn()
      if (last) return last
    } catch (e) {
      last = e
    }
    await wait(100)
  } while (Date.now() < end)
  throw Error('Timed out: ' + fn + ' ' + last)
}
export async function lab(base, body) {
  assert.ok(base && isAbsolute(base), 'Give a test folder')
  mkdirSync(base, { recursive: true })
  const root = mkdtempSync(join(base, 'program-')),
    closing = []
  async function point(port) {
    assert.ok(/^17\d\d\d$/.test(port))
    const p = await startPoint({ port, privateKey: generateKeyPairSync('ed25519').privateKey })
    closing.unshift(() => p.stop())
    return p.info.url + '#' + p.info.key
  }
  async function node(port, name, ports = [port], id = port, { ask = false } = {}) {
    assert.ok([port, ...ports].every((p) => Number.isInteger(p) && p >= 17000 && p <= 17997))
    assert.ok(/^\d+$/.test(id))
    const url = 'http://127.0.0.1:' + port,
      dir = join(root, String(id))
    const env = {
      ...process.env,
      N0_CHANNEL: process.env.N0_CHANNEL?.startsWith('test-') ? process.env.N0_CHANNEL : 'test-10',
      N0_ONLY: 'loopback',
      N0_TEST_UDP: ports.map((p) => p + 1).join(','),
    }
    const binary = process.env.N0_TEST_BINARY
    if (binary) assert.ok(isAbsolute(binary))
    const p = spawn(
      binary || process.execPath,
      [
        ...(binary ? ['--no-open'] : [resolve(import.meta.dirname, '../src/node/serve.mjs')]),
        '--test',
        ...(ask ? ['--ask'] : []),
        '--port',
        String(port),
        '--dir',
        dir,
        ...(name ? ['--name', name] : []),
      ],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
    )
    const done = once(p, 'exit')
    let log = ''
    p.stdout.on('data', (d) => (log += d))
    const get = (path) =>
      fetch(url + path, { signal: AbortSignal.timeout(6000) }).then((r) => r.json())
    const post = (path, b = {}, origin = url) =>
      fetch(url + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(b),
        signal: AbortSignal.timeout(18000),
      })
    const stop = async () => {
      if (p.exitCode === null && log.includes('viewer:')) await post('/stop').catch(() => {})
      await Promise.race([done, wait(2000, undefined, { ref: false })])
      if (p.exitCode === null) throw Error('Test node did not shut down ' + port + ' ' + log)
    }
    closing.unshift(stop)
    await until(() => log.includes('viewer:') && log.includes('address:'))
    const world = await get('/world.json')
    return { get, post, stop, url, dir, port, address: world.me.address, world }
  }
  try {
    return await body({ point, node })
  } finally {
    for (const stop of closing) await stop()
  }
}
if (pathToFileURL(process.argv[1]).href === import.meta.url)
  await lab(
    process.argv[2] ?? resolve(import.meta.dirname, '../_temp'),
    async ({ node, point }) => {
      const value = await point(17740),
        a = await node(17720, 'Blue'),
        b = await node(17730, 'Green')
      assert.deepEqual(await a.get('/far'), { points: [], entered: false })
      const about = await a.get('/about')
      assert.match(about.three, /MIT/i)
      assert.equal(
        (await a.post('/points', { action: 'add', value }, 'http://localhost:17799')).status,
        403,
      )
      for (const entry of [
        value + '#bad',
        'http://127.0.0.1:17740/',
        value.replace('127.', 'user@127.'),
      ])
        assert.equal((await a.post('/points', { action: 'add', value: entry })).status, 422)
      for (const client of [a, b]) {
        const r = await client.post('/points', { action: 'add', value })
        assert.equal(r.status, 200, await r.text())
        await until(async () => (await client.get('/far')).points.length === 1)
      }
      assert.equal((await a.post('/points', { action: 'add', value })).status, 422)
      assert.equal((await a.post('/find', { q: 'Private words' })).status, 400)
      const r = await a.post('/find', { q: b.address })
      assert.equal((await r.json()).title, 'Green')
      await until(async () =>
        visitCard(
          a.port,
          (await a.get('/world.json')).nodes.find((n) => n.via && n.block === '0.0.0'),
          (n) => n.text.includes('Green'),
        ),
      )
      assert.equal((await a.post('/points', { action: 'remove', value })).status, 200)
      await until(async () => (await a.get('/world.json')).nodes.length === 1)
      assert.deepEqual(await a.get('/far'), { points: [], entered: false })
      await a.stop()
      const restarted = await node(17720)
      assert.equal(a.address, restarted.address)
      assert.deepEqual(await restarted.get('/points'), { points: [] })
      console.log(
        'PASS 2 nodes, 1 point, off/add/live/find/via/remove/stop/restart, 6 rejected requests, three.js MIT, Node licence=' +
          !!about.node,
      )
    },
  )
