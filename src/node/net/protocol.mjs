// Define the signed beacon format, version checks and message validation.
// Local discovery and meeting points consume these rules. Do not contact peers during validation.
import { createPublicKey, sign, verify } from 'node:crypto'
import { digest } from './hash.mjs'

// Deterministic UTF-8, recursive UTF-16 key order, no whitespace. The receiver
// requires canonical wire bytes as well (rejects duplicate object members).
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(value[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(value)
}
export const encode = (value) => Buffer.from(canonical(value))
export const keyId = (privateKey) =>
  'ed25519:' + createPublicKey(privateKey).export({ format: 'jwk' }).x
export const signed = (body, privateKey) => ({
  ...body,
  sig: sign(null, encode(body), privateKey).toString('base64url'),
})
export function validSignature({ sig, ...body }) {
  if (
    typeof body.key !== 'string' ||
    !/^ed25519:[A-Za-z0-9_-]{43}$/.test(body.key) ||
    typeof sig !== 'string' ||
    !/^[A-Za-z0-9_-]{86}$/.test(sig)
  )
    return false
  const x = body.key.slice(8)
  const raw = Buffer.from(sig, 'base64url')
  if (raw.toString('base64url') !== sig || Buffer.from(x, 'base64url').toString('base64url') !== x)
    return false
  const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x } })
  return verify(null, encode(body), key, raw)
}

export function publication(owner, title, asset, space, presence) {
  const facade = { icon: 'node' }
  if (space)
    facade.space = {
      hash: space.hash,
      bytes: space.bytes.length,
      ...(space.sizes && { sizes: space.sizes }),
      ...(space.published && { published: space.published }),
    }
  if (asset.status === 200) facade.full = { hash: asset.hash, bytes: asset.bytes.length }
  const beacon = signed(
    {
      ...(presence && { presence }),
      v: 0,
      key: keyId(owner.privateKey),
      seq: owner.next(),
      names: [],
      title,
      line: '',
      tags: [],
      color: space?.color ?? '#c89b3c',
      size: 1,
      hubs: [],
      radius: 20,
      facade,
      gate: 'open',
      doors: [],
      expires: new Date(Date.now() + 300_000).toISOString(),
    },
    owner.privateKey,
  )
  const bytes = encode(beacon)
  if (bytes.length > 4096) throw new RangeError('Beacon too large')
  return {
    beacon,
    bytes,
    hash: digest(bytes),
    space: space?.bytes.toString('utf8'),
    visible: !!space || asset.status === 200,
  }
}

const strings = (a) => Array.isArray(a) && a.every((s) => typeof s === 'string')
// late: a card stored from earlier. It proves who signed it, not that the node is still online.
export function checkBeacon(b, high, { late = false } = {}) {
  if (!b || typeof b !== 'object' || b.v !== 0) return 'schema'
  const bytes = encode(b)
  if (bytes.length > 4096) return 'size'
  if (!Number.isSafeInteger(b.seq) || b.seq < 1) return 'sequence'
  if (
    typeof b.expires !== 'string' ||
    !Number.isFinite(Date.parse(b.expires)) ||
    (!late && Date.parse(b.expires) <= Date.now())
  )
    return 'expiry'
  if (
    typeof b.title !== 'string' ||
    !b.title.trim() ||
    b.title.length > 128 ||
    typeof b.line !== 'string' ||
    !strings(b.names) ||
    !strings(b.tags) ||
    !strings(b.hubs) ||
    !/^#[0-9a-f]{6}$/i.test(b.color) ||
    !(Number.isFinite(b.radius) && b.radius > 0) ||
    !Number.isSafeInteger(b.size) ||
    b.size < 1 ||
    typeof b.facade?.icon !== 'string' ||
    !Array.isArray(b.doors) ||
    !['open', 'knock', 'invited', 'challenge'].includes(b.gate)
  )
    return 'schema'
  for (const [asset, limit] of [
    [b.facade.full, 3_000_000],
    [b.facade.simple, 400_000],
  ]) {
    if (
      asset !== undefined &&
      (!Number.isSafeInteger(asset?.bytes) ||
        asset.bytes <= 0 ||
        asset.bytes > limit ||
        !/^blake3:[0-9a-f]{64}$/.test(asset.hash))
    )
      return 'schema'
  }
  if (!validSignature(b)) return 'signature'
  const last = high.get(b.key)
  if (last && (b.seq < last.seq || (b.seq === last.seq && digest(bytes) !== last.hash)))
    return 'sequence'
  return null
}
