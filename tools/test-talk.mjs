// Talk between four real programs and their cores in two isolated networks.
//   node tools/test-talk.mjs <scratch directory>
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { lab, until } from './test-program.mjs'
import { verifyTalk } from '../src/node/net/talk.mjs'

const read = (n) => n.get('/talk')
const post = async (n, action, values = {}, expected = 200) => {
  const response = await n.post('/talk', { action, ...values })
  const data = await response.json()
  assert.equal(
    response.status,
    expected,
    action + ' ' + response.status + ' ' + JSON.stringify(data).slice(0, 200),
  )
  return data
}
const visit = (a, place = 'central/3-042') =>
  post(a, 'presence', { place, avatar: 'v' + a.port, position: [5, 9, 25], direction: [0, 0, -1] })
const pair = async (a, b, place) => {
  await visit(a, place)
  await visit(b, place)
  await until(
    async () => (await read(a)).visitors.length === 1 && (await read(b)).visitors.length === 1,
  )
}
const route = async (a, b, via) => {
  const remote = await until(async () =>
    (await a.get('/world.json')).nodes.find((n) => n.address === b.address),
  )
  assert.equal(!!remote.via, via)
  return remote.key
}
async function exercise(a, b, via) {
  const B = await route(a, b, via),
    A = await route(b, a, via)
  const place = via ? 'central/3-042' : 'node/' + b.address
  await pair(a, b, place)
  await post(a, 'hello', { to: B })
  assert.equal((await read(b)).events.at(-1).kind, 'hello')
  await post(a, 'hello', { to: B }, 429)
  await post(b, 'hello', { to: A })
  const ephemeral = 'Only in this room <b> /tool/save https://example.invalid/ س'
  await post(a, 'chat', { text: ephemeral })
  assert.equal((await read(b)).events.at(-1).text, ephemeral)
  assert.equal((await read(b)).events.at(-1).from, A)
  await visit(b, 'central/3-043')
  assert.equal((await read(b)).events.length, 0)
  assert.equal((await read(b)).visitors.length, 0)
  await post(b, 'chat', { text: 'other room' }, 409)
  await visit(b, '')
  const note = 'Local inbox only ' + a.address
  await post(a, 'note', { to: B, text: note })
  const saved = (await read(b)).notes[0]
  assert.equal(saved.text, note)
  assert.equal((await read(a)).notes.length, 0)
  const local = readFileSync(join(b.dir, 'talk.json'), 'utf8')
  assert.ok(!local.includes(ephemeral))
  assert.ok(!readdirSync(join(b.dir, 'public')).includes('talk.json'))
  const { proof, body } = JSON.parse(local).inbox[0]
  assert.ok(verifyTalk(proof, body, A, B))
  assert.ok(!verifyTalk(proof, { ...body, text: note + '!' }, A, B))
  await post(b, 'note', { to: A, text: 'Answer' })
  assert.equal((await read(a)).notes[0].text, 'Answer')
  await post(b, 'notes', { value: false })
  await post(a, 'note', { to: B, text: 'disabled' }, 409)
  await post(b, 'notes', { value: true })
  await post(b, 'mode', { value: 'known' })
  await post(a, 'note', { to: B, text: 'unknown' }, 409)
  await post(b, 'known', { to: A, value: true })
  await post(a, 'note', { to: B, text: 'known' })
  await post(b, 'mode', { value: 'quiet' })
  await post(a, 'note', { to: B, text: 'quiet' }, 409)
  await post(b, 'mode', { value: 'all' })
  await post(b, 'delete', { id: saved.id })
  assert.equal((await read(b)).notes.length, 1)
  await post(a, 'note', { to: B, text: '字'.repeat(1000) })
  for (let i = 4; i <= 5; i++) await post(a, 'note', { to: B, text: 'message ' + i })
  await post(a, 'note', { to: B, text: 'sixth' }, 429)
  await post(b, 'ignore', { to: A, value: true })
  assert.equal((await read(b)).notes.length, 0)
  assert.equal((await read(b)).nodes.length, 0)
  console.log(
    'PASS',
    via ? 'meeting point' : 'LAN',
    place,
    'two-way wave, 3s, chat, rooms, signed notes, reply, opt-out, contacts, quiet, 5/day, ignore',
  )
  return { A, B }
}
await lab(process.argv[2], async ({ node, point }) => {
  const ports = [17900, 17910]
  const a = await node(17900, 'A', ports),
    b = await node(17910, 'B', ports)
  const c = await node(17930, 'C'),
    d = await node(17940, 'D')
  const value = await point(17920)
  for (const n of [c, d]) {
    assert.equal((await n.post('/points', { action: 'add', value })).status, 200)
    await until(async () => (await n.get('/far')).points.length === 1)
  }
  assert.equal((await c.post('/find', { q: d.address })).status, 200)
  assert.equal((await d.post('/find', { q: c.address })).status, 200)
  assert.equal((await a.post('/talk', { action: 'mode', value: 'quiet' }, c.url)).status, 403)
  assert.equal((await fetch(a.url + '/talk', { method: 'PUT' })).status, 405)
  assert.equal((await fetch(a.url + '/talk')).headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(a.url + '/talk.json')).status, 404)
  const { A, B } = await exercise(a, b, false)
  await exercise(c, d, true)
  await b.stop()
  const back = await node(17910, undefined, ports)
  assert.equal(back.address, b.address)
  assert.equal((await read(back)).settings.ignored[0].key, A)
  await route(back, a, false)
  await post(back, 'ignore', { to: A, value: false })
  assert.equal((await read(back)).notes.length, 4)
  assert.equal((await read(back)).events.length, 0)
  await a.stop()
  const again = await node(17900, undefined, ports)
  await route(again, back, false)
  await post(again, 'note', { to: B, text: 'sixth after restart' }, 429)
  const text = (await back.get('/world.json')).me.text
  assert.ok((await back.post('/me', { text, online: false })).ok)
  await until(async () => !(await read(again)).nodes.some((n) => n.key === B))
  assert.equal((await read(back)).online, false)
  await post(back, 'note', { to: A, text: 'invisible' }, 409)
  console.log(
    'PASS 4 programs + 4 network cores, local point, no shared public network, restart, hidden node, origin and private state',
  )
})
