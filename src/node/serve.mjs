// Host the local editor and viewer, coordinate network cores and expose the public visitor routes.
// The program or source launcher starts this server. Keep owner actions behind their local checks.
import { localized, t as trText } from '../viewer/words.js'
// The node: one computer in the network. Stores the owner's description, publishes the released
// part and serves the viewer.
//   node src/node/serve.mjs [--port 7300] [--dir data] [--lan] [--open] [--name "Living room"]
//                           [--test]
//   --lan       viewer also reachable for devices of the home network
//   --open      open the viewer in the browser
//   --name      for computers without a screen: go online at once with a simple node of this name
//   --ask       how the single file starts: nothing leaves or enters this computer until the owner
//               agrees in the program, see doors.mjs
//   --no-owner  no one can edit over HTTP, for a server that also runs other programs
//   --updates   minutes between two looks for a newer version, for a system service only
//   --test      a second node beside the real one, only together with its own N0_CHANNEL
// One computer is one node: a second start opens the running one, see lock.mjs. The owner's AI
// connects through /tool, see workshop.mjs.
// Ports: viewer = port, network core = port + 1. All owner data is in <dir>, see store.mjs.
// Others only get <dir>/public. Home network only, unless the owner enters meeting points on the
// internet in <dir>/points.json, see csns/README.md.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { networkInterfaces } from 'node:os'
import { local } from './net/discovery.mjs'
import { visits, neighbourhood } from './loading.mjs'
import { favouriteDraft } from './favourite.mjs'
import { draftGallery, galleryLimit } from './gallery.mjs'
import { sight } from './seen.mjs'
import { remember, SIZE } from './remember.mjs'
import { uploadHost } from './upload.mjs'
import { flightOrigin, flightBridge, pilotRequest } from './flight.mjs'
import { roster, firstHome } from './presences.mjs'
import { presenceCard } from '../viewer/presence-card.mjs'
import { Store, TYPE } from './store.mjs'
import { Eyes } from './eyes.mjs'
import { plainGuide } from './plain-guide.mjs'
import { Workshop } from './workshop.mjs'
import { EventEmitter } from 'node:events'
import { parseAddress } from './names/address.mjs'
import { resolveArea } from './names/areas.mjs'
import { attachHome } from './names/home.mjs'
import { attachTalk } from './talk.mjs'
import { verifyTalk } from './net/talk.mjs'
import { feedback } from './feedback.mjs'
import { avatars } from './avatars.mjs'
import { wardrobe } from './wardrobe.mjs'
import { memory } from './settings.mjs'
import { readPoints, changePoint, firstPoint } from './points.mjs'
import { claim, testing } from './lock.mjs'
import { knownHost, ownerCheck } from './caller.mjs'
import { openWindow } from './window.mjs'
import { Tray } from './tray.mjs'
import { Consent, freePort, keepLog } from './doors.mjs'
import { personalFiles } from './personal.mjs'
import {
  command,
  home,
  packed,
  startupHome,
  readyHome,
  previousVersion,
  showNotice,
  DOWNLOAD,
  productVersion,
  SOURCE,
} from './self.mjs'
import { entered, served, source } from '../update/source.mjs'
import { packaged, Updates } from '../update/desktop.mjs'
import { Watch } from '../update/service.mjs'
import { framed } from './frame.mjs'
import { parse, write, visible, survey, starter, LIMIT } from '../viewer/lang.mjs'

const { values: opt } = parseArgs({
  options: {
    name: { type: 'string' },
    port: { type: 'string' },
    ask: { type: 'boolean' },
    dir: { type: 'string' },
    lan: { type: 'boolean' },
    'no-owner': { type: 'boolean' },
    open: { type: 'boolean' },
    test: { type: 'boolean' },
    updates: { type: 'string' },
  },
})
const here = import.meta.dirname,
  root = fs.realpathSync(path.join(here, '..', 'viewer')),
  data = startupHome(opt),
  meeting = path.join(data, 'points.json')
const port = opt.port ? +opt.port : opt.ask ? await freePort(7300) : 7300
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
}
async function startMessage(key, value, fatal = true) {
  const language = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
  const text = await localized(language, () => trText(key, { v0: value })).catch(() =>
    trText(key, { v0: value }),
  )
  showNotice(text, opt, fatal)
}
async function showWindow(url, again = false) {
  if (!(await openWindow(url, again).catch(() => false)))
    await startMessage('launch.address', url, false)
}
// A second start asks the running program to bring its own window forward. An older one does not
// know the question and answers with an error.
async function askToShow(at) {
  const address = 'http://127.0.0.1:' + at
  try {
    const reply = await fetch(address + '/tray', {
      method: 'POST',
      headers: { Origin: address, 'Content-Type': 'application/json' },
      body: '{"open":true}',
      signal: AbortSignal.timeout(9000),
    })
    return reply.ok && (await reply.json()).opened === true
  } catch {
    return false
  }
}
const other = await claim({ port, dir: data }, testing(opt.test, port)).catch(() =>
  startMessage('serve.portIsInUseIs', port),
)
if (other) previousVersion(other, opt)
else readyHome(data, opt)
if (other) {
  const url = `http://localhost:${other.port}/`
  console.log(trText('serve.aNodeIsAlreadyRunning', { v0: url }))
  if (opt.open && !(await askToShow(other.port))) await showWindow(url, true)
  process.exit(0)
}
const primary = firstHome(data, opt),
  localHome = primary.path,
  open = path.join(localHome, 'public')
const store = (primary.store = new Store(localHome))
if (opt.ask) keepLog(path.join(data, 'log.txt'))
const uploads = uploadHost(data),
  seen = sight(data)
const consent = new Consent(path.join(data, 'network.json'), {
  asks: !!opt.ask,
  lan: !!opt.lan,
  before: () => store.online,
})
// Only a new data folder starts with a meeting point. An existing node never extends its reach by
// itself.
if (!opt.test && !store.saved && !store.online)
  try {
    firstPoint(meeting)
  } catch (e) {
    console.error(e)
  }
const reach = () => {
  try {
    return readPoints(meeting).length > 0
  } catch {
    return false
  }
}
if (!store.saved && opt.name) store.save(write(starter(opt.name, 1)), true)

// Newer versions of the single file. Without a source in src/update/source.json, updates are off:
// nothing is requested or shown.
let updates = null
if (opt.updates) {
  if (served && packaged)
    try {
      new Watch({
        source,
        dir: path.join(data, 'updates'),
        minutes: +opt.updates,
        healthy: () => !!own?.address,
        leave: () => process.kill(process.pid, 'SIGTERM'),
      })
    } catch (e) {
      console.error('updates: ' + e.message)
    }
} else if (entered && packaged)
  try {
    updates = new Updates({
      source,
      port,
      dir: path.join(data, 'updates'),
      name: productVersion,
      page: DOWNLOAD,
      changes: SOURCE + '/blob/main/CHANGELOG.md',
    })
  } catch (e) {
    console.error('updates: ' + e.message)
  }

// The address belongs to the key, not to the connection: it stays the same when the IP address
// changes.
const personal = personalFiles({
  dir: data,
  fixed: !!opt.dir,
  test: !!opt.test,
  saved: () => !!store.saved,
  updating: () => !!updates?.status()?.busy,
})
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'
export function addressOf(key) {
  let n = BigInt('0x' + createHash('sha256').update(key).digest('hex').slice(0, 20)),
    s = ''
  for (let i = 0; i < 16; i++) {
    s = ALPHABET[Number(n & 31n)] + s
    n >>= 5n
  }
  return s.match(/.{4}/g).join('-')
}

// Running nodes: the own node and all discovered ones.
const kept = remember(data),
  away = new Map() // nodes met earlier that are away now, same shape as in nodes, never queried
const everybody = {
  get: (k) => nodes.get(k) ?? away.get(k),
  *[Symbol.iterator]() {
    yield* nodes.values()
    yield* away.values()
  },
}
const nodes = new Map(),
  viewers = new Set() // key -> { key, address, title, color, text, host, port, own, open }
// write(false) has accepted the frame. A large snapshot can cross the stream's
// high-water mark by itself. Limit the total backlog for a stalled viewer.
const tell = (event, value, only = () => true) => {
  const frame = 'event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n'
  const size = Buffer.byteLength(frame)
  for (const v of viewers)
    if (only(v) && !v.destroyed && !v.writableEnded) {
      if (v.writableLength + size > 4 * 1024 * 1024) v.destroy()
      else v.write(frame)
    }
}
function near(options = {}) {
  const page = neighbourhood(everybody, { ...options, online: store.online })
  let localBlock
  page.nodes = page.nodes.map((n) => ({
    key: n.key,
    address: n.address,
    title: n.title,
    color: n.color,
    ...(n.presence && { presence: n.presence }),
    text: n.own ? (n.text ?? null) : null,
    ...(n.own && n.fileBytes && { fileBytes: n.fileBytes }),
    ...(n.started && { started: n.started }),
    ...(n.published && { published: n.published }),
    ...(n.hash && { hash: n.hash, bytes: n.bytes }),
    own: !!n.own,
    open: n.open !== false,
    ...(n.via && { via: n.via }),
    ...(n.line && { line: true }),
    ...(n.here && { here: true }),
    ...(n.away && { away: n.away }),
    block: n.away
      ? n.block
      : n.via
        ? '0.0.0'
        : n.host === '127.0.0.1'
          ? (localBlock ??= myBlock())
          : n.host.split('.').slice(0, 3).join('.'),
  }))
  return page
}
const list = () => near().nodes
let refreshList
function announce() {
  if (viewers.size && !refreshList)
    refreshList = setTimeout(() => {
      refreshList = null
      if (viewers.size) tell('nodes', list())
    }, 60)
}
const myIPs = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter(
      (n) =>
        (!process.env.N0_ONLY || n.address === '127.0.0.2') &&
        n.family === 'IPv4' &&
        !n.internal &&
        !n.address.startsWith('169.254.'),
    )
    .map((n) => n.address)
const myBlock = () => (myIPs()[0] ?? '127.0.0').split('.').slice(0, 3).join('.')
function listen(node, onEvent, still = undefined) {
  // Server-sent events of one node. Reconnects while the node is known.
  const stillHere = still ?? (() => nodes.get(node.key) === node && (node.own || node.watched))
  const again = () => {
    if (stillHere()) setTimeout(() => stillHere() && listen(node, onEvent, still), 1500)
  }
  const req = http.get(
    {
      host: node.host,
      port: node.port,
      path: '/events',
      headers: node.own ? {} : { 'X-Node-Visitor': '1' },
    },
    (res) => {
      if (res.statusCode === 404 && !node.own) {
        res.resume()
        return gone(node.key, true)
      } // it became invisible
      let rest = ''
      res.setEncoding('utf8')
      res.on('data', (d) => {
        rest += d
        if (rest.length > 4e6) return req.destroy()
        for (let cut; (cut = rest.indexOf('\n\n')) >= 0; rest = rest.slice(cut + 2)) {
          const m = /^event: (\w+)\ndata: (.*)$/s.exec(rest.slice(0, cut))
          if (m)
            try {
              onEvent(m[1], JSON.parse(m[2]))
            } catch {}
        }
      })
      res.on('close', again)
    },
  )
  req.on('error', again)
  node.stream = req
}
// Where a resource of a node is requested: from the node itself, or through the local core and a
// meeting point.
const door = (node, p) =>
  p === '/space' && node.open === false && !node.by
    ? { host: '127.0.0.1', port: port + 1, path: '/met/' + node.key + p }
    : node.by
      ? { host: node.host, port: node.port, path: `/met/${node.key}${p}` }
      : node.via
        ? { host: '127.0.0.1', port: port + 1, path: `/far/${node.key}${p}`, timeout: 240000 }
        : { host: node.host, port: node.port, path: p }
function watch(node) {
  if (node.own || node.via || node.away || node.open === false) return
  clearTimeout(node.watched)
  if (!node.watched)
    listen(node, (e, d) => {
      if (e === 'pose') pose(node, d)
    })
  node.watched = setTimeout(() => {
    node.watched = null
    node.stream?.destroy()
  }, 30000)
  node.watched.unref()
}
const visitsHere = visits({ dir: data, door, nodes: everybody, watch })
function abortOnLeave(res) {
  const c = new AbortController()
  res.once('close', () => c.abort())
  return c.signal
}
const pose = (node, v) =>
  tell('pose', {
    node: node.key,
    id: v.id,
    position: v.position,
    direction: v.direction,
    place: v.place,
  })
function come({ beacon, address: host, port: p, open: way, via, by, here, line }) {
  // by: the node cannot be reached; this neighbour has met it and forwards its card. line: there is
  // still a route to it.
  if (kept.blocked(beacon)) return
  let node = nodes.get(beacon.key)
  const first = !node,
    before = away.get(beacon.key)
  away.delete(beacon.key)
  if (via) way = true // reached through the meeting point, regardless of the node's own firewall
  if (
    !node ||
    node.host !== host ||
    node.port !== p ||
    node.open !== way ||
    !!node.via !== !!via ||
    node.by !== by
  ) {
    node?.stream?.destroy()
    if (!node) console.log(`+ ${beacon.title.slice(0, 60)}`)
    nodes.set(
      beacon.key,
      (node = {
        key: beacon.key,
        address: addressOf(beacon.key),
        files: (node ?? before)?.files,
        hash: (node ?? before)?.hash,
        host,
        port: p,
        open: way,
        via,
        by,
      }),
    )
  }
  Object.assign(node, { here: here === true, line: line === true })
  face(node, beacon)
  const block = via
    ? '0.0.0'
    : host
        .replace(/^::ffff:/, '')
        .split('.')
        .slice(0, 3)
        .join('.')
  kept.put(beacon, { block, via })
  if (!via && first && way !== false && !by) hearsay(node)
  shareKnown()
  announce()
}
// Control characters and bidirectional formatting characters.
const CONTROL = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g
// The display data that a signed card states about its node.
function face(node, beacon) {
  const title = beacon.title.replace(CONTROL, ' ').slice(0, 60)
  Object.assign(node, { presence: presenceCard(beacon.presence), title, color: beacon.color })
  node.seq = beacon.seq
  const entry = beacon.facade?.space
  const hash =
    /^blake3:[0-9a-f]{64}$/.test(entry?.hash) &&
    Number.isSafeInteger(entry.bytes) &&
    entry.bytes > 0 &&
    entry.bytes <= LIMIT.bytes
      ? entry.hash
      : null
  if (hash !== node.hash && node.hash) visitsHere.drop(node, !!hash)
  if (hash !== node.hash) node.files = null
  node.hash = hash
  node.bytes = hash ? entry.bytes : 0
  node.sizes =
    typeof entry?.sizes === 'string' && entry.sizes.length <= LIMIT.files * 4 ? entry.sizes : null
  const date = (v) => (Number.isSafeInteger(v) && v > 0 && v <= Date.now() + 120000 ? v : null)
  node.started = date(beacon.started)
  node.published = date(entry?.published)
  if (node.presence) seen(node)
}
function gone(key, hidden = false, proof, via) {
  const n = nodes.get(key)
  if (proof) return withdrawn(proof, !via)
  if (hidden) {
    visitsHere.drop(n ?? away.get(key))
    kept.hide(key)
    away.delete(key)
  }
  if (n && !n.own) {
    nodes.delete(key)
    n.stream?.destroy()
    console.log('- ' + n.title)
    if (!hidden) {
      const row = kept.get(key)
      if (row) kept.put(row.beacon, { block: row.block, via: row.via })
      rest(key, n.files)
    }
  }
  shareKnown(true)
  announce()
}
function rest(key, files) {
  const row = kept.get(key)
  if (!row || nodes.has(key)) return
  const node = {
    key,
    address: addressOf(key),
    files,
    hash: away.get(key)?.hash,
    open: false,
    away: row.last,
    block: row.block,
    via: row.via,
  }
  face(node, row.beacon)
  away.set(key, node)
}
function withdrawn(proof, local, targets) {
  if (!kept.retire(proof, local, targets)) return
  const key = proof.key,
    n = nodes.get(key)
  const former = n ?? away.get(key)
  if (former?.seq < proof.seq) visitsHere.drop(former)
  if (!n?.own && n?.seq < proof.seq) {
    nodes.delete(key)
    n.stream?.destroy()
  }
  const removed = !kept.get(key) && away.delete(key)
  if (local) shareKnown(removed || !!n)
  if (removed || n) announce()
  if (targets) kept.save()
}
function rememberEvent(event, data) {
  if (event === 'receipt') return kept.receipt(data)
  if (event === 'retired')
    return withdrawn(data.proof, !data.via, data.own ? data.targets : undefined)
  if (event === 'forgotten' && away.get(data.key)?.via === data.via) return gone(data.key, true)
  if (event !== 'past') return
  let changed = false
  for (const { beacon, last } of data.rows.filter((row) => row?.beacon)) {
    if (nodes.has(beacon.key) || beacon.key === own?.key) continue
    if (kept.put(beacon, { last, via: data.via, met: false })) {
      rest(beacon.key, away.get(beacon.key)?.files)
      changed = true
    }
  }
  if (changed) {
    shareKnown()
    announce()
  }
}
let sharing
function shareKnown(immediate = false) {
  function publish() {
    sharing = null
    let changed = false
    for (const k of away.keys())
      if (!kept.get(k)) {
        away.delete(k)
        changed = true
      }
    if (changed) announce()
    if (core?.connected)
      core.send(
        {
          type: 'known',
          cards: kept.share((k) => nodes.has(k)),
          proofs: kept.localProofs(),
          pending: kept.pending(),
        },
        () => {},
      )
  }
  if (immediate) {
    clearTimeout(sharing)
    publish()
  } else sharing ??= setTimeout(publish, 300).unref()
}
setInterval(() => {
  if (kept.prune()) shareKnown()
}, 60_000).unref()
function neighbours(node, offset) {
  return new Promise((resolve, reject) => {
    const headers = { 'X-Node-Visitor': '1' }
    if (offset !== undefined) headers['X-Node-Withdrawals'] = String(offset)
    const req = http.get(
      { host: node.host, port: node.port, path: '/known', timeout: 5000, headers },
      async (res) => {
        try {
          if (res.statusCode !== 200) {
            res.destroy()
            return reject(Error('Unavailable'))
          }
          const parts = []
          let size = 0
          for await (const part of res) {
            if ((size += part.length) > SIZE) throw Error('Oversized')
            parts.push(part)
          }
          resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))
        } catch (error) {
          reject(error)
        }
      },
    )
    req.on('timeout', () => req.destroy(Error('Timeout'))).on('error', reject)
  })
}
async function hearsay(node) {
  try {
    let list
    for (let offset = 0; offset < 25000; offset += 128) {
      if (nodes.get(node.key) !== node) return
      const page = await neighbours(node, offset)
      if (Array.isArray(page)) {
        list = page
        break
      } // earlier programs return only the cards
      if (!Array.isArray(page?.proofs) || page.proofs.length > 128) return
      for (const proof of page.proofs) withdrawn(proof, true)
      if (!page.more || page.proofs.length !== 128) break
    }
    if (nodes.get(node.key) !== node) return
    list ??= await neighbours(node)
    const fresh = kept.hear(
      list,
      node.host
        .replace(/^::ffff:/, '')
        .split('.')
        .slice(0, 3)
        .join('.'),
    )
    for (const k of fresh) if (k !== own?.key) rest(k, away.get(k)?.files)
    if (fresh.length) {
      shareKnown()
      announce()
    }
  } catch {} // silence proves nothing about a card
}

let own = null,
  compatibility = null
function describeOwn() {
  if (!own) return
  const text = store.shown,
    tree = text && parse(text, { strict: false }),
    fileBytes = {}
  // Guest tabs see only the names in the released XML. The owner's filenames
  // are available separately in me, never in the public card or event stream.
  if (tree)
    for (const name of survey(tree).files) {
      if (!/^[a-f0-9]{40}\.(glb|jpg|png|webp)$/.test(name)) continue
      try {
        const file = fs.lstatSync(path.join(store.public, 'files', name))
        if (
          file.isFile() &&
          file.size > 0 &&
          file.size <= (name.endsWith('.glb') ? LIMIT.model : LIMIT.image)
        )
          fileBytes[name] = file.size
      } catch {}
    }
  Object.assign(own, {
    text,
    fileBytes,
    title: tree?.attrs.name ?? '',
    color: tree?.attrs.color ?? '#ffb765',
  })
  announce()
}
let core = null,
  tries = 0
// Whether the owner currently has the space open: other nodes then show the owner as present. A
// page reload does not toggle the state.
let attended = false,
  blink
const sayHere = () => {
  appearances.attendance()
  if (core?.connected)
    core.send({ type: 'here', here: attended && !appearances.active() }, () => {})
}
function attend() {
  clearTimeout(blink)
  const now = [...viewers].some((v) => v.owner)
  blink = setTimeout(
    () => {
      if (now !== attended) {
        attended = now
        sayHere()
      }
    },
    now ? 0 : 2500,
  )
  blink.unref()
}
const handleFeedback = feedback({ dir: data }),
  wire = Object.assign(new EventEmitter(), { send: (m, done) => core.send(m, done) })
// the state survives a restart of the core
Object.defineProperty(wire, 'connected', { get: () => !!core?.connected })
const handleMemory = memory(data)
const homes = attachHome(wire, { dir: localHome })
const avatarStore = avatars(localHome)
const inviteSite = flightOrigin(!!opt.test)
// A traveller can only exchange cards, messages, XR poses and models
// through the core which owns that signature. Never borrow the main route.
function participant(id, dir, figures, channel, seenPeers, self, enabled) {
  const available = (k) => k === self() || !appearances.hidden(k)
  const roster = {
    get: (k) => (available(k) ? seenPeers.get(k) : undefined),
    has: (k) => available(k) && seenPeers.has(k),
    *keys() {
      for (const k of seenPeers.keys()) if (available(k)) yield k
    },
    *values() {
      for (const k of this.keys()) yield this.get(k)
    },
  }
  const visible = () => appearances.active() === id && enabled()
  const flight = flightBridge(channel, inviteSite, visible)
  const conversation = attachTalk(channel, {
    dir,
    nodes: roster,
    self,
    visible,
    verify: verifyTalk,
    model: figures.model,
    activeAvatar: figures.active,
    avatarLimit: 1000000,
    color: figures.color,
  })
  let closet
  channel.on('message', (m) => {
    if (m?.type === 'tab-visitor' && visible()) toOwner('pose', { node: self(), ...m.pose })
  })
  return {
    self,
    channel,
    conversation,
    flight,
    avatars(req, end) {
      closet ??= wardrobe({
        dir,
        store: figures,
        conversation,
        owner: isOwner,
        body,
        changed: (v) => toOwner('avatarView', v),
      })
      return closet(req, end)
    },
    leave() {
      flight.stop()
      conversation.leave()
      if (channel.connected) channel.send({ type: 'tab-host', here: null }, () => {})
    },
  }
}
let mainNetwork = false
const firstActor = participant(
  null,
  localHome,
  avatarStore,
  wire,
  nodes,
  () => own?.key,
  () => store.online && mainNetwork && !!core?.connected,
)
const traveller = () => appearances.actor(firstActor)
// While nobody travels, the owner may still prepare the main appearance. Its conversation is
// not visible then and sends nothing.
const resting = () => (appearances.active() === 'anonymous' ? firstActor : null)
function startActor(r, item) {
  const local = {
    key: r.key,
    address: addressOf(r.key),
    title: parse(r.store.saved, { strict: false }).attrs.name.slice(0, 60),
    host: '127.0.0.1',
    port: item.port,
    own: true,
  }
  const known = new Map([[r.key, local]])
  const alive = () => item.proc.connected
  item.actor = participant(
    r.id,
    r.path,
    r.figures,
    item.proc,
    known,
    () => r.key,
    () => alive() && r.store.online,
  )
  const add = (peer) => {
    const b = peer.beacon
    if (b.key !== r.key)
      known.set(b.key, { key: b.key, address: addressOf(b.key), title: b.title.slice(0, 60) })
  }
  listen(
    local,
    (event, data) => {
      if (event === 'ready') {
        known.clear()
        known.set(r.key, local)
        data.forEach(add)
      } else if (event === 'come' || event === 'change') add(data)
      else if (event === 'go') known.delete(data.beacon.key)
      else if (event === 'pose' && appearances.active() === r.id) pose(local, data)
    },
    alive,
  )
  item.proc.once('exit', () => local.stream?.destroy())
}
function startCore() {
  // Returns the address once it is known.
  const scope = primary.c?.managed ? primary.c.scope : null
  const homeAllowed = consent.home && (!scope || scope === 'home')
  mainNetwork = homeAllowed
  if (!scope || scope === 'public')
    try {
      mainNetwork ||= readPoints(meeting).length > 0
    } catch {}
  const [exe, ...first] = command('core'),
    p = (core = spawn(
      exe,
      [
        ...first,
        '--name',
        'node',
        '--dir',
        open,
        ...(primary.c ? ['--presence'] : []),
        '--port',
        String(port + 1),
        ...(!scope || scope === 'public' ? ['--points', meeting] : []),
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
        env: { ...process.env, N0_CHILD: '1', ...(!homeAllowed && { N0_ONLY: 'alone' }) },
      },
    ))
  uploads.attach(p)
  p.on('message', (m) => {
    if (p !== core) return
    if (m?.type === 'memory') rememberEvent(m.event, m.data)
    if (m?.type === 'turn') toOwner('turn', { id: m.id, place: m.place, percent: m.percent })
  })
  p.once('exit', () => {
    if (p === core) toOwner('turn', {})
  })
  p.stderr.on('data', (d) => console.error(String(d).trimEnd()))
  p.on('error', (e) => console.error(e.message))
  p.on('message', (m) => p === core && wire.emit('message', m))
  p.on('exit', () => {
    wire.emit('disconnect')
    wire.emit('exit')
  })
  p.on('exit', () => {
    if (p !== core) return
    console.error(trText('serve.networkCoreStopped'))
    core = null
    for (const k of [...nodes.keys()]) gone(k)
    if (tries++ < 5) setTimeout(() => core || startCore(), 1000 * tries)
  })
  return new Promise((done) => {
    p.once('exit', done)
    p.stdout.once('data', async () => {
      try {
        await meetCore(p)
      } catch (e) {
        console.error('network core: ' + e.message)
      }
      done()
    })
  })
}
async function meetCore(p) {
  const beacon = await fetch(`http://127.0.0.1:${port + 1}/beacon.json`).then((r) => r.json())
  if (p !== core) return
  own = {
    key: beacon.key,
    address: addressOf(beacon.key),
    host: '127.0.0.1',
    port: port + 1,
    own: true,
  }
  own.presence = presenceCard(beacon.presence)
  nodes.set(own.key, own)
  sayHere()
  away.delete(own.key)
  for (const k of kept.keys()) if (k !== own.key) rest(k, away.get(k)?.files)
  shareKnown()
  checkCompany()
  describeOwn()
  console.log(`address: cyber://${own.address}${store.online ? '' : trText('serve.notVisibleYet')}`)
  listen(own, (e, d) => {
    if (e === 'ready') {
      tries = 0
      const known = new Set(d.map((p) => p.beacon.key))
      for (const k of [...nodes.keys()]) if (!known.has(k)) gone(k)
      d.forEach(come)
    } else if (e === 'come' || e === 'change') come(d)
    else if (e === 'go') gone(d.beacon.key, d.withdrawn === true, d.proof, d.via)
    else if (e === 'compatibility' && d?.code === 'version') {
      compatibility = d
      toOwner('compatibility', d)
    } else if (e === 'self') {
      own.open = d.open
      console.log(
        d.open
          ? trText('serve.otherNodesCanReachYou')
          : trText('serve.theFirewallPreventsIncomingVisits'),
      )
      announce()
    } else if (e === 'pose') pose(own, d)
  })
}
async function renewCore(updatePrimary) {
  // Another network, or a changed answer of the owner.
  const old = core
  core = null
  own?.stream?.destroy()
  for (const k of [...nodes.keys()]) gone(k)
  if (old && old.exitCode === null)
    await new Promise((done) => {
      old.once('exit', done)
      old.kill()
    })
  try {
    updatePrimary?.()
  } finally {
    tries = 0
    await startCore()
  }
  if (!updatePrimary) await appearances.restart()
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(s, () => {
    core?.kill()
    process.exit(0)
  })
let registry = null,
  applyingCompany = false
const appearances = roster({
  uploads,
  dir: data,
  primary,
  companyRequired: (key) =>
    applyingCompany === key || !!registry?.book?.owned(key)?.some((r) => r.area === 'company'),
  allowHome: () => consent.home,
  points: meeting,
  testing: !!opt.test,
  port,
  hostKey: () => primary.machine ?? own?.key,
  attending: () => attended,
  onChange: () => sayHere(),
  primaryKey: () => own?.key,
  onStart: startActor,
  onLeave: (id, item) => (id === null ? firstActor : item?.actor)?.leave(),
  setMain: async (update) => {
    await renewCore(update)
    toOwner('files', me())
  },
})
process.on('exit', () => {
  appearances.close()
  core?.kill()
  kept.save()
})

// Viewer.
const isOwner = ownerCheck({ disabled: !!opt['no-owner'] })
const me = (files = store.files.list()) => ({
  fileBytes: Object.fromEntries(files.map((f) => [f.name, f.bytes])),
  text: store.saved,
  draft: store.draft,
  online: store.online,
  address: own?.address ?? null,
  route: myIPs(),
  folder: data,
  network: consent.state(),
  reach: reach(),
  reachable: own?.open !== false,
  files,
  references: store.references.list(),
})
const toOwner = (event, value) => tell(event, value, (v) => v.owner)
function checkCompany() {
  if (store.operator.enforce()) describeOwn()
  appearances.enforceOperators()
}
if (fs.existsSync(path.join(data, 'name-root.json')))
  registry = await (
    await import('./names/sync.mjs')
  ).programNames(data, meeting, (s) => {
    checkCompany()
    toOwner('names', s)
  })
store.operator.requireIf(
  () =>
    (!!own && applyingCompany === own.key) ||
    !!(own && registry?.book?.owned(own.key).some((r) => r.area === 'company')),
)
startCore().then(() => appearances.restart())
const changed = (by, from) =>
  toOwner('draft', { text: store.text, dirty: store.draft !== null, by, from })
const eyes = new Eyes({
  url: `http://localhost:${port}/`,
  dir: data,
  ask: (key) => {
    const v = [...viewers].filter((v) => v.owner).at(-1)
    v?.write(`event: hire\ndata: ${JSON.stringify({ key })}\n\n`)
    return !!v
  },
})
async function readNode(key) {
  const matchAddress = /^(?:[0-9a-z]{4}-){3}[0-9a-z]{4}$/.test(key)
  for (const node of everybody) {
    if (node.own || (matchAddress ? node.address !== key : node.title?.toLowerCase() !== key))
      continue
    return visitsHere.describe(node, AbortSignal.timeout(45000))
  }
  return null
}
const shop = new Workshop({
  readNode,
  tokenPath: path.join(data, 'workshop.token'),
  store,
  eyes,
  avatarStore,
  nodes: () => list().filter((n) => !n.own),
  address: () => own?.address ?? null,
  block: myBlock,
  owner: toOwner,
  changed: (by) => {
    toOwner('files', me())
    if (by !== 'files') changed(by)
    toOwner('ai', {})
  },
})
const same = (a, b) => {
  const x = Buffer.from(String(a ?? '')),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
const LOCKED =
  // for code from the owner's AI: no network, no storage, its own origin
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; frame-ancestors 'self'"
const PAGE = [
  "default-src 'self'; ",
  "script-src 'self' 'unsafe-inline'; ",
  "style-src 'self' 'unsafe-inline'; ",
  "img-src 'self' data: blob:; ",
  "object-src 'none'; ",
  "base-uri 'none'; ",
  "form-action 'self'; ",
  'frame-ancestors ',
].join('')
const RULES = {
  '/sandbox.html': LOCKED,
  '/studio.html': PAGE + "'self'",
}
RULES['/dock-host.html'] =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; " +
  "style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'"
const connect = () => ({
  node: process.execPath,
  file: packed ? '--mcp' : path.join(here, 'mcp.mjs'),
  windows: process.platform === 'win32',
})
async function bytes(req, max) {
  const parts = []
  let n = 0
  for await (const c of req) {
    if ((n += c.length) > max) throw 413
    parts.push(c)
  }
  return Buffer.concat(parts)
}
const body = async (req, max) => JSON.parse((await bytes(req, max)).toString())

// Pictures and models of other nodes are named by their content, so they cannot be substituted. The
// strict readers check them before the viewer receives them.
const FILE = /^[0-9a-f]{40}\.(png|jpg|webp|glb)$/

const answer = (req, res) =>
  localized(req.url.startsWith('/tool/') ? 'en' : req.headers['x-view-language'], async () => {
    let rules = PAGE + "'none'; frame-src 'self' https:"
    const end = (code, value = '', type = 'text/plain', cache = 'no-cache') => {
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': rules,
      })
      res.end(req.method === 'HEAD' ? undefined : value)
    }
    const json = (value, code = 200) => end(code, JSON.stringify(value), TYPES['.json'], 'no-store')
    try {
      if (!local(req.socket.remoteAddress)) return end(403)
      if (!knownHost(req.headers.host)) return end(421)
      const publicAtStart =
        !isOwner(req) && (req.url.startsWith('/files/') || req.url.startsWith('/world.json'))
          ? store.shown
          : null
      uploads.response(
        req,
        res,
        isOwner(req),
        () => !publicAtStart || store.shown === publicAtStart,
      )
      const name = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (name === '/upload') return uploads.http(req, end, body, isOwner(req))
      if (name === '/flight')
        return await pilotRequest(req, end, body, isOwner(req), port, traveller)
      if (name === '/web-places.json' && ['GET', 'HEAD'].includes(req.method))
        return end(200, fs.readFileSync(path.join(here, '../../web/places.json')), TYPES['.json'])
      if (name === '/frame') {
        if (
          !isOwner(req) ||
          req.method !== 'GET' ||
          req.headers['sec-fetch-site'] !== 'same-origin'
        )
          return end(403)
        return json({
          ok: await framed(
            new URL(req.url, 'http://x').searchParams.get('to') ?? '',
            'http://' + req.headers.host,
          ),
        })
      }
      if (name === '/personal') return personal.http(req, res, { owner: isOwner(req), port, body })
      if (name === '/presences') return appearances.http(req, end, body, isOwner(req))
      if (await handleMemory(req, res)) return
      if (await handleFeedback(req, res)) return
      if (name === '/avatar-offer') {
        if (
          !isOwner(req) ||
          req.method !== 'GET' ||
          req.headers['sec-fetch-site'] !== 'same-origin' ||
          req.headers.host?.split(':').at(-1) !== String(port)
        )
          return end(403)
        const offer = shop.avatarOffer
        return end(
          200,
          JSON.stringify(offer?.expires > Date.now() ? offer : null),
          TYPES['.json'],
          'no-store',
        )
      }
      if (name === '/avatars') {
        const chosen = traveller() ?? resting()
        if (chosen) return await chosen.avatars(req, end)
        return isOwner(req) && req.method === 'GET'
          ? json({ items: [], active: null, view: { limit: 0, blocked: [] } })
          : end(403)
      }
      if (
        req.method === 'GET' &&
        ['/node/names/address.mjs', '/node/names/areas.mjs'].includes(name)
      )
        return end(
          200,
          fs.readFileSync(path.join(here, 'names', path.basename(name))),
          TYPES['.mjs'],
        )
      if (name === '/home' || name === '/names' || name === '/operator') {
        if (
          !isOwner(req) ||
          req.headers['sec-fetch-site'] === 'cross-site' ||
          !['localhost', '127.0.0.1', '[::1]'].some((h) => req.headers.host === h + ':' + port)
        )
          return end(403)
        if (
          req.method === 'POST' &&
          (req.headers.origin !== 'http://' + req.headers.host ||
            req.headers['content-type']?.split(';')[0] !== 'application/json')
        )
          return end(403)
        if (!['POST', 'GET'].includes(req.method)) return end(405)
        if (name === '/operator') {
          if (
            (req.headers.origin !== undefined &&
              req.headers.origin !== 'http://' + req.headers.host) ||
            ![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site'])
          )
            return end(403)
          try {
            const value =
              req.method === 'POST'
                ? store.operator.set(await body(req, 32768))
                : store.operator.view()
            if (req.method === 'POST') describeOwn()
            let external = false
            try {
              external = readPoints(meeting).length > 0
            } catch {
              external = true
            }
            return end(200, JSON.stringify({ ...value, external }), TYPES['.json'], 'no-store')
          } catch (e) {
            const error = e.message === trText('operator.required') ? 'required' : 'invalid'
            return end(e === 413 ? 413 : 422, JSON.stringify({ error }), TYPES['.json'], 'no-store')
          }
        }
        if (name === '/home') {
          const r =
            req.method === 'POST' ? await homes.set((await body(req, 512))?.name) : homes.state()
          return end(
            r.error === 'invalid' ? 422 : r.error ? 503 : 200,
            JSON.stringify(r),
            TYPES['.json'],
            'no-store',
          )
        }
        if (!registry) return json({ status: 'disabled' })
        if (req.method === 'GET') return json(registry.state())
        const query = await body(req, 32000)
        if (query?.action === 'directory' && registry.directory)
          return json(registry.directory(query.keys))
        if (query?.action === 'available' && registry.availability)
          return json(registry.availability(query.address))
        if (['claim', 'renew', 'release', 'apply'].includes(query?.action) && registry.book) {
          const { enrolment } = await import('./names/enrol.mjs')
          const actor = appearances.names(query.presence, {
            dir: localHome,
            core: wire,
            key: own?.key,
          })
          if (!actor) return json({ status: 'unavailable' })
          const company =
            query.action !== 'release' && resolveArea(query.area, registry.rows) === 'company'
          if (company && (!(actor.operator ?? store.operator).eligible() || applyingCompany))
            return json({ status: 'operator' })
          if (company) applyingCompany = actor.key
          try {
            return json(
              await enrolment({ ...actor, registry })({
                op: query.action,
                area: query.area,
                name: query.name,
              }),
            )
          } finally {
            if (company) applyingCompany = false
          }
        }
        if (query?.action === 'refresh' && registry.sync) {
          await registry.sync()
          return json(registry.state())
        }
        if (typeof query?.address !== 'string') return end(422)
        return json(await registry.resolve(query.address))
      }
      if (name === '/talk') {
        if (
          !isOwner(req) ||
          req.headers['sec-fetch-site'] === 'cross-site' ||
          !['localhost', '127.0.0.1', '[::1]'].some((h) => req.headers.host === h + ':' + port)
        )
          return end(403)
        if (
          req.method === 'POST' &&
          (req.headers.origin !== 'http://' + req.headers.host ||
            req.headers['content-type']?.split(';')[0] !== 'application/json')
        )
          return end(403)
        if (!['POST', 'GET'].includes(req.method)) return end(405)
        const selected = traveller()
        if (!selected && req.method === 'POST' && resting()) {
          const choice = await body(req, 12000)
          if (choice?.action !== 'guest' || !resting()) return json({ error: 'unavailable' }, 409)
          const saved = await firstActor.conversation.act(choice)
          return json(saved, saved.error ? 422 : 200)
        }
        if (!selected)
          return req.method === 'GET'
            ? json({
                resting: resting() && {
                  guest: firstActor.conversation.state().settings?.guest === true,
                },
                online: false,
                self: null,
                place: '',
                settings: { guest: true, mode: 'quiet', notes: false, known: [], ignored: [] },
                nodes: [],
                visitors: [],
                events: [],
                notes: [],
              })
            : json({ error: 'unavailable' }, 409)
        const action = req.method === 'POST' ? await body(req, 12000) : null
        if (traveller() !== selected) return json({ error: 'unavailable' }, 409)
        const { conversation, channel } = selected
        if (
          action?.action === 'presence' &&
          typeof action.avatar === 'string' &&
          /^v[a-z0-9]{3,48}$/.test(action.avatar) &&
          selected !== firstActor
        )
          action.avatar =
            'v' +
            createHash('sha256')
              .update(selected.self())
              .update(action.avatar)
              .digest('hex')
              .slice(0, 32)
        const result = req.method === 'GET' ? conversation.state() : await conversation.act(action)
        if (traveller() !== selected) return json({ error: 'unavailable' }, 409)
        if (channel.connected && ['presence', 'mode', 'guest', 'ignore'].includes(action?.action)) {
          const open =
            action.action === 'presence' &&
            result.online &&
            result.settings?.mode === 'all' &&
            !result.settings.ignored.length &&
            selected.self() &&
            result.place === 'node/' + addressOf(selected.self()) &&
            action.position
          channel.send(
            {
              type: 'tab-host',
              here: open ? { position: action.position, direction: action.direction } : null,
            },
            () => {},
          )
        }
        return end(
          { limit: 429, invalid: 422, unavailable: 409 }[result.error] ?? 200,
          JSON.stringify(result),
          TYPES['.json'],
          'no-store',
        )
      }
      if (req.method === 'POST' && name.startsWith('/tool/')) {
        // The owner's AI: only from this computer, only with the token, never from a web page.
        if (
          !isOwner(req) ||
          req.headers.origin !== undefined ||
          !same(req.headers['x-workshop'], shop.token)
        )
          return end(403)
        const by = decodeURIComponent(String(req.headers['x-client'] ?? ''))
          .replace(/[^\p{L}\d ._()-]/gu, '')
          .trim()
          .slice(0, 40)
        return json(
          await shop.call(
            name.slice(6),
            await body(req, 60e6),
            by && by !== 'owner' ? by : trText('assist.ai'),
          ),
        )
      }
      if (req.method === 'POST') {
        if (
          req.headers.origin !== 'http://' + req.headers.host ||
          !['application/json', 'application/octet-stream'].includes(
            req.headers['content-type']?.split(';')[0],
          )
        )
          return end(403)
        if (name === '/pose') {
          // Sent to the node the traveller is near.
          const chosen = traveller()
          const b = await body(req, 2048),
            node = nodes.get(b.node)
          if (!node || (node.own && !store.online)) return end(404)
          // only the owner may send under the owner's key
          if ((node.via || node.line) && !isOwner(req)) return end(403)
          // Anonymous LAN poses have no signing identity. A meeting point
          // does, so never send from the default key on the traveller's behalf.
          if (chosen !== traveller() || (node.via && !chosen)) return end(409)
          const route = node.line
            ? { host: '127.0.0.1', port: port + 1, path: `/home/${node.key}/pose` }
            : // an unreachable node in the home network: the local core has its line
              door(node, '/pose')
          if (node.via) route.port = appearances.actorPort(port + 1)
          watch(node)
          const text = JSON.stringify({
            id: b.id,
            position: b.position,
            direction: b.direction,
            place: b.place,
          })
          const out = http.request(
            {
              timeout: node.line ? 5000 : 2000,
              ...route,
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(text),
              },
            },
            async (r) => {
              if ((node.via || node.line) && r.statusCode === 200)
                try {
                  for (const v of JSON.parse(await bytes(r, 40_000))) pose(node, v)
                  // others present arrive with the answer: there is no open stream to a remote or
                  // unreachable node
                } catch {}
              r.resume()
              end([200, 400, 403, 404, 429].includes(r.statusCode) ? r.statusCode : 502)
            },
          )
          out.on('error', () => {
            if (!res.headersSent) end(502)
          })
          out.on('timeout', () => out.destroy())
          return out.end(text)
        }
        // from here on: only the owner, only on the owner's computer
        if (!isOwner(req)) return end(403)
        try {
          if (name === '/me') {
            const b = await body(req, LIMIT.bytes * 3),
              was = store.online
            store.save(String(b.text), b.online === true)
            if (was && !store.online) appearances.primaryClosed()
            if (!was && store.online) appearances.primaryOpened()
            if (b.online === true) shop.proposal = null
            describeOwn()
            changed('owner', b.from)
            toOwner('ai', {})
            return json(me())
          }
          if (name === '/visit-cache') {
            const value = await body(req, 64)
            if (value?.clear !== true) return end(400)
            if (core?.connected) core.send({ type: 'clear-downloads' }, () => {})
            return visitsHere.clear() ? json({ cleared: true }) : end(503)
          }
          if (name === '/favourite') {
            if (favouriteDraft(store, await body(req, 1024))) changed('owner')
            return json({ dirty: store.draft !== null })
          }
          if (name === '/gallery') {
            if (req.headers['content-type']?.split(';')[0] !== 'application/json') return end(415)
            const b = await body(req, galleryLimit)
            let result
            try {
              result = draftGallery(store, b)
            } catch (error) {
              return end(error.message === 'conflict' ? 409 : 422)
            }
            changed('owner', typeof b.from === 'string' ? b.from.slice(0, 64) : undefined)
            toOwner('files', me())
            return json(result)
          }
          if (name === '/draft') {
            const b = await body(req, LIMIT.bytes * 3)
            store.change(String(b.text), 'owner')
            changed('owner', b.from)
            return json({ dirty: store.draft !== null })
          }
          if (name === '/file' || name === '/reference') {
            const to = name === '/file' ? store.files : store.references,
              f = to.add(
                new URL(req.url, 'http://x').searchParams.get('name') ?? '',
                await bytes(req, LIMIT.model + 1e6),
              )
            toOwner('files', me())
            return json(f)
          }
          if (name === '/remove') {
            const b = await body(req, 2048)
            ;(b.reference ? store.references : store.files).remove(String(b.name))
            toOwner('files', me())
            return json({})
          }
          if (name === '/ai') {
            const b = await body(req, 200_000)
            if (typeof b.wishes === 'string') store.wishes = b.wishes
            if (b.back !== undefined) {
              store.back(b.back === true ? undefined : +b.back)
              changed('owner')
            }
            if (b.dismiss) shop.proposal = null
            toOwner('ai', { from: b.from })
            return json(shop.state())
          }
          if (name === '/network') {
            // The home network consent can only be given by the owner, and only on this computer.
            const b = await body(req, 200),
              was = consent.home
            if (!consent.set(b)) return json({ error: trText('serve.fixedAtStart') }, 422)
            if (consent.home !== was) await renewCore()
            guests()
            toOwner('files', me())
            return json(me())
          }
          if (name === '/points') {
            changePoint(meeting, await body(req, 2048))
            kept.detach(readPoints(meeting))
            shareKnown()
            const status = await fetch('http://127.0.0.1:' + (port + 1) + '/far/reload', {
              method: 'POST',
              signal: AbortSignal.timeout(3000),
            })
            if (!status.ok) return json({ error: 'point.restart' }, 503)
            mainNetwork = appearances.canReach()
            await appearances.restart({ publicOnly: true })
            if (registry?.sync) void registry.sync()
            return json({ points: readPoints(meeting) })
          }
          if (name === '/find') {
            const { q } = await body(req, 200)
            const target = parseAddress(q)
            if (target?.kind !== 'address' || target.room) return end(400)
            const r = await fetch(
              `http://127.0.0.1:${port + 1}/far/find?q=${encodeURIComponent(target.name)}`,
            )
            return json(
              r.ok ? await r.json() : { error: trText('serve.addressUnavailableRightNow') },
              r.ok ? 200 : 404,
            )
          } // through the meeting points; discovered nodes appear automatically
          if (name === '/updates') {
            if (!updates) return end(404)
            try {
              return json(await updates.act((await body(req, 200)).action))
            } catch {
              return json({ ...updates.status(), error: true }, 409)
            }
          }
          if (name === '/tray') {
            const { open, shown } = await body(req, 200)
            if (open === true)
              return json({ opened: tray.there ? (await showAgain(), true) : false })
            return json(tray.set(shown))
          }
          if (name === '/stop') {
            res.on('finish', () => setTimeout(() => process.exit(0), 50))
            return json({})
          }
          if (name === '/studio/done') {
            const q = new URL(req.url, 'http://x').searchParams
            if (!same(q.get('key'), eyes.key)) return end(403)
            eyes.done(q.get('id'), await body(req, 60e6))
            return json({})
          }
        } catch (e) {
          if (e === 413) throw e
          return json({ error: e.message }, 422)
        }
        return end(404)
      }
      if (!['GET', 'HEAD'].includes(req.method)) return end(405)
      if (name === '/guide')
        return isOwner(req)
          ? end(200, plainGuide(), 'text/plain; charset=utf-8', 'no-store')
          : end(404)
      if (name === '/near' || name === '/world.json') {
        const q = new URL(req.url, 'http://x').searchParams
        const page = near({ focus: q.get('focus'), target: q.get('target'), space: q.get('space') })
        if (name === '/world.json') page.me = isOwner(req) ? me() : null
        return json(page)
      }
      const match = /^\/description\/([0-9a-z-]{19})$/.exec(name)
      if (match) {
        if (req.method !== 'GET' || req.headers['sec-fetch-site'] === 'cross-site') return end(403)
        const node = [...everybody].find((n) => n.address === match[1])
        if (!node || node.own) return end(404)
        const text = await visitsHere.describe(node, abortOnLeave(res))
        if (res.destroyed) return
        if (!text) return end(404)
        res.setHeader('Content-Length', Buffer.byteLength(text))
        res.setHeader('X-File-Bytes', JSON.stringify(node.fileBytes ?? {}))
        return end(200, text, 'text/plain; charset=utf-8', 'no-store')
      }
      if (name === '/tray') return isOwner(req) ? json(tray.state()) : end(404)
      if (name === '/compatibility') return isOwner(req) ? json(compatibility) : end(404)
      if (name === '/about') {
        const licence = packed
          ? path.resolve(here, '..', '..', 'LICENSE-node.txt')
          : path.join(path.dirname(process.execPath), 'LICENSE')
        return json({
          build: createHash('sha256')
            .update(fs.readFileSync(path.join(root, 'main.js')))
            .digest('hex')
            .slice(0, 12),
          runtime: process.version,
          three: fs.readFileSync(path.join(root, 'vendor', 'three', 'LICENSE'), 'utf8'),
          node: fs.existsSync(licence) ? fs.readFileSync(licence, 'utf8') : null,
          version: productVersion,
          source: SOURCE,
        })
      }
      if (name === '/updates') return isOwner(req) ? json(updates?.status() ?? null) : end(404)
      if (name === '/points') {
        if (!isOwner(req)) return end(404)
        try {
          return json({ points: readPoints(meeting) })
        } catch {
          return json({ error: 'point.file' }, 422)
        }
      }
      if (name === '/far')
        return isOwner(req)
          ? json(await fetch(`http://127.0.0.1:${port + 1}/far`).then((r) => r.json()))
          : end(404) // meeting points: which are entered and which ones respond
      if (name === '/live') {
        if (viewers.size >= 60 && !isOwner(req)) return end(503)
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
        res.write(`event: nodes\ndata: ${JSON.stringify(list())}\n\n`)
        res.owner = isOwner(req)
        viewers.add(res)
        if (res.owner && compatibility)
          res.write('event: compatibility\ndata: ' + JSON.stringify(compatibility) + '\n\n')
        attend()
        res.on('close', () => {
          viewers.delete(res)
          attend()
          if (res.owner) setTimeout(closed, 5000).unref()
        })
        return
      }
      if (name === '/ai')
        return isOwner(req) ? json({ ...shop.state(), connect: connect() }) : end(404)
      if (name === '/studio/jobs') {
        if (!isOwner(req) || !same(new URL(req.url, 'http://x').searchParams.get('key'), eyes.key))
          return end(403)
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
        return eyes.attach(res)
      }
      const own1 = /^\/(mine|reference)\/([^/\\]+)$/.exec(name)
      if (own1) {
        // Private pictures: other pages may not even probe for them.
        if (![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site']))
          return end(403)
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        const [, shelf, leaf] = own1,
          b = isOwner(req) && (shelf === 'mine' ? store.files : store.references).get(leaf)
        return b ? end(200, b, TYPE[path.extname(leaf).toLowerCase()]) : end(404)
      }
      const [, whose, file] = /^\/files\/([0-9a-z-]{19})\/([^/\\]+)$/.exec(name) ?? []
      if (whose) {
        // Only what the node itself shows is served. Nothing else is fetched.
        const node = [...everybody].find((n) => n.address === whose)
        if (!node || !FILE.test(file)) return end(404)
        if (
          node.own &&
          (!node.text || !survey(parse(node.text, { strict: false })).files.has(file))
        )
          return end(404)
        const b = node.own
          ? fs.readFileSync(path.join(store.public, 'files', file))
          : await visitsHere.file(node, file, abortOnLeave(res))
        if (res.destroyed) return
        return b ? end(200, b, TYPE[path.extname(file)], 'no-store') : end(404)
      }
      if (name.includes('\0') || name.split(/[\\/]/).some((p) => p.startsWith('.'))) return end(404)
      const real = fs.realpathSync(path.join(root, name === '/' ? 'index.html' : name))
      if (
        !real.startsWith(root + path.sep) ||
        !fs.statSync(real).isFile() ||
        !TYPES[path.extname(real)]
      )
        return end(404)
      rules = RULES[name] ?? rules
      end(200, fs.readFileSync(real), TYPES[path.extname(real)])
    } catch (e) {
      if (!res.headersSent) end(e === 413 ? 413 : e?.code === 'ENOENT' ? 404 : 400)
    }
  })
const MODE = { requestTimeout: 8000, maxHeaderSize: 8192 }

// The symbol beside the clock: the program goes on there while no window is open. A start with
// fixed answers, a service and a test run without it.
const seat = () => [...viewers].filter((v) => v.owner && !v.destroyed).at(-1)
const inOwnWords = (say) => {
  let language = 'en'
  try {
    language = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).language
  } catch {
    language = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[0]
  }
  return localized(language, say)
}
async function showAgain() {
  const mark = `Cyberspace [${port}]`,
    page = seat()
  if (page) {
    const seen = tray.front(mark)
    page.write('event: front\ndata: ' + JSON.stringify(mark) + '\n\n')
    if (await seen) return
  }
  await showWindow(`http://localhost:${port}/`)
}
function vanish() {
  if (!store.online) return
  store.save(store.saved, false)
  appearances.primaryClosed()
  describeOwn()
  changed('owner')
  toOwner('ai', {})
}
const tray = new Tray({
  dir: data,
  enabled:
    process.env.N0_TRAY === 'yes' ||
    (packed && !opt.test && !opt.name && !opt.updates && !process.env.N0_ONLY),
  menu: () =>
    inOwnWords(() => ({
      open: trText('tray.open'),
      vanish: store.online ? trText('design.goInvisible') : '',
      stop: trText('program.stopNode'),
    })),
  async click(what) {
    if (what === 'open') await showAgain()
    if (what === 'vanish') vanish()
    if (what === 'end') process.exit(0)
  },
})
const closed = () => {
  if (!seat()) inOwnWords(() => tray.tell(trText('tray.runsOn')))
}
http
  .createServer(MODE, answer)
  .on('error', (e) => {
    if (e.code === 'EADDRINUSE' || e.code === 'EACCES')
      return startMessage('serve.portIsInUseIs', port)
    console.error(e.message)
    showNotice(e.message, opt)
  })
  .listen(port, opt.lan ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`viewer: http://localhost:${port}/`)
    // A newer version may be about to take over; in that case it opens the window.
    if (opt.open)
      Promise.resolve(updates?.ready).then(() => showWindow(`http://localhost:${port}/`))
    if (opt.lan)
      for (const ip of myIPs()) console.log(trText('serve.otherDevicesHttp', { v0: ip, v1: port }))
  })
setInterval(() => {
  for (const v of viewers) v.write(': alive\n\n')
}, 10000).unref()

// Phones and tablets in the home network connect through separate listeners, one per network of
// this computer, only while the owner allows it.
const doors = new Map()
function guests() {
  const want = new Set(consent.guests && !opt.lan ? myIPs() : [])
  for (const [ip, d] of doors)
    if (!want.has(ip)) {
      d.close()
      d.closeAllConnections()
      doors.delete(ip)
    }
  for (const ip of want)
    if (!doors.has(ip))
      doors.set(
        ip,
        http
          .createServer(MODE, answer)
          .on('error', (e) => {
            console.error(`${ip}: ${e.message}`)
            doors.delete(ip)
          })
          .listen(port, ip),
      )
}
guests()
// Another Wi-Fi, a cable, or wake from sleep: the core reads the computer's networks only at
// startup.
let networks = myIPs().sort().join()
setInterval(() => {
  const now = myIPs().sort().join()
  if (now === networks) return
  networks = now
  console.log('networks: ' + (now || 'none'))
  guests()
  if (consent.home && core) renewCore()
  toOwner('files', me())
}, 4000).unref()
