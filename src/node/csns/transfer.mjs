// Move requests and replies over an encrypted session between two nodes.
// client.mjs attaches the relay. Never give the meeting point access to the response body.
import { fragments } from './fragments.mjs'
import { initiate, respond } from './noise.mjs'
import { createHash } from 'node:crypto'
import { digest } from './cards.mjs'
import { LIMIT as LANG } from '../../viewer/lang.mjs'

const CHUNK = 32_768,
  FILE = 3_000_000,
  AGE = 10_000,
  WAIT = 6_000
const GUESTS = 64,
  PER_GUEST = 8 // openings by others, by one of them
const OFFERS = 512,
  READS = 64_000_000 // per second, all senders together
const OWN = 24,
  PER_HOST = 4,
  POSES = 8 // by this node: files at once, from one node, positions under way
// What a path may be. Size and hash stand in the signed card, or the name is
// made from the content (see X4b in docs/PROTOCOL.md).
function description(card, path) {
  if (path === '/space') return card.facade.space
  if (path === '/facade.glb') return card.facade.full
  const m = /^\/files\/([0-9a-f]{40})\.(png|jpg|webp|glb)$/.exec(path)
  return m ? { hash: 'sha256:' + m[1], most: m[2] === 'glb' ? LANG.model : LANG.image } : null
}
const matches = (data, { hash, bytes, most }) =>
  bytes === undefined
    ? data.length <= most &&
      createHash('sha256').update(data).digest('hex').startsWith(hash.slice(7))
    : data.length === bytes && digest(data) === hash
const coordinates = (v) =>
  Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
function pose(p) {
  if (
    typeof p?.id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,48}$/.test(p.id) ||
    !coordinates(p.position) ||
    !coordinates(p.direction) ||
    Math.hypot(...p.direction) < 1e-8 ||
    (p.place !== undefined && !/^[a-z][a-z0-9-]{0,30}$/.test(p.place))
  )
    throw Error('Invalid pose')
  return {
    id: p.id,
    position: p.position,
    direction: p.direction,
    ...(p.place === undefined ? {} : { place: p.place }),
  }
}

// A fresh channel per request. A receiver must prove possession of its
// ephemeral secret before a file path or other application data is sent.
// Exactly one chunk is in flight. ACKs supply backpressure. Reconnects use
// a new handshake and the verified object identifier, never the old keys.
export function transfers({
  key,
  privateKey,
  current,
  visit,
  publicFile,
  route,
  cardOf,
  receiveTalk,
  upload,
  recover,
}) {
  const partial = fragments()
  const sessions = new Map(),
    poses = new Map()
  let second = 0,
    offers = 0,
    reads = 0
  // The number of senders is not limited, so the work for all of them is.
  function work(count, bytes) {
    const now = Math.floor(Date.now() / 1000)
    if (now !== second) {
      second = now
      offers = reads = 0
    }
    offers += count
    reads += bytes
    return offers <= OFFERS && reads <= READS
  }
  function end(s, error) {
    if (!sessions.delete(s.id)) return
    if (s.ticket && s.line && !s.line.ended) {
      s.line.send?.({ type: 'turn-end', id: s.ticket })
      if (s.placed) s.onWait?.(0)
    }
    s.dispose?.()
    s.block?.abort()
    clearTimeout(s.timer)
    s.state?.clear()
    if (error) s.reject?.(error)
    else s.resolve?.()
  }
  function arm(s) {
    clearTimeout(s.timer)
    s.timer = setTimeout(() => end(s, Error('Stream timeout')), s.client ? WAIT : AGE)
  }
  function packet(s, obj) {
    arm(s)
    route(s.remote, JSON.stringify(obj), s.line)
  }
  function secure(s, msg) {
    const bytes = Buffer.from(JSON.stringify(msg))
    return { type: 'secure', id: s.id, data: s.state.seal(bytes).toString('base64url') }
  }
  function send(s, msg) {
    packet(s, secure(s, msg))
  }
  // Charge the actual encoded relay payload. The client's own requests
  // and acknowledgements do not compete with downloads by visitors.
  function reply(s, msg, last) {
    const frame = secure(s, msg)
    if (!upload) {
      packet(s, frame)
      if (last) end(s)
      return
    }
    const bytes = Buffer.byteLength(
      JSON.stringify({ type: 'relay', to: s.remote, body: JSON.stringify(frame) }),
    )
    s.waiting = true
    s.block = new AbortController()
    upload(bytes, s.block.signal)
      .then(() => {
        if (sessions.get(s.id) !== s) return
        const pub = current()
        if (!pub.visible || (s.data && pub.beacon.seq !== s.seq && open(s.path).hash !== s.hash))
          throw Error('Withdrawn')
        s.waiting = false
        s.block = null
        packet(s, frame)
        if (last) end(s)
      })
      .catch((error) => end(s, error))
  }
  // Only public bytes. The path never becomes a file name: publicFile looks
  // it up among the names of the public description.
  function open(path, hash) {
    const pub = current(),
      asset = description(pub.beacon, path)
    if (!asset || (hash !== undefined && hash !== asset.hash)) throw Error('Not public')
    if (!work(0, asset.bytes ?? asset.most)) throw Error('Busy')
    const data = path === '/space' ? Buffer.from(pub.space ?? '') : publicFile?.(path)
    if (!Buffer.isBuffer(data) || !data.length || data.length > FILE || !matches(data, asset))
      throw Error('Not public')
    return { data, hash: asset.hash }
  }
  function next(s) {
    const pub = current()
    if (!pub.visible) throw Error('Withdrawn')
    if (pub.beacon.seq !== s.seq) {
      // The description was published again: check that the file is still shown.
      if (open(s.path).hash !== s.hash) throw Error('Withdrawn')
      s.seq = pub.beacon.seq
    }
    const offset = s.offset,
      bytes = s.data.subarray(offset, offset + (upload ? 12288 : CHUNK))
    s.offset += bytes.length
    reply(
      s,
      { chunk: bytes.toString('base64'), offset, bytes: s.data.length },
      s.offset === s.data.length,
    )
  }
  function serve(s, msg) {
    const pub = current()
    if (!pub.visible) throw Error('Invisible')
    if (s.waiting) throw Error('Already submitted')
    if (s.data) {
      if (msg.ack !== s.offset) throw Error('Wrong offset')
      return next(s)
    }
    if (msg.path === '/talk' && receiveTalk) {
      // Exactly one submission per authenticated stream. Only the owner's
      // application can accept it. No result or content is sent on the SSE bus.
      s.waiting = true
      Promise.resolve(receiveTalk(s.remote, msg.envelope))
        .then((ok) => {
          if (sessions.get(s.id) !== s) return
          reply(s, { accepted: ok === true }, true)
        })
        .catch((error) => end(s, error))
      return
    }
    if (msg.path === '/pose') {
      const now = Date.now(),
        value = pose(msg.body)
      const times = (poses.get(s.remote) ?? []).filter((t) => t > now - 1000)
      if (times.length >= 10 || (!poses.has(s.remote) && poses.size >= 100))
        throw Error('Pose rate')
      poses.set(s.remote, [...times, now])
      return reply(s, { ok: true, poses: visit({ ...value, from: s.remote }) ?? [] }, true)
    }
    if (typeof msg.path !== 'string') throw Error('Not public')
    if (typeof msg.hash !== 'string') throw Error('Not public')
    const { data, hash } = open(msg.path, msg.hash)
    if (!Number.isInteger(msg.offset) || msg.offset < 0 || msg.offset >= data.length)
      throw Error('Not public')
    Object.assign(s, { path: msg.path, hash, data, offset: msg.offset, seq: pub.beacon.seq })
    next(s)
  }
  // Places for guests are limited and shared fairly: when all are taken, the
  // guest who holds the most gives one back, first one that was only opened.
  function admit(from) {
    const guests = [...sessions.values()].filter((s) => !s.client),
      held = new Map()
    for (const s of guests) held.set(s.remote, (held.get(s.remote) ?? 0) + 1)
    const mine = held.get(from) ?? 0
    if (mine >= PER_GUEST) return false
    if (guests.length < GUESTS) return true
    const weight = (s) => held.get(s.remote) * 2 + (s.proven ? 0 : 1)
    const worst = guests.reduce((a, b) => (weight(b) > weight(a) ? b : a))
    if (worst.proven && held.get(worst.remote) <= mine + 1) return false
    end(worst, Error('Crowded'))
    return true
  }
  function receive(from, body, line) {
    if (!current().visible) return
    let s
    try {
      const msg = JSON.parse(body)
      if (!/^[0-9a-f]{32}$/.test(msg.id)) return
      if (msg.type === 'csns-offer') {
        if (sessions.has(msg.id) || !work(1, 0) || !admit(from)) return
        const { state, answer } = respond(msg, key, from, privateKey)
        s = { id: msg.id, remote: from, state, line }
        sessions.set(s.id, s)
        return packet(s, answer)
      }
      const found = sessions.get(msg.id)
      if (!found || found.remote !== from) return
      s = found
      if (msg.type === 'csns-answer' && s.client && s.finish && !s.state) {
        s.state = s.finish(msg)
        return send(s, s.command())
      }
      if (!s.state || msg.type !== 'secure') return
      const plain = JSON.parse(s.state.open(Buffer.from(msg.data, 'base64url')).toString())
      s.proven = true
      if (s.client) s.accept(plain)
      else serve(s, plain)
    } catch (error) {
      // Without an answer the other side tries again. Declined is final.
      if (s?.state && !s.client && error.message !== 'Busy') {
        try {
          send(s, { error: 'Declined' })
        } catch {}
      }
      if (s) end(s, error)
    }
  }
  function turn({ id, from, place }, line) {
    const s = sessions.get(id)
    if (
      !s?.ticket ||
      s.line !== line ||
      s.remote !== from ||
      s.state ||
      !Number.isInteger(place) ||
      place < -1 ||
      place > 512
    )
      return
    if (place < 0 || Date.now() > s.deadline) return end(s, Error('Line closed'))
    if (place === 0 && !s.placed) return
    if (s.placed !== place) s.onWait?.(place)
    if (!sessions.has(id)) return
    s.placed = place
    if (place) {
      // A wait may exceed the lifetime of a signed offer. Discard its ephemeral state.
      s.finish = null
      return arm(s)
    }
    try {
      const { offer, finish } = initiate(key, from, privateKey)
      sessions.delete(id)
      s.id = offer.id
      s.finish = finish
      sessions.set(s.id, s)
      packet(s, offer)
    } catch (error) {
      end(s, error)
    }
  }
  function one(remote, command, accept, attempt, file) {
    return new Promise((resolve, reject) => {
      const { offer, finish } = initiate(key, remote, privateKey)
      const s = {
        id: offer.id,
        remote,
        finish,
        client: true,
        resolve,
        reject,
        command,
        accept: (msg) => {
          if (msg.error) throw Error('Declined')
          if (accept(msg)) end(s)
          else if (sessions.get(s.id) === s) send(s, { ack: command().offset })
        },
      }
      if (file) {
        const { signal, onWait } = file
        if (signal?.aborted) return reject(Error('Cancelled'))
        const cancel = () => end(s, Error('Cancelled'))
        signal?.addEventListener('abort', cancel, { once: true })
        const dispose = () => signal?.removeEventListener('abort', cancel)
        Object.assign(s, { ticket: s.id, onWait, dispose, deadline: Date.now() + 1800000 })
      }
      sessions.set(s.id, s)
      try {
        arm(s)
        s.line = route(remote, JSON.stringify(offer), null, attempt, file ? offer.id : undefined)
      } catch (error) {
        end(s, error)
      }
    })
  }
  // Files wait here for their turn. More at once would only be dropped by
  // the point or by the other node, and then cost a timeout each.
  const waiting = [],
    running = new Map()
  let busy = 0
  function advance() {
    for (let i = 0; busy < OWN && i < waiting.length;) {
      const { remote, go } = waiting[i],
        n = running.get(remote) ?? 0
      if (n >= PER_HOST) {
        i++
        continue
      }
      waiting.splice(i, 1)
      running.set(remote, n + 1)
      busy++
      go()
    }
  }
  async function request(remote, path, options) {
    if (path === '/pose') return fetchOne(remote, path, options)
    if (waiting.length >= 512) throw Error('Too many transfers')
    await new Promise((go) => {
      waiting.push({ remote, go })
      advance()
    })
    try {
      return await fetchOne(remote, path, options)
    } finally {
      busy--
      const n = running.get(remote) - 1
      if (n) running.set(remote, n)
      else running.delete(remote)
      advance()
    }
  }
  let moving = 0
  async function fetchOne(
    remote,
    path,
    { body, prefix = Buffer.alloc(0), onChunk, onWait, signal } = {},
  ) {
    if (!current().visible || !cardOf(remote)) throw Error('No visible route')
    if (path === '/pose') {
      if (moving >= POSES) throw Error('Too many transfers')
      const value = pose(body)
      let others = []
      moving++
      await one(
        remote,
        () => ({ path, body: value }),
        (msg) => {
          if (Array.isArray(msg.poses)) others = msg.poses.slice(0, 100).map(pose)
          return msg.ok === true
        },
        0,
      ).finally(() => {
        moving--
      })
      return others
    }
    const asset = description(cardOf(remote), path)
    if (
      !asset ||
      asset.bytes > FILE ||
      !Buffer.isBuffer(prefix) ||
      prefix.length > (asset.bytes ?? asset.most)
    )
      throw Error('Not public')
    const marker = remote + '/' + path + '/' + asset.hash,
      epoch = partial.epoch
    const saved = partial.take(marker)
    if (saved && saved.length > prefix.length) prefix = saved
    // The size of a file is only known with its first piece.
    let total = asset.bytes,
      data = Buffer.from(prefix),
      offset = prefix.length
    const grow = () => {
      data = Buffer.concat([data, Buffer.alloc(total - data.length)])
    }
    if (total) grow()
    const command = () => ({ path, hash: asset.hash, offset })
    function accept(msg) {
      const chunk = Buffer.from(msg.chunk, 'base64')
      if (!total && Number.isInteger(msg.bytes) && msg.bytes > offset && msg.bytes <= asset.most) {
        total = msg.bytes
        grow()
      }
      if (
        msg.offset !== offset ||
        !chunk.length ||
        chunk.length > CHUNK ||
        !(offset + chunk.length <= total)
      )
        throw Error('Invalid chunk')
      chunk.copy(data, offset)
      offset += chunk.length
      onChunk?.(chunk, offset, total)
      return offset === total
    }
    // Three tries without a single new piece are the end. A slow or shaky
    // line that still gets on may go on.
    for (let attempt = 0, idle = 0, last = offset; offset !== total; attempt++) {
      try {
        await one(remote, command, accept, attempt, { onWait, signal })
      } catch (e) {
        idle = offset > last ? 1 : idle + 1
        last = offset
        if (
          !current().visible ||
          !['Stream timeout', 'Line lost', 'No relay', 'Cancelled'].includes(e.message)
        )
          throw e
        if (idle < 3 && e.message !== 'Cancelled' && !signal?.aborted) {
          if (recover && !cardOf(remote)) await recover(remote, signal)
          const card = cardOf(remote)
          if (card && description(card, path)?.hash === asset.hash && !signal?.aborted) continue
        }
        if (epoch === partial.epoch && offset < total)
          partial.keep(marker, remote, data.subarray(0, offset))
        throw e
      }
    }
    if (!matches(data, asset)) throw Error('Content mismatch')
    const card = cardOf(remote)
    if (!card || description(card, path)?.hash !== asset.hash) throw Error('Withdrawn')
    return data
  }
  // Deliberately separate from request(): a public resource path is never
  // a way to send a message. The envelope and receipt travel inside Noise.
  let writing = 0
  async function talk(remote, envelope) {
    if (!current().visible || !cardOf(remote) || writing >= OWN) throw Error('No visible route')
    let ok = false
    writing++
    try {
      await one(
        remote,
        () => ({ path: '/talk', envelope }),
        (msg) => {
          ok = msg.accepted === true
          return true
        },
        0,
      )
      return ok
    } finally {
      writing--
    }
  }
  function sweep() {
    partial.sweep()
    for (const [k, v] of poses) if (v.at(-1) < Date.now() - 1000) poses.delete(k)
  }
  // Do not wait for a timeout when the line itself has gone.
  function lost(line) {
    if (line)
      for (const s of [...sessions.values()]) if (s.line === line) end(s, Error('Line lost'))
  }
  function forget(remote) {
    partial.clear(remote)
    for (const s of sessions.values())
      if (s.ticket && (!remote || remote === s.remote)) end(s, Error('Withdrawn'))
  }
  function stop() {
    partial.clear()
    for (const s of sessions.values()) end(s, Error('Stopped'))
    poses.clear()
  }
  return { receive, request, talk, turn, stop, sweep, lost, forget }
}
