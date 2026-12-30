// Builds scenes that exceed the limits by far and measures what the viewer renders.
// Needs Chrome and a running node and changes nothing there. About 15 s.
//   node tools/test-scene-limits.mjs [base]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const LETTERS = 200
const base = process.argv[2] ?? 'http://localhost:7300/'
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const profile = fs.mkdtempSync(path.resolve('_temp/chrome-limits-'))
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new',
  '--remote-debugging-port=0',
  '--user-data-dir=' + profile,
  '--no-first-run',
  '--mute-audio',
  'about:blank',
])
const socket = await new Promise((done) =>
  chrome.stderr.on('data', (d) => {
    const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(d)
    if (m) done(m[1])
  }),
)
const list = await fetch(`http://127.0.0.1:${socket}/json/list`).then((r) => r.json())
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl),
  open = new Map()
let id = 0
await new Promise((done) => {
  ws.onopen = done
})
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  open.get(m.id)?.(m)
  open.delete(m.id)
}
const send = (method, params = {}) =>
  new Promise((done) => {
    open.set(++id, done)
    ws.send(JSON.stringify({ id, method, params }))
  })

async function measure(xml) {
  const expression = `(async()=>{
    const [{Built,gates},{parse}]=await Promise.all([import('/build.js'),import('/lang.mjs')])
    const doc=parse(${JSON.stringify(xml)}), start=performance.now(), built=new Built(doc,doc)
    let pixels=0, faces=0
    built.group.traverse(o=>{
      const image=o.material?.map?.image
      if (image) pixels+=image.width*image.height
      else if (o.isMesh) faces+=o.geometry.attributes.position.count/3
    })
    const result={ms:Math.round(performance.now()-start),pixels,faces,gates:gates(doc,20,'#ffffff').length}
    built.dispose()
    return result
  })()`
  const { result } = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description)
  return result.result.value
}
const node = (inner) => `<node name="x">${inner}</node>`
try {
  await send('Page.enable')
  await send('Page.navigate', { url: base + '?minute=8' })
  await wait(3000)
  const plain = await measure(node('<text value="Welcome" height="1"/><ball r="1"/>'))
  assert(plain.pixels > 50_000 && plain.faces > 1000)
  // The maximum amount of text the language allows in one element, 400 times.
  const sign = '<text value="' + 'W'.repeat(LETTERS) + '"/>',
    many = '<repeat count="200">' + sign + '</repeat>'
  const text = await measure(node(many + many))
  assert(text.pixels <= 34e6, JSON.stringify(text))
  const shapes = await measure(
    node(
      '<define id="a"><ball r="1"/><ball r="2"/></define>' +
        '<group>' +
        '<use of="a"/>'.repeat(1400) +
        '</group>',
    ),
  )
  assert(shapes.faces <= 1_600_000, JSON.stringify(shapes))
  const places = await measure(
    node(Array.from({ length: 300 }, (_, i) => `<place id="p${i}" name="p${i}"/>`).join('')),
  )
  assert(places.gates <= 48, JSON.stringify(places))
  console.log(
    'PASS limits for writing, shapes and gates',
    JSON.stringify({ plain, text, shapes, places }),
  )
} finally {
  chrome.kill()
  await wait(500)
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
process.exit(0)
