// Defines the update format and its signatures. The program uses it to verify and tools/release.mjs
// to sign. Private keys are KeyObjects supplied by the caller. Only public keys, signatures,
// manifests and content are published.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, createPublicKey, sign, verify } from 'node:crypto'

export const CHUNK = 1024 * 1024
export const DAY = 86_400_000
export const DEFAULT_LIFE = 90 * DAY
export const LIFE = 120 * DAY // replay window for a stolen mirror, not an availability promise
export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const pub = (key) => createPublicKey(key).export({ format: 'jwk' }).x
export const requireOk = (condition, reason) => {
  if (!condition) throw Error(reason)
}
export const positive = (n) => Number.isSafeInteger(n) && n > 0
export const hash = (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)
export const safeName = (name) =>
  typeof name === 'string' &&
  name.length <= 240 &&
  name.split('/').every((s) => /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s) && !s.endsWith('.')) &&
  /\.(?:html|css|m?js|json|glb|png|jpg|webp|svg|woff2|ogg|wav)$/i.test(name)
export const bytes = (value) => Buffer.from(JSON.stringify(value))
export const validVersions = (v) =>
  ['program', 'protocol', 'language', 'world'].every((k) => positive(v?.[k]))
export const validTrial = (mode) => mode === undefined || mode === 'stdout-v1'
// The version people read, for example 0.6.1. Comparisons use only the program number.
export const validName = (name) =>
  name === undefined || (typeof name === 'string' && /^\d{1,4}(?:\.\d{1,4}){2}$/.test(name))
// What a release requires: the oldest program number it can replace and the oldest system version.
export const validRequires = (r) =>
  r === undefined ||
  (r !== null &&
    typeof r === 'object' &&
    Object.keys(r).every((k) => k === 'program' || k === 'system') &&
    (r.program === undefined || positive(r.program)) &&
    (r.system === undefined ||
      (typeof r.system === 'string' && /^\d{1,6}(?:\.\d{1,6}){0,3}$/.test(r.system))))
export const validRoot = (root) =>
  positive(root?.n) &&
  positive(root.expires) &&
  ['root', 'release', 'time'].every(
    (k) =>
      typeof root[k] === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(root[k]) &&
      Buffer.from(root[k], 'base64url').toString('base64url') === root[k],
  ) &&
  new Set([root.root, root.release, root.time]).size === 3

// Sign exact payload bytes with a role-specific prefix, never reserialize the
// server's JSON for verification. A new root carries both old and new proofs.
function message(role, payload) {
  return Buffer.from('cyberspace-update-v1/' + role + '\0' + payload)
}
export function envelope(role, data, ...keys) {
  const payload = bytes(data).toString('base64url')
  return bytes({
    payload,
    signatures: keys.map((k) => sign(null, message(role, payload), k).toString('base64url')),
  })
}
export function check(data, role, key) {
  const { payload, signatures } = JSON.parse(data)
  requireOk(
    typeof payload === 'string' &&
      /^[A-Za-z0-9_-]+$/.test(payload) &&
      Array.isArray(signatures) &&
      signatures.length <= 2,
    'metadata',
  )
  const k = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: key } })
  requireOk(
    signatures.some(
      (s) =>
        typeof s === 'string' &&
        /^[A-Za-z0-9_-]{86}$/.test(s) &&
        verify(null, message(role, payload), k, Buffer.from(s, 'base64url')),
    ),
    'signature',
  )
  return JSON.parse(Buffer.from(payload, 'base64url'))
}
export function atomic(file, content) {
  const pending = file + '.new'
  fs.writeFileSync(pending, content, { flush: true, mode: 0o600 })
  fs.renameSync(pending, file)
}
export function rootRecord(n, keys, expires) {
  const root = { n, expires, root: pub(keys.root) }
  // The offline signer receives only the public halves of the two working keys.
  for (const role of ['release', 'time'])
    root[role] = typeof keys[role] === 'string' ? keys[role] : pub(keys[role])
  requireOk(validRoot(root), 'separate keys required')
  return root
}
export function rotate(out, previousKey, nextKeys, nextRoot) {
  requireOk(
    validRoot(nextRoot) &&
      nextRoot.n > 1 &&
      nextRoot.root === pub(nextKeys.root) &&
      nextRoot.root !== pub(previousKey),
    'root',
  )
  fs.mkdirSync(path.join(out, 'roots'), { recursive: true })
  // A numbered bridge is permanent. Never replace a transition clients might already have accepted.
  fs.writeFileSync(
    path.join(out, 'roots', nextRoot.n + '.json'),
    envelope('root', nextRoot, previousKey, nextKeys.root),
    { flag: 'wx', flush: true, mode: 0o600 },
  )
}

function fileRecord(out, content) {
  requireOk(
    Buffer.isBuffer(content) && content.length > 0 && content.length <= 256 * CHUNK,
    'file size',
  )
  const chunks = []
  for (let offset = 0; offset < content.length; offset += CHUNK) {
    const part = content.subarray(offset, offset + CHUNK),
      h = sha(part)
    const file = path.join(out, 'objects', h)
    if (!fs.existsSync(file) || sha(fs.readFileSync(file)) !== h) atomic(file, part)
    chunks.push(h)
  }
  return { hash: sha(content), bytes: content.length, chunks }
}

// Each release describes a complete *overlay*, never an extraction path.
// World filenames are browser resource identifiers only. Program is a
// separate target and never served from a peer in this profile.
export function makePack({
  out,
  root,
  releaseKey,
  versions,
  name,
  requires,
  world = {},
  program,
  needs = {},
  notes = '',
  expires,
  trial,
  system = process.platform + '-' + process.arch,
}) {
  requireOk(
    validVersions(versions) &&
      pub(releaseKey) === root.release &&
      validTrial(trial) &&
      validName(name) &&
      validRequires(requires),
    'release',
  )
  requireOk(
    positive(expires) &&
      expires <= root.expires &&
      typeof notes === 'string' &&
      notes.length <= 2000,
    'validity',
  )
  for (const sub of ['objects', 'manifests']) fs.mkdirSync(path.join(out, sub), { recursive: true })
  const files = []
  for (const name of Object.keys(world).sort()) {
    requireOk(safeName(name), 'unsafe name')
    files.push({ name, min: needs[name] ?? 1, ...fileRecord(out, world[name]) })
  }
  const manifest = { root: root.n, versions, name, requires, expires, notes, files }
  const [platform, arch] = system.split('-')
  if (program)
    manifest.binary = {
      platform,
      arch,
      trial,
      ...fileRecord(out, program),
    }
  const data = envelope('release', manifest, releaseKey),
    id = sha(data)
  requireOk(data.length <= 1024 * 1024, 'manifest size')
  atomic(path.join(out, 'manifests', id), data)
  return id
}

// Same manifest can advance from 5 to 100 percent or be stopped without
// touching its objects. Every change, including a stop, gets a higher n.
export function announce({
  out,
  root,
  timeKey,
  id,
  n,
  now = Date.now(),
  percent = 5,
  stop = false,
  life = DEFAULT_LIFE,
}) {
  requireOk(
    hash(id) &&
      pub(timeKey) === root.time &&
      positive(n) &&
      typeof stop === 'boolean' &&
      Number.isInteger(percent) &&
      percent >= 0 &&
      percent <= 100 &&
      positive(now) &&
      positive(life) &&
      life <= LIFE &&
      positive(now + life),
    'announcement',
  )
  const head = { id, n, root: root.n, issued: now, expires: now + life, percent, stop }
  atomic(path.join(out, 'head.json'), envelope('time', head, timeKey))
  return head
}
