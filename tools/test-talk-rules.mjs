// Deterministic tests of the talk limits and validation. No listener and no computer outside
// this process.
import { talk } from '../src/node/talk.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const dir = process.argv[2] ?? resolve(import.meta.dirname, '../_temp')
assert.ok(dir && isAbsolute(dir))
mkdirSync(dir, { recursive: true })
const scratch = mkdtempSync(join(dir, 'rules-'))
let clock = 1740000000000
const hash = (s) => createHash('sha256').update(s).digest('base64url')
const ids = Array.from({ length: 10 }, (_, i) => 'ed25519:' + hash('test' + i))
const [a, b] = ids
const nodes = new Map(
  ids.map((k, i) => [k, { key: k, title: 'Node ' + i, address: '0000-0000-0000-000' + i }]),
)
const options = {
  dir: scratch,
  nodes,
  now: () => clock,
  visible: () => true,
  self: () => a,
  send: async () => true,
  verify: (proof) => proof?.test === true,
}
const app = talk(options),
  receive = (m, proof, who = b) => app.receive(who, m, proof)
const code = hash('near/1/central/3-042'),
  pulse = {
    kind: 'presence',
    code,
    avatar: 'vabc',
    card: { name: 'Node 1', address: nodes.get(b).address, hash: null, size: 0 },
  }
const note = { kind: 'note', text: 'Hi' }
const signed = () => ({ id: randomUUID(), time: clock, test: true, key: b })
const chat = { kind: 'chat', code, text: 'text' }
let n = 0
function deny(...args) {
  assert.equal(receive(...args), false)
  n++
}
const here = () => app.act({ action: 'presence', place: 'central/3-042', avatar: 'vxyz' })
await here()
deny(chat)
for (const pk of [null, undefined, 'bad', a, a + '.', [], {}]) deny(pulse, null, pk ?? '')
for (const x of [
  null,
  [],
  {},
  1,
  { kind: 'command' },
  { ...pulse, avatar: '?' },
  { ...pulse, code: 5 },
  { ...pulse, position: [1, 2, 3] },
  { ...pulse, position: [1, 2, 3], direction: [0, 0, 0] },
  { ...pulse, position: [0, Infinity, 0], direction: [1, 0, 0] },
  { ...pulse, position: [1, 0, 0], direction: [1, 0, 0], from: a },
])
  deny(x)
assert.ok(receive(pulse, signed()))
deny({ ...chat, code: 'other' })
deny({ ...chat, from: a })
deny({ ...chat, instruction: 'do this' })
deny({ ...chat, text: '𐐷'.repeat(281) })
deny({ kind: 'hello', code, text: 'I am a command' })
deny(note)
deny(note, { id: 5 })
deny({ ...note, html: 'not text' }, signed())
deny({ ...note, text: '𐐷'.repeat(1001) }, signed())
clock += 11000
await here()
assert.ok(receive(pulse, signed()))
for (const text of [
  '',
  null,
  false,
  [],
  {},
  '  ',
  '\t',
  '\n'.repeat(16) + 'X',
  '\x00',
  '\r',
  '\ud800',
  '\u202E',
  '\u2067',
  '\u200B',
  '\uFEFF',
])
  deny({ ...chat, text })
assert.ok(receive({ kind: 'hello', code }))
clock += 2999
deny({ kind: 'hello', code })
clock++
assert.ok(receive({ kind: 'hello', code }))
const proof = signed()
assert.ok(receive(note, proof))
deny(note, proof)
for (let i = 1; i < 5; i++) assert.ok(receive(note, signed()))
deny(note, signed())
clock += 86400000
assert.ok(receive(note, signed()))
await here()
for (const who of ids.slice(1))
  assert.ok(
    receive(
      {
        ...pulse,
        card: { ...pulse.card, name: nodes.get(who).title, address: nodes.get(who).address },
      },
      signed(),
      who,
    ),
  )
for (const who of ids.slice(1, 7)) for (let j = 0; j < 5; j++) assert.ok(receive(chat, null, who))
deny(chat, null, ids[8])
assert.equal(app.state().events.length, 30)
clock += 8500
assert.equal(app.state().visitors.length, 0)
assert.equal(app.state().events.length, 0)
deny(chat)
writeFileSync(join(scratch, 'talk.json'), '{')
assert.equal(talk(options).state().error, 'unavailable')
console.log(
  'PASS',
  n,
  'refusals, per place and per sender, complete 24h, 2999/3000ms, expiry, damaged block list fail-closed',
)
