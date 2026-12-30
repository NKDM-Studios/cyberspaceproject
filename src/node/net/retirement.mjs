// Sign one portable withdrawal for discovery, neighbours and meeting points.
// Receivers check the owner's signature and sequence. A remembered card is never live evidence.
import { presenceCard } from '../../viewer/presence-card.mjs'
import { keyId, signed, validSignature, checkBeacon } from './protocol.mjs'

const lifetime = 90 * 86400_000
const skew = 120_000
const maxLease = 3600_000
const empty = new Map()

export function retirement(privateKey, seq, time = Date.now()) {
  return signed({ type: 'withdrawn', v: 1, key: keyId(privateKey), seq, time }, privateKey)
}

// Cover the full remaining lifetime of even a slow clock's last valid beacon.
// Changing a neighbour's reported age cannot extend the signed deadline.
export const proofEnd = (proof) => proof.time + lifetime + maxLease + 2 * skew
export const cardEnd = (row) => Math.min(row.last, Date.parse(row.beacon.expires)) + lifetime

export function verified(proof, now = Date.now()) {
  if (proof?.type !== 'withdrawn' || proof.v !== 1 || Object.keys(proof).length !== 6) return false
  if (!Number.isSafeInteger(proof.seq) || proof.seq < 1 || !Number.isSafeInteger(proof.time))
    return false
  if (proof.time > now + skew || proofEnd(proof) <= now) return false
  try {
    return validSignature(proof)
  } catch {
    return false
  }
}

const fields = (item, allowed) => !item || Object.keys(item).every((k) => allowed.includes(k))
function publicFields(b) {
  const keys = [
    'v',
    'key',
    'seq',
    'names',
    'title',
    'line',
    'tags',
    'color',
    'size',
    'hubs',
    'radius',
    'facade',
    'gate',
    'doors',
    'expires',
    'sig',
  ]
  if (
    !fields(b, [...keys, 'presence', 'started', 'address']) ||
    !fields(b.facade, ['icon', 'full', 'simple', 'space'])
  )
    return false
  if (
    !fields(b.facade.space, ['hash', 'bytes', 'sizes', 'published']) ||
    !fields(b.facade.full, ['hash', 'bytes'])
  )
    return false
  if (
    !fields(b.facade.simple, ['hash', 'bytes']) ||
    b.doors.some((value) => typeof value !== 'string')
  )
    return false
  if (b.presence && !presenceCard(b.presence, { strict: true })) return false
  return (
    !b.presence ||
    (fields(b.presence, ['v', 'home', 'topic', 'shows']) &&
      b.presence.shows.every((p) => fields(p, ['space', 'topic', 'room'])))
  )
}

export function historical(beacon, last, now = Date.now()) {
  if (!Number.isSafeInteger(last) || last > now + skew || last + lifetime <= now) return false
  try {
    const expiry = Date.parse(beacon.expires)
    if (expiry + lifetime <= now || expiry > now + maxLease + skew) return false
    return !checkBeacon(beacon, empty, { late: true }) && publicFields(beacon)
  } catch {
    return false
  }
}
