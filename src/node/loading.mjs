// Public descriptions and their files. No directory, host or file path is ever
// taken from a visitor. A cache entry is useful only with a current signed card.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { digest } from './net/hash.mjs'
import { inspect } from './store.mjs'
import { LIMIT, parse, write, visible, survey } from '../viewer/lang.mjs'

const fileName = /^[0-9a-f]{40}\.(png|jpg|webp|glb)$/
const description = /^blake3:[0-9a-f]{64}$/
const stored = (name) => fileName.test(name) || /^[0-9a-f]{64}\.xml$/.test(name)
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
const regular = (s) => s?.isFile() && s.nlink === 1
const maxFor = (name) =>
  name.endsWith('.xml') ? LIMIT.bytes : name.endsWith('.glb') ? LIMIT.model : LIMIT.image
const matches = (name, b) =>
  name.endsWith('.xml')
    ? digest(b) === 'blake3:' + name.slice(0, 64)
    : createHash('sha256').update(b).digest('hex').startsWith(name.slice(0, 40))

export function shelf(dir, { limit = 2_000_000_000 } = {}) {
  if (!path.isAbsolute(dir) || !Number.isSafeInteger(limit) || limit < 0)
    throw Error('Invalid cache')
  const root = path.join(dir, 'cache'),
    folder = path.join(root, 'visits')
  const items = new Map()
  let total = 0,
    scanned = false
  function forget(name, erase = false) {
    total -= items.get(name) ?? 0
    items.delete(name)
    if (erase) {
      const file = path.join(folder, name)
      if (regular(stat(file))) fs.unlinkSync(file)
    }
  }
  function mark(name, size) {
    forget(name)
    total += size
    items.set(name, size)
  }
  function trim() {
    while (total > limit || items.size > 80000) forget(items.keys().next().value, true)
  }
  function ready() {
    for (const p of [root, folder]) {
      if (!stat(p)) fs.mkdirSync(p, { mode: 0o700 })
      if (!stat(p)?.isDirectory()) throw Error('Unsafe cache directory')
    }
    if (!scanned) {
      const list = []
      for (const name of fs.readdirSync(folder)) {
        if (!stored(name)) continue
        const s = stat(path.join(folder, name))
        if (regular(s)) list.push({ name, at: s.mtimeMs, size: s.size })
      }
      list.sort((a, b) => a.at - b.at)
      for (const item of list) mark(item.name, item.size)
      trim()
      scanned = true
    }
  }
  function get(name) {
    if (!limit || !stored(name)) return null
    try {
      // Keep the cache absent until the first visit, even when a card changes.
      if (!stat(root)?.isDirectory() || !stat(folder)?.isDirectory()) return null
      ready()
      const file = path.join(folder, name),
        s = stat(file)
      if (!regular(s) || s.size > maxFor(name) || s.size > limit) return null
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
      try {
        const opened = fs.fstatSync(fd)
        if (
          !regular(opened) ||
          opened.ino !== s.ino ||
          opened.dev !== s.dev ||
          opened.size !== s.size
        )
          return null
        const bytes = Buffer.alloc(s.size)
        if (
          fs.readSync(fd, bytes) !== s.size ||
          fs.fstatSync(fd).size !== s.size ||
          !matches(name, bytes)
        )
          return null
        const now = new Date()
        try {
          fs.futimesSync(fd, now, now)
        } catch {}
        mark(name, s.size)
        return bytes
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      return null
    }
  }
  function put(name, bytes) {
    if (
      !limit ||
      !stored(name) ||
      !bytes?.length ||
      bytes.length > limit ||
      bytes.length > maxFor(name) ||
      !matches(name, bytes)
    )
      return
    try {
      ready()
      const file = path.join(folder, name),
        previous = stat(file)
      if (previous && !regular(previous)) return
      const next = path.join(folder, '.' + randomUUID() + '.tmp')
      fs.writeFileSync(next, bytes, { flag: 'wx', mode: 0o600 })
      try {
        fs.renameSync(next, file)
      } catch {
        fs.unlinkSync(next)
        return
      }
      mark(name, bytes.length)
      trim()
    } catch {} // No disk space or no write permission: still show the verified data.
  }
  function erase(name) {
    if (!stored(name)) return false
    try {
      if (!limit || !stat(root) || !stat(folder)) return true
      ready()
      forget(name, true)
      return !stat(path.join(folder, name))
    } catch {
      return false
    }
  }
  function clear() {
    try {
      if (!stat(root) || !stat(folder)) return true
      ready()
      // Include regular files left by any earlier version. Never follow links, recurse or touch
      // other stores.
      let ok = true
      for (const name of fs.readdirSync(folder)) if (stored(name) && !erase(name)) ok = false
      return ok
    } catch {
      return false
    }
  }
  return {
    get,
    put,
    clear,
    erase,
    get size() {
      return total
    },
  }
}

// A shared download has one abort signal per reader. A reader leaving the page neither strands a
// queued download nor cancels another visit.
export function transfers() {
  const jobs = new Map(),
    queue = []
  let active = 0
  function run() {
    while (active < 2 && queue.length) {
      const job = queue.shift()
      if (!job.readers.size) continue
      active++
      Promise.resolve()
        .then(() => job.start(job.abort.signal))
        .catch(() => null)
        .then((result) => {
          active--
          if (jobs.get(job.key) === job) jobs.delete(job.key)
          for (const done of job.readers) done(result)
          run()
        })
    }
  }
  return (key, signal, start) => {
    if (signal?.aborted || (!jobs.has(key) && jobs.size >= 128)) return Promise.resolve(null)
    let job = jobs.get(key)
    if (!job) {
      job = { key, start, readers: new Set(), abort: new AbortController() }
      jobs.set(key, job)
      queue.push(job)
    }
    return new Promise((resolve) => {
      const done = (result) => {
        job.readers.delete(done)
        signal?.removeEventListener('abort', cancel)
        resolve(result)
      }
      function cancel() {
        done(null)
        if (!job.readers.size) {
          job.abort.abort()
          jobs.delete(key)
          const i = queue.indexOf(job)
          if (i >= 0) queue.splice(i, 1)
        }
      }
      signal?.addEventListener('abort', cancel, { once: true })
      job.readers.add(done)
      run()
    })
  }
}

async function download(route, signal, max) {
  return new Promise((resolve) => {
    const req = http.get({ timeout: 12000, ...route, signal }, async (res) => {
      if (res.statusCode !== 200) {
        res.destroy()
        return resolve(null)
      }
      const parts = []
      let size = 0
      try {
        for await (const part of res) {
          size += part.length
          if (size > max) {
            res.destroy()
            return resolve(null)
          }
          parts.push(part)
        }
        resolve(Buffer.concat(parts))
      } catch {
        resolve(null)
      }
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
  })
}
function unpackSizes(files, encoded) {
  const values = {}
  if (
    !files?.size ||
    files.size > LIMIT.files ||
    typeof encoded !== 'string' ||
    encoded.length !== 4 * files.size ||
    !/^[a-zA-Z0-9_-]+$/.test(encoded)
  )
    return values
  const bytes = Buffer.from(encoded, 'base64url')
  let offset = 0
  for (const name of [...files].sort()) {
    const size = bytes.readUIntBE(offset, 3)
    if (fileName.test(name) && size > 0 && size <= maxFor(name)) values[name] = size
    offset += 3
  }
  return values
}

export function visits({ dir, door, nodes, watch = () => {}, read = download, limit }) {
  const cache = shelf(dir, { limit }),
    schedule = transfers()
  // Cache only on disk. Two bounded transfers can be active, with no retained file buffers in RAM.
  // Stop serving the old list immediately. A replacement has a short window to reclaim unchanged
  // hashes.
  const replaced = new Map()
  let generation = 0
  function retire(key, keep) {
    const row = replaced.get(key)
    if (!row) return
    clearTimeout(row.timer)
    replaced.delete(key)
    for (const file of row.files) if (!keep?.has(file)) cache.erase(file)
  }
  function drop(node, changing = false) {
    if (!node || node.own) return
    const { key, hash } = node
    if (!changing) retire(key)
    let files = node.files
    node.files = null
    node.fileBytes = null
    if (description.test(hash)) {
      const name = hash.slice(7) + '.xml'
      if (!files) {
        const bytes = cache.get(name)
        if (bytes)
          try {
            files = survey(visible(parse(bytes.toString(), { strict: false }))).files
          } catch {}
      }
      cache.erase(name)
    }
    if (!files?.size) return
    if (!changing) {
      for (const name of files) cache.erase(name)
      return
    }
    retire(key)
    if (replaced.size >= 64) retire(replaced.keys().next().value)
    const timer = setTimeout(() => retire(key), 30000)
    timer.unref?.()
    replaced.set(key, { files, timer })
  }
  function clear() {
    generation++
    for (const { timer } of replaced.values()) clearTimeout(timer)
    replaced.clear()
    return cache.clear()
  }
  async function load(node, name, signal, check) {
    const version = generation,
      hash = node.hash
    const fetch = async (abort) => {
      const cached = cache.get(name)
      const route = name.endsWith('.xml') ? '/space' : '/files/' + name
      const data =
        cached ??
        (node.away
          ? null
          : await read(
              { ...door(node, route), ...(!node.via && { headers: { 'X-Node-Visitor': '1' } }) },
              abort,
              maxFor(name),
            ))
      if (!data || abort.aborted || data.length > maxFor(name) || !matches(name, data)) return null
      const value = check(data)
      if (nodes.get(node.key) !== node || node.hash !== hash || generation !== version) return null
      if (!cached && value) cache.put(name, data)
      return value
    }
    return schedule(version + '/' + name, signal, fetch)
  }
  async function describe(node, signal) {
    const hash = node?.hash
    if (!description.test(hash) || node.own || signal?.aborted) return null
    const text = await load(node, hash.slice(7) + '.xml', signal, (bytes) =>
      write(
        visible(parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { strict: false })),
      ),
    )
    if (!text || signal?.aborted || nodes.get(node.key) !== node || node.hash !== hash) return null
    node.files = survey(parse(text, { strict: false })).files
    retire(node.key, node.files)
    node.fileBytes = unpackSizes(node.files, node.sizes)
    watch(node)
    return text
  }
  async function file(node, name, signal) {
    if (!fileName.test(name) || !node?.files?.has(name)) return null
    const data = await load(node, name, signal, (bytes) => inspect(name, bytes).bytes)
    return nodes.get(node.key) === node && node.files?.has(name) ? data : null
  }
  return { describe, file, drop, clear }
}

// The neighbourhood is a bounded window around a card on the address ring.
// Home and topic take precedence. Show cards are never counted as new people.
export const NEIGHBOURS = 48
export function neighbourhood(items, { focus = '', target = '', space = '', online = false } = {}) {
  const counts = Object.create(null),
    topics = Object.create(null)
  const rows = []
  let own, destination, centre
  for (const n of items) {
    if (n.own) {
      if (!online) continue
      own = n
    }
    const p = n.presence
    if (p && !n.away) {
      // Away nodes stay visible but are not counted.
      counts[p.home] = (counts[p.home] ?? 0) + 1
      const group = (topics[p.home] ??= Object.create(null))
      group[p.topic] = (group[p.topic] ?? 0) + 1
    }
    if (n.address === target || n.key === target) destination = n
    if (n.address === focus || n.key === focus) centre = n
    rows.push(n)
  }
  const filter = !['central', 'earth', 'web'].includes(space) && counts[space] >= 12
  const allowed = (n) =>
    !filter || n.presence?.home === space || n.presence?.shows.some((s) => s.space === space)
  const candidates = rows.filter(allowed)
  centre = centre ?? destination ?? own
  const selected = new Set([own, destination, centre].filter(Boolean))
  if (candidates.length + selected.size <= NEIGHBOURS) for (const n of candidates) selected.add(n)
  else {
    candidates.sort((a, b) => (a.address === b.address ? 0 : a.address < b.address ? -1 : 1))
    const anchor = Math.max(
      0,
      candidates.findIndex((n) => n.address >= (centre?.address ?? '')),
    )
    const home = centre?.presence?.home,
      topic = centre?.presence?.topic
    const rank = (n) =>
      (n.away ? 3 : 0) +
      (!home || n.presence?.home === home ? (n.presence?.topic === topic ? 0 : 1) : 2)
    for (let pass = 0; pass < 6 && selected.size < NEIGHBOURS; pass++) {
      for (let i = 0; i < candidates.length && selected.size < NEIGHBOURS; i++) {
        const d = i % 2 ? -(i + 1) / 2 : i / 2
        const n = candidates[(anchor + d + candidates.length) % candidates.length]
        if (rank(n) === pass) selected.add(n)
      }
    }
  }
  return { nodes: [...selected], counts, topics }
}
