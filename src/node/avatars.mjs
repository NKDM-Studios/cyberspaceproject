// Owner files live next to, never inside, the public node. A remote query
// accepts only the digest of the current selection. The cache is separate.
import fs from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { parseAvatar, AVATAR_BYTES } from '../viewer/avatar-text.mjs'
import { AVATAR_GLB_BYTES, isAvatarGlb, cleanAvatarGlb } from '../viewer/avatar-glb.mjs'

const MAX_CACHE = 200_000_000
const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hashOK = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const idOK = (s) =>
  typeof s === 'string' &&
  /^[a-z0-9][a-z0-9_-]{0,47}$/.test(s) &&
  !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s)
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const check = (condition, code) => {
  if (!condition) throw Error('avatar.' + code)
}
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
const ordinary = (s) => s?.isFile() && s.nlink === 1

function inspect(bytes, expected, knownGlb) {
  const glb = isAvatarGlb(bytes)
  check(
    Buffer.isBuffer(bytes) &&
      bytes.length > 0 &&
      bytes.length <= (glb ? AVATAR_GLB_BYTES : AVATAR_BYTES),
    'bytes',
  )
  const hash = hashOf(bytes)
  if (expected !== undefined) check(hash === expected, 'hash')
  if (glb) {
    // Refuse unclean models even if a file was manually placed in the
    // private folder. Never transmit overlooked metadata from a raw import.
    if (hash !== knownGlb) check(bytes.equals(cleanAvatarGlb(bytes)), 'glb')
    return { format: 'glb', bytes, name: 'GLB · ' + hash.slice(0, 6), hash, size: bytes.length }
  }
  const text = utf8.decode(bytes),
    { name } = parseAvatar(text).attrs
  return { text, bytes, name, hash, size: bytes.length }
}
function readFile(path, limit, touch) {
  const before = stat(path)
  check(ordinary(before) && before.size <= limit, 'file')
  const fd = fs.openSync(
    path,
    (touch ? fs.constants.O_RDWR : fs.constants.O_RDONLY) | (fs.constants.O_NOFOLLOW ?? 0),
  )
  try {
    const live = fs.fstatSync(fd)
    check(
      ordinary(live) &&
        live.dev === before.dev &&
        live.ino === before.ino &&
        live.size === before.size,
      'file',
    )
    const bytes = Buffer.alloc(live.size)
    check(
      fs.readSync(fd, bytes, 0, bytes.length, 0) === bytes.length &&
        fs.fstatSync(fd).size === bytes.length,
      'read',
    )
    touch?.(fd, bytes)
    return bytes
  } finally {
    fs.closeSync(fd)
  }
}
function replace(folder, name, bytes, touch) {
  const file = join(folder, name),
    old = stat(file)
  check(!old || ordinary(old), 'file')
  const temp = join(folder, '.' + randomUUID() + '.new')
  fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: !touch })
  try {
    if (touch) fs.utimesSync(temp, touch, touch)
    fs.renameSync(temp, file)
  } catch (e) {
    try {
      fs.unlinkSync(temp)
    } catch {}
    throw e
  }
}

export function avatars(dir, { cacheBytes = MAX_CACHE } = {}) {
  check(
    isAbsolute(dir) &&
      Number.isSafeInteger(cacheBytes) &&
      cacheBytes > 0 &&
      cacheBytes <= MAX_CACHE,
    'directory',
  )
  if (!stat(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  function folder(...segments) {
    let path = dir
    check(stat(path)?.isDirectory(), 'directory')
    for (const segment of segments) {
      path = join(path, segment)
      if (!stat(path)) {
        try {
          fs.mkdirSync(path, { mode: 0o700 })
        } catch (e) {
          if (e.code !== 'EEXIST') throw e
        }
      }
      check(stat(path)?.isDirectory(), 'directory')
    }
    return path
  }
  const own = () => folder('avatars'),
    cache = () => folder('cache', 'avatars')
  let lastGlb
  function item(id) {
    check(idOK(id), 'id')
    const xml = join(own(), id + '.xml'),
      glb = join(own(), id + '.glb')
    const binary = !!stat(glb)
    check(!binary || !stat(xml), 'ambiguous')
    // Rehash on every read. For repeated chunk checks only, memoize the
    // last fully validated private model by its content digest.
    const record = inspect(
      readFile(binary ? glb : xml, binary ? AVATAR_GLB_BYTES : AVATAR_BYTES),
      undefined,
      lastGlb,
    )
    check(binary === (record.format === 'glb'), 'format')
    const { name, hash, size } = record
    if (binary) lastGlb = hash
    return { ...record, card: { id, name, hash, size, ...(binary ? { format: 'glb' } : {}) } }
  }
  function selected() {
    try {
      const id = utf8.decode(readFile(join(own(), 'active'), 48))
      return id ? item(id) : null
    } catch {
      return null
    }
  }
  function list() {
    const items = []
    for (const file of fs.readdirSync(own()).sort()) {
      if (!file.endsWith('.xml') && !file.endsWith('.glb')) continue
      try {
        items.push(item(file.slice(0, -4)).card)
      } catch {} // Leave damaged owner files untouched.
    }
    return { active: selected()?.card.id ?? null, items }
  }
  function save(id, text) {
    if (id === null || id === undefined || id === '') id = randomUUID()
    check(idOK(id), 'id')
    check(typeof text === 'string' && text.length <= AVATAR_BYTES && text.isWellFormed(), 'bytes')
    check(!stat(join(own(), id + '.glb')), 'format')
    const { name, hash, size, bytes } = inspect(Buffer.from(text, 'utf8'))
    check(!isAvatarGlb(bytes), 'format')
    replace(own(), id + '.xml', bytes)
    return { id, name, hash, size }
  }
  function saveGlb(id, input) {
    if (id === null || id === undefined || id === '') id = randomUUID()
    check(idOK(id) && !stat(join(own(), id + '.xml')), 'id')
    check(isAvatarGlb(input) && input.length <= AVATAR_GLB_BYTES, 'bytes')
    const clean = Buffer.from(cleanAvatarGlb(input))
    const { name, hash, size, format } = inspect(clean)
    replace(own(), id + '.glb', clean)
    lastGlb = hash
    return { id, name, hash, size, format }
  }
  function readGlb(id) {
    const current = item(id)
    check(current.format === 'glb', 'format')
    return current.bytes
  }
  function read(id) {
    const current = item(id)
    check(current.text !== undefined, 'format')
    return current.text
  }
  function activate(id) {
    const current = id === null || id === '' ? null : item(id)
    replace(own(), 'active', current ? id : '')
    return current ? { hash: current.hash, size: current.size } : { hash: null, size: 0 }
  }
  // Colour of the figure of light. Read once, the pulse asks for it every second.
  let painted
  function color() {
    if (painted === undefined)
      try {
        painted = utf8.decode(readFile(join(own(), 'color'), 7))
      } catch {
        painted = ''
      }
    return /^#[0-9a-f]{6}$/.test(painted) ? painted : null
  }
  function paint(value) {
    check(value === null || (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)), 'color')
    replace(own(), 'color', value ?? '')
    painted = value ?? ''
    return color()
  }
  function model() {
    const current = selected()
    return current ? { hash: current.hash, size: current.size } : { hash: null, size: 0 }
  }
  function active(hash) {
    if (!hashOK(hash)) return null
    const current = selected()
    return current?.hash === hash ? current.bytes : null
  }

  // The program owns the cache. Persist recency via mtime and rebuild the
  // index lazily, so the transport process serving active() never scans it.
  let lru = null,
    total = 0,
    clock = 0
  function timestamp() {
    clock = Math.max(clock + 1, Date.now())
    return clock / 1000
  }
  function forget(hash) {
    total -= lru.get(hash) ?? 0
    lru.delete(hash)
  }
  function remember(hash, size) {
    forget(hash)
    lru.set(hash, size)
    total += size
  }
  function remove(hash) {
    const file = join(cache(), hash)
    if (ordinary(stat(file))) fs.unlinkSync(file)
    forget(hash)
  }
  function trim() {
    while (total > cacheBytes) remove(lru.keys().next().value)
  }
  function startCache() {
    const path = cache()
    if (!lru) {
      const files = []
      for (const hash of fs.readdirSync(path)) {
        if (!hashOK(hash)) continue
        const s = stat(join(path, hash))
        if (ordinary(s)) files.push({ hash, size: s.size, time: s.mtimeMs })
      }
      lru = new Map()
      for (const { hash, size, time } of files.sort((a, b) => a.time - b.time)) {
        clock = Math.max(clock, Math.ceil(time))
        remember(hash, size)
      }
      trim()
    }
    return path
  }
  function cacheGet(hash) {
    if (!hashOK(hash)) return null
    try {
      const file = join(startCache(), hash)
      const bytes = readFile(file, Math.min(cacheBytes, AVATAR_GLB_BYTES), (fd, data) => {
        inspect(data, hash)
        const stamp = timestamp()
        fs.futimesSync(fd, stamp, stamp)
      })
      remember(hash, bytes.length)
      trim()
      return bytes
    } catch {
      if (lru)
        try {
          remove(hash)
        } catch {}
      return null
    }
  }
  function cachePut(hash, bytes) {
    check(hashOK(hash), 'hash')
    inspect(bytes, hash)
    check(bytes.length <= cacheBytes, 'cache')
    replace(startCache(), hash, bytes, timestamp())
    remember(hash, bytes.length)
    trim()
  }
  return {
    list,
    save,
    saveGlb,
    activate,
    model,
    active,
    color,
    paint,
    read,
    readGlb,
    cacheGet,
    cachePut,
  }
}
