// Tests presences on a fresh node, including a full backup with two identities and not only
// the machine key.
import { lab } from './test-program.mjs'
import { transfer } from '../src/node/move.mjs'
import { roster, firstHome } from '../src/node/presences.mjs'
import { Store } from '../src/node/store.mjs'
import { join, dirname, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
await lab(
  resolve(process.argv[2] || join(import.meta.dirname, '../_temp/presences')),
  async ({ node }) => {
    const app = await node(17580, undefined, [17580], 17580, { ask: true })
    const initial = await app.get('/presences')
    assert.equal(initial.entries.length, 1)
    const [p] = initial.entries
    assert(p.primary && !p.enabled && !p.running && p.scope === 'closed')
    assert.equal(p.address, app.address)
    const res = await app.post('/me', {
      text: '<node name="Amber"><ball r="1"/></node>',
      online: false,
    })
    assert.equal(res.status, 200)
    assert.equal((await app.get('/world.json')).nodes.length, 0)
    const next = await (
      await app.post('/presences', { action: 'create', text: '<node name="Violet"/>' })
    ).json()
    assert.equal(next.entries.length, 2)
    await app.stop()
    const base = dirname(app.dir),
      target = join(base, 'restored'),
      file = join(base, 'safe.csp'),
      password = randomBytes(24)
    await transfer('backup', app.dir, file, Buffer.from(password))
    await transfer('restore', target, file, password)
    const primary = firstHome(target, { ask: true })
    assert.notEqual(primary.machine, primary.c.key)
    primary.store = new Store(primary.path)
    const restored = roster({ dir: target, primary, allowHome: () => false }).view()
    assert.deepEqual(
      restored.entries.map((r) => r.title),
      ['Amber', 'Violet'],
    )
    assert.deepEqual(
      restored.entries.map((r) => r.key),
      next.entries.map((r) => r.key),
    )
    assert(fs.existsSync(join(target, 'presences', p.id, 'node.xml')))
    const again = await node(17580, undefined, [17580], 17580, { ask: true })
    assert.equal(again.address, p.address)
    assert.equal((await again.get('/presences')).entries.length, 2)
    console.log(
      'PASS one initial closed presence, no guest card, two identities and names restored, restart keeps the original address',
    )
  },
)
