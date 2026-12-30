// Run discovery, public file service and the optional meeting point client.
// The program launches this core. Expose only the released node to other computers.
import http from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { identity, facadeReader, inspect } from './files.mjs'
import fs from 'node:fs'
import { publicRoom } from '../csns/room.mjs'
import { retirement } from './retirement.mjs'
import { publication, encode } from './protocol.mjs'
import { digest } from './hash.mjs'
import { parse, survey, LIMIT } from '../../viewer/lang.mjs'
import { discover, local, only, HELLO } from './discovery.mjs'
import { connect } from '../csns/client.mjs'
import { addressOf } from '../csns/cards.mjs'
import { readPoints } from '../points.mjs'
import { talkNetwork } from './talk.mjs'
import { homeLines } from './line.mjs'
import { readPublicCard } from '../presences.mjs'
import { bindHome } from '../names/home.mjs'
import { bindEnrolment } from '../names/enrol.mjs'
import { uploadPeer } from '../upload.mjs'
import { flightChannel } from '../csns/flight-core.mjs'

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    dir: { type: 'string' },
    port: { type: 'string', default: '0' },
    points: { type: 'string' },
    presence: { type: 'boolean' },
  },
})
const name = values.name?.trim()
const port = Number(values.port)
if (
  !name ||
  name.length > 128 ||
  !values.dir ||
  !Number.isInteger(port) ||
  (port !== 0 && (port < 1024 || port > 65535))
) {
  throw new Error('node node.mjs --name <name> --dir <public folder> [--port 0|1024..65535]')
}
const dir = path.resolve(values.dir)
if (process.env.N0_CHILD)
  process.stdin
    .on('error', () => {})
    .on('close', () => process.exit(0))
    .resume() // the parent process has ended for any reason: exit too
const uploads = uploadPeer()
const owner = identity(dir)
bindEnrolment(owner.privateKey)
const read = facadeReader(dir)
// space.xml is the public description, already filtered by the owner's program. Without it (and
// without a facade) nothing is announced.
const spaceFile = path.join(dir, 'space.xml')
let spaceStamp,
  space = null
function readSpace() {
  try {
    const st = fs.lstatSync(spaceFile)
    if (!st.isFile() || st.size > LIMIT.bytes) throw 0
    const stamp = st.mtimeMs + '/' + st.size
    if (stamp === spaceStamp) return space
    const bytes = fs.readFileSync(spaceFile),
      tree = parse(bytes.toString('utf8'), { strict: false })
    spaceStamp = stamp
    const files = survey(tree).files
    // At most 24 sorted references, three bytes each. The signed description
    // already binds their names, so a discovery packet need not repeat them.
    const sizes = Buffer.alloc(files.size * 3)
    let offset = 0
    for (const name of [...files].sort()) {
      if (/^[a-f0-9]{40}\.(glb|jpg|png|webp)$/.test(name))
        try {
          const size = Number(inspect(path.join(dir, 'files', name), false).size)
          if (size > 0 && size <= (name.endsWith('.glb') ? LIMIT.model : LIMIT.image))
            sizes.writeUIntBE(size, offset, 3)
        } catch {}
      offset += 3
    }
    return (space = {
      bytes,
      hash: digest(bytes),
      title: tree.attrs.name,
      color: tree.attrs.color,
      files,
      sizes: sizes.toString('base64url'),
      published: Math.floor(st.mtimeMs / 60000) * 60000,
    })
  } catch {
    spaceStamp = undefined
    return (space = null)
  }
}
// Pictures and models: only those named by the public description, whose names are derived from the
// content. No path is ever built from a request.
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', glb: 'model/gltf-binary' }
function readFile(name) {
  const m = /^[0-9a-f]{40}\.(png|jpg|webp|glb)$/.exec(name)
  if (!m || !shown?.files.has(name)) return null
  try {
    const file = path.join(dir, 'files', name),
      st = inspect(file, false)
    if (st.size > BigInt(m[1] === 'glb' ? LIMIT.model : LIMIT.image)) return null
    return { bytes: fs.readFileSync(file), type: TYPES[m[1]] }
  } catch {
    return null
  }
}
let asset = read()
let shown = readSpace()
const card = values.presence ? readPublicCard(dir) : undefined
let published = publication(owner, shown?.title || name, asset, shown, card)
let network,
  here = false // the owner has the space open
let known = [] // away nodes' cards from the parent; neighbours may ask once
let proofList = []
process.on('message', (m) => {
  if (m?.type !== 'known' || !Array.isArray(m.cards)) return
  known = m.cards
  if (Array.isArray(m.proofs)) {
    proofList = m.proofs
    const proof = proofList.find((p) => p.key === published.beacon.key)
    if (proof && !published.visible && proof.seq !== published.proof?.seq) {
      published.proof = proof
      network?.withdraw(proof)
      const pending = m.pending?.find((item) => item.proof?.key === proof.key)
      if (pending) far?.queueWithdrawal(proof, pending.targets)
    }
  }
})
process.on('message', (m) => {
  if (m?.type === 'here') {
    here = m.here === true
    network?.prompt()
  }
})
const home = bindHome({
  key: published.beacon.key,
  online: () => published.visible,
  prompt: () => network?.prompt(true),
})
// Meeting points on the internet. Without a list nothing of this runs and the
// node stays in the home network. The list: ["https://point.example#ed25519:…"]
let far = null,
  hostPose = null,
  room
process.on('message', (m) => {
  if (m?.type === 'clear-downloads') far?.clearDownloads()
})
// Never forward a signed peer's position. Only the local viewer can volunteer
// its own anonymous position at the surface of this particular public node.
process.on('message', (m) => {
  if (m?.type === 'tab-host') hostPose = m.here ? { ...m.here, until: Date.now() + 3200 } : null
  if (m?.type === 'room-pose' && room) {
    try {
      room.pulse(published.visible ? m.pose : null)
    } catch {
      room.stop()
    }
  }
})
const guests = {
  flight: flightChannel({
    address: addressOf(published.beacon.key),
    current: () => published,
    accepts: (origin, line) => far?.acceptsGuests(origin, line),
  }),
  here: () => (hostPose && Date.now() < hostPose.until ? hostPose : null),
  show: (pose) => {
    if (process.connected) process.send({ type: 'tab-visitor', pose }, () => {})
  },
}
// Lines of unreachable computers to this node, and lines of an unreachable node to others (see
// line.mjs).
const lines = homeLines({
  privateKey: owner.privateKey,
  channel: process.env.N0_CHANNEL || 'cyberspace-n0',
  visible: () => published.visible,
  peer: (id) => network?.peer(id),
  mark: (id, on) => network?.mark(id, on),
  lost: () => network?.prompt(),
  async handle(from, route, body) {
    // A request that arrived over a line opened to this neighbour.
    const neighbour = network?.peer(from)
    if (!neighbour) return null
    if (route === 'talk') return talk.take(body, neighbour.address)
    if (route !== 'pose' || --poseBudget < 0 || !traveller(body) || !arrive(traveller(body)))
      return null
    // the answer carries the other travellers present
    return snapshot().filter((p) => p.id !== body.id)
  },
})
const talk = talkNetwork({
  privateKey: owner.privateKey,
  current: () => published,
  home: () => network?.snapshot(),
  point: () => far,
  lines,
})
// Memory travels over owner IPC only. A remote event subscriber is never a recipient.
function memoryEvent(event, data) {
  if (process.connected) process.send({ type: 'memory', event, data }, () => {})
}
function reload() {
  guests.flight.stop()
  room?.stop()
  room = null
  far?.stop()
  far = null
  const list = readPoints(values.points)
  if (list.length && process.env.N0_ROOMS === '1' && !process.env.N0_ONLY) {
    room = publicRoom(list[0], owner.privateKey, (code, rows) => {
      if (process.connected) process.send({ type: 'room-lights', code, rows }, () => {})
    })
  }
  if (list.length)
    far = connect({
      points: list,
      privateKey: owner.privateKey,
      current: () => published,
      notify,
      memory: memoryEvent,
      visit,
      home: () => network.snapshot(),
      receiveTalk: talk.receiveTalk,
      guests,
      upload: uploads.take,
      publicFile: (name) =>
        name === '/facade.glb' ? (asset.bytes ?? null) : (readFile(name.slice(7))?.bytes ?? null),
    })
}
function refresh() {
  const next = read(),
    show = readSpace()
  if (
    next.hash !== asset.hash ||
    show?.hash !== shown?.hash ||
    Date.parse(published.beacon.expires) - Date.now() < 60_000
  ) {
    const previouslyVisible = published.visible
    if (show?.hash !== shown?.hash) guests.flight.stop()
    published = publication(owner, show?.title || name, next, show, card)
    home.visibility()
    if (!published.visible) {
      talk.hide()
      lines.close()
      hostPose = null
    }
    // others notice at once that this node is gone
    if (!published.visible) for (const s of streams) if (!own(s.req)) s.end()
    if (previouslyVisible && !published.visible) {
      room?.stop()
      published.proof = retirement(owner.privateKey, published.beacon.seq)
      network?.withdraw(published.proof)
      memoryEvent('retired', { proof: published.proof, own: true, targets: far?.targets() })
    }
    network?.prompt()
    far?.prompt()
  }
  asset = next
  shown = show
}

// A request from a browser is never the owner's. Browsers only get the traveller position for the
// configured viewer.
const browser = (req) =>
  req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined
const viewer = (req) =>
  req.url === '/pose' &&
  !!req.headers.origin &&
  (req.headers.origin === 'http://' + req.headers.host ||
    req.headers.origin === process.env.N0_VIEWER_ORIGIN)
// Neighbours and the owner use an IP address. A foreign host name that resolves here indicates a
// web page (DNS rebinding).
const addressed = (req) =>
  /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:.]+\])(:\d+)?$/i.test(req.headers.host ?? '')
// A loopback visitor is still a different node, including in an isolated lab.
const own = (req) =>
  !browser(req) &&
  !req.headers['x-node-visitor'] &&
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
const streams = new Set(),
  visitors = new Map()
function notify(event, data) {
  const text = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'
  for (const stream of streams) if (!stream.write(text)) stream.destroy()
}
const snapshot = () => Array.from(visitors.values(), (v) => v.pose)
const coords = (v) =>
  Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
let poseBudget = 1024,
  relayBudget = 256
// The position of a traveller as this node takes it, or null.
function traveller(body) {
  const { id, position, direction, place } = body ?? {}
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,48}$/.test(id) ||
    !coords(position) ||
    !coords(direction) ||
    Math.hypot(...direction) < 1e-8 ||
    (place !== undefined && !/^[a-z][a-z0-9-]{0,30}$/.test(place))
  )
    return null
  return { id, position, direction, place }
}
async function readBody(req, limit) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    if ((length += chunk.length) > limit) return null
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return undefined
  }
}
// Forwards to an unreachable node over its own line to this node, or through the open neighbour
// that holds one. pose is also used by the owner's program. talk and pose under /met come from a
// neighbour that cannot reach the node; they are forwarded without being opened.
async function passOn(req, send, id, route, relay) {
  const to = network.peer(id)
  if (to?.open !== false || (relay && !lines.has(id))) return send(404)
  if (relay && --relayBudget < 0) return send(429)
  if (
    req.headers['content-type']?.split(';')[0] !==
    (route === 'talk' ? 'application/octet-stream' : 'application/json')
  )
    return send(415)
  const body = await readBody(req, route === 'talk' ? 62_000 : 1024)
  if (body === null) return send(413)
  if (!body) return send(400)
  const answer = await lines.ask(to, route, body)
  if (!answer) return send(502)
  return route === 'talk'
    ? send(200, encode(answer), 'application/octet-stream')
    : send(200, answer)
}
async function pose(req, send) {
  if (--poseBudget < 0) return send(429)
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415)
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    if ((length += chunk.length) > 1024) return send(413)
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return send(400)
  }
  const value = traveller(body)
  if (!value) return send(400)
  return arrive(value) ? send(200, snapshot()) : send(429)
}
function arrive(value) {
  const now = performance.now()
  const old = visitors.get(value.id)
  if (old && now - old.time < 100) return false
  if (!old && visitors.size >= 100) return false
  visitors.set(value.id, { pose: value, time: now })
  notify('pose', value)
  return true
}
// A traveller arriving through a meeting point. The name is self-chosen, so it only counts together
// with the traveller's key. The reply lists the others, not the traveller.
function visit({ from, ...value }) {
  const mark = addressOf(from).replaceAll('-', '') + '-'
  arrive({ ...value, id: mark + value.id.slice(0, 30) })
  return snapshot().filter((p) => p.id !== mark + value.id.slice(0, 30))
}
// Only for the program of the owner, which has no line of its own.
let waitingId = 0
async function faraway(req, send, res) {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/far/reload' && req.method === 'POST') {
    reload()
    return send(200)
  }
  if (url.pathname === '/far' && req.method === 'GET')
    return send(200, { points: far?.snapshot().via ?? [], entered: !!far })
  if (!far) return send(404)
  if (url.pathname === '/far/find' && req.method === 'GET') {
    const card = await far.lookup(url.searchParams.get('q') ?? '')
    return card ? send(200, { key: card.key, title: card.title }) : send(404)
  }
  const [, key, route] = /^\/far\/(ed25519:[A-Za-z0-9_-]{43})(\/.+)$/.exec(url.pathname) ?? []
  if (!key) return send(404)
  if (route === '/pose' && req.method === 'POST') {
    const chunks = []
    let length = 0
    for await (const chunk of req) {
      if ((length += chunk.length) > 1024) return send(413)
      chunks.push(chunk)
    }
    return send(
      200,
      await far.request(key, route, { body: JSON.parse(Buffer.concat(chunks).toString()) }),
    )
  }
  if (req.method !== 'GET') return send(405)
  const id = ++waitingId,
    abort = new AbortController()
  res.once('close', () => abort.abort())
  const notify = (place, percent) => {
    if (process.connected) process.send({ type: 'turn', id, place, percent }, () => {})
  }
  let progress = -1
  const onChunk = (_, offset, total) => {
    const value = Math.floor((offset * 100) / total)
    if (offset < total && (progress < 0 || value - progress >= 5)) {
      progress = value
      notify(0, value)
    }
  }
  try {
    const bytes = await far.request(key, route, { onWait: notify, onChunk, signal: abort.signal })
    return send(200, bytes, 'application/octet-stream')
  } finally {
    if (progress >= 0) notify(0)
  }
}

const server = http.createServer(
  { maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 },
  async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    let source
    function send(code, data = {}, type = 'application/json') {
      source = published
      res.writeHead(code, { 'Content-Type': type })
      res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data))
    }
    try {
      if (!local(req.socket.remoteAddress) || !addressed(req) || (browser(req) && !viewer(req)))
        return send(403)
      if (viewer(req)) res.setHeader('Access-Control-Allow-Origin', req.headers.origin)
      if (!network) return send(503)
      if (!published.visible && !own(req)) return send(404)
      uploads.response(req, res, own(req), () => {
        if (res.statusCode !== 200) return true
        if (!published.visible) return false
        if (req.url.startsWith('/files/')) return !!readSpace()?.files.has(req.url.slice(7))
        if (req.url === '/space') return readSpace()?.hash === source.beacon.facade.space?.hash
        if (req.url === '/facade.glb') return read().hash === source.beacon.facade.full?.hash
        return true
      })
      if (req.method === 'POST' && req.url === '/talk') return await talk.incoming(req, send)
      if (req.url.startsWith('/far')) {
        // Also check the Host header: a web page whose host name resolves here must not control the
        // meeting points.
        if (
          !own(req) ||
          req.headers.origin ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')
        )
          return send(403)
        return await faraway(req, send, res).catch(() => send(502))
      }
      const [, under, id, route] =
        /^\/(home|met)\/(ed25519:[A-Za-z0-9_-]{43})\/(talk|pose)$/.exec(req.url) ?? []
      if (under && req.method === 'POST') {
        if (req.headers.origin || (under === 'home' && (!own(req) || route !== 'pose')))
          return send(403)
        return await passOn(req, send, id, route, under === 'met')
      }
      if (req.method === 'POST' && req.url === '/pose') {
        return await pose(req, send)
      }
      if (req.method === 'POST' && req.url === '/hello') {
        if (req.headers.origin) return send(403)
        const chunks = []
        let length = 0
        for await (const chunk of req) {
          if ((length += chunk.length) > HELLO) return send(413)
          chunks.push(chunk)
        }
        const answer = await network.admit(
          Buffer.concat(chunks),
          req.socket.remoteAddress.replace(/^::ffff:/, ''),
        )
        return answer ? send(200, answer) : send(400)
      }
      if (req.method === 'OPTIONS' && viewer(req)) {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST')
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
        return send(204)
      }
      if (req.method !== 'GET') return send(405)
      if (req.url.startsWith('/files/')) {
        const f = readFile(req.url.slice(7))
        return f ? send(200, f.bytes, f.type) : send(404)
      }
      const [, whose] = /^\/met\/(ed25519:[A-Za-z0-9_-]{43})\/space$/.exec(req.url) ?? []
      if (whose) {
        // The reader checks the text against the signed card.
        const visit = new AbortController()
        res.once('close', () => visit.abort())
        const text = await network.said(whose, visit.signal)
        if (visit.signal.aborted) return
        return text === undefined
          ? send(404)
          : send(200, Buffer.from(text), 'text/plain; charset=utf-8')
      }
      switch (req.url) {
        case '/beacon.json':
          refresh()
          return send(200, published.bytes)
        case '/facade.glb':
          refresh()
          return send(
            asset.status,
            asset.bytes,
            asset.status === 200 ? 'model/gltf-binary' : 'application/json',
          )
        case '/space':
          refresh()
          return shown ? send(200, shown.bytes, 'text/plain; charset=utf-8') : send(404)
        case '/peers.json':
          return send(200, network.snapshot())
        case '/met':
          return send(200, network.met()) // unreachable nodes that introduced themselves here
        case '/known': {
          const offset = req.headers['x-node-withdrawals']
          if (offset === undefined) return send(200, known)
          const start = Number(offset)
          if (!Number.isSafeInteger(start) || start < 0 || start > 25000) return send(400)
          return send(200, {
            proofs: proofList.slice(start, start + 128),
            more: start + 128 < proofList.length,
          })
        }
        case '/pose':
          return send(200, snapshot())
        case '/events':
          if (streams.size >= 100) return send(503)
          res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
          res.write(
            'event: ready\ndata: ' + JSON.stringify((far ?? network).snapshot().peers) + '\n\n',
          )
          streams.add(res)
          res.on('close', () => streams.delete(res))
          return
        default:
          return send(404)
      }
    } catch {
      if (!res.headersSent) send(400)
    }
  },
)
server.maxConnections = 256
server.on('upgrade', (req, socket, head) => {
  // Only the line of a neighbour is accepted (see line.mjs).
  socket.on('error', () => socket.destroy())
  if (!network || !local(req.socket.remoteAddress)) return socket.destroy()
  lines.accept(req, socket, head)
})
server.on('error', (error) => {
  console.error(error.code || 'HTTP startup failed')
  process.exit(1)
})
server.listen(port, only, async () => {
  const actual = server.address().port
  // With meeting points the client joins both worlds: who is seen at home and
  // far away appears once, and home wins.
  const nearby = (event, data) => {
    if (event === 'retired') {
      if (far) far.depart(data.proof)
      return memoryEvent(event, data)
    }
    if (far && event === 'go' && data.withdrawn && !data.proof) notify(event, data)
    return far && ['come', 'change', 'go'].includes(event) ? far.prompt() : notify(event, data)
  }
  network = await discover({
    port: actual,
    privateKey: owner.privateKey,
    current: () => published,
    notify: nearby,
    home,
    lines,
    here: () => here,
  })
  home.ready()
  try {
    reload()
  } catch (error) {
    console.error('Meeting points ignored, home network only: ' + error.message)
  }
  setInterval(refresh, 500)
  setInterval(() => {
    poseBudget = 1024
    relayBudget = 256
    for (const [id, v] of visitors) if (performance.now() - v.time >= 5000) visitors.delete(id)
  }, 1000)
  setInterval(() => {
    for (const stream of streams) if (!stream.write(': alive\n\n')) stream.destroy()
  }, 10_000)
  console.log(JSON.stringify({ port: actual, stats: network.snapshot().stats }))
})
