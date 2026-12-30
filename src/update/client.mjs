// Checks the publisher's mirror for a newer program, verifies every signature and hash and keeps
// the update ready. It installs nothing itself (see desktop.mjs). By default it only asks and
// reports the offer; the program is loaded on request, or by itself in the mode "auto". This build
// updates only the whole program: files for the viewer alone ("world") are skipped.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  atomic,
  bytes,
  check,
  CHUNK,
  LIFE,
  hash,
  positive,
  requireOk,
  safeName,
  sha,
  validName,
  validRequires,
  validRoot,
  validTrial,
  validVersions,
} from './pack.mjs'

// off: no requests. ask: read the signed list only. auto: also load a newer program.
export const modes = ['off', 'ask', 'auto']
const numbers = (text) => (/^\d+(?:\.\d+)*/.exec(text)?.[0] ?? '').split('.').map(Number)
// The reason why a release cannot be installed here, or an empty text.
export function unfit(requires, program, system = os.release()) {
  if (program < (requires?.program ?? 0)) return 'program'
  const wanted = numbers(requires?.system ?? ''),
    here = numbers(system)
  for (let i = 0; i < wanted.length; i++)
    if (wanted[i] !== (here[i] ?? 0)) return wanted[i] > (here[i] ?? 0) ? 'system' : ''
  return ''
}

// The address is part of the program, never taken from a message. It must be encrypted, or this
// computer itself for tests. No redirects.
export const origin = (url) => {
  requireOk(
    /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[\w.-]+)*$/i.test(url) ||
      /^http:\/\/127\.0\.0\.1:\d+(?:\/[\w.-]+)*$/.test(url),
    'mirror',
  )
  return url
}
async function fetchBounded(base, part, limit, signal) {
  const request = await fetch(origin(base) + '/' + part, {
    redirect: 'error',
    headers: { 'User-Agent': 'CyberspaceProject-Updater/1' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(limit < CHUNK ? 8000 : 90000)]),
  })
  requireOk(request.status === 200 && +request.headers.get('content-length') <= limit, 'mirror')
  const chunks = []
  let length = 0
  for await (const chunk of request.body) {
    length += chunk.length
    requireOk(length <= limit, 'size')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function validateFile(file) {
  requireOk(
    hash(file.hash) &&
      positive(file.bytes) &&
      file.bytes <= 256 * CHUNK &&
      Array.isArray(file.chunks) &&
      file.chunks.length === Math.ceil(file.bytes / CHUNK) &&
      file.chunks.every(hash),
    'file metadata',
  )
}
function validateManifest(m, root, now) {
  requireOk(
    m.root === root.n &&
      positive(m.expires) &&
      now < m.expires &&
      m.expires <= root.expires &&
      validVersions(m.versions) &&
      validName(m.name) &&
      validRequires(m.requires) &&
      Array.isArray(m.files) &&
      m.files.length <= 1024 &&
      typeof m.notes === 'string' &&
      m.notes.length <= 2000,
    'manifest',
  )
  let total = 0
  const names = new Set()
  for (const f of m.files) {
    validateFile(f)
    requireOk(safeName(f.name) && !names.has(f.name.toLowerCase()) && positive(f.min), 'resource')
    names.add(f.name.toLowerCase())
    total += f.bytes
  }
  requireOk(total <= 512 * CHUNK, 'world too large')
  if (m.binary) {
    validateFile(m.binary)
    requireOk(validTrial(m.binary.trial), 'unknown start check')
    requireOk(
      m.binary.platform === process.platform && m.binary.arch === process.arch,
      'wrong platform',
    )
  }
}
function verifyHead(raw, head, root, now, prior) {
  requireOk(
    hash(head.id) &&
      head.root === root.n &&
      root.expires > now &&
      positive(head.n) &&
      positive(head.issued) &&
      positive(head.expires) &&
      head.issued <= now + 120_000 &&
      head.expires > now &&
      head.expires > head.issued &&
      head.expires - head.issued <= LIFE,
    'expired',
  )
  requireOk(
    Number.isInteger(head.percent) &&
      head.percent >= 0 &&
      head.percent <= 100 &&
      typeof head.stop === 'boolean',
    'rollout',
  )
  if (prior)
    requireOk(head.n > prior.n || (head.n === prior.n && sha(raw) === prior.hash), 'rollback')
}
export const bucket = (number) =>
  parseInt(sha('cyberspace-rollout/' + number).slice(0, 8), 16) % 100

export class Client {
  constructor({
    dir,
    root,
    mirror,
    peer,
    versions,
    clock = Date.now,
    number,
    write = atomic,
    share = false,
    world = false,
  }) {
    requireOk(validVersions(versions) && path.isAbsolute(dir), 'configuration')
    this.versions = { ...versions }
    this.mirror = origin(mirror)
    this.peer = peer && origin(peer)
    this.clock = clock
    this.write = write
    this.dir = dir
    this.share = share
    this.world = world
    this.stateFile = path.join(dir, 'state.json')
    fs.mkdirSync(path.join(dir, 'objects'), { recursive: true, mode: 0o700 })
    if (share) fs.mkdirSync(path.join(dir, 'share', 'objects'), { recursive: true, mode: 0o700 })
    let kept
    try {
      kept = JSON.parse(fs.readFileSync(this.stateFile))
    } catch {
      // First run, or damaged: the signatures remain authoritative.
    }
    this.state = kept?.root
      ? kept
      : {
          root,
          number: number ?? randomUUID(),
          mode: 'ask',
          observed: 0,
          high: {},
          active: null,
          previous: null,
        }
    if (!kept?.root) this.save({})
    // a newer program shipped this root
    else if (root.n > kept.root.n) this.save({ root, pending: null })
    this.warning = ''
  }
  save(changes) {
    const next = { ...this.state, ...changes }
    this.write(this.stateFile, bytes(next))
    this.state = next
  }
  status() {
    const s = this.state
    const stale = s.mode !== 'off' && s.head && this.clock() >= s.head.expires
    return {
      versions: { ...this.versions, world: s.active?.version ?? this.versions.world },
      mode: s.mode,
      notes: s.notes || '',
      offer: s.offer ?? null,
      pending: s.pending?.version ?? null,
      loading: this.part ?? null,
      warning: stale ? 'old' : this.warning || s.recovery || s.notice || '',
      canRollback: !!(s.active || s.backup),
      halted: s.halted === true,
      checking: !!this.work,
    }
  }
  mode(value) {
    requireOk(modes.includes(value), 'option')
    this.save({ mode: value })
    if (value === 'off') this.controller?.abort()
  }
  background(period = 3600000) {
    const poll = () => {
      this.look().catch(() => {})
    }
    poll()
    const timer = setInterval(poll, period)
    timer.unref()
    return () => {
      clearInterval(timer)
      this.controller?.abort()
    }
  }
  // load: fetch a newer program now, whatever the mode is.
  look(load = false) {
    if (this.state.mode === 'off') return Promise.resolve('disabled')
    if (this.work)
      return load && !this.loads ? this.work.catch(() => {}).then(() => this.look(true)) : this.work
    this.loads = load || this.state.mode === 'auto'
    this.controller = new AbortController()
    this.work = this.refresh(this.controller.signal, this.loads)
      .catch((e) => {
        this.warning = e.code === 'ENOSPC' ? 'space' : e.name === 'AbortError' ? '' : 'doubt'
        throw e
      })
      .finally(() => {
        this.work = this.part = null
      })
    return this.work
  }
  async metadata(signal) {
    const get = (p, max = 64 * 1024) => fetchBounded(this.mirror, p, max, signal)
    const raw = await get('head.json')
    // Untrusted hint can cause at most sixteen sequential root requests.
    const wanted = JSON.parse(Buffer.from(JSON.parse(raw).payload, 'base64url')).root
    let root = this.state.root
    requireOk(positive(wanted) && wanted >= root.n && wanted <= root.n + 16, 'root rollback')
    while (root.n < wanted) {
      const both = await get('roots/' + (root.n + 1) + '.json')
      const next = check(both, 'root', root.root)
      check(both, 'root', next.root)
      requireOk(
        validRoot(next) &&
          next.n === root.n + 1 &&
          next.expires > this.clock() &&
          next.root !== root.root,
        'rotation',
      )
      // A revoked root may never be used again, even if the mirror breaks now.
      this.save({ root: next, pending: null })
      root = next
    }
    const now = this.clock(),
      head = check(raw, 'time', root.time)
    requireOk(now + 120000 >= this.state.observed, 'clock rollback')
    verifyHead(raw, head, root, now, this.state.head)
    const eligible = !head.stop && bucket(this.state.number) < head.percent
    const pending = eligible && this.state.pending?.id === head.id ? this.state.pending : null
    this.save({
      observed: Math.max(now, this.state.observed),
      head: { ...head, hash: sha(raw) },
      halted: head.stop,
      pending,
      ...(this.state.offer?.id !== head.id || !eligible ? { offer: null } : {}),
      notice: head.stop ? 'Die Verteilung wurde angehalten.' : '',
    })
    this.warning = ''
    if (!eligible) return head.stop ? 'stopped' : 'waiting'
    const content = await get('manifests/' + head.id, CHUNK)
    requireOk(sha(content) === head.id, 'snapshot hash')
    const manifest = check(content, 'release', root.release)
    validateManifest(manifest, root, this.clock())
    const { versions, files, binary } = manifest,
      h = this.state.high
    const worldHash = sha(bytes(files))
    requireOk(
      !h.world ||
        versions.world > h.world ||
        (versions.world === h.world && worldHash === h.worldHash),
      'world rollback',
    )
    if (binary)
      requireOk(
        !h.program ||
          versions.program > h.program ||
          (versions.program === h.program && binary.hash === h.binary),
        'program rollback',
      )
    const high = { ...h, world: versions.world, worldHash }
    if (binary) Object.assign(high, { program: versions.program, binary: binary.hash })
    this.save({ high })
    return { head, manifest }
  }
  cache(hash) {
    return path.join(this.dir, 'objects', hash)
  }
  async fetchFile(file, signal, world) {
    const digest = createHash('sha256')
    // The existing protocol reserves software delivery for the official
    // release path. Neighbours may supply signed world media, never code.
    const media = world && /\.(?:png|jpg|webp|glb|ogg|wav|woff2)$/i.test(file.name)
    let remaining = file.bytes
    for (const h of file.chunks) {
      signal.throwIfAborted()
      let chunk
      if (fs.existsSync(this.cache(h))) {
        const part = fs.readFileSync(this.cache(h))
        if (sha(part) === h) chunk = part
      }
      if (!chunk && media && this.peer) {
        try {
          const part = await fetchBounded(this.peer, 'objects/' + h, CHUNK, signal)
          if (sha(part) === h) chunk = part
        } catch {
          signal.throwIfAborted()
        }
        if (chunk) this.write(this.cache(h), chunk)
      }
      if (!chunk) {
        chunk = await fetchBounded(this.mirror, 'objects/' + h, CHUNK, signal)
        requireOk(sha(chunk) === h, 'chunk hash')
        this.write(this.cache(h), chunk)
      }
      requireOk(chunk.length === Math.min(CHUNK, remaining), 'chunk length')
      remaining -= chunk.length
      digest.update(chunk)
      this.part = Math.floor(100 * (1 - remaining / file.bytes))
    }
    requireOk(remaining === 0 && digest.digest('hex') === file.hash, 'file hash')
    if (media && this.share)
      for (const h of file.chunks) {
        const target = path.join(this.dir, 'share', 'objects', h)
        if (!fs.existsSync(target)) this.write(target, fs.readFileSync(this.cache(h)))
      }
  }
  async refresh(signal, load) {
    const metadata = await this.metadata(signal)
    if (typeof metadata === 'string') return metadata
    const { head, manifest: m } = metadata
    const change = {
      notes:
        m.versions.world <= (this.state.holdWorld ?? 0) ? this.state.active?.notes || '' : m.notes,
    }
    const unknown = m.files.filter((f) => f.min > this.versions.language)
    const usable = m.files.filter((f) => f.min <= this.versions.language)
    if (this.world && unknown.length)
      change.notice =
        'Diese Ansicht überspringt neuere Teile: ' +
        unknown
          .map((f) => f.name)
          .slice(0, 5)
          .join(', ') +
        '.'
    const active = this.state.active
    if (
      this.world &&
      m.versions.world >= this.status().versions.world &&
      (m.versions.world > this.status().versions.world ||
        (active && (this.repair || active.files.length !== usable.length))) &&
      m.versions.world > (this.state.holdWorld ?? 0)
    ) {
      for (const file of usable) await this.fetchFile(file, signal, true)
      if (active?.version !== m.versions.world) change.previous = active
      change.active = { version: m.versions.world, files: usable, notes: m.notes }
    }
    // The viewer is independent of the much larger program. Confirm the
    // announcement again before publishing a newly downloaded world.
    if (change.active) {
      const current = await fetchBounded(this.mirror, 'head.json', 64 * 1024, signal)
      requireOk(sha(current) === this.state.head.hash, 'announcement changed')
    }
    signal.throwIfAborted()
    const live = () =>
      requireOk(
        this.state.mode !== 'off' && head.expires > this.clock() && m.expires > this.clock(),
        'expired',
      )
    live()
    const newer =
      m.binary && m.versions.program > Math.max(this.versions.program, this.state.holdProgram ?? 0)
    change.offer = newer
      ? {
          id: head.id,
          version: m.versions.program,
          name: m.name ?? String(m.versions.program),
          bytes: m.binary.bytes,
          unfit: unfit(m.requires, this.versions.program),
        }
      : null
    this.save(change)
    if (change.active) this.repair = false
    if (newer) {
      if (this.state.pending) return 'program staged'
      if (!load || change.offer.unfit) return 'program offered'
      this.part = 0
      await this.fetchFile(m.binary, signal, false)
      signal.throwIfAborted()
      live()
      this.save({
        pending: {
          version: m.versions.program,
          versions: m.versions,
          id: head.id,
          binary: m.binary,
          expires: m.expires,
        },
      })
      return 'program staged'
    }
    return change.active ? 'world ready' : 'current'
  }
  // Removes downloaded parts after a change, or when nothing is pending.
  tidy() {
    if (this.state.pending || this.state.transition || this.state.active || this.work) return
    for (const f of fs.readdirSync(path.join(this.dir, 'objects')))
      if (hash(f)) fs.rmSync(this.cache(f), { force: true })
  }
  readFile(file) {
    validateFile(file)
    const content = Buffer.concat(file.chunks.map((h) => fs.readFileSync(this.cache(h))))
    requireOk(content.length === file.bytes && sha(content) === file.hash, 'cached file hash')
    return content
  }
  resource(name, version = this.state.active?.version) {
    const pack = [this.state.active, this.state.previous].find((v) => v?.version === version)
    const file = pack?.files.find((f) => f.name === name && f.min <= this.versions.language)
    try {
      return file ? this.readFile(file) : null
    } catch (e) {
      this.repair = true
      throw e
    }
  }
  rollbackWorld() {
    requireOk(!this.work && this.state.active, 'no world backup')
    this.save({
      holdWorld: this.state.active.version,
      active: this.state.previous,
      previous: null,
      notes: this.state.previous?.notes || '',
      notice: 'Die vorherige Welt ist wieder aktiv.',
    })
  }
  async program() {
    requireOk(this.state.mode !== 'off' && this.state.pending, 'no pending program')
    const expected = this.state.pending
    // An emergency stop published after download wins over an earlier offer.
    await this.look()
    const { pending, head } = this.state
    requireOk(
      this.state.mode !== 'off' &&
        pending?.id === expected.id &&
        pending.id === head.id &&
        !head.stop &&
        head.expires > this.clock() &&
        pending.expires > this.clock(),
      'inactive program',
    )
    return {
      content: this.readFile(pending.binary),
      version: pending.version,
      versions: pending.versions,
      trial: pending.binary.trial,
    }
  }
}
