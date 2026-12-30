// The single file updates itself in a real run: two builds with different versions, a local
// mirror and keys generated for this run only. Windows, about 2 min, about 1 GB in _temp while
// it runs.      node tools/test-update.mjs
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { updateHeaders } from './update-files.mjs'
import net from 'node:net'
import path from 'node:path'

if (process.platform !== 'win32') {
  console.log('update: only the Windows file renews itself so far')
  process.exit(0)
}
const dir = path.resolve(`_temp/test-update-${process.pid}`),
  mirror = path.join(dir, 'mirror'),
  place = path.join(dir, 'Eigene Programme'),
  exe = path.join(place, 'cyberspace.exe'),
  data = path.join(dir, 'data'),
  env = path.join(dir, 'current.test-signing'),
  sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex'),
  wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sourceFile = path.join(dir, 'source.json'),
  prior = path.join(dir, 'prior.test-signing'),
  oldRoot = path.join(dir, 'old.test-signing'),
  newRoot = path.join(dir, 'new.test-signing')
const request = path.join(dir, 'request.json'),
  nextRequest = path.join(dir, 'next-request.json')
process.env.N0_ONLY = 'loopback'
process.env.N0_TEST_ROOT ??= dir
let bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
const free = (p) =>
  new Promise((done) => {
    const s = net
      .createServer()
      .once('error', () => done(false))
      .listen(p, '127.0.0.1', () => s.close(() => done(true)))
  })
let port = 17900
while (!(await Promise.all([port, port + 1, port + 2].map(free))).every(Boolean)) port += 3
for (const d of [mirror, place, data]) fs.mkdirSync(d, { recursive: true })
const agents = new Set()
const served = new Set()
const asked = []
let away = false
const web = http
  .createServer((req, res) => {
    agents.add(req.headers['user-agent'])
    asked.push(req.url)
    const f = path.join(mirror, decodeURIComponent(req.url))
    const headers = updateHeaders(req.url)
    if (!headers || away || !f.startsWith(mirror + path.sep) || !fs.existsSync(f)) {
      res.writeHead(404)
      return res.end()
    }
    const b = fs.readFileSync(f)
    served.add(req.url.split('/')[2])
    res.writeHead(200, { ...headers, 'Content-Length': b.length })
    res.end(b)
  })
  .listen(port + 2, '127.0.0.1')
const tool = (...a) =>
  new Promise((done) => {
    const p = spawn(process.execPath, ['--no-warnings', ...a], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let text = ''
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        text += d
      })
    p.on('exit', (code) => done({ code, text }))
  })
const release = (...a) =>
    tool('tools/release.mjs', ...a, ...(a[0] === 'keys' ? [] : ['--source', sourceFile])),
  base = `http://localhost:${port}`,
  world = () =>
    fetch(base + '/world.json')
      .then((r) => r.json())
      .catch(() => null),
  status = () =>
    fetch(base + '/updates')
      .then((r) => r.json())
      .catch(() => null)
const act = (action, origin = base) =>
  fetch(base + '/updates', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  }).then(
    async (r) => ({
      code: r.status,
      body: r.status === 403 ? null : await r.json().catch(() => null),
    }),
    () => ({ code: 0 }),
  )
async function until(fn, ms) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await wait(200)
  }
  return null
}
const start = (file = exe) => {
  const p = spawn(file, ['--no-open', '--test', '--port', String(port), '--dir', data], {
    env: { ...process.env, N0_CHANNEL: 'cs-update-' + process.pid, N0_ONLY: 'loopback' },
    stdio: 'ignore',
  })
  p.on('error', () => {})
  return p
}
const up = (version, ms = 60000) =>
    until(async () => {
      const s = await status(),
        w = await world()
      return s?.version === version && !s.busy && !s.checking && w?.me?.address
        ? { ...s, address: w.me.address }
        : null
    }, ms),
  end = async () => {
    const s = await status()
    await fetch(base + '/stop', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => {})
    await until(async () => !(await world()), 8000)
    await wait(700)
    return s
  }
const build = async (n) => {
  const source = path.join(dir, `source-${n}.json`),
    s = JSON.parse(fs.readFileSync(path.join(dir, 'source.json'), 'utf8'))
  s.versions.program = n
  fs.writeFileSync(source, JSON.stringify(s))
  const out = path.join(dir, 'build-' + n),
    r = await tool('tools/pack.mjs', '--out', out, '--source', source)
  if (r.code) throw new Error(r.text)
  return path.join(out, 'cyberspace.exe')
}
try {
  const made = await release('keys', '--env', prior, '--request', request)
  const initial = await release(
    'root',
    '--root-env',
    oldRoot,
    '--request',
    request,
    '--mirror',
    'http://127.0.0.1:' + (port + 2),
  )
  ok(
    'offline root, separate working keys, only public information in the source',
    made.code === 0 &&
      initial.code === 0 &&
      !/PRIVATE|_ROOT=/.test(made.text + initial.text) &&
      !/CYBERSPACE_UPDATE/.test(fs.readFileSync(sourceFile, 'utf8')),
    made.text + initial.text,
  )
  ok(
    'a second time nothing is overwritten',
    (await release('keys', '--env', prior, '--request', request)).code === 1,
  )
  const one = await build(1),
    h1 = sha(one)
  const recipe = JSON.parse(fs.readFileSync(path.join(dir, 'build-1', 'build', 'sea.json')))
  const trust = spawnSync(process.execPath, [
    '--use-system-ca',
    '--input-type=module',
    '-e',
    "import {getCACertificates as list} from 'node:tls'; const active=new " +
      "Set(list('default')); process.exitCode=list('system').every(cert=>" +
      'active.has(cert))?0:1',
  ])
  ok(
    'Windows build requests system CAs and Node includes them in its default TLS trust',
    recipe.execArgv.includes('--use-system-ca') && trust.status === 0,
  )
  fs.copyFileSync(one, exe)
  start()
  let s = await up(1)
  ok('version 1 runs, nothing published yet: quiet', s?.version === 1 && !s.pending)
  const home = s.address
  await fetch(base + '/me', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '<node name="Probe"><ball r="2"/></node>', online: false }),
  })
  const primaryId = JSON.parse(fs.readFileSync(path.join(data, 'primary.json'), 'utf8')).id
  if (!/^[a-f0-9]{32}$/.test(primaryId)) throw Error('Missing primary')
  const homePage = path.join(data, 'presences', primaryId, 'node.xml'),
    mine = sha(homePage)
  ok(
    'no foreign page and no unknown word may touch it',
    (await act('apply', 'http://evil.example')).code === 403 &&
      (await act('burn')).code === 409 &&
      (await act('apply')).code === 409,
  )
  const channel = path.join(mirror, process.platform + '-' + process.arch),
    head = path.join(channel, 'head.json')
  const first = await release('make', '--env', prior, '--exe', one, '--out', mirror)
  ok(
    'first list published without the offline signing file',
    first.code === 0 && (await act('check')).body?.pending === null,
    first.text,
  )
  const headOne = fs.readFileSync(head)
  const second = await release('keys', '--env', env, '--request', nextRequest)
  const changed = await release(
    'rotate',
    '--root-env',
    oldRoot,
    '--next-root-env',
    newRoot,
    '--request',
    nextRequest,
    '--out',
    mirror,
  )
  ok(
    'offline signer rotates the root and delegates to fresh working keys',
    second.code === 0 && changed.code === 0,
    second.text + changed.text,
  )
  const two = await build(2),
    three = await build(3),
    h2 = sha(two),
    h3 = sha(three)
  ok(
    'the removed working keys cannot publish under the new root',
    (await release('make', '--env', prior, '--exe', two, '--out', mirror)).code === 1,
  )
  let r = await release(
    'make',
    '--env',
    env,
    '--exe',
    two,
    '--out',
    mirror,
    '--notes',
    'Neue Türme',
  )
  ok('version 2 published', r.code === 0, r.text)
  const bridgeFile = path.join(channel, 'roots', '2.json'),
    bridge = fs.readFileSync(bridgeFile),
    signed = JSON.parse(bridge)
  for (const proof of signed.signatures) {
    fs.writeFileSync(bridgeFile, JSON.stringify({ ...signed, signatures: [proof] }))
    const reply = (await act('check')).body
    ok('one signature cannot authorize a root change', !!reply?.warning && reply.pending === null)
  }
  fs.writeFileSync(bridgeFile, bridge)
  asked.length = 0
  r = await act('check')
  ok(
    'by default a newer version is only shown, nothing of it is loaded',
    r.body?.mode === 'ask' &&
      r.body.offer?.version === 2 &&
      r.body.offer.name === r.body.name &&
      r.body.pending === null &&
      !asked.some((url) => url.includes('/objects/')),
    JSON.stringify(r.body),
  )
  await act('load')
  r = { body: await until(async () => ((s) => s?.pending && s)(await status()), 60000) }
  ok(
    'loaded on request, checked, waiting; nothing changed yet',
    r.body?.pending === 2 && r.body.notes === 'Neue Türme' && sha(exe) === h1,
    JSON.stringify(r.body),
  )
  const headTwo = fs.readFileSync(head)
  fs.writeFileSync(head, headOne)
  const replay = (await act('check')).body
  ok(
    'the superseded root is rejected after a valid rotation',
    !!replay?.warning && replay.pending === 2,
  )
  fs.writeFileSync(head, headTwo)
  await end()
  let t = Date.now()
  start()
  s = await up(2)
  ok(
    `the next start is version 2 (${((Date.now() - t) / 1000).toFixed(1)} s)`,
    !!s && sha(exe) === h2,
    JSON.stringify(await status()),
  )
  ok(
    'same file, same address, same node of the owner',
    s?.address === home &&
      sha(homePage) === mine &&
      fs.readdirSync(place).join() === 'cyberspace.exe',
    fs.readdirSync(place).join(),
  )
  await wait(9000)
  ok(
    'the helper and the pieces are cleared away, one copy of the last version stays',
    fs.readdirSync(path.join(data, 'updates')).sort().join() ===
      'objects,previous-a.exe,state.json' &&
      !fs.readdirSync(path.join(data, 'updates', 'objects')).length,
    fs.readdirSync(path.join(data, 'updates')).join(),
  )
  await end()
  away = true
  t = Date.now()
  start()
  s = await up(2)
  ok(`without the mirror it starts all the same (${((Date.now() - t) / 1000).toFixed(1)} s)`, !!s)
  away = false
  ok(
    'an older or equal version cannot be published',
    (await release('make', '--env', env, '--exe', one, '--out', mirror)).code === 1,
  )
  // Manual rollback while another part of the same file is still running.
  const holder = spawn(exe, ['--mcp', '--dir', data], {
    env: { ...process.env, N0_CHANNEL: 'cs-update-' + process.pid, N0_ONLY: 'loopback' },
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  await wait(1500)
  await act('back')
  await wait(1500)
  s = await up(1, 70000)
  ok(
    'back to version 1, although the door for the AI still holds the file',
    s?.recovery === 'back' && sha(exe) === h1,
    JSON.stringify(s),
  )
  holder.kill()
  ok(
    'and it stays there, although version 2 is still offered to all',
    (await release('fresh', '--env', env, '--out', mirror)).code === 0 &&
      (await act('check')).body?.pending === null &&
      sha(exe) === h1,
  )
  // A file that is correctly signed but does not start.
  const { announce, makePack, DAY } = await import('../src/update/pack.mjs'),
    { createPrivateKey } = await import('node:crypto'),
    key = (role) =>
      createPrivateKey({
        key: Buffer.from(
          new RegExp(`_${role}=(\\S+)`).exec(fs.readFileSync(env, 'utf8'))[1],
          'base64',
        ),
        format: 'der',
        type: 'pkcs8',
      }),
    root = JSON.parse(fs.readFileSync(path.join(dir, 'source.json'), 'utf8')).root,
    out = channel
  const give = (n, program, bytes, more = {}) =>
    announce({
      out,
      root,
      timeKey: key('TIME'),
      n,
      percent: 100,
      ...more,
      id: makePack({
        out,
        root,
        releaseKey: key('RELEASE'),
        versions: { program, protocol: 1, language: 1, world: 1 },
        program: bytes,
        expires: Date.now() + DAY,
      }),
    })
  ok('loading by itself can be switched on', (await act('auto')).body?.mode === 'auto')
  give(10, 7, Buffer.from('MZ this is no program'))
  ok('a broken version waits', (await act('check')).body?.pending === 7)
  await act('apply')
  await wait(1500)
  s = await up(1, 70000)
  ok(
    'it does not start, version 1 is back by itself and says so',
    s?.recovery === 'failed' && s.held === 7 && sha(exe) === h1,
    JSON.stringify(s),
  )
  ok('and is not tried again', (await act('check')).body?.pending === null)
  give(11, 8, fs.readFileSync(three))
  await act('check')
  await act('apply')
  await wait(1500)
  s = await up(1, 70000)
  ok(
    'a file that calls itself something else goes back too',
    s?.held === 8 && sha(exe) === h1,
    JSON.stringify(s),
  )
  // Forged and stopped lists.
  const before = fs.readFileSync(path.join(out, 'head.json'))
  const forged = JSON.parse(before)
  forged.payload = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(forged.payload, 'base64url')), n: 99 }),
  ).toString('base64url')
  fs.writeFileSync(path.join(out, 'head.json'), JSON.stringify(forged))
  r = await act('check')
  ok(
    'a forged list changes nothing',
    r.body?.pending === null && !!r.body.warning,
    JSON.stringify(r.body),
  )
  fs.writeFileSync(path.join(out, 'head.json'), before)
  give(12, 9, fs.readFileSync(three))
  ok('a version waits', (await act('check')).body?.pending === 9)
  r = await release('stop', '--env', env, '--out', mirror)
  ok('and is called back', r.code === 0 && (await act('check')).body?.pending === null, r.text)
  ok(
    'updater identifies itself without leaking a device ID',
    agents.size === 1 && agents.has('CyberspaceProject-Updater/1'),
  )
  ok(
    'head, manifest and pieces used the mirror cache policy',
    ['head.json', 'manifests', 'objects', 'roots'].every((k) => served.has(k)),
  )
  ok(
    'off means off',
    (await act('off')).body?.mode === 'off' &&
      ((asked.length = 0), await act('check'), asked.length === 0),
  )
  await end()
  const plain = await tool('tools/pack.mjs', '--out', path.join(dir, 'plain')),
    quiet = start(path.join(dir, 'plain', 'cyberspace.exe'))
  await until(world, 20000)
  ok(
    'a file without a source: no updates, no question to anybody',
    plain.code === 0 && (await status()) === null && asked.length === 0,
    plain.text,
  )
  await end()
  quiet.kill()
} catch (e) {
  console.log('FAIL', e.stack)
  bad++
} finally {
  for (const secret of [env, prior, oldRoot, newRoot])
    if (fs.existsSync(secret)) fs.unlinkSync(secret)
  await end().catch(() => {})
  web.close()
  web.closeAllConnections()
  await wait(1500)
  if (!bad)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 })
    } catch (e) {
      console.log('left behind: ' + e.message)
    }
  if (fs.existsSync(dir)) console.log('Retained test folder:', dir)
}
console.log(bad ? `update: ${bad} failed` : 'update: all passed')
process.exit(bad ? 1 : 0)
