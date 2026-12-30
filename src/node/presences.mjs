// Local roster. No roster name, machine key, storage path or private setting is ever
// copied into a public beacon. Instances use separate identities and transports.
import fs from 'node:fs'
import { join, dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { keyId, signed, validSignature, canonical } from './net/protocol.mjs'
import { identity, inspect } from './net/files.mjs'
import { addressOf } from './csns/cards.mjs'
import { command } from './self.mjs'
import { Store } from './store.mjs'
import { readPoints } from './points.mjs'
import { avatars } from './avatars.mjs'
import { transfer } from './move.mjs'
import { parse, write } from '../viewer/lang.mjs'
import { presenceCard, topics } from '../viewer/presence-card.mjs'

const demands = (ok, code = 'invalid') => {
  if (!ok) throw Error(code)
}
const fingerprint = (ticket) => createHash('sha256').update(ticket).digest('hex')
const fresh = () => randomBytes(16).toString('hex')
const valid = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)
const exists = (p) => fs.lstatSync(p, { throwIfNoEntry: false })
function folder(p) {
  if (!exists(p)) fs.mkdirSync(p, { mode: 0o700 })
  inspect(p, true, true)
  return p
}
function replace(file, value) {
  const temp = join(dirname(file), fresh() + '.new')
  if (exists(file)) inspect(file, false, true)
  const data = JSON.stringify(value)
  demands(Buffer.byteLength(data) < 65536)
  fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx', flush: true })
  fs.renameSync(temp, file)
}
function read(file) {
  inspect(file, false, true)
  demands(exists(file).size <= 65536)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
const metadata = (path) => join(path, 'presence.json')
const kinds = ['closed', 'home', 'public']
function check(c) {
  demands(
    c?.format === 1 &&
      kinds.includes(c.scope) &&
      typeof c.enabled === 'boolean' &&
      presenceCard(c.card, { strict: true }) &&
      Array.isArray(c.links) &&
      c.links.length <= 7,
  )
  return c
}
function relation(a, b) {
  const claim = { kind: 'common-owner/1', pair: [a.key, b.key].sort(), nonce: fresh() }
  return [a, b]
    .sort((x, y) => (x.key < y.key ? -1 : 1))
    .map((x) => signed({ ...claim, key: x.key }, x.owner.privateKey))
}
export function linked(first, second) {
  if (!first || !second || first.key === second.key) return false
  try {
    const pair = [first.key, second.key].sort()
    return first.presence.links.some(
      (proof) =>
        Array.isArray(proof) &&
        proof.length === 2 &&
        proof.every(
          (p, i) =>
            p.key === pair[i] &&
            p.kind === 'common-owner/1' &&
            canonical(p.pair) === canonical(pair) &&
            valid(p.nonce) &&
            p.nonce === proof[0].nonce &&
            validSignature(p),
        ) &&
        second.presence.links.some((other) => canonical(other) === canonical(proof)),
    )
  } catch {
    return false
  }
}
export function projection(c) {
  const card = presenceCard(c.card, { strict: true })
  demands(card)
  return { ...card, ...(c.links.length ? { links: c.links } : {}) }
}
// Only a running presence process is started with this argument.
export function readPublicCard(dir) {
  const c = check(read(metadata(dirname(dir))))
  demands(!c.moved && (c.primary || (c.enabled && c.scope !== 'closed')))
  return projection(c)
}
// A fresh installation has one ordinary, unlisted presence. Older installations
// keep all files in place. The machine identity is private and never registered.
export function firstHome(dir, { ask, name, test }) {
  const marker = join(dir, 'primary.json'),
    parent = join(dir, 'presences')
  if (!exists(marker)) {
    if (exists(metadata(dir))) {
      const c = check(read(metadata(dir)))
      demands(c.primary && !c.moved && keyId(identity(join(dir, 'public')).privateKey) === c.key)
      return { path: dir, c }
    }
    if (
      name ||
      (test && !ask) ||
      ['.n0-public', 'node.xml', 'draft.xml', 'public', 'presences'].some((f) =>
        exists(join(dir, f)),
      )
    )
      return { path: dir }
    if (!exists(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    inspect(dir, true, true)
    const id = fresh(),
      path = join(folder(parent), id)
    fs.mkdirSync(path, { mode: 0o700 })
    const store = new Store(path)
    folder(join(path, 'avatars'))
    const key = keyId(identity(store.public).privateKey)
    replace(metadata(path), {
      format: 1,
      primary: true,
      enabled: false,
      scope: 'closed',
      key,
      card: { v: 1, home: 'me', topic: 'other', shows: [] },
      links: [],
    })
    replace(marker, { v: 1, id })
  }
  const { id, v } = read(marker)
  demands(valid(id) && v === 1)
  inspect(parent, true, true)
  const path = join(parent, id)
  inspect(path, true, true)
  const c = check(read(metadata(path)))
  demands(c.primary && !c.moved && keyId(identity(join(path, 'public')).privateKey) === c.key)
  const machine = keyId(identity(folder(join(dir, 'public'))).privateKey)
  demands(c.key !== machine)
  return { path, id, c, machine }
}

export function roster({
  dir,
  primary,
  uploads,
  allowHome,
  points,
  testing = false,
  port,
  hostKey,
  companyRequired = () => false,
  primaryKey = hostKey,
  attending = () => false,
  onChange = () => {},
  onStart = () => {},
  onLeave = () => {},
  setMain,
}) {
  const root = join(dir, 'presences'),
    inbox = join(dir, 'moves')
  const rows = new Map(),
    running = new Map()
  const receipts = join(inbox, 'receipts.json')
  function tickets() {
    folder(inbox)
    return (exists(receipts) ? read(receipts) : []).filter((v) => v.until > Date.now())
  }
  const mainID = primary?.id ?? 'main',
    choice = join(dir, 'traveller.json')
  // "rested" notes that the main presence was the traveller when it was closed.
  let busy = false,
    travelling = null,
    rested = false
  const parcel = (id) => join(inbox, id + '.csp'),
    draftParcel = (id) => parcel(id) + '.part'
  // Recovers from a program exit in the middle of a move. The "moving" flag remains until the file
  // is complete and has not been handed out: the presence stays here, closed. Without "moving" it
  // has left permanently; a missing file then proves nothing, because it may have been taken to the
  // other computer.
  function resume(id, path, c) {
    const part = draftParcel(id)
    if (!c.moving) {
      if (exists(part) && !exists(parcel(id))) {
        inspect(part, false, true)
        fs.renameSync(part, parcel(id))
      }
      return c
    }
    if (exists(part)) {
      inspect(part, false, true)
      fs.unlinkSync(part)
    }
    const { moved, moving, ...kept } = c
    const next = check({ ...kept, enabled: false, scope: 'closed' })
    replace(metadata(path), next)
    return next
  }
  if (exists(choice)) {
    try {
      const t = read(choice)
      travelling = t.v === 1 && (t.id === null || valid(t.id)) ? t.id : 'anonymous'
      rested = t.v === 1 && t.id === 'anonymous' && t.rested === true
    } catch {
      travelling = 'anonymous'
    }
  }
  function select(id, rest = false) {
    if (id === travelling) return
    const old = travelling
    // Detach first. A failed disk write must never pick the other identity.
    travelling = 'anonymous'
    rested = false
    onLeave(old, running.get(old))
    replace(choice, { v: 1, id, ...(rest ? { rested: true } : {}) })
    rested = rest
    travelling = id
    attendance()
  }
  // Only for the owner's own step from closed to visible. A restart or the failure of another
  // presence never leads here. With other presences the note must say that it was this one.
  function reopened() {
    if (travelling === 'anonymous' && (rested || !rows.size)) select(null)
  }
  const route = (scope) => {
    if (scope === 'home') return allowHome()
    if (scope === 'public' && points)
      try {
        return readPoints(points).length > 0
      } catch {}
    return false
  }
  const primaryScope = () =>
    primary.c?.managed
      ? primary.c.scope
      : route('public')
        ? 'public'
        : allowHome()
          ? 'home'
          : 'closed'
  const mainActive = () => primary.store.online && route(primaryScope())
  function load(id) {
    const path = join(root, id)
    inspect(path, true, true)
    let c = check(read(metadata(path)))
    if (c.moved) c = resume(id, path, c)
    if (c.moved || c.primary) return
    demands(rows.size + (primary?.id ? 1 : 0) < 8, 'full')
    const store = new Store(path),
      owner = identity(store.public)
    const key = keyId(owner.privateKey)
    demands(key === c.key && ![...rows.values()].some((e) => e.key === key), 'duplicate')
    store.operator.requireIf(() => companyRequired(key))
    rows.set(id, { id, path, c, key, owner, store, figures: avatars(path) })
  }
  if (exists(root)) {
    inspect(root, true, true)
    for (const id of fs.readdirSync(root))
      if (valid(id)) {
        try {
          load(id)
        } catch {
          console.error('A presence is unavailable. Original files retained.')
        }
      }
  }
  const mainRow = () => {
    if (!primary?.store) return []
    const { c, store } = primary,
      key = c?.key ?? primaryKey()
    return [
      {
        id: mainID,
        primary: true,
        key: key ?? null,
        address: key ? addressOf(key) : null,
        title: store.saved ? parse(store.saved, { strict: false }).attrs.name : '',
        card: presenceCard(c?.card ?? { v: 1, home: 'me', topic: 'other', shows: [] }),
        enabled: store.online,
        running: mainActive(),
        scope: store.online ? primaryScope() : 'closed',
        figure: avatars(primary.path).list(),
        links: [],
      },
    ]
  }
  const view = () => ({
    version: 1,
    travelling,
    topics,
    entries: mainRow().concat(
      [...rows.values()].map(({ id, c, store, key, figures }) => ({
        id,
        key,
        address: addressOf(key),
        title: parse(store.saved, { strict: false }).attrs.name,
        card: presenceCard(c.card),
        scope: c.scope,
        enabled: c.enabled,
        running: !!running.get(id)?.ready,
        figure: figures.list(),
        links: [...rows.values()]
          .filter((r) => linked({ key, presence: c }, { key: r.key, presence: r.c }))
          .map((r) => r.id),
      })),
    ),
  })
  const get = (id) => {
    demands(rows.has(id), 'missing')
    return rows.get(id)
  }
  const save = (r) => replace(metadata(r.path), check(r.c))
  const notify = () => onChange(view())
  async function stop(r) {
    const item = running.get(r.id)
    if (!item) return
    if (travelling === r.id) select('anonymous')
    const { proc } = item
    if (proc.exitCode === null && proc.signalCode === null) {
      const ended = once(proc, 'exit')
      proc.stdin.end()
      const timer = setTimeout(() => proc.kill(), 2500)
      try {
        await ended
      } finally {
        clearTimeout(timer)
      }
    }
    running.delete(r.id)
  }
  async function start(r) {
    if (running.has(r.id) || !r.c.enabled || r.c.scope === 'closed' || r.c.moved) return
    if (r.store.operator.enforce() || !r.store.online) return
    if (!route(r.c.scope)) return
    const remote = r.c.scope === 'public'
    const slot = [...Array(8).keys()].find((k) => ![...running.values()].some((x) => x.slot === k))
    demands(Number.isInteger(slot))
    const [exe, ...cmd] = command('core'),
      test = testing && process.env.N0_TEST_UDP
    const listen = test ? port + 3 + slot * 2 : 0
    if (test) demands(listen >= 17000 && listen <= 17997)
    const args = [
      ...cmd,
      '--name',
      'presence',
      '--dir',
      r.store.public,
      '--presence',
      '--port',
      String(listen),
    ]
    if (remote) args.push('--points', points)
    const env = { ...process.env, N0_CHILD: '1', ...(remote ? { N0_ONLY: 'alone' } : {}) }
    if (test) env.N0_ONLY = remote ? 'alone' : 'loopback'
    const proc = spawn(exe, args, {
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    })
    uploads?.attach(proc)
    const item = { proc, slot, ready: false }
    running.set(r.id, item)
    proc.stderr.resume()
    proc.once('exit', () => {
      if (running.get(r.id) !== item) return
      if (travelling === r.id) select('anonymous')
      running.delete(r.id)
      notify()
    })
    const ready = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 7000)
      const done = (value) => {
        clearTimeout(timer)
        resolve(value)
      }
      proc.once('error', () => done(false))
      proc.once('exit', () => done(false))
      proc.stdout.once('data', (d) => {
        try {
          item.port = JSON.parse(String(d).split('\n')[0]).port
        } catch {}
        done(
          Number.isInteger(item.port) &&
            item.port > 0 &&
            item.port < 65536 &&
            (!listen || item.port === listen),
        )
      })
    })
    if (!ready) {
      if (proc.pid) await stop(r)
      running.delete(r.id)
      throw Error('offline')
    }
    onStart(r, item)
    item.ready = true
    attendance()
  }
  function attendance() {
    for (const [id, { proc }] of running)
      if (proc.connected)
        proc.send({ type: 'here', here: attending() && id === travelling }, () => {})
  }
  async function restart({ publicOnly = false } = {}) {
    for (const r of rows.values()) {
      if (publicOnly && r.c.scope !== 'public') continue
      await stop(r)
      try {
        await start(r)
      } catch {
        console.error('Presence offline')
      }
    }
    if (travelling && travelling !== 'anonymous' && !running.get(travelling)?.ready)
      select('anonymous')
    notify()
  }
  function create(b) {
    demands(rows.size + 1 < 8, 'full')
    const id = fresh(),
      path = join(folder(root), id)
    const card = b.card ?? { v: 1, home: 'me', topic: 'other', shows: [] }
    demands(presenceCard(card, { strict: true }))
    const tree = parse(String(b.text ?? ''))
    demands(tree.attrs.name?.trim())
    fs.mkdirSync(path, { mode: 0o700 })
    const store = new Store(path)
    store.save(write(tree), false)
    folder(join(path, 'avatars'))
    const key = keyId(identity(store.public).privateKey)
    replace(metadata(path), { format: 1, key, card, enabled: false, scope: 'closed', links: [] })
    load(id)
    return { created: id, ...view() }
  }
  async function change(b) {
    demands(b && typeof b === 'object')
    if (b.action === 'create') return create(b)
    if (b.action === 'travel') {
      demands(
        b.id === null ? mainActive() : get(b.id).c.enabled && running.get(b.id)?.ready,
        'offline',
      )
      select(b.id)
      return view()
    }
    if (b.action === 'receive') {
      const issued = tickets()
      demands(rows.size + 1 < 8 && issued.length < 8 && hostKey(), 'full')
      folder(inbox)
      const ticket = randomBytes(24).toString('base64url')
      replace(receipts, [...issued, { hash: fingerprint(ticket), until: Date.now() + 86400000 }])
      return { ticket, folder: inbox, recipient: hostKey() }
    }
    if (b.action === 'import') {
      demands(typeof b.ticket === 'string' && b.ticket.length === 32)
      const issued = tickets()
      demands(
        issued.some((r) => r.hash === fingerprint(b.ticket)) &&
          valid(b.id) &&
          !rows.has(b.id) &&
          rows.size + 1 < 8,
        'missing',
      )
      const base = folder(root),
        stage = join(base, 'incoming-' + fresh())
      const file = join(folder(inbox), b.id + '.csp')
      await transfer('restore', stage, file, Buffer.from(hostKey() + ':' + b.ticket))
      const c = check(read(metadata(stage)))
      demands(c.moved === b.id && c.key === keyId(identity(join(stage, 'public')).privateKey))
      demands(![...rows.values()].some((x) => x.key === c.key), 'duplicate')
      c.enabled = false
      c.scope = 'closed'
      c.links = []
      delete c.moved
      delete c.moving
      replace(metadata(stage), c)
      replace(
        receipts,
        issued.filter((v) => v.hash !== fingerprint(b.ticket)),
      )
      fs.renameSync(stage, join(base, b.id))
      load(b.id)
      return view()
    }
    if (b.action === 'set' && (b.id === mainID || b.id === null)) {
      demands(setMain && primary?.store && primaryKey(), 'offline')
      const c = primary.c ?? {
        format: 1,
        primary: true,
        key: primaryKey(),
        links: [],
        card: { v: 1, home: 'me', topic: 'other', shows: [] },
      }
      const next = check({
        ...c,
        managed: true,
        scope: b.scope ?? primaryScope(),
        enabled: b.enabled ?? primary.store.online,
        card: b.card ? { ...c.card, ...b.card } : c.card,
      })
      demands(!next.enabled || route(next.scope), 'offline')
      const { store } = primary
      const text = store.saved,
        pending = store.draft
      demands(!next.enabled || (text && parse(text).attrs.name?.trim()))
      // The old core is stopped before changing either the signed card or scope.
      const opens = !primary.store.online && next.enabled
      if (travelling === null && !next.enabled) select('anonymous', true)
      await setMain(() => {
        replace(metadata(primary.path), next)
        primary.c = next
        if (text && store.online !== next.enabled) {
          store.save(text, next.enabled)
          if (pending !== null) store.setDraft(pending)
        }
      })
      if (opens && primary.store.online) reopened()
      return view()
    }
    const r = get(b.id)
    if (b.action === 'read')
      return { text: r.store.saved, draft: r.store.draft, files: r.store.files.list() }
    if (b.action === 'link' || b.action === 'unlink') {
      const other = get(b.other)
      demands(other.id !== r.id)
      const proof = b.action === 'link' ? relation(r, other) : null
      for (const row of [r, other]) {
        const peer = row === r ? other : r
        const links = row.c.links.filter((p) => !p[0].pair.includes(peer.key))
        if (proof) links.push(proof)
        demands(Buffer.byteLength(canonical(projection({ ...row.c, links }))) <= 3000, 'size')
      }
      for (const row of [r, other]) {
        await stop(row)
        const peer = row === r ? other : r
        row.c.links = row.c.links.filter((p) => !p[0].pair.includes(peer.key))
        if (proof) row.c.links.push(proof)
        save(row)
        await start(row)
      }
    } else if (b.action === 'move') {
      demands(
        typeof b.recipient === 'string' &&
          /^ed25519:[A-Za-z0-9_-]{43}$/.test(b.recipient) &&
          b.recipient !== hostKey(),
      )
      demands(typeof b.ticket === 'string' && /^[A-Za-z0-9_-]{32}$/.test(b.ticket))
      demands(!r.c.links.length, 'unlink')
      folder(inbox)
      const file = parcel(r.id),
        part = draftParcel(r.id)
      demands(!exists(file) && !exists(part))
      await stop(r)
      // Order: close the presence, write the whole file under another name, record that it is gone,
      // and only then give the file the name under which it can be imported. resume() covers every
      // gap between these steps.
      r.c.enabled = false
      r.c.scope = 'closed'
      r.c.moved = r.id
      r.c.moving = true
      save(r)
      try {
        await transfer('backup', r.path, part, Buffer.from(b.recipient + ':' + b.ticket))
        replace(metadata(r.path), check((({ moving, ...c }) => c)(r.c)))
      } catch (err) {
        fs.rmSync(part, { force: true })
        delete r.c.moved
        delete r.c.moving
        save(r)
        throw err
      }
      rows.delete(r.id)
      fs.renameSync(part, file)
      return { file, ...view() }
    } else if (b.action === 'draft') r.store.change(String(b.text))
    else if (b.action === 'avatar') {
      r.figures.save('mine', b.text)
      r.figures.activate('mine')
      running.get(r.id)?.actor?.conversation.modelChanged()
    } else if (b.action === 'file') {
      demands(typeof b.bytes === 'string' && b.bytes.length <= 4000000)
      r.store.files.add(String(b.name), Buffer.from(b.bytes, 'base64'))
    } else if (b.action === 'set') {
      const updated = b.card ? { ...r.c.card, ...b.card } : r.c.card
      const next = check({
        ...r.c,
        card: updated,
        scope: b.scope ?? r.c.scope,
        enabled: b.enabled ?? r.c.enabled,
      })
      demands(!next.enabled || route(next.scope), 'offline')
      const text = String(b.text ?? r.store.saved)
      demands(parse(text).attrs.name?.trim())
      await stop(r)
      const pending = b.text === undefined ? r.store.draft : null
      r.store.save(text, next.enabled)
      if (pending !== null) r.store.setDraft(pending)
      r.c = next
      save(r)
      await start(r)
    } else throw Error('unknown')
    return view()
  }
  async function execute(b) {
    demands(!busy, 'busy')
    busy = true
    try {
      return await change(b)
    } finally {
      busy = false
      notify()
    }
  }
  async function http(req, end, body, owner) {
    const reply = (status, data) =>
      end(status, JSON.stringify(data), 'application/json', 'no-store')
    if (
      !owner ||
      req.headers['sec-fetch-site'] === 'cross-site' ||
      !['localhost', '127.0.0.1', '[::1]'].some((h) => req.headers.host === h + ':' + port)
    )
      return reply(403, {})
    if (req.method === 'GET') return reply(200, view())
    if (
      req.method !== 'POST' ||
      req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['content-type']?.split(';')[0] !== 'application/json'
    )
      return reply(403, {})
    try {
      return reply(200, await execute(await body(req, 4100000)))
    } catch (e) {
      return reply(422, {
        error: ['busy', 'missing', 'full', 'offline', 'duplicate', 'unlink', 'size'].includes(
          e.message,
        )
          ? e.message
          : 'invalid',
      })
    }
  }
  function names(id, main) {
    const keys = [...rows.values()].map((e) => e.key)
    if (main?.key) keys.push(main.key)
    const target = id ?? travelling
    if (target == null || target === mainID) return main?.key ? { ...main, keys } : null
    const r = rows.get(target),
      child = running.get(target)
    return r && child?.ready
      ? { dir: r.path, core: child.proc, key: r.key, keys, operator: r.store.operator }
      : null
  }
  function enforceOperators() {
    for (const r of rows.values())
      if (r.store.operator.enforce()) {
        if (travelling === r.id) select('anonymous')
        stop(r).then(notify, () => {})
      }
  }
  return {
    http,
    execute,
    view,
    restart,
    attendance,
    names,
    enforceOperators,
    mainActive,
    canReach: () => route(primaryScope()),
    actorPort: (main) => (travelling === null ? main : running.get(travelling)?.port),
    hidden: (k) => !!k && (primaryKey() === k || [...rows.values()].some((r) => r.key === k)),
    actor: (main) => (travelling === null ? main : running.get(travelling)?.actor),
    primaryClosed() {
      if (travelling === null) {
        select('anonymous', true)
        notify()
      }
    },
    primaryOpened() {
      reopened()
      notify()
    },
    active: () => travelling,
    close() {
      for (const { proc } of running.values()) proc.kill()
    },
  }
}
