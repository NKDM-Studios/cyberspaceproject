// Two independent Node endpoints, each with one prearranged loopback peer. Tests reachability
// and a signed challenge and never carries user traffic. This is neither a NAT traversal
// protocol nor a substitute for CSNS encryption.
import { createSocket } from 'node:dgram'
import { generateKeyPairSync, sign, verify, randomBytes, createPublicKey } from 'node:crypto'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

if (!process.send) {
  const pair = [0, 1].map((i) =>
    fork(fileURLToPath(import.meta.url), [String(i)], { windowsHide: true }),
  )
  const timer = setTimeout(() => {
    for (const child of pair) child.send('close')
  }, 9000)
  try {
    const keys = await Promise.all(pair.map((w) => once(w, 'message').then(([k]) => k)))
    const complete = Promise.all(pair.map((w) => once(w, 'message').then(([v]) => v)))
    const start = performance.now()
    pair.forEach((w, i) => w.send(keys[1 - i]))
    const result = await complete
    assert.deepEqual(result, [true, true])
    console.log(
      'PASS UDP 2 Node processes, signed challenge and reply, 96 bytes each, elapsed ms',
      Math.round(performance.now() - start),
    )
  } finally {
    clearTimeout(timer)
    for (const child of pair) if (child.connected) child.send('close')
  }
} else {
  const side = Number(process.argv[2]),
    host = '127.0.0.1',
    base = 17956
  const sock = createSocket('udp4')
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const context = Buffer.from('local-reachability-v1/' + side + '/')
  const challenge = randomBytes(32)
  let peer,
    answered = false
  const pending = []
  function packet(bytes, source) {
    if (
      source.address !== host ||
      source.port !== base + 1 - side ||
      bytes.length !== 96 ||
      answered
    )
      return
    if (!peer) {
      if (!pending.length) pending.push([bytes, source])
      return
    }
    const nonce = bytes.subarray(0, 32)
    if (!verify(null, Buffer.concat([context, nonce]), peer, bytes.subarray(32))) return
    if (side === 0 && !challenge.equals(nonce)) return
    answered = true
    if (side === 1) send(nonce)
    process.send(true)
  }
  function send(nonce) {
    const tag = Buffer.from('local-reachability-v1/' + (1 - side) + '/')
    const bytes = Buffer.concat([nonce, sign(null, Buffer.concat([tag, nonce]), privateKey)])
    sock.send(bytes, base + 1 - side, host)
  }
  process.on('message', (k) => {
    if (k === 'close') {
      sock.close()
      process.disconnect()
      return
    }
    peer = createPublicKey({ key: Buffer.from(k, 'base64'), type: 'spki', format: 'der' })
    if (!side) send(challenge)
    else for (const args of pending) packet(...args)
  })
  sock.on('message', packet)
  sock.bind(base + side, host, () =>
    process.send(publicKey.export({ format: 'der', type: 'spki' }).toString('base64')),
  )
}
