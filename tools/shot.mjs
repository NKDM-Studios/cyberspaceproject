// Takes screenshots of the viewer with a headless Chrome (own profile in _temp). Built-ins only.
//   node tools/shot.mjs <out folder> [--size 1600x900] [--touch] [--lang de-DE,de]
//        <name>=<query> ...      e.g. house="at=notebook&still&style=real"
// Optional per picture: "#js:<expression>" after the query runs before the screenshot;
// "#wait:<ms>" delays it.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

const args = process.argv.slice(2),
  out = path.resolve(args.shift()),
  take = (k) => {
    const i = args.indexOf(k)
    return i < 0 ? '' : args.splice(i, 2)[1]
  }
const [W, H] = (take('--size') || '1600x900').split('x').map(Number),
  base = take('--base') || 'http://localhost:7300/',
  language = take('--lang') || 'de-DE,de',
  touch = args.includes('--touch') && !!args.splice(args.indexOf('--touch'), 1)
fs.mkdirSync(out, { recursive: true })
const profile = path.resolve('_temp/chrome-profile'),
  port = await new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => r(port))
    })
  })
const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}-${port}`,
    '--no-first-run',
    '--mute-audio',
    `--accept-lang=${language}`,
    '--hide-scrollbars',
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    `--window-size=${W},${H}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let target
for (let i = 0; i < 50 && !target; i++) {
  await wait(200)
  target = await fetch(`http://127.0.0.1:${port}/json/list`)
    .then((r) => r.json())
    .then((l) => l.find((t) => t.type === 'page'))
    .catch(() => null)
}
const ws = new WebSocket(target.webSocketDebuggerUrl),
  open = new Map()
let id = 0
await new Promise((r) => {
  ws.onopen = r
})
const send = (method, params = {}) =>
  new Promise((ok, no) => {
    open.set(++id, { ok, no })
    ws.send(JSON.stringify({ id, method, params }))
  })
const problems = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id) {
    const p = open.get(m.id)
    open.delete(m.id)
    m.error ? p.no(new Error(m.error.message)) : p.ok(m.result)
  }
  if (m.method === 'Runtime.exceptionThrown')
    problems.push(
      m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
    )
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type))
    problems.push(
      m.params.args
        .map((a) => a.value ?? a.description)
        .join(' ')
        .slice(0, 600),
    )
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
    problems.push(m.params.entry.text + ' ' + (m.params.entry.url ?? ''))
}
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails)
    problems.push(
      'in #js: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text),
    )
  return r.result?.value
}
try {
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: W,
    height: H,
    deviceScaleFactor: touch ? 2 : 1,
    mobile: touch,
  })
  if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  for (const a of args) {
    const cut = a.indexOf('='),
      name = a.slice(0, cut),
      [query, ...extra] = a.slice(cut + 1).split(/#(?=js:|wait:)/)
    await send('Page.navigate', { url: base + '?' + query })
    for (let i = 0; i < 60; i++) {
      await wait(200)
      if (
        await run(
          'document.body?.classList.contains("ready") && viewer.stats.frames > 20 && viewer.waiting === 0',
        )
      )
        break
    }
    for (const x of extra)
      if (x.startsWith('js:')) console.log(name, '→', JSON.stringify(await run(x.slice(3))))
      else if (x.startsWith('wait:')) await wait(+x.slice(5))
    await wait(900)
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 })
    fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(data, 'base64'))
    console.log(
      name,
      await run(
        'window.viewer ? JSON.stringify({ fps: Math.round(viewer.stats.fps), calls: ' +
          'viewer.renderer.info.render.calls, gpu: (g => ' +
          'g.getParameter(g.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL))(viewer.renderer.getContext()).slice(0,' +
          ' 60), ratio: +viewer.ratio.toFixed(2) }) : "viewer did not start"',
      ),
    )
  }
} finally {
  for (const p of [...new Set(problems)].slice(0, 12)) console.log('PROBLEM', p)
  await send('Browser.close').catch(() => {})
  ws.close()
  chrome.kill()
}
process.exit(0)
