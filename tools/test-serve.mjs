// Runs two real nodes on this computer (own channel, own folders in _temp) and checks what
// leaves them. About 15 s.
import { visitCard } from './visit-card.mjs'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import { networkInterfaces } from 'node:os'
import { png, glb } from './samples.mjs'

const dir = `_temp/test-serve-${process.pid}`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  ip = Object.values(networkInterfaces())
    .flat()
    .find((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))?.address
const env = { ...process.env, N0_CHANNEL: 'test-' + process.pid },
  children = []
const free = (p) =>
  new Promise((ok) => {
    const s = net
      .createServer()
      .once('error', () => ok(false))
      .listen(p, '0.0.0.0', () => s.close(() => ok(true)))
  })
let A = 12000 + (process.pid % 400) * 4
while (!(await Promise.all([0, 1, 2, 3].map((i) => free(A + i)))).every(Boolean)) A += 4
const B = A + 2
let bad = 0
const ok = (what, good, more = '') => {
  console.log(good ? 'PASS' : 'FAIL', what, good ? '' : more)
  if (!good) bad++
}
const start = (port, name, ...more) => {
  const p = spawn(
    process.execPath,
    [
      '--no-warnings',
      'src/node/serve.mjs',
      '--port',
      String(port),
      '--dir',
      `${dir}/${name}`,
      '--test',
      ...more,
    ],
    { env, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  p.stderr.on(
    'data',
    (d) =>
      /ExperimentalWarning|trace-warnings/.test(d) || console.log('  ' + name, String(d).trim()),
  )
  children.push(p)
}
const world = (port, host = 'localhost') =>
  fetch(`http://${host}:${port}/world.json`)
    .then((r) => r.json())
    .catch(() => null)
const post = (port, p, body, { host = 'localhost', origin } = {}) =>
  fetch(`http://${host}:${port}${p}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-View-Language': 'de',
      Origin: origin ?? `http://${host}:${port}`,
    },
    body: JSON.stringify(body),
  }).then(async (r) => ({ code: r.status, body: await r.json().catch(() => null) }))
const upload = (port, p, bytes, { host = 'localhost' } = {}) =>
  fetch(`http://${host}:${port}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Origin: `http://${host}:${port}` },
    body: bytes,
  }).then(async (r) => ({ code: r.status, body: await r.json().catch(() => null) }))
async function until(fn, ms = 9000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    const v = await fn()
    if (v) return v
    await wait(150)
  }
  return null
}
try {
  start(A, 'a', '--lan')
  start(B, 'b', '--name', 'Bravo')
  const a = await until(() => world(A).then((w) => w?.me?.address && w)),
    b = await until(() => world(B).then((w) => w?.nodes.length && w))
  const marker = `${dir}/a/primary.json`
  const ownFolder = fs.existsSync(marker)
    ? `${dir}/a/presences/${JSON.parse(fs.readFileSync(marker, 'utf8')).id}`
    : `${dir}/a`
  ok(
    'first start: no description, not visible',
    a && a.me.text === null && !a.me.online && !a.nodes.some((n) => n.own),
    JSON.stringify(a),
  )
  ok(
    '--name: online at once with a simple node',
    b?.nodes[0]?.title === 'Bravo' && b.me.online && /<node name="Bravo"/.test(b.nodes[0].text),
    JSON.stringify(b),
  )
  ok(
    'an invisible node sees the others',
    await until(() =>
      world(A).then((w) =>
        visitCard(
          A,
          w.nodes.find((n) => n.title === 'Bravo'),
        ),
      ),
    ),
  )
  await wait(3500)
  ok('nobody sees the invisible node', (await world(B)).nodes.length === 1)
  if (ip)
    ok(
      'invisible node does not answer from outside',
      (await fetch(`http://${ip}:${A + 1}/beacon.json`).then((r) => r.status)) === 404,
    )
  const text =
    '<node name="Alpha" form="crystal" color="#ffb765">\n  <service name="Laden" ' +
    'to="https://example.org/"/>\n  <service name="Geheim" show="hint"/>\n  ' +
    '<link name="NAS" show="me"/>\n  <ball r="0.3" at="3 0 0" show="me"/>' +
    '\n</node>'
  const draft = await post(A, '/me', { text, online: false })
  ok(
    'saving without publishing stays invisible',
    draft.code === 200 && !draft.body.online && !fs.existsSync(`${ownFolder}/public/space.xml`),
  )
  ok('publish', (await post(A, '/me', { text, online: true })).body?.online)
  const seen = await until(() =>
    world(B).then((w) =>
      visitCard(
        B,
        w.nodes.find((n) => n.title === 'Alpha'),
      ),
    ),
  )
  ok(
    'the other node sees it',
    seen?.text.includes('Laden') && seen.text.includes('show="hint"'),
    JSON.stringify(seen),
  )
  ok(
    'hidden parts did not leave the computer',
    seen && !/NAS|Geheim|<ball/.test(seen.text),
    seen?.text,
  )
  ok('same address on both sides', seen?.address === a?.me.address)
  const wrong = await post(A, '/me', { text: '<node name="x">\n<script/>\n</node>', online: true })
  ok(
    'error with line number, nothing changed',
    wrong.code === 422 && /Zeile 2/.test(wrong.body.error) && (await world(A)).me.text === text,
    JSON.stringify(wrong),
  )
  ok(
    'foreign origin refused',
    (await post(A, '/me', { text, online: true }, { origin: 'http://evil.example' })).code === 403,
  )
  if (ip) {
    const w = await world(A, ip)
    ok(
      'other devices of the home see the space, not the private text',
      w && w.me === null && !JSON.stringify(w).includes('NAS'),
    )
    ok(
      'other devices cannot change the node',
      (await post(A, '/me', { text, online: true }, { host: ip })).code === 403,
    )
  }
  const codes = await Promise.all(
    [
      '/node.xml',
      '/../data/node.xml',
      '/..%2f..%2fdata%2fnode.xml',
      '/.n0-public',
      '/public/space.xml',
      '/%00',
    ].map((p) => fetch(`http://localhost:${A}${p}`).then((r) => r.status)),
  )
  ok(
    'no way to private files',
    codes.every((c) => c === 404 || c === 400),
    codes.join(),
  )
  // Pictures, models, rooms and drafts.
  const picture = png(64, 40, undefined, { Author: 'Geheimer Name' }),
    up = await upload(A, '/file?name=' + encodeURIComponent('../Garten Süd.jpeg'), picture)
  ok(
    'a picture gets a safe name with its true ending, without its notes',
    up.body?.name === 'Garten Süd.png' &&
      !fs.readFileSync(`${ownFolder}/files/Garten Süd.png`).includes('Geheimer'),
    JSON.stringify(up),
  )
  ok(
    'a damaged file is refused',
    (await upload(A, '/file?name=x.glb', Buffer.from('glTF kaputt'))).code === 422 &&
      (await upload(A, '/file?name=x.png', Buffer.from('<svg/>'))).code === 422,
  )
  await upload(A, '/file?name=form.glb', glb())
  await upload(A, '/reference?name=muster.png', picture)
  const probe = (route, site) =>
    fetch(`http://localhost:${A}${route}`, { headers: { 'Sec-Fetch-Site': site } })
  const away = await Promise.all(
    ['/mine/form.glb', '/reference/muster.png'].flatMap((p) =>
      ['cross-site', 'same-site'].map((s) => probe(p, s)),
    ),
  )
  const here = await probe('/reference/muster.png', 'same-origin')
  ok(
    'no other page can probe the private pictures',
    away.every((r) => r.status === 403) &&
      here.status === 200 &&
      here.headers.get('cross-origin-resource-policy') === 'same-origin',
    away.map((r) => r.status).join() + ' ' + here.status,
  )
  const rich = text.replace(
    '</node>',
    '  <image file="Garten Süd.png" width="3" at="4 0 0"/>\n  <place id="innen" ' +
      'name="Innen"><model file="form.glb"/></place>\n  <image file="nur-ich.png" ' +
      'show="me"/>\n</node>',
  )
  const d = await post(A, '/draft', { text: rich }),
    w1 = await world(A)
  ok(
    'a draft stays with the owner',
    d.body?.dirty &&
      w1.me.draft === rich &&
      w1.me.text === text &&
      !w1.nodes.find((n) => n.own).text.includes('image'),
  )
  ok('publishing with files', (await post(A, '/me', { text: rich, online: true })).code === 200)
  const got = await until(() =>
      world(B).then((w) =>
        visitCard(
          B,
          w.nodes.find((n) => n.title === 'Alpha'),
          (n) => n.text.includes('<model'),
        ),
      ),
    ),
    names = [...(got?.text ?? '').matchAll(/file="([^"]+)"/g)].map((m) => m[1])
  ok(
    'others get names made from the content',
    names.length === 2 &&
      names.every((n) => /^[0-9a-f]{40}\.(png|glb)$/.test(n)) &&
      !got.text.includes('Garten'),
    names.join(),
  )
  const file = (n) =>
    fetch(`http://localhost:${B}/files/${got.address}/${n}`).then(async (r) => ({
      code: r.status,
      type: r.headers.get('content-type'),
      size: (await r.arrayBuffer()).byteLength,
    }))
  const both = await Promise.all(names.map(file))
  ok(
    'and fetch them through their own node',
    both.every((f) => f.code === 200 && f.size > 500) &&
      both
        .map((f) => f.type)
        .sort()
        .join() === 'image/png,model/gltf-binary',
    JSON.stringify(both),
  )
  ok(
    'nothing else',
    (await file('0'.repeat(40) + '.png')).code === 404 &&
      (await file('..%2f..%2fnode.xml')).code === 404 &&
      (await fetch(`http://localhost:${A + 1}/files/..%2fspace.xml`)).status === 404,
  )
  ok(
    'a missing file is named',
    /„weg.png“ fehlt/.test(
      (
        await post(A, '/me', {
          text: text.replace('</node>', '<image file="weg.png"/></node>'),
          online: true,
        })
      ).body.error,
    ),
  )
  if (ip)
    ok(
      'drafts, files and patterns are for the owner alone',
      (
        await Promise.all([
          post(A, '/draft', { text }, { host: ip }),
          upload(A, '/file?name=a.png', picture, { host: ip }),
        ])
      ).every((r) => r.code === 403) &&
        (
          await Promise.all(
            ['/mine/form.glb', '/reference/muster.png'].map((p) =>
              fetch(`http://${ip}:${A}${p}`).then((r) => r.status),
            ),
          )
        ).every((c) => c === 404),
    )
  const spot = (place) =>
      post(B, '/pose', {
        node: got.key,
        id: 'gast',
        position: [1, 2, 3],
        direction: [0, 0, -1],
        place,
      }),
    heard = new Promise((done) => {
      const c = new AbortController()
      fetch(`http://localhost:${A}/live`, { signal: c.signal })
        .then(async (r) => {
          let s = ''
          for await (const x of r.body) {
            s += Buffer.from(x)
            const m = /event: pose\ndata: (.*)\n/.exec(s)
            if (m) {
              c.abort()
              return done(JSON.parse(m[1]))
            }
          }
        })
        .catch(() => {})
      setTimeout(() => done(null), 4000)
    })
  await wait(300)
  const sent = await spot('innen')
  ok(
    'somebody in a room is heard as being there',
    sent.code === 200 && (await heard)?.place === 'innen',
    JSON.stringify(sent),
  )
  ok('but only with a proper name', (await wait(150), await spot('../x')).code === 400)
  const t = Date.now()
  await post(A, '/me', { text, online: false })
  ok(
    'becoming invisible is quick',
    await until(() => world(B).then((w) => w.nodes.length === 1 && w), 6000),
    `after ${Date.now() - t} ms still there`,
  )
  await post(A, '/me', { text, online: true })
  ok(
    'and coming back too',
    await until(() => world(B).then((w) => w.nodes.some((n) => n.title === 'Alpha')), 9000),
  )
} finally {
  for (const p of children) p.kill()
  await wait(500)
  fs.rmSync(dir, { recursive: true, force: true })
}
console.log(bad ? `${bad} failed` : 'node: all passed')
process.exit(bad ? 1 : 0)
