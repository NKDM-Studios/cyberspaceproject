// Noise handshake test vectors with public fixture values only:
// Cacophony, Noise_NN_25519_AESGCM_SHA256.
// https://github.com/centromere/cacophony/blob/master/vectors/cacophony.txt
import assert from 'node:assert/strict'
import { generateKeyPairSync, createPrivateKey } from 'node:crypto'
import { keyId } from '../../src/node/net/protocol.mjs'
import { handshake, initiate, respond } from '../../src/node/csns/noise.mjs'

export function vectors() {
  const hex = (s) => Buffer.from(s, 'hex')
  const fixture = (s) =>
    createPrivateKey({
      key: hex('302e020100300506032b656e04220420' + s),
      format: 'der',
      type: 'pkcs8',
    })
  const a = fixture('893e28b9dc6ca8d611ab664754b8ceb7bac5117349a4439a6b0569da977c464a')
  const b = fixture('bbdb4cdbd309f1a1f2e1456967fe288cadd6f712d65dc7b7793d5e63da6b375b')
  const prologue = hex('4a6f686e2047616c74')
  const first = hex(
    'ca35def5ae56cec33dc2036731ab14896bc4c75dbb07a61f879f8e3afa4c79444c756477696720766f6e204d69736573',
  )
  const responder = handshake(prologue, first, b, null, hex('4d757272617920526f746862617264'))
  assert.deepEqual(
    responder.answer,
    hex(
      '95ebc60d2b1fa672c1f46a8aa265ef51bfe38e7ccb39ec5be34069f144808843934ff73eebb9d930ebf62b8e4db8133ca936872b5551efd7c9989c646d8cf0',
    ),
  )
  const initiator = handshake(prologue, first, a, responder.answer)
  assert.deepEqual(
    initiator.proof,
    hex('6301958d25cd7d1ffe6ad7d0ca2ad284b4e478d9acd9198f7750432d225043d0'),
  )
  assert.deepEqual(
    initiator.seal(hex('462e20412e20486179656b')),
    hex('8d372b94914e80018211a344b8b1c5a2869492a0db46990c0362f3'),
  )
  assert.deepEqual(
    responder.seal(hex('4361726c204d656e676572')),
    hex('e183b0abd55550f9955fb05476d988c6f27628d7bbde111c39ccbc'),
  )
  const alice = generateKeyPairSync('ed25519').privateKey,
    bob = generateKeyPairSync('ed25519').privateKey
  const next = () => initiate(keyId(alice), keyId(bob), alice)
  const start = next()
  assert.throws(() => respond(start.offer, keyId(alice), keyId(bob), alice))
  const { answer, state } = respond(start.offer, keyId(bob), keyId(alice), bob)
  assert.throws(() => next().finish(answer))
  const send = start.finish(answer)
  const text = Buffer.from('local test')
  const frame = send.seal(text)
  const altered = Buffer.from(frame)
  altered[0] ^= 1
  assert.throws(() => state.open(altered))
  assert.deepEqual(state.open(frame), text)
  assert.throws(() => state.open(frame))
  state.clear()
  send.clear()
}
