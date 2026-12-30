// Keeps signed cards and withdrawals across restarts for the local server. Stored evidence is
// verified again. Remembered places never count as occupied, and a point's cards are not shared on
// the LAN.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { historical, verified, proofEnd, cardEnd } from './net/retirement.mjs'

export const MOST = 200,
  HEARD = 64,
  SHARED = 64,
  SIZE = 300_000 // met here, heard of from neighbours, passed on, bytes on the way
const minute = (t) => Math.floor(t / 60_000) * 60_000

export function remember(dir, { now = Date.now } = {}) {
  const folder = join(dir, 'cache'),
    file = join(folder, 'known.json')
  const rows = new Map(),
    hidden = new Map() // key -> {beacon,last,block,met}; key -> seq of the withdrawn card
  const proofs = new Map()
  let timer,
    writable = true,
    ready = false
  try {
    const s = fs.lstatSync(file)
    if (!s.isFile() || s.size > 12_000_000) throw Error()
    const old = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (old.v !== 1 || !Array.isArray(old.rows) || !Array.isArray(old.hidden)) throw Error()
    for (const [k, seq] of old.hidden.slice(-500))
      if (typeof k === 'string' && Number.isSafeInteger(seq)) hidden.set(k, seq)
    for (const r of (old.proofs ?? []).slice(0, 25000))
      retire(r?.proof, r?.local === true, r?.targets)
    for (const r of old.rows.slice(0, MOST + HEARD))
      put(r?.beacon, { last: r?.last, block: r?.block, met: r?.met === true, via: r?.via })
  } catch (e) {
    if (e.code !== 'ENOENT') writable = false
  } // damaged or unrecognised file: leave it unchanged and keep entries only in memory
  ready = true
  function save() {
    clearTimeout(timer)
    timer = null
    if (!writable) return
    try {
      fs.mkdirSync(folder, { recursive: true })
      if (!fs.lstatSync(folder).isDirectory()) return
      const next = file + '.' + randomBytes(8).toString('hex')
      const state = {
        v: 1,
        rows: [...rows.values()],
        hidden: [...hidden],
        proofs: [...proofs.values()],
      }
      fs.writeFileSync(next, JSON.stringify(state), { flag: 'wx', mode: 0o600, flush: true })
      fs.renameSync(next, file)
    } catch {
      // No space on the disk: entries are kept in memory until the program ends.
    }
  }
  function later() {
    if (ready) timer ??= setTimeout(save, 1000).unref()
  }
  function trim(met, limit) {
    const same = [...rows.values()].filter((r) => r.met === met)
    if (same.length > limit)
      rows.delete(same.reduce((a, b) => (b.last < a.last ? b : a)).beacon.key)
  }
  function blocked(beacon) {
    return (
      hidden.get(beacon.key) >= beacon.seq ||
      proofs.get(beacon.key)?.proof.seq >= beacon.seq ||
      rows.get(beacon.key)?.beacon.seq > beacon.seq
    )
  }
  function put(beacon, { last = now(), block = '0.0.0', met = true, via } = {}) {
    // Returns whether the card is remembered.
    if (!/^\d{1,3}(\.\d{1,3}){2}$/.test(block) || !historical(beacon, last, now())) return false
    if (via !== undefined && !/^ed25519:[A-Za-z0-9_-]{43}$/.test(via)) return false
    const old = rows.get(beacon.key)
    if (blocked(beacon)) return false
    hidden.delete(beacon.key)
    if (!met && old?.met) {
      if (old.beacon.seq === beacon.seq) return false
      via = old.via
      block = old.block
    }
    const seen = Math.max(minute(Math.min(last, now())), old?.last ?? 0)
    rows.set(beacon.key, {
      beacon,
      last: seen,
      block: via ? '0.0.0' : block,
      met: met || !!old?.met,
      ...(via && { via }),
    })
    trim(true, MOST)
    trim(false, HEARD)
    later()
    return rows.has(beacon.key)
  }
  function hide(key, seq = 0) {
    const old = rows.get(key)
    if (seq > 0 && old?.beacon.seq > seq) return
    const floor = hidden.get(key) ?? 0
    rows.delete(key)
    hidden.delete(key)
    hidden.set(key, Math.max(floor, seq, old?.beacon.seq ?? 0))
    if (hidden.size > 500) hidden.delete(hidden.keys().next().value)
    later()
  }
  function retire(proof, local = false, targets = []) {
    if (!verified(proof, now())) return false
    const { key, seq } = proof,
      old = proofs.get(key)
    if (old?.proof.seq > seq || (old?.proof.seq === seq && (!local || old.local))) return false
    if (!old && proofs.size >= 25000) return false
    const pending = Array.isArray(targets)
      ? targets.filter((k) => /^ed25519:[A-Za-z0-9_-]{43}$/.test(k)).slice(0, 12)
      : []
    proofs.set(key, { proof, local, ...(pending.length && { targets: pending }) })
    if (rows.get(key)?.beacon.seq < seq) rows.delete(key)
    later()
    return true
  }
  function prune() {
    const time = now()
    let changed = false
    for (const [k, row] of rows)
      if (cardEnd(row) <= time) {
        rows.delete(k)
        changed = true
      }
    for (const [k, item] of proofs)
      if (proofEnd(item.proof) <= time) {
        proofs.delete(k)
        changed = true
      }
    if (changed) later()
    return changed
  }
  function receipt({ key, via, seq }) {
    const item = proofs.get(key)
    if (item?.proof.seq !== seq || !item.targets?.includes(via)) return
    item.targets = item.targets.filter((k) => k !== via)
    later()
  }
  const pending = () => [...proofs.values()].filter((row) => row.targets?.length)
  function detach(points) {
    const allowed = new Set(points.map((p) => p.key))
    for (const item of pending()) item.targets = item.targets.filter((k) => allowed.has(k))
    later()
    for (const [k, row] of rows)
      if (row.via && !allowed.has(row.via)) {
        rows.delete(k)
        later()
      }
  }
  const localProofs = () =>
    [...proofs.values()].filter((r) => r.local && proofEnd(r.proof) > now()).map((r) => r.proof)
  // Only cards met directly by this node are passed on, one hop, like the cards of unreachable
  // computers.
  const share = (here) =>
    [...rows.values()]
      .filter((r) => r.met && !r.via && !here(r.beacon.key) && cardEnd(r) > now())
      .sort((a, b) => b.last - a.last)
      .slice(0, SHARED)
      .map((r) => ({ beacon: r.beacon, ago: Math.round((now() - r.last) / 60_000) }))
  function hear(list, block) {
    // Returns the keys that are new here.
    const fresh = []
    for (const r of Array.isArray(list) ? list.slice(0, SHARED) : []) {
      if (!Number.isSafeInteger(r?.ago) || r.ago < 0 || r.ago > 5_000_000) continue
      if (put(r.beacon, { last: now() - r.ago * 60_000, block, met: false }))
        fresh.push(r.beacon.key)
    }
    return fresh
  }
  return {
    put,
    hide,
    share,
    hear,
    save,
    retire,
    blocked,
    localProofs,
    prune,
    detach,
    pending,
    receipt,
    get: (key) => rows.get(key),
    keys: () => [...rows.keys()],
  }
}
