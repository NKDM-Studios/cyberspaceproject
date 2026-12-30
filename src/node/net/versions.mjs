// An absent range is the original single version. This is capability
// negotiation, never permission to trust a message of an unfamiliar format.
export const wireRange = Object.freeze([0, 0])
const version = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 65535
export function range(packet) {
  const values = packet?.versions === undefined ? [packet?.v ?? 0, packet?.v ?? 0] : packet.versions
  if (
    !Array.isArray(values) ||
    values.length !== 2 ||
    !values.every(version) ||
    values[0] > values[1]
  )
    return null
  return values
}
export function agree(local, peer) {
  const a = range({ versions: local }),
    b = range(peer)
  if (!a || !b) return null
  const v = Math.min(a[1], b[1])
  return v >= Math.max(a[0], b[0]) ? v : null
}
export function notice(versions, msg) {
  const offered = range(msg)
  if (!offered || agree(versions, msg) !== null) return null
  return { code: 'version', local: versions, other: offered }
}
