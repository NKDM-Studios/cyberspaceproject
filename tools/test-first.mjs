// First start of the packed program on a fresh system: from launch to the first picture with a
// timer, the flight to the city, the home action, name entry, consent to the home network, the
// program page and shutdown. Writes screenshots to the given folder. About 60 s.
//   node tools/test-first.mjs <out folder> [--exe _temp/pack/cyberspace.exe] [--size 1366x768]
//        [--soft]
// --soft runs the first flight with software graphics only. On Linux use
// --exe /path/to/unpacked/cyberspace. The timer starts at launch, after extracting the archive.
// The run stays on this computer (N0_ONLY) with its own channel and folders, so no firewall
// prompt appears and the installed node is not touched.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

const args = process.argv.slice(2)
function take(k, d) {
  const i = args.indexOf(k)
  return i < 0 ? d : args.splice(i, 2)[1]
}
const win = process.platform === 'win32'
const exeFrom = path.resolve(
  take('--exe', win ? '_temp/pack/cyberspace.exe' : '_temp/pack/cyberspace'),
)
const [W, H] = take('--size', '1366x768').split('x').map(Number)
const soft = args.includes('--soft') && !!args.splice(args.indexOf('--soft'), 1)
const out = path.resolve(args[0] ?? '_temp/first')
const profile = path.resolve(process.env.N0_FIRST_PROFILE ?? '_temp/browser-profile')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(out, { recursive: true })
const dir = path.join(out, 'run-' + process.pid),
  alone = path.join(dir, 'Downloads')
fs.mkdirSync(alone, { recursive: true })
// Keep the Linux launcher beside the binary and bundled libraries.
const exe = win ? path.join(alone, 'cyberspace.exe') : exeFrom
if (win) {
  fs.copyFileSync(exeFrom, exe)
  fs.writeFileSync(exe + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n')
}
const free = (p) =>
  new Promise((ok) => {
    const s = net
      .createServer()
      .once('error', () => ok(false))
      .listen(p, '127.0.0.1', () => s.close(() => ok(true)))
  })
let port = 17960
while (port < 17970 && !((await free(port)) && (await free(port + 1)))) port += 2
const debug = 17739
if (port >= 17970 || !(await free(debug))) throw Error('No isolated test ports')
const env = {
  N0_CHANNEL: 'test-first-' + process.pid,
  N0_ONLY: 'loopback',
  N0_TEST_UDP: '17972',
  N0_BROWSER: 'none',
  PATH: win ? '' : '/usr/bin:/bin',
  HOME: dir,
  XDG_DATA_HOME: path.join(dir, 'share'),
  LOCALAPPDATA: path.join(dir, 'AppData', 'Local'),
  TEMP: dir,
  TMP: dir,
  TMPDIR: dir,
  ...Object.fromEntries(
    ['SystemRoot', 'ComSpec', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'USERPROFILE']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  ),
}
const launch = () => {
  const p = spawn(exe, ['--no-open', '--test', '--port', String(port)], {
    cwd: alone,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  p.log = ''
  for (const s of [p.stdout, p.stderr])
    s.on('data', (d) => {
      p.log += d
    })
  p.over = new Promise((done) => p.once('exit', done))
  return p
}
const browser =
  process.env.N0_FIRST_BROWSER ??
  (win
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find((f) =>
        fs.existsSync(f),
      ))
if (!browser || !fs.existsSync(browser))
  throw Error('Set N0_FIRST_BROWSER to an installed Chromium browser')
const t0 = performance.now(),
  since = () => ((performance.now() - t0) / 1000).toFixed(2) + ' s',
  program = launch()
let chrome
const watchdog = setTimeout(
  () => {
    chrome?.kill()
    program.kill()
    throw Error('First minute did not complete')
  },
  soft ? 240000 : 120000,
)
const home = 'http://localhost:' + port + '/'
while (
  !(await fetch(home, { redirect: 'error' }).then(
    (r) => r.ok,
    () => false,
  ))
) {
  if (program.exitCode !== null) throw Error('Startup failed ' + program.log.slice(-350))
  await wait(20)
}
console.log('answers after', since())
chrome = spawn(
  browser,
  [
    '--headless=new',
    '--remote-debugging-port=' + debug,
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--accept-lang=de-DE,de',
    '--disable-sync',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    ...(soft
      ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : win
        ? ['--use-angle=d3d11', '--enable-gpu']
        : []),
    '--window-size=' + W + ',' + H,
    home,
  ],
  { stdio: 'ignore', windowsHide: true },
)
let target
while (!target) {
  if (chrome.exitCode !== null) {
    program.kill()
    throw Error('Test browser exited')
  }
  target = await fetch('http://127.0.0.1:' + debug + '/json/list')
    .then((r) => r.json())
    .then((l) => l.find((t) => t.type === 'page'))
    .catch(() => null)
  await wait(30)
}
const ws = new WebSocket(target.webSocketDebuggerUrl),
  open = new Map(),
  problems = []
let id = 0
await new Promise((r) => {
  ws.onopen = r
})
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
    problems.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
}
const send = (method, params = {}) =>
    new Promise((ok, no) => {
      open.set(++id, { ok, no })
      ws.send(JSON.stringify({ id, method, params }))
    }),
  run = async (x) =>
    (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }))
      .result?.value
const shot = async (name) => {
  fs.writeFileSync(
    path.join(out, name + '.jpg'),
    Buffer.from(
      (await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data,
      'base64',
    ),
  )
  console.log(
    name,
    since(),
    await run(
      'window.viewer ? JSON.stringify({ ms: Math.round(viewer.stats.ms ?? 0), ' +
        'level: viewer.stats.level, ratio: +viewer.ratio.toFixed(2), say: ' +
        'document.querySelector("#say").textContent }) : ""',
    ),
  )
}
const click = async (sel) => {
  const at = await run(
    `(() => { const e = ${sel}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
  )
  for (const type of ['mousePressed', 'mouseReleased'])
    await send('Input.dispatchMouseEvent', {
      type,
      x: at[0],
      y: at[1],
      button: 'left',
      clickCount: 1,
    })
  await wait(250)
}
try {
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: W,
    height: H,
    deviceScaleFactor: 1,
    mobile: false,
  })
  while (
    !(await run(
      '!!window.viewer && viewer.stats.frames > 3 && document.body.classList.contains("ready")',
    ))
  )
    await wait(30)
  console.log(
    'PICTURE after',
    since(),
    '· a question in front of it:',
    await run(
      '!document.querySelector("#first").hidden || !!document.querySelector("dialog[open]")',
    ),
  )
  const pos = 'viewer.flight.pos.toArray()',
    before = await run(pos)
  const key = { code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...key })
  const pressed = performance.now()
  let after
  do {
    await wait(60)
    after = await run(pos)
  } while (performance.now() - pressed < 20000 && !after.some((x, i) => x !== before[i]))
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  if (!after.some((x, i) => x !== before[i])) throw Error('Flight did not move')
  console.log('Flight moved after', since(), 'without clicking in the viewer')
  if (soft) {
    const res = await fetch(home + 'stop', {
      method: 'POST',
      headers: { Origin: new URL(home).origin, 'Content-Type': 'application/json' },
      body: '{}',
      redirect: 'error',
    })
    if (!res.ok || (await program.over) !== 0)
      throw Error('Failed to stop after software graphics test')
    console.log('Software graphics flight complete')
  } else {
    await shot('1-picture')
    await wait(12500)
    await shot('1-city')
    await click('document.querySelector("#home")')
    while (!(await run('!document.querySelector("#first").hidden'))) await wait(30)
    await wait(2500)
    await shot('1-question')
    await run('document.querySelector("#myname").focus()')
    await send('Input.insertText', { text: 'Lichtbogen' })
    await click('document.querySelector("#first .main")')
    for (
      let i = 0;
      i < 100 && !(await run('!!document.querySelector("#public-preview .main")'));
      i++
    )
      await wait(50)
    await shot('1-preview')
    await click('document.querySelector("#public-preview .main")')
    for (let i = 0; i < 120 && !(await run('document.querySelector("#first").hidden')); i++)
      await wait(50)
    if (!(await run('document.querySelector("#first").hidden'))) throw Error('Failed to publish')
    console.log('inside after', since())
    await wait(1200)
    await shot('2-inside')
    await wait(14500)
    await shot('3-alone')
    await run('viewer.settings.open("program", "general")')
    await wait(900)
    await shot('4-program')
    const second = launch()
    console.log('second start:', await second.over, second.log.trim())
    await run('window.confirm = () => true')
    await click('document.querySelector("#shutdown")')
    await wait(900)
    await shot('5-ended')
    console.log(
      'program ended with',
      await Promise.race([program.over, wait(3000).then(() => 'still running')]),
    )
    await wait(300)
    console.log(
      'doors free:',
      await free(port),
      await free(port + 1),
      '· beside the file:',
      fs.readdirSync(alone).join(),
      '· in TEMP:',
      fs.readdirSync(dir).join(),
    )
  }
} finally {
  clearTimeout(watchdog)
  for (const p of [...new Set(problems)].slice(0, 12)) console.log('PROBLEM', p.slice(0, 400))
  await send('Browser.close').catch(() => {})
  ws.close()
  chrome.kill()
  program.kill()
  console.log('Isolated test files retained at', dir)
}
process.exit(0)
