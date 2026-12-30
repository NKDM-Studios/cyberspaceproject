// Private peer traffic on the signed, encrypted talk channel. The only
// selectable resource is the *current* avatar. No file names or paths.
import { createHash, randomBytes } from 'node:crypto'

const CHUNK = 24 * 1024 // 32 KiB encoded, below the 40,000 byte talk body limit.
const IDLE = 6000,
  MAX_AGE = 30_000
const validHash = (h) => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const exact = (b, fields) =>
  Object.keys(b).length === fields.length && fields.every((k) => Object.hasOwn(b, k))
const query = ['kind', 'code', 'hash', 'token'],
  reply = [...query, 'offset', 'data']
const none = Object.freeze({ hash: null, size: 0 })
const unavailable = () => Error('Avatar unavailable')

export function avatarWire({
  send,
  remote,
  room,
  allow,
  verify,
  model,
  activeAvatar,
  now,
  limit = 16384,
}) {
  if (!Number.isInteger(limit) || limit <= 0 || limit > 1048576)
    throw RangeError('Avatar byte limit')
  const reads = new Map(),
    writes = new Map()
  const supported = (m) =>
    m && validHash(m.hash) && Number.isInteger(m.size) && m.size > 0 && m.size <= limit
  function offer() {
    const m = model()
    return supported(m) ? { hash: m.hash, size: m.size } : none
  }
  // remote() checks both signed identity and live room membership, including
  // visibility, guest status, ignore list and mode, on every call.
  function mayFetch(to, hash) {
    const card = remote(to)
    return !!supported(card) && card.hash === hash
  }
  function live(s) {
    return s.code === room() && now() - s.start < MAX_AGE && now() - s.last < IDLE
  }
  function writable(s) {
    return writes.get(s.peer) === s && live(s) && remote(s.peer) && offer().hash === s.hash
  }
  function readable(s) {
    const card = remote(s.peer)
    return live(s) && card?.hash === s.hash && card.size === s.size
  }
  function prune(current) {
    for (const s of reads.values()) if (!readable(s)) s.finish()
    for (const s of writes.values()) {
      if (!live(s) || !remote(s.peer) || (current && current.hash !== s.hash)) writes.delete(s.peer)
    }
  }
  function stop() {
    for (const s of reads.values()) s.finish()
    writes.clear()
  }
  function fetchAvatar(peer, hash) {
    prune()
    if (!mayFetch(peer, hash)) return Promise.reject(unavailable())
    const prior = reads.get(peer)
    if (prior) return prior.promise
    if (
      reads.size >= 2 ||
      !allow('avatar-read:' + peer, 6, 10000) ||
      !allow('avatar-read', 64, 10000)
    )
      return Promise.reject(unavailable())
    const token = randomBytes(16).toString('hex'),
      code = room(),
      size = remote(peer).size
    const s = {
      peer,
      hash,
      token,
      code,
      size,
      offset: 0,
      bytes: Buffer.alloc(size),
      start: now(),
      last: now(),
    }
    s.promise = new Promise((resolve, reject) => {
      s.finish = (ok) => {
        if (reads.get(peer) !== s) return
        reads.delete(peer)
        clearTimeout(s.timer)
        if (ok) resolve(s.bytes)
        else reject(unavailable())
      }
    })
    s.arm = () => {
      clearTimeout(s.timer)
      s.last = now()
      s.timer = setTimeout(s.finish, Math.min(IDLE, MAX_AGE - (s.last - s.start)))
      s.timer.unref()
    }
    reads.set(peer, s)
    s.arm()
    try {
      send(peer, { kind: 'avatar-get', hash, token, code }).then(
        (ok) => {
          if (!ok) s.finish()
        },
        () => s.finish(),
      )
    } catch {
      s.finish()
    }
    return s.promise
  }

  async function transmit(s, bytes) {
    try {
      for (let offset = 0; offset < bytes.length; offset += CHUNK) {
        if (!writable(s) || !allow('avatar-out', 320, 10000)) break
        const data = bytes.subarray(offset, offset + CHUNK).toString('base64url')
        // One chunk per peer in flight. Its recipient must acknowledge it
        // before any further bytes can leave this node.
        if (
          !(await send(s.peer, {
            kind: 'avatar-chunk',
            hash: s.hash,
            token: s.token,
            code: s.code,
            offset,
            data,
          })) ||
          !live(s)
        )
          break
        s.last = now()
      }
    } catch {
      // The requester times out if the encrypted route disappears.
    } finally {
      if (writes.get(s.peer) === s) writes.delete(s.peer)
    }
  }
  function receive(peer, b, proof) {
    const { hash, token, code } = b
    if (
      !remote(peer) ||
      !code ||
      code !== room() ||
      !validHash(hash) ||
      typeof token !== 'string' ||
      !/^[a-f0-9]{32}$/.test(token)
    )
      return false
    if (b.kind === 'avatar-get') {
      if (
        !exact(b, query) ||
        writes.has(peer) ||
        writes.size >= 12 ||
        !allow('avatar-get:' + peer, 6, 10000) ||
        !allow('avatar-get', 96, 10000) ||
        !verify(proof, b, peer)
      )
        return false
      const current = offer()
      if (hash !== current.hash) return false
      const bytes = activeAvatar(hash)
      if (!Buffer.isBuffer(bytes) || bytes.length !== current.size || sha(bytes) !== hash)
        return false
      const s = { peer, hash, token, code, start: now(), last: now() }
      writes.set(peer, s)
      queueMicrotask(() => void transmit(s, bytes))
      return true
    }
    const s = reads.get(peer)
    if (
      b.kind !== 'avatar-chunk' ||
      !s ||
      token !== s.token ||
      hash !== s.hash ||
      !readable(s) ||
      !exact(b, reply) ||
      b.offset !== s.offset ||
      typeof b.data !== 'string'
    )
      return false
    const length = Math.min(CHUNK, s.size - s.offset)
    if (b.data.length !== Math.ceil((length * 4) / 3) || !verify(proof, b, peer)) return false
    const chunk = Buffer.from(b.data, 'base64url')
    if (chunk.length !== length || chunk.toString('base64url') !== b.data) return false
    chunk.copy(s.bytes, s.offset)
    s.offset += length
    if (s.offset === s.size) {
      const ok = sha(s.bytes) === hash
      s.finish(ok)
      return ok
    }
    s.arm()
    return true
  }
  return { offer, mayFetch, fetchAvatar, receive, stop, prune }
}
