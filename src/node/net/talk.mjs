// Private node-to-node messages. Public HTTP accepts only a signed Noise
// offer and one ciphertext. Delivery decisions are made over parent IPC.
import http from 'node:http'
import { encode, signed, keyId, validSignature } from './protocol.mjs'
import { digest } from './hash.mjs'
import { keyPattern } from '../csns/cards.mjs'
import { initiate, respond } from '../csns/noise.mjs'

const AGE = 120_000,
  MAX_BODY = 40_000,
  MAX_WIRE = 62_000,
  MAX_PENDING = 64
const uuid = (id) =>
  typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
const publicId = (key) =>
  typeof key === 'string' &&
  keyPattern.test(key) &&
  Buffer.from(key.slice(8), 'base64url').toString('base64url') === key.slice(8)

function bodyHash(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Expected object')
  const bytes = encode(body)
  if (bytes.length > MAX_BODY) throw Error('Oversized message')
  return digest(bytes)
}

// Recheck a stored note against its exact JSON value and both identities.
// The timestamp is checked at delivery only. Old, locally saved notes remain verifiable.
export function verifyTalk(proof, body, from, to) {
  try {
    return (
      !!proof &&
      proof.v === 1 &&
      proof.type === 'n0-talk' &&
      uuid(proof.id) &&
      Object.keys(proof).length === 8 &&
      proof.key === from &&
      proof.to === to &&
      publicId(from) &&
      publicId(to) &&
      from !== to &&
      Number.isSafeInteger(proof.time) &&
      proof.time > 0 &&
      proof.hash === bodyHash(body) &&
      validSignature(proof)
    )
  } catch {
    return false
  }
}

async function readWire(stream) {
  const chunks = []
  let length = 0
  for await (const chunk of stream) {
    if ((length += chunk.length) > MAX_WIRE) throw Error('Oversized frame')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks),
    msg = JSON.parse(bytes.toString())
  if (!encode(msg).equals(bytes)) throw Error('Bad frame')
  return msg
}
function post(peer, frame) {
  return new Promise((resolve, reject) => {
    const bytes = encode(frame)
    const req = http.request(
      {
        host: peer.address,
        port: peer.port,
        method: 'POST',
        path: '/talk',
        signal: AbortSignal.timeout(4500),
        headers: { 'content-type': 'application/octet-stream', 'content-length': bytes.length },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.destroy()
          return reject(Error('Declined'))
        }
        readWire(res).then(resolve, reject)
      },
    )
    req.on('error', reject)
    req.end(bytes)
  })
}
function seal(state, object) {
  return state.seal(encode(object)).toString('base64url')
}
function open(state, data) {
  if (typeof data !== 'string' || data.length > MAX_WIRE) throw Error('Bad packet')
  const cipher = Buffer.from(data, 'base64url')
  if (cipher.toString('base64url') !== data) throw Error('Bad encoding')
  const bytes = state.open(cipher),
    msg = JSON.parse(bytes.toString())
  if (!encode(msg).equals(bytes)) throw Error('Bad message')
  return msg
}

export function talkNetwork({ privateKey, current, home, point, lines, ipc = process }) {
  const key = keyId(privateKey),
    sessions = new Map(),
    pending = new Map(),
    seen = new Map()
  const nearby = (id) =>
    home()?.peers.find((p) => p.beacon.key === id && Date.parse(p.beacon.expires) > Date.now())
  const remote = (client, id) => client?.snapshot().peers.some((p) => p.beacon.key === id)
  const ready = () => current().visible && ipc.connected
  const queue = []
  let sending = 0,
    sweepAt = 0,
    remembered = 0
  function notify(message, onError = () => {}) {
    if (!ipc.connected) return onError()
    try {
      ipc.send(message, (error) => {
        if (error) onError()
      })
    } catch {
      onError()
    }
  }
  function accept(id, from, body, proof, via) {
    return new Promise((done) => {
      const finish = (ok) => {
        if (pending.get(id) !== finish) return
        clearTimeout(timer)
        pending.delete(id)
        done(ok === true)
      }
      const timer = setTimeout(() => finish(false), 3000)
      pending.set(id, finish)
      notify({ type: 'talk-receive', id, from, body, proof, via }, () => finish(false))
    })
  }
  async function deliver(from, envelope, via) {
    const { proof, body } = envelope ?? {}
    if (!ready() || !verifyTalk(proof, body, from, key)) return false
    const now = Date.now(),
      { id } = proof
    // Cover both directions of clock skew and the application's 48 pulses/s.
    // A single speaker may not consume the whole replay window.
    if (now >= sweepAt) {
      for (const [k, records] of seen) {
        for (const [n, until] of records)
          if (until < now) {
            records.delete(n)
            remembered--
          }
        if (!records.size) seen.delete(k)
      }
      sweepAt = now + 1000
    }
    const history = seen.get(from) ?? new Map()
    if (
      Math.abs(proof.time - now) > AGE ||
      pending.has(id) ||
      pending.size >= MAX_PENDING ||
      history.has(id) ||
      history.size >= 1024 ||
      remembered >= 12_800
    )
      return false
    history.set(id, proof.time + AGE)
    seen.set(from, history)
    remembered++
    if (via === 'point') {
      // The sender may be outside the small initial directory sample.
      // Resolve its authenticated key so replies work without a manual search.
      const client = point()
      if (
        !client ||
        (!remote(client, from) && !(await client.lookup(from))) ||
        client !== point() ||
        !remote(client, from) ||
        !ready()
      )
        return false
    }
    if (pending.has(id) || pending.size >= MAX_PENDING) return false
    return accept(id, from, body, proof, via)
  }

  // LAN requests use only a discovered peer's address. A submitted message
  // can never select an HTTP target or inject paths, headers or query strings.
  async function sendLAN(peer, envelope, carry = post) {
    const to = peer.beacon.key
    const exchange = initiate(key, to, privateKey)
    const state = exchange.finish(await carry(peer, exchange.offer))
    try {
      if (!ready() || !nearby(to)) return false
      const packet = { type: 'secure', id: exchange.offer.id, data: seal(state, envelope) }
      const response = await carry(peer, packet)
      if (response.type !== 'secure' || response.id !== packet.id) return false
      return open(state, response.data).accepted === true
    } finally {
      state.clear()
    }
  }
  function close(id) {
    const session = sessions.get(id)
    if (!session) return
    clearTimeout(session.timer)
    session.state.clear()
    sessions.delete(id)
  }
  // Unreachable computer: deliver over its line, or through the open node beside both. No answer
  // means nothing was delivered.
  const overLine = async (peer, frame) => {
    const answer = await lines.ask(peer, 'talk', frame)
    if (!answer) throw Error('No line')
    return answer
  }
  async function incoming(req, send) {
    if (!ready()) return send(404)
    if (req.headers.origin || req.headers['content-type'] !== 'application/octet-stream')
      return send(403)
    const answer = await take(await readWire(req), req.socket.remoteAddress.replace(/^::ffff:/, ''))
    return answer ? send(200, encode(answer), 'application/octet-stream') : send(403)
  }
  // Handles one frame from a neighbour at this address, however it arrived. null: refused.
  async function take(frame, address) {
    if (!ready()) return null
    if (frame.type === 'csns-offer') {
      const from = frame.key
      if (
        nearby(from)?.address !== address ||
        sessions.has(frame.id) ||
        sessions.size >= MAX_PENDING ||
        [...sessions.values()].filter((s) => s.from === from).length >= 6
      )
        return null
      const { state, answer } = respond(frame, key, from, privateKey)
      const timer = setTimeout(() => close(frame.id), 5000)
      sessions.set(frame.id, { from, address, state, timer })
      return answer
    }
    const s = sessions.get(frame.id)
    if (
      frame.type !== 'secure' ||
      !s ||
      s.taken ||
      s.address !== address ||
      nearby(s.from)?.address !== address
    )
      return null
    s.taken = true
    try {
      const accepted = await deliver(s.from, open(s.state, frame.data), 'lan')
      return { type: 'secure', id: frame.id, data: seal(s.state, { accepted }) }
    } finally {
      close(frame.id)
    }
  }
  async function send({ id, to, body }) {
    let ok = false,
      via = 'lan'
    try {
      if (!ready() || !uuid(id) || !publicId(to) || to === key) return
      const proof = signed(
        { v: 1, type: 'n0-talk', key, to, id, time: Date.now(), hash: bodyHash(body) },
        privateKey,
      )
      const peer = nearby(to)
      const envelope = { proof, body }
      let home = !!peer && peer.open !== false
      if (home) ok = await sendLAN(peer, envelope)
      else if (peer && lines && (peer.by || lines.has(to))) {
        try {
          ok = await sendLAN(peer, envelope, overLine)
          home = true
        } catch (error) {
          if (error.message !== 'No line') throw error
        }
      }
      if (!home) {
        via = 'point'
        const client = point()
        if (
          client &&
          (remote(client, to) || (await client.lookup(to))) &&
          client === point() &&
          ready()
        ) {
          ok = await client.talk(to, envelope)
        }
      }
    } catch {
      /* Do not disclose message contents, private keys or network details in logs. */
    } finally {
      notify({ type: 'talk-sent', id, ok, via })
    }
  }
  function advance() {
    while (sending < 24 && queue.length) {
      const { packet, deadline } = queue.shift()
      if (performance.now() > deadline) {
        notify({ type: 'talk-sent', id: packet.id, ok: false, via: 'lan' })
        continue
      }
      sending++
      send(packet).finally(() => {
        sending--
        advance()
      })
    }
  }
  ipc.on('message', (m) => {
    if (m?.type === 'talk-send') {
      if (queue.length + sending >= 128)
        return notify({ type: 'talk-sent', id: m.id, ok: false, via: 'lan' })
      queue.push({ packet: m, deadline: performance.now() + 2400 })
      advance()
    } else if (m?.type === 'talk-ack') pending.get(m.id)?.(m.ok)
  })
  function hide() {
    for (const { packet } of queue.splice(0))
      notify({ type: 'talk-sent', id: packet.id, ok: false, via: 'lan' })
    for (const finish of pending.values()) finish(false)
    for (const id of sessions.keys()) close(id)
  }
  ipc.on('disconnect', hide)
  return { incoming, take, hide, receiveTalk: (from, envelope) => deliver(from, envelope, 'point') }
}
