// Uses the packaged program as a user who has only this one file: empty folder, no Node in the
// path, own data location. About 40 s.
//   node tools/pack.mjs && node tools/test-pack.mjs [--exe <file>]
// Everything stays on the loopback address (N0_ONLY), so no firewall prompts for a temporary
// file.
import { visitCard } from './visit-card.mjs'
import { checkWindows } from './check-windows.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { connect } from './mcp-client.mjs'
import { home } from '../src/node/self.mjs'
import { imageInfo } from '../src/viewer/glb.mjs'

const { values: opt } = parseArgs({
    options: {
      exe: {
        type: 'string',
        default: `_temp/pack/cyberspace${process.platform === 'win32' ? '.exe' : ''}`,
      },
    },
  }),
  root = path.resolve(import.meta.dirname, '..')
const dir = path.resolve(`_temp/test-pack-${process.pid}`),
  alone = path.join(dir, 'only the file'),
  exe = path.join(alone, path.basename(opt.exe)),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  children = []
fs.mkdirSync(alone, { recursive: true })
fs.copyFileSync(opt.exe, exe)
const free = (p) =>
  new Promise((ok) => {
    const s = net
      .createServer()
      .once('error', () => ok(false))
      .listen(p, '127.0.0.1', () => s.close(() => ok(true)))
  })
let A = 17900
while (!(await Promise.all([0, 1, 2, 3, 4].map((i) => free(A + i)))).every(Boolean)) A += 6
const B = A + 2,
  P = A + 4,
  env = {
    N0_CHANNEL: 'pack-' + process.pid,
    N0_ONLY: 'loopback',
    PATH: '',
    LOCALAPPDATA: path.join(dir, 'AppData', 'Local'),
    HOME: dir,
    XDG_DATA_HOME: path.join(dir, 'share'),
    TEMP: dir,
    TMP: dir,
    TMPDIR: dir,
    ...Object.fromEntries(
      ['SystemRoot', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'USERPROFILE']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    ),
  }
// The Linux loopback device has no multicast, so each node gets the port of the other one.
if (process.platform !== 'win32') env.N0_TEST_UDP = `${A + 1},${B + 1}`
const data = path.join(
  ...({
    win32: [env.LOCALAPPDATA, 'Cyberspace Project'],
    darwin: [dir, 'Library', 'Application Support', 'Cyberspace Project'],
  }[process.platform] ?? [env.XDG_DATA_HOME, 'cyberspace-project']),
)
let finished = false,
  bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
const launch = (args, more = {}) => {
  const p = spawn(exe, args, {
    cwd: alone,
    env: { ...env, ...more },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  p.log = ''
  for (const s of [p.stdout, p.stderr])
    s.on('data', (d) => {
      p.log += d
    })
  p.over = new Promise((done) => p.once('exit', (code) => done(code)))
  children.push(p)
  return p
}
const world = (port) =>
    fetch(`http://localhost:${port}/world.json`)
      .then((r) => r.json())
      .catch(() => null),
  until = async (fn, ms = 12_000) => {
    const t = Date.now()
    while (Date.now() - t < ms) {
      const v = await fn()
      if (v) return v
      await wait(100)
    }
    return null
  }
const post = (port, p, body, origin = `http://localhost:${port}`) =>
  new Promise((done, no) => {
    const text = JSON.stringify(body),
      r = http.request(
        {
          host: '127.0.0.1',
          port,
          path: p,
          method: 'POST',
          headers: {
            Host: `localhost:${port}`,
            Origin: origin,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(text),
          },
        },
        async (res) => {
          const parts = []
          for await (const c of res) parts.push(c)
          done({ code: res.statusCode, text: Buffer.concat(parts).toString() })
        },
      )
    r.on('error', no)
    r.end(text)
  })
const up = (port) => until(() => world(port).then((w) => w?.me?.address && w)),
  closed = (port) => until(async () => (await free(port)) && (await free(port + 1)), 5000)
try {
  ok(
    'places for the data on the three systems',
    home({ platform: 'win32', env: {}, user: 'C:\\Users\\x' }) ===
      'C:\\Users\\x\\AppData\\Local\\Cyberspace Project' &&
      home({ platform: 'darwin', env: {}, user: '/Users/x' }) ===
        '/Users/x/Library/Application Support/Cyberspace Project' &&
      home({ platform: 'linux', env: {}, user: '/home/x' }) ===
        '/home/x/.local/share/cyberspace-project',
  )
  if (process.platform === 'win32') {
    const read = (flag) =>
      spawnSync(exe, [flag], {
        cwd: alone,
        env,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      }).stdout
    ok(
      'Windows product, description, file version, six icons, no console or upstream signature',
      checkWindows(fs.readFileSync(exe), JSON.parse(read('--version')).versions.program),
    )
    ok('Node licence retained inside the file', /Node\.js/.test(read('--licenses')))
  }
  const t = Date.now(),
    a = launch(['--no-open', '--test', '--port', String(A)]),
    first = await up(A)
  ok(
    'one file starts, with an empty path and no data',
    first && !first.me.online && first.me.text === null,
    a.log,
  )
  console.log(`     answers ${Date.now() - t} ms after the start`)
  if (!first) throw new Error('nothing to test')
  const page = await fetch(`http://localhost:${A}/`).then((r) => r.text())
  ok('the page is there', /<script type="module" src="launch\.js">/.test(page))
  const inside = JSON.parse(
      fs.readFileSync(
        path.join(path.dirname(path.resolve(opt.exe)), 'build', 'files.json'),
        'utf8',
      ),
    ),
    stray = inside
      .filter(
        (f) =>
          !/^(src\/(node|update|viewer)\/([a-z][\w.-]*\/)*[\w.-]+\.\w+|src\/viewer\/vendor\/three\/LICENSE|LICENSE|LICENSE-node\.txt|web\/places\.json|site\/config\.json)$/.test(
            f.name,
          ) || /\/data\//.test(f.name),
      )
      .map((f) => f.name)
  ok('only the program is inside, no leftovers', !stray.length, stray.join())
  const places = inside.filter((f) => f.name === 'web/places.json'),
    response = await fetch(`http://localhost:${A}/web-places.json`, { redirect: 'error' })
  const bytes = Buffer.from(await response.arrayBuffer()),
    digest = createHash('sha256').update(bytes).digest('hex')
  ok(
    'web places served from the package match the manifest and source',
    response.status === 200 &&
      response.headers.get('content-type')?.startsWith('application/json') &&
      places.length === 1 &&
      places[0].bytes === bytes.length &&
      places[0].sha256 === digest &&
      digest ===
        createHash('sha256')
          .update(fs.readFileSync(path.join(root, 'web/places.json')))
          .digest('hex'),
    response.status,
  )
  ok(
    'no updates without a source',
    await fetch(`http://localhost:${A}/updates`).then(
      async (r) => r.ok && (await r.json()) === null,
    ),
  )
  let n = 0,
    wrong = []
  for (const { name, sha256 } of inside)
    if (/^src\/viewer\/.+\.(html|js|mjs|css|json)$/.test(name)) {
      n++
      const b = Buffer.from(
        await fetch(`http://localhost:${A}/${name.slice(11)}`).then((r) => r.arrayBuffer()),
      )
      if (
        createHash('sha256').update(b).digest('hex') !== sha256 ||
        sha256 !==
          createHash('sha256')
            .update(fs.readFileSync(path.join(root, name)))
            .digest('hex')
      )
        wrong.push(name)
    }
  ok(
    `${n} files of the viewer, byte for byte like the source`,
    n > 25 && !wrong.length,
    wrong.join(),
  )
  ok(
    'it has asked nobody and called nobody yet',
    first.me.network.home === null && fs.existsSync(path.join(data, 'log.txt')),
  )
  ok(
    'the owner says yes to the home network',
    (await post(A, '/network', { home: true })).code === 200 &&
      (await up(A)).me.address === first.me.address,
  )
  const primaryId = JSON.parse(fs.readFileSync(path.join(data, 'primary.json'), 'utf8')).id
  if (!/^[a-f0-9]{32}$/.test(primaryId)) throw Error('Missing primary presence')
  const ownerDirectory = path.join(data, 'presences', primaryId)
  ok(
    'publish, hidden things stay',
    (
      await post(A, '/me', {
        text: '<node name="Paket A" form="ring"><text value="Geheim" show="me"/></node>',
        online: true,
      })
    ).code === 200 &&
      fs.existsSync(path.join(ownerDirectory, 'public', 'space.xml')) &&
      !fs.readFileSync(path.join(ownerDirectory, 'public', 'space.xml'), 'utf8').includes('Geheim'),
  )
  const address = first.me.address,
    again = launch(['--no-open', '--test', '--port', String(A), '--dir', path.join(dir, 'never')])
  ok(
    'a second start leads to the first and leaves nothing',
    (await again.over) === 0 &&
      again.log.includes('already running') &&
      !fs.existsSync(path.join(dir, 'never')) &&
      (await world(A)).me.address === address,
    again.log,
  )
  ok(
    'the way to connect an AI names this file',
    await fetch(`http://localhost:${A}/ai`)
      .then((r) => r.json())
      .then((s) => s.connect.node === exe && s.connect.file === '--mcp'),
  )

  const ai = await connect(['--test', '--port', String(A)], {
      env,
      bare: true,
      program: [exe, '--mcp'],
      name: 'claude-code',
    }),
    { tools } = await ai.request('tools/list')
  ok(
    `--mcp: ${tools.length} tools`,
    ai.hello.serverInfo.name === 'cyberspace' && tools.length === 16,
  )
  ok('and they work on the running node', /Paket A/.test((await ai.call('overview')).text))
  const pic = await ai.call('edit', {
    changes: [{ do: 'insert', code: '<ball r="1" at="4 0 0"/>' }],
  })
  const blind = /install Chrome or Edge/.test(pic.text)
  if (blind)
    console.log(
      'SKIP pictures and free forms: this computer has no browser for them, and the program says so',
    )
  if (!blind)
    ok(
      'with a real picture',
      !pic.error && pic.images.length === 1 && imageInfo(pic.images[0].data).width === 1024,
      pic.text,
    )
  const made = await ai.call('make', {
    name: 'wuerfel',
    code: 'return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#ffb765" }));',
  })
  if (!blind) ok('and free forms', !made.error && made.images.length > 0, made.text)

  const b = launch([
    '--name',
    'Paket B',
    '--test',
    '--port',
    String(B),
    '--dir',
    path.join(dir, 'data of B'),
  ])
  await up(B)
  ok(
    'two of them find each other',
    (await until(() =>
      world(B).then((w) =>
        visitCard(
          B,
          w?.nodes.find((n) => n.title === 'Paket A'),
        ),
      ),
    )) &&
      (await until(() =>
        world(A).then((w) =>
          visitCard(
            A,
            w?.nodes.find((n) => n.title === 'Paket B'),
          ),
        ),
      )),
    b.log + JSON.stringify(await world(B)),
  )
  ok(
    'ending it: not from a foreign page',
    (await post(A, '/stop', {}, 'https://example.org')).code === 403,
  )
  const stop = launch(['--stop', '--test', '--port', String(A)])
  ok(
    '--stop ends it, with its core',
    (await stop.over) === 0 && (await a.over) === 0 && (await closed(A)),
    stop.log,
  )
  ok(
    'nothing to end: says so',
    (await launch(['--stop', '--test', '--port', String(A)]).over) === 0,
  )
  const later = await ai.call('overview')
  ok(
    'asked by the AI it starts again by itself',
    !later.error && /Paket A/.test(later.text),
    later.text,
  )
  ok('the same node as before', (await up(A)).me.address === address)
  ai.close()
  ok('ended from the page', (await post(A, '/stop', {})).code === 200 && (await closed(A)))
  await post(B, '/stop', {})
  ok('the other one too', (await b.over) === 0 && (await closed(B)))

  const point = spawn(
    process.execPath,
    [
      '--no-warnings',
      path.join(root, 'src/node/csns/meet.mjs'),
      '--port',
      String(P),
      '--dir',
      path.join(dir, 'point'),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  children.push(point)
  const { key, url } = JSON.parse(await new Promise((done) => point.stdout.once('data', done)))
  for (const d of [data, path.join(dir, 'data of B')])
    fs.writeFileSync(path.join(d, 'points.json'), JSON.stringify([`${url}#${key}`]))
  launch(['--no-open', '--test', '--port', String(A)])
  launch(['--no-open', '--test', '--port', String(B), '--dir', path.join(dir, 'data of B')], {
    N0_CHANNEL: env.N0_CHANNEL + 'b',
  })
  ok(
    'and over a meeting point',
    await until(() =>
      world(B).then((w) =>
        visitCard(
          B,
          w?.nodes.find((n) => n.title === 'Paket A' && n.via),
        ),
      ),
    ),
  )
  for (const p of [A, B]) await post(p, '/stop', {})
  ok(
    'nothing in the folder for temporary things',
    !fs
      .readdirSync(dir)
      .some(
        (f) =>
          ![
            'only the file',
            'AppData',
            'data of B',
            'point',
            'never',
            ...(process.platform === 'win32'
              ? []
              : ['share', 'Library', 'cyberspace-' + process.getuid()]),
          ].includes(f),
      ),
    fs.readdirSync(dir).join(),
  )
  ok(
    'nothing was laid beside the file',
    fs.readdirSync(alone).join() === path.basename(exe),
    fs.readdirSync(alone).join(),
  )
  finished = true
} finally {
  for (const p of children) p.kill()
  await wait(1500)
  if (finished && !bad)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 })
    } catch (e) {
      console.log('left behind: ' + e.message)
    }
  if (fs.existsSync(dir)) console.log('Retained test folder:', dir)
}
console.log(bad ? `${bad} failed` : 'pack: all passed')
process.exit(bad ? 1 : 0)
