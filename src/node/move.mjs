// Offline transfer only. Explicit allow-list, no cache, lock, workshop token,
// updater, browser profile or arbitrary filesystem entry. The destination
// must be new. No file is written until the whole archive authenticates.
import fs from 'node:fs'
import { join, resolve, dirname, basename, isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import {
  randomBytes,
  scrypt,
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
} from 'node:crypto'
import { parseArgs } from 'node:util'
import { running, testing } from './lock.mjs'

const magic = Buffer.from('CSPMOVE1')
const maximum = 512 * 1024 * 1024,
  each = 128 * 1024 * 1024,
  count = 16384
const directories = [
  'feedback-outbox',
  '.n0-public',
  'avatars',
  'files',
  'versions',
  'made',
  'references',
  'public',
  'public/files',
]
const names = [
  'primary.json',
  'name-age.json',
  'name-quota.json',
  'presence.json',
  'settings-additions.json',
  'node.xml',
  'draft.xml',
  'settings.json',
  'avatar-view.json',
  'talk.json',
  'points.json',
  'wishes.md',
  'home-name.json',
  'name-root.json',
  'name-enrol.json',
  'feedback-queue.json',
  'operator.json',
  'upload.json',
  'traveller.json',
  'public/space.xml',
  '.n0-public/identity.pem',
  '.n0-public/sequence',
  'avatars/active',
  'versions/index.json',
]
const secret = promisify(scrypt)
const derive = (password, salt) =>
  secret(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })
const check = (condition, text = 'Invalid transfer file') => {
  if (!condition) throw Error(text)
}
const stat = (p) => fs.lstatSync(p, { throwIfNoEntry: false })
function plain(path) {
  for (let p = resolve(path); ; p = dirname(p)) {
    const info = stat(p)
    check(info?.isDirectory() && !info.isSymbolicLink(), 'Directory unavailable or linked')
    if (p === dirname(p)) return
  }
}
// Files whose names the program itself generates.
const generated = [
  /^feedback-outbox\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/,
  /^versions\/[1-9][0-9]*\.xml$/,
  /^avatars\/[a-z0-9][a-z0-9_-]{0,47}\.(?:xml|glb)$/,
  /^public\/files\/[a-f0-9]{40}\.(?:png|webp|jpg|glb)$/,
]
function allowed(name) {
  const nested = /^presences\/([a-f0-9]{32})\/(.+)$/.exec(name)
  if (nested)
    return !nested[2].startsWith('presences/') && nested[2] !== 'primary.json' && allowed(nested[2])
  if (names.includes(name)) return true
  if (typeof name !== 'string' || name.includes('\\') || name.includes('..') || name.length > 128)
    return false
  if (generated.some((pattern) => pattern.test(name))) return true
  const leaf = basename(name)
  if (/^(?:aux|prn|nul|con|com\d|lpt\d)\./i.test(leaf)) return false
  return /^(?:(?:files|references)\/[\p{L}\d][\p{L}\d _.\-]{0,59}\.(?:png|jpg|webp|glb)|made\/[A-Za-z0-9][A-Za-z0-9_-]{0,39}\.js)$/u.test(
    name,
  )
}
function read(path, cap) {
  const s = stat(path)
  check(s?.isFile() && s.nlink === 1 && s.size <= cap, 'Unsafe or oversized transfer input')
  const fd = fs.openSync(path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    const f = fs.fstatSync(fd)
    check(s.dev === f.dev && s.ino === f.ino && s.size === f.size && f.nlink === 1)
    const bytes = Buffer.alloc(f.size)
    check(fs.readSync(fd, bytes, 0, f.size, 0) === f.size && fs.fstatSync(fd).size === f.size)
    return bytes
  } finally {
    fs.closeSync(fd)
  }
}
function gather(dir, inside = false) {
  plain(dir)
  const files = names.filter((name) => !name.includes('/'))
  for (const name of directories) {
    const folder = join(dir, name)
    if (!stat(folder)) continue
    plain(folder)
    for (const entry of fs.readdirSync(folder)) {
      const path = name + '/' + entry
      if (path === 'public/files') continue
      if (allowed(path)) files.push(path)
      else if (
        ['files', 'references', 'versions', 'avatars', 'made'].includes(name) &&
        !entry.endsWith('.new')
      )
        throw Error('Unknown file in ' + name)
    }
  }
  if (inside) return files
  if (stat(join(dir, 'presences'))) {
    const base = join(dir, 'presences')
    plain(base)
    let n = 0
    for (const id of fs.readdirSync(base)) {
      if (!/^[a-f0-9]{32}$/.test(id)) continue
      const path = join(base, id)
      plain(path)
      const marker = join(path, 'presence.json')
      if (!stat(marker)) continue
      const { moved, moving } = JSON.parse(read(marker, 65536))
      if (moved && !moving) continue // an interrupted move still belongs here
      check(++n <= 8)
      for (const file of gather(path, true))
        if (file !== 'primary.json') files.push('presences/' + id + '/' + file)
    }
  }
  check(
    files.length <= count && files.includes('.n0-public/identity.pem'),
    'Missing identity or too many files',
  )
  const parts = []
  let total = 0
  for (const name of files) {
    const path = join(dir, name)
    if (!stat(path)) continue
    const bytes = read(path, Math.min(each, maximum - total))
    const label = Buffer.from(name)
    const header = Buffer.alloc(6)
    header.writeUInt16BE(label.length)
    header.writeUInt32BE(bytes.length, 2)
    total += 6 + label.length + bytes.length
    check(total <= maximum)
    parts.push(header, label, bytes)
  }
  const contents = Buffer.concat(parts)
  for (const b of parts) b.fill(0)
  return contents
}
function unpack(bytes) {
  const items = new Map(),
    seen = new Set(),
    utf8 = new TextDecoder('utf-8', { fatal: true })
  for (let i = 0; i < bytes.length;) {
    check(i + 6 <= bytes.length && items.size < count)
    const len = bytes.readUInt16BE(i),
      size = bytes.readUInt32BE(i + 2)
    i += 6
    check(len > 0 && len <= 480 && size <= each && i + len + size <= bytes.length)
    const name = utf8.decode(bytes.subarray(i, i + len)),
      canonical = name.normalize('NFC').toLowerCase()
    check(allowed(name) && !seen.has(canonical))
    seen.add(canonical)
    i += len
    items.set(name, bytes.subarray(i, i + size))
    i += size
  }
  const id = items.get('.n0-public/identity.pem')
  check(id && id.length < 512 && createPrivateKey(id).asymmetricKeyType === 'ed25519')
  if (items.has('.n0-public/sequence'))
    check(/^[1-9]\d{0,15}$/.test(items.get('.n0-public/sequence').toString().trim()))
  const ids = new Set(
    [...items.keys()].filter((k) => k.startsWith('presences/')).map((k) => k.split('/')[1]),
  )
  check(ids.size <= 8)
  for (const id of ids) {
    const p = 'presences/' + id + '/'
    check(items.has(p + 'presence.json') && items.has(p + '.n0-public/identity.pem'))
    check(
      createPrivateKey(items.get(p + '.n0-public/identity.pem')).asymmetricKeyType === 'ed25519',
    )
  }
  if (items.has('primary.json')) check(ids.has(JSON.parse(items.get('primary.json')).id))
  return items
}
export async function transfer(operation, dir, file, password) {
  check(
    isAbsolute(dir) &&
      isAbsolute(file) &&
      Buffer.isBuffer(password) &&
      password.length >= 12 &&
      password.length <= 1024,
    'Give absolute paths and a passphrase of 12 to 1024 bytes',
  )
  check(operation === 'backup' || operation === 'restore')
  plain(dirname(file))
  const save = operation === 'backup'
  plain(dirname(dir))
  check(!stat(save ? file : dir), 'Destination already exists')
  let key, clear, part
  try {
    if (save) {
      clear = gather(dir)
      unpack(clear)
      const salt = randomBytes(16),
        nonce = randomBytes(12),
        header = Buffer.concat([magic, salt, nonce])
      key = await derive(password, salt)
      const cipher = createCipheriv('aes-256-gcm', key, nonce)
      cipher.setAAD(header)
      const encrypted = Buffer.concat([
        header,
        cipher.update(clear),
        cipher.final(),
        cipher.getAuthTag(),
      ])
      fs.writeFileSync(file, encrypted, { flag: 'wx', mode: 0o600, flush: true })
      return
    }
    const input = read(file, maximum + 52)
    check(input.length > 52 && input.subarray(0, 8).equals(magic))
    key = await derive(password, input.subarray(8, 24))
    const cipher = createDecipheriv('aes-256-gcm', key, input.subarray(24, 36), {
      authTagLength: 16,
    })
    cipher.setAAD(input.subarray(0, 36))
    cipher.setAuthTag(input.subarray(-16))
    try {
      part = cipher.update(input.subarray(36, -16))
      cipher.final()
    } catch {
      throw Error('Wrong passphrase or damaged transfer file')
    }
    const items = unpack(part)
    fs.mkdirSync(dir, { mode: 0o700 })
    for (const folder of directories) fs.mkdirSync(join(dir, folder), { mode: 0o700 })
    const ids = new Set(
      [...items.keys()].filter((k) => k.startsWith('presences/')).map((k) => k.split('/')[1]),
    )
    for (const id of ids) {
      const sub = join(dir, 'presences', id)
      fs.mkdirSync(sub, { recursive: true, mode: 0o700 })
      for (const folder of directories) fs.mkdirSync(join(sub, folder), { mode: 0o700 })
    }
    for (const [name, bytes] of items) {
      plain(dirname(join(dir, name)))
      fs.writeFileSync(join(dir, name), bytes, { flag: 'wx', mode: 0o600, flush: true })
    }
  } finally {
    key?.fill(0)
    clear?.fill(0)
    part?.fill(0)
    password.fill(0)
  }
}

async function prompt(label) {
  const input = process.stdin
  if (!input.isTTY) throw Error('Use an interactive console for the passphrase')
  process.stderr.write(label)
  input.setRawMode(true)
  input.resume()
  let text = ''
  try {
    for await (const buf of input.iterator({ destroyOnReturn: false })) {
      for (const ch of buf.toString()) {
        if (ch === '\r' || ch === '\n') return Buffer.from(text)
        if (ch === '\x03' || ch === '\x1b') throw Error('Cancelled')
        if (ch === '\b' || ch === '\x7f') text = Array.from(text).slice(0, -1).join('')
        else if (ch >= ' ' && text.length < 1025) text += ch
      }
    }
    throw Error('Cancelled')
  } finally {
    input.setRawMode(false)
    input.pause()
    process.stderr.write('\n')
  }
}

export async function moveCLI(args) {
  const { values: v } = parseArgs({
    args,
    options: {
      dir: { type: 'string' },
      backup: { type: 'string' },
      restore: { type: 'string' },
      test: { type: 'boolean' },
      port: { type: 'string' },
    },
  })
  check(
    !!v.backup !== !!v.restore && v.dir,
    'Specify --dir and exactly one of --backup FILE or --restore FILE',
  )
  check(!(await running(testing(v.test, v.port))), 'Stop the local node before moving it')
  console.error(
    'Stop the old node first. Never run two computers with the same identity. Keep the passphrase separately.',
  )
  const password = await prompt('Passphrase: ')
  try {
    if (v.backup) {
      const other = await prompt('Repeat: ')
      const same = password.equals(other)
      other.fill(0)
      check(same, 'Passphrases differ')
    }
    await transfer(v.backup ? 'backup' : 'restore', v.dir, v.backup || v.restore, password)
    console.error(v.backup ? 'Backup complete' : 'Restore complete. Keep the old computer offline.')
  } finally {
    password.fill(0)
  }
}
