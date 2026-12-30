// Noise_NN_25519_AESGCM_SHA256, rev. 34. Only NN with two fresh key pairs.
// NN alone does NOT authenticate identities. The CSNS layer below signs
// the ephemeral offers and answers and binds both Ed25519 keys into the prologue.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto'
import { encode, signed, validSignature } from '../net/protocol.mjs'

const CLOCK = 120_000 // home computers are often some seconds off
const empty = Buffer.alloc(0)
const hash = (...parts) => createHash('sha256').update(Buffer.concat(parts)).digest()
const initial = Buffer.alloc(32)
initial.write('Noise_NN_25519_AESGCM_SHA256')
const derive = (salt, secret) => Buffer.from(hkdfSync('sha256', secret, salt, empty, 64))
const publicBytes = (key) =>
  Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x, 'base64url')
const ephemeral = () => generateKeyPairSync('x25519').privateKey

function cipher(key) {
  let n = 0n
  function apply(data, aad, read) {
    if (n >= 0xffffffffffffffffn || data.length > 65535 - (read ? 0 : 16))
      throw Error('Noise limit')
    const nonce = Buffer.alloc(12)
    nonce.writeBigUInt64BE(n, 4)
    const method = read ? createDecipheriv : createCipheriv
    const box = method('aes-256-gcm', key, nonce, { authTagLength: 16 })
    box.setAAD(aad)
    if (read) box.setAuthTag(data.subarray(-16))
    const out = Buffer.concat([box.update(read ? data.subarray(0, -16) : data), box.final()])
    n++
    return read ? out : Buffer.concat([out, box.getAuthTag()])
  }
  return {
    seal: (data, aad = empty) => apply(data, aad, false),
    open: (data, aad = empty) => apply(data, aad, true),
    clear: () => {
      key.fill(0)
      n = 0xffffffffffffffffn
    },
  }
}

export function handshake(prologue, first, own, reply = null, payload = empty) {
  const receive = !!reply
  const remote = (reply ?? first).subarray(0, 32)
  if (remote.length !== 32 || first.length < 32) throw Error('Noise key length')
  const publicKey = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'OKP',
      crv: 'X25519',
      x: remote.toString('base64url'),
    },
  })
  const e = receive ? remote : publicBytes(own)
  let h = hash(initial, prologue)
  h = hash(hash(h, first.subarray(0, 32)), first.subarray(32))
  h = hash(h, e)
  const shared = diffieHellman({ privateKey: own, publicKey })
  const mix = derive(initial, shared)
  shared.fill(0)
  const hs = cipher(mix.subarray(32))
  const encrypted = receive ? reply.subarray(32) : hs.seal(payload, h)
  const plain = receive ? hs.open(encrypted, h) : payload
  h = hash(h, encrypted)
  const split = derive(mix.subarray(0, 32), empty)
  mix.fill(0)
  const forward = cipher(split.subarray(0, 32)),
    reverse = cipher(split.subarray(32))
  return {
    answer: Buffer.concat([e, encrypted]),
    proof: h,
    plain,
    seal: (receive ? forward : reverse).seal,
    open: (receive ? reverse : forward).open,
    clear: () => {
      forward.clear()
      reverse.clear()
    },
  }
}

const prologue = ({ key, to, id }, protocol = 'csns-1') =>
  encode({ protocol, initiator: key, responder: to, id })
function verify(msg, type, from, to) {
  if (
    msg.type !== type ||
    msg.key !== from ||
    msg.to !== to ||
    !/^[0-9a-f]{32}$/.test(msg.id) ||
    !Number.isSafeInteger(msg.time) ||
    Math.abs(Date.now() - msg.time) > CLOCK ||
    !validSignature(msg)
  )
    throw Error('Invalid signed handshake')
}
function raw(s, n) {
  const bytes = Buffer.from(s, 'base64url')
  if (bytes.length !== n || bytes.toString('base64url') !== s) throw Error('Malformed key exchange')
  return bytes
}

export function initiate(key, to, privateKey) {
  let oneUse = ephemeral()
  const first = publicBytes(oneUse)
  const offer = signed(
    {
      type: 'csns-offer',
      key,
      to,
      id: randomBytes(16).toString('hex'),
      time: Date.now(),
      e: first.toString('base64url'),
    },
    privateKey,
  )
  return {
    offer,
    finish(msg) {
      verify(msg, 'csns-answer', to, key)
      if (offer.id !== msg.id || offer.e !== msg.offer) throw Error('Mismatched exchange')
      const state = handshake(prologue(offer), first, oneUse, raw(msg.e, 48))
      oneUse = null
      return state
    },
  }
}
export function respond(offer, key, from, privateKey, protocol = 'csns-1') {
  verify(offer, 'csns-offer', from, key)
  const state = handshake(prologue(offer, protocol), raw(offer.e, 32), ephemeral())
  const answer = signed(
    {
      type: 'csns-answer',
      key,
      to: from,
      id: offer.id,
      time: Date.now(),
      offer: offer.e,
      e: state.answer.toString('base64url'),
    },
    privateKey,
  )
  return { state, answer }
}
