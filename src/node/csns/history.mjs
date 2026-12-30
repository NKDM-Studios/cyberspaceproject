// The point serves a separate, bounded history only to registered programs.
// Both storage adapters persist the same signed records. Never insert them into the live directory.
import { cardEnd, historical, proofEnd, verified } from '../net/retirement.mjs'

const capacity = 2000
const maxFloors = 25000
const pageSize = 16

export function history({ change = () => {}, now = Date.now, floorLimit = maxFloors } = {}) {
  const away = new Map(),
    floors = new Map()
  let next = Infinity
  function erase(key) {
    if (away.delete(key) || floors.delete(key)) change(key, null)
  }
  function sweep() {
    const time = now()
    if (time < next) return
    next = Infinity
    for (const [k, row] of away) {
      const end = cardEnd(row)
      if (end <= time) erase(k)
      else next = Math.min(next, end)
    }
    for (const [k, proof] of floors) {
      const end = proofEnd(proof)
      if (end <= time) erase(k)
      else next = Math.min(next, end)
    }
  }
  function accepts(beacon) {
    return (
      (floors.get(beacon.key)?.seq ?? 0) < beacon.seq &&
      (away.get(beacon.key)?.beacon.seq ?? 0) <= beacon.seq
    )
  }
  function leave(beacon, last = now(), restoring = false) {
    sweep()
    if (!historical(beacon, last, now()) || !accepts(beacon)) return false
    const key = beacon.key,
      row = { beacon, last: Math.min(last, now()) }
    floors.delete(key)
    away.set(key, row)
    next = Math.min(next, cardEnd(row))
    if (away.size > capacity) {
      let oldest
      for (const r of away.values()) if (!oldest || r.last < oldest.last) oldest = r
      erase(oldest.beacon.key)
    }
    if (!restoring && away.has(key)) change(key, row, cardEnd(row))
    return away.has(key)
  }
  function retire(proof, restoring = false) {
    sweep()
    if (!verified(proof, now())) return false
    const { key, seq } = proof
    if (floors.get(key)?.seq >= seq || away.get(key)?.beacon.seq >= seq) return false
    // The oldest one is dropped. Refusing would let a single sender lock out all others.
    if (!floors.has(key) && floors.size >= floorLimit) erase(floors.keys().next().value)
    away.delete(key)
    floors.delete(key)
    floors.set(key, proof)
    next = Math.min(next, proofEnd(proof))
    if (!restoring) change(key, { proof }, proofEnd(proof))
    return true
  }
  function restore(key, row) {
    if (row?.proof?.key === key) return retire(row.proof, true)
    if (row?.beacon?.key === key) return leave(row.beacon, row.last, true)
    return false
  }
  function page({ offset, kind }) {
    sweep()
    if (!Number.isSafeInteger(offset) || offset < 0 || !['proofs', 'cards'].includes(kind)) return
    const proofs = kind === 'proofs',
      size = proofs ? 128 : pageSize
    const source = proofs ? floors : away
    if (offset > source.size) return { type: 'past', kind, rows: [], more: false }
    const items = [...source.values()]
    if (!proofs) items.sort((a, b) => b.last - a.last)
    const rows = items.slice(offset, offset + size)
    return { type: 'past', kind, rows, more: offset + size < items.length }
  }
  return {
    leave,
    retire,
    page,
    sweep,
    restore,
    accepts,
    proof: (key) => floors.get(key),
    known: (key) => floors.has(key) || away.has(key),
    room: (live) => live < floorLimit,
    arrive(beacon) {
      if (accepts(beacon)) erase(beacon.key)
    },
  }
}
