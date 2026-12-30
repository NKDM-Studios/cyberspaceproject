// Public, signed records only. An absent trust anchor disables the book.
// The list of replication partners is owner-controlled. No discovery, redirects
// or lookups of third-party hosts supplied in names, evidence or signed records.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { endpoint } from '../csns/wire.mjs'
import { keyPattern, addressOf } from '../csns/cards.mjs'
import { readPoints } from '../points.mjs'
import { normalizeName, parseAddress } from './address.mjs'
import { verifyAreas } from './areas.mjs'
import { Book } from './book.mjs'
import { digest } from './proof.mjs'

const max = 524288
const read = (file, limit = max) => {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit)
    throw Error('Invalid public book file')
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
const save = (file, data) => {
  const next = file + '.' + randomUUID()
  fs.writeFileSync(next, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600, flush: true })
  fs.renameSync(next, file)
}
// One fixed write-ahead file. If replacing entries.json was interrupted,
// verify that file on restart and finish the replacement. Never silently
// fall back to an older copy after a return. The small checkpoint contains
// only signed-header digests, no openings.
function storage(dir) {
  const ledger = join(dir, 'entries.json'),
    pending = join(dir, 'entries.pending')
  const guard = join(dir, 'erasure.json'),
    limit = 128 * 1024 * 1024
  const pin = (stamp) => ({ seq: stamp.seq, hash: digest(stamp) })
  const marks = (snapshot) =>
    Array.isArray(snapshot)
      ? snapshot
          .filter((e) => e.body.request.op === 'release')
          .slice(-1)
          .map((e) => pin(e.stamp))
      : snapshot.pins.map(pin)
  let checkpoint = read(guard)
  function load(book) {
    const recovering = fs.existsSync(pending)
    const snapshot = read(recovering ? pending : ledger, limit)
    if (!snapshot && (recovering || checkpoint)) throw Error('Missing current name snapshot')
    book.load(snapshot ?? [])
    const current = marks(snapshot ?? [])
    if (checkpoint && JSON.stringify(current) !== JSON.stringify(checkpoint))
      throw Error('Stale name snapshot')
    if (recovering) fs.renameSync(pending, ledger)
  }
  function write(book) {
    const snapshot = book.snapshot(),
      next = marks(snapshot)
    if (next.length && JSON.stringify(next) !== JSON.stringify(checkpoint)) {
      save(guard, next)
      checkpoint = next
    }
    // Nothing copied or renamed aside retains the retired spelling.
    fs.writeFileSync(pending, JSON.stringify(snapshot) + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.renameSync(pending, ledger)
  }
  return {
    load,
    write,
    exists: () => !!checkpoint || fs.existsSync(ledger) || fs.existsSync(pending),
  }
}
async function get(url, path) {
  const origin = endpoint(url)
  if (process.env.N0_TEST_UDP && !/^http:\/\/127\.0\.0\.1:17\d{3}$/.test(origin))
    throw Error('Not a local test')
  const r = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(3000) })
  if (!r.ok) {
    await r.body?.cancel()
    throw Error('No name service')
  }
  const chunks = []
  let bytes = 0
  for await (const part of r.body) {
    if ((bytes += part.length) > max) throw Error('Reply too long')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export async function replica({
  dir,
  authority,
  sources = () => [],
  notify = () => {},
  period = 30000,
}) {
  if (!authority || !dir || typeof authority !== 'string' || !keyPattern.test(authority))
    throw Error('Missing public trust anchor')
  fs.mkdirSync(dir, { recursive: true })
  const list = join(dir, 'areas.json'),
    ledger = storage(dir),
    stopFile = join(dir, 'conflict.json')
  let document = read(list),
    rows,
    book,
    pending,
    status = 'empty',
    conflict = !!read(stopFile),
    stopped = false
  if (document) {
    rows = await verifyAreas(document, authority)
    book = new Book(rows)
    ledger.load(book)
    status = book.partial ? 'proof' : 'local'
  } else if (ledger.exists()) throw Error('Missing signed areas')
  const state = () => ({
    status: conflict ? 'conflict' : status,
    head: book?.head() ?? null,
    revision: document?.seq ?? 0,
  })
  function freeze() {
    if (!conflict) {
      conflict = true
      save(stopFile, { status: 'conflict', local: book?.head() ?? null })
      notify(state())
    }
    throw Error('Conflicting name histories')
  }
  async function accept(next) {
    const nextRows = await verifyAreas(next, authority)
    if (document) {
      if (next.seq < document.seq) return false
      if (next.seq === document.seq) return next.sig === document.sig || freeze()
      // New areas may be added. Changing an old issuer needs an explicit
      // migration of its history. Never reinterpret old entries silently.
      if (
        rows.some((a) => {
          const row = nextRows.find((r) => r.id === a.id)
          return !row || row.key !== a.key || row.days !== a.days || row.proof !== a.proof
        })
      )
        freeze()
      await verifyAreas(next, authority, document)
    }
    const candidate = new Book(nextRows)
    if (book) candidate.load(book.snapshot())
    save(list, next)
    rows = nextRows
    document = next
    book = candidate
    return true
  }
  function serve(url) {
    if (conflict) return { type: 'conflict', head: book?.head() ?? null }
    if (!book) return null
    if (url.pathname === '/names/areas') return document
    if (!book.complete || book.partial) return null
    if (!['/names/delta', '/names/visit'].includes(url.pathname)) return null
    const params = url.searchParams
    const seq = Number(params.get('seq')),
      hash = params.get('hash') ?? ''
    if (!Number.isSafeInteger(seq) || seq < 0 || hash.length > 128) throw Error('Invalid cursor')
    const area = params.get('area') ?? undefined,
      name = params.get('name') ?? undefined
    if (
      area !== undefined &&
      (!rows.some((a) => a.id === area && a.open) || normalizeName(name) !== name)
    )
      throw Error('Invalid target')
    if (url.pathname === '/names/visit') {
      if (!area) throw Error('Missing target')
      return book.proof(area, name, { seq, hash })
    }
    return book.delta({ seq, hash }, area, name, 64)
  }
  async function pull(target) {
    let count = 0,
      answer
    for (const source of sources().slice(0, 12)) {
      if (stopped || conflict) break
      try {
        const doc = await get(source.url, '/names/areas')
        if (stopped || !(await accept(doc))) continue
        for (let i = 0; i < 32 && !stopped; i++) {
          const query = new URLSearchParams(book.head(target?.area))
          if (target) {
            query.set('area', target.area)
            query.set('name', target.name)
          }
          const packet = await get(source.url, '/names/delta?' + query)
          if (stopped) break
          if (packet.type === 'conflict') {
            book.apply(packet, Date.now(), target?.area, target?.name)
            break
          }
          if (packet.type === 'behind') {
            // A lagging mirror can also have a different prefix. Ask for the
            // signed entry at its tip. A claim alone cannot lock the book.
            const seq = packet.head?.seq
            if (Number.isSafeInteger(seq) && seq > 0 && seq < book.size) {
              const last = book.dump()[seq - 1].stamp
              const prefix = new URLSearchParams({ seq: seq - 1, hash: last.prev })
              const sample = await get(source.url, '/names/delta?' + prefix)
              if (['delta', 'conflict'].includes(sample.type)) book.apply(sample)
            }
            break
          }
          if (packet.type === 'lookup') {
            if (book.observe(packet)) {
              ledger.write(book)
              notify(state())
            }
            status = 'proof'
            break
          }
          if (!['proof', 'delta'].includes(packet.type)) throw Error('Unknown response')
          const before = book.head()
          const value = book.apply(packet, Date.now(), target?.area, target?.name)
          if (packet.type === 'proof') {
            if (!target) throw Error('Unexpected proof')
            answer = value
            ledger.write(book)
            status = 'proof'
            break
          }
          if (book.head().seq !== before.seq) {
            count++
            if (book.complete && packet.entries.some((e) => e.body.request.op === 'release'))
              ledger.write(book)
          }
          status = packet.more ? 'catching-up' : 'ready'
          if (!packet.more || book.head().seq === before.seq) break
        }
      } catch (e) {
        if (!conflict && book?.conflicts?.length) freeze()
        if (!conflict && status !== 'ready' && status !== 'proof')
          status = book ? 'local' : 'offline'
      }
    }
    if (count && !conflict && book.complete) {
      ledger.write(book)
      notify(state())
    }
    if (!answer && target && status === 'proof' && book) {
      const current = book.lookup(target.area, target.name)
      if (current.status !== 'unknown') answer = current
    }
    return answer
  }
  function sync(target) {
    if (stopped || conflict) return Promise.resolve()
    if (pending) return pending.then(() => (target ? sync(target) : undefined))
    pending = pull(target)
      .catch(() => {
        status = 'unavailable'
      })
      .finally(() => {
        pending = null
      })
    return pending
  }
  async function resolve(input) {
    if (!book && !conflict) await sync()
    if (conflict) return { status: 'conflict' }
    if (!book) return { status: 'unavailable' }
    const a = parseAddress(input, rows)
    if (a?.kind !== 'name' || a.area === 'home' || !rows.some((r) => r.id === a.area && r.open))
      return { status: 'invalid' }
    const found = status === 'proof' ? await sync(a) : book.lookup(a.area, a.name)
    if (conflict) return { status: 'conflict' }
    if (!found || (status === 'catching-up' && found.status === 'free'))
      return { status: 'unavailable' }
    if (!['active', 'warning'].includes(found.status)) return { status: found.status }
    return {
      status: found.status,
      name: found.name,
      address: addressOf(found.owner),
      key: found.owner,
      since: found.since,
      until: found.until,
      room: a.room,
    }
  }
  function acceptGrant(packet, area, name) {
    if (conflict || !book || !['delta', 'proof', 'behind', 'conflict'].includes(packet?.type))
      throw Error('Unavailable')
    try {
      const answer = book.apply(packet, Date.now(), area, name)
      if (book.complete) ledger.write(book)
      status = packet.type === 'proof' ? 'proof' : packet.more ? 'catching-up' : 'ready'
      notify(state())
      return answer
    } catch (error) {
      if (book.conflicts.length && !conflict) freeze()
      throw error
    }
  }
  function directory(keys) {
    if (
      conflict ||
      !book ||
      !Array.isArray(keys) ||
      keys.length > 512 ||
      !keys.every((k) => typeof k === 'string' && keyPattern.test(k))
    )
      return { status: conflict ? 'conflict' : 'unavailable', items: [], areas: [] }
    const items = []
    for (const key of new Set(keys)) {
      for (const row of book.owned(key, Date.now(), true)) {
        if (rows.some((a) => a.id === row.area && a.open))
          items.push({
            key,
            area: row.area,
            name: row.name,
            domain: row.domain,
            status: row.status,
            since: row.since,
            until: row.until,
          })
      }
    }
    return {
      status,
      items,
      areas: rows.filter((r) => r.open).map(({ id, labels, proof }) => ({ id, labels, proof })),
    }
  }
  function availability(input) {
    if (conflict || !book || ['proof', 'catching-up'].includes(status))
      return { status: conflict ? 'conflict' : 'unavailable' }
    const a = parseAddress(input, rows)
    if (a?.kind !== 'name' || a.room || !rows.some((r) => r.id === a.area && r.open))
      return { status: 'invalid' }
    return { status: book.lookup(a.area, a.name).status }
  }
  const timer = period ? setInterval(() => void sync(), period).unref() : null
  return {
    state,
    serve,
    sync,
    resolve,
    directory,
    availability,
    acceptGrant,
    get book() {
      return book
    },
    get rows() {
      return rows
    },
    stop() {
      stopped = true
      clearInterval(timer)
    },
  }
}

export async function programNames(dir, meeting, notify) {
  try {
    const anchor = read(join(dir, 'name-root.json'), 2048)
    if (!anchor) return null
    const r = await replica({
      dir: join(dir, 'names'),
      authority: anchor.authority,
      sources: () => readPoints(meeting),
      notify,
    })
    // This local count is outside the replicated book. A proof-only book drops
    // cached rows at restart, so retain slot numbers and deadlines, never names.
    const file = join(dir, 'name-quota.json')
    r.quota = (keys, released) => {
      const current = new Map(),
        now = Date.now(),
        book = r.book
      if (!book.complete) throw Error('Missing local name evidence')
      if (book.partial) {
        const saved = read(file, 65536)
        if (saved && (saved.v !== 1 || !Array.isArray(saved.slots)))
          throw Error('Invalid local name count')
        for (const row of saved?.slots ?? []) {
          if (keys.includes(row.owner) && (row.frozen || row.until > now))
            current.set(row.slot, row)
        }
      }
      for (const key of keys)
        for (const row of book.owned(key, now, true)) {
          const { slot, owner, spare, until, status } = row
          if (status === 'expired') current.delete(slot)
          else current.set(slot, { slot, owner, spare, until, frozen: status === 'frozen' })
        }
      if (released) current.delete(released)
      const slots = [...current.values()]
      save(file, { v: 1, slots })
      return slots
    }
    void r.sync()
    return r
  } catch {
    return {
      state: () => ({ status: 'invalid-copy' }),
      resolve: async () => ({ status: 'invalid-copy' }),
      stop() {},
    }
  }
}
