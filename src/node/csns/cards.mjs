// Encode and check public meeting cards, addresses and signed exchanges.
// The client and point share these rules. Keep private node files off the wire.
import { createHash, randomBytes } from 'node:crypto'
import { checkBeacon, encode, keyId, signed, validSignature } from '../net/protocol.mjs'
import { digest } from '../net/hash.mjs'
// Keep the signed public document limit independent of the UI and filesystem.
const SPACE_BYTES = 64_000
export { encode, keyId, signed, validSignature, digest }
export const keyPattern = /^ed25519:[a-zA-Z0-9_-]{43}$/
const alphabet = '0123456789abcdefghjkmnpqrstvwxyz'

// SHA-256 is computed over the literal key string, including the prefix.
export function addressOf(key) {
  const bytes = createHash('sha256').update(key).digest()
  let s = '',
    bits = 0,
    accumulator = 0
  for (let i = 0; i < 10; i++) {
    accumulator = (accumulator << 8) | bytes[i]
    bits += 8
    while (bits >= 5) {
      bits -= 5
      s += alphabet[(accumulator >>> bits) & 31]
    }
  }
  return s.match(/.{4}/g).join('-')
}
export const locator = (q) => q.replace(/^cyber:\/\//, '')
export const random = () => randomBytes(16).toString('hex')
export function challenge(key, privateKey, versions = [0, 0]) {
  return signed(
    { type: 'challenge', v: 0, versions, key, memory: 1, time: Date.now(), nonce: random() },
    privateKey,
  )
}
export function authentic(msg, key, age) {
  return (
    msg.type === 'challenge' &&
    msg.key === key &&
    /^[a-f0-9]{32}$/.test(msg.nonce) &&
    Number.isSafeInteger(msg.time) &&
    Math.abs(Date.now() - msg.time) < age &&
    validSignature(msg)
  )
}
export function join(
  privateKey,
  beacon,
  point,
  nonce,
  address = addressOf(beacon.key),
  guest = false,
  versions = [0, 0],
) {
  return signed(
    {
      type: 'join',
      v: 0,
      versions,
      key: keyId(privateKey),
      point,
      nonce,
      address,
      beacon,
      ...(guest ? { guest: 1 } : {}),
    },
    privateKey,
  )
}

export function inspect(card, high, query = card?.key) {
  const fail = checkBeacon(card, high)
  if (fail) return fail
  const addr = addressOf(card.key)
  if (
    (query !== addr && query !== card.key) ||
    (card.address !== undefined && card.address !== addr)
  )
    return 'address'
  const asset = card.facade.space
  if (
    asset !== undefined &&
    (!Number.isSafeInteger(asset?.bytes) ||
      asset.bytes <= 0 ||
      asset.bytes > SPACE_BYTES ||
      !/^blake3:[0-9a-f]{64}$/.test(asset.hash))
  )
    return 'space'
  return null
}

export function remember(card) {
  return { seq: card.seq, hash: digest(encode(card)), until: Date.parse(card.expires) }
}

// A cheap ordering that holds for one seed only. No one can target a position in it, because a new
// seed is drawn for every walk through the pages.
function shuffle(n, salt) {
  let x = Math.imul(n ^ salt, 0x9e3779b1)
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b)
  return (x ^ (x >>> 13)) >>> 0
}

// A route belongs to a specific open connection, including after failover.
// Retain only the sequence floor and digest, not a history of visits.
export class Directory {
  constructor(limits) {
    this.limits = limits
    this.keys = new Map()
    this.addresses = new Map()
    this.high = new Map()
    this.serial = 0
  }
  lookup(q) {
    const row = this.keys.get(q) ?? this.addresses.get(q)
    if (row && Date.parse(row.card.expires) > Date.now()) return row
  }
  validate(reg, point) {
    const { key, beacon, address } = reg
    if (
      reg.type !== 'join' ||
      key !== beacon?.key ||
      reg.point !== point ||
      !/^[0-9a-f]{32}$/.test(reg.nonce) ||
      !validSignature(reg)
    )
      return 'registration'
    if (
      address !== addressOf(key) ||
      (this.addresses.has(address) && this.addresses.get(address).card.key !== key)
    )
      return 'address'
    if (Date.parse(beacon.expires) - Date.now() > this.limits.maxLife) return 'lifetime'
    const fail = inspect(beacon, this.high)
    if (fail) return fail
    if (!this.high.has(key) && this.high.size >= this.limits.cards && !this.makeRoom())
      return 'capacity'
    return null
  }
  // Entries of departed nodes are evicted first. Otherwise throwaway identities that come and go
  // would lock everyone else out until their cards expire.
  makeRoom() {
    for (const k of this.high.keys()) if (!this.keys.has(k)) return this.high.delete(k)
    return false
  }
  add(reg, line) {
    const { key, address, beacon } = reg
    const old = this.keys.get(key)
    const row = old ?? { routes: new Map() }
    const changed = !old || row.card.seq !== beacon.seq
    if (changed) {
      row.card = beacon
      row.serial = ++this.serial
      this.high.set(key, remember(beacon))
      this.keys.set(key, row)
      this.addresses.set(address, row)
    }
    row.routes.set(line, reg)
    line.owns.add(key)
    return changed
  }
  remove(line, key) {
    line.owns.delete(key)
    const row = this.keys.get(key)
    if (!row?.routes.delete(line)) return false
    // A withdrawn revision must not survive on a route that advertised
    // only its predecessor. Keep the sequence floor until expiry.
    for (const reg of row.routes.values()) if (reg.beacon.seq === row.card.seq) return false
    this.keys.delete(key)
    this.addresses.delete(addressOf(key))
    return true
  }
  onRoute(key, line) {
    const row = this.lookup(key)
    const reg = row?.routes.get(line)
    if (reg && reg.beacon.seq === row.card.seq) return reg
  }
  relay(key, local, onlyLocal) {
    if (local && this.onRoute(key, local)) return local
    if (onlyLocal) return
    const row = this.lookup(key)
    if (row) for (const [line, reg] of row.routes) if (reg.beacon.seq === row.card.seq) return line
  }
  expire(onDrop) {
    const now = Date.now()
    for (const [k, v] of this.high)
      if (now >= v.until) {
        this.high.delete(k)
        const row = this.keys.get(k)
        if (!row) continue
        for (const owner of [...row.routes.keys()]) onDrop(owner, k)
      }
  }
  page({ order = 'new', tag = '', cursor = '', limit = this.limits.page } = {}) {
    if (
      !['new', 'random'].includes(order) ||
      typeof tag !== 'string' ||
      tag.length > 128 ||
      (cursor && !/^[0-9]{1,15}:[a-f0-9]{32}$/.test(cursor))
    )
      throw Error('Bad page')
    const [index, seed] = cursor ? cursor.split(':') : ['0', random()]
    const start = Number(index),
      count = Math.max(1, Math.min(this.limits.page, Number(limit) | 0))
    const now = Date.now(),
      rows = [],
      salt = parseInt(seed.slice(0, 8), 16)
    for (const { card, serial } of this.keys.values()) {
      if (Date.parse(card.expires) <= now || (tag && !card.tags.includes(tag))) continue
      const rank = order === 'new' ? -serial : shuffle(serial, salt)
      rows.push({ card, rank })
    }
    rows.sort((a, b) => a.rank - b.rank)
    return {
      cards: rows.slice(start, start + count).map((row) => row.card),
      cursor: start + count < rows.length ? start + count + ':' + seed : null,
    }
  }
}
