// An opt-in lease advertises a fresh opaque avatar ID only to nearby
// people. The original signed presence format stays unchanged. Older
// clients see an ordinary avatar and never receive any tracking packets.
import { randomBytes } from 'node:crypto'
import { unpackPose } from '../viewer/xr-pose.mjs'

const marker = (id) => typeof id === 'string' && /^vxr6[0-9a-f]{24}$/.test(id)
const lease = 800,
  life = 600,
  range = 185,
  limit = 8
const invalid = { error: 'invalid' },
  unavailable = { error: 'unavailable' }

export function motion({ now, send, verify, allow, local, nearby, person }) {
  const latest = new Map(),
    pending = new Set()
  let grant = null,
    next = 0,
    timer
  function reset() {
    grant = null
    latest.clear()
    clearTimeout(timer)
    timer = undefined
  }
  function distance(peer, own) {
    if (!own?.position || !peer?.position) return Infinity
    return Math.hypot(...peer.position.map((v, i) => v - own.position[i]))
  }
  function current() {
    const own = local()
    if (
      !grant ||
      !own ||
      own.place !== grant.place ||
      own.avatar !== grant.avatar ||
      now() - grant.at >= lease
    )
      reset()
    return grant && own
  }
  function prune() {
    if (!current()) return
    for (const [k, p] of latest)
      if (now() - p.at >= life || person(k)?.avatar !== p.source) latest.delete(k)
  }
  // Even a crashed or closed tab must leave no retained movement. No
  // background job runs while the feature is inactive.
  function sweep() {
    prune()
    if (grant) timer = setTimeout(sweep, 200).unref()
  }
  function offer(k, avatar) {
    const own = current()
    return own && distance(person(k), own) < range ? grant.id : avatar
  }
  function receive(from, body, proof) {
    const own = current(),
      peer = person(from)
    if (
      !own ||
      !peer ||
      body.kind !== 'xr6' ||
      !marker(peer.avatar) ||
      body.source !== peer.avatar ||
      body.target !== grant.id ||
      distance(peer, own) >= range ||
      Object.keys(body).sort().join(' ') !== 'data kind source target' ||
      !allow('xr:' + from, 7, 1000) ||
      !allow('xr-total', 64, 1000) ||
      !verify(proof, body, from) ||
      !Number.isSafeInteger(proof.time) ||
      Math.abs(proof.time - now()) > 2000 ||
      proof.time <= (latest.get(from)?.stamp ?? 0)
    )
      return false
    try {
      unpackPose(body.data)
    } catch {
      return false
    }
    latest.set(from, { data: body.data, source: body.source, stamp: proof.time, at: now() })
    return true
  }
  function share(b, announce) {
    if (b.value === false) {
      if (Object.keys(b).sort().join(' ') !== 'action avatar value') return invalid
      if (grant && grant.avatar === b.avatar) {
        reset()
        for (const k of nearby().slice(0, 48)) void announce(k, true)
      }
      return { ok: true, frames: [] }
    }
    const own = local()
    if (
      !own ||
      !own.position ||
      own.avatar !== b.avatar ||
      own.place !== b.place ||
      marker(b.avatar)
    )
      return unavailable
    if (b.value !== true || Object.keys(b).sort().join(' ') !== 'action avatar data place value')
      return invalid
    try {
      unpackPose(b.data)
    } catch {
      return invalid
    }
    const at = now()
    if (at < next || !allow('xr-local', 6, 1000)) return { error: 'limit' }
    next = at + 165
    prune()
    const start = !grant
    if (start && !allow('xr-start', 3, 10000)) return { error: 'limit' }
    if (start)
      grant = { id: 'vxr6' + randomBytes(12).toString('hex'), avatar: b.avatar, place: b.place }
    grant.at = at
    if (start) timer = setTimeout(sweep, 200).unref()
    const peers = nearby()
      .map((key) => ({ key, peer: person(key) }))
      .filter((p) => distance(p.peer, own) < range)
      .sort((a, b) => distance(a.peer, own) - distance(b.peer, own))
    if (start) for (const { key } of peers.slice(0, 48)) void announce(key, true)
    const frames = []
    let sent = 0,
      bytes = 0
    const ready = peers.filter(
      (p) => marker(p.peer.avatar) && (at - p.peer.seen <= 2200 || latest.has(p.key)),
    )
    for (const { key, peer } of ready.slice(0, limit)) {
      const message = { kind: 'xr6', source: grant.id, target: peer.avatar, data: b.data }
      // No backlog of private poses. Drop a sample on a slow route.
      if (!pending.has(key)) {
        pending.add(key)
        void Promise.resolve(send(key, message))
          .catch(() => false)
          .finally(() => pending.delete(key))
        sent++
        bytes += Buffer.byteLength(JSON.stringify(message))
      }
      const previous = latest.get(key)
      if (previous) frames.push({ key, data: previous.data, age: at - previous.at })
    }
    return { ok: true, frames, sent, bytes }
  }
  return { offer, share, receive, prune, reset }
}
