// Connects to computers whose firewall accepts no inbound connections. Such a computer calls the
// open nodes and receives talk frames (sealed and signed end to end) and traveller positions over
// that line. Two such computers communicate through an open node with a line to each. No new port:
// the line is an upgrade on the open node's HTTP port (see csns/wire.mjs).
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { accept as upgrade, dialHome } from '../csns/wire.mjs'
import { signed, validSignature, keyId } from './protocol.mjs'

export const LINE = Object.freeze({
  in: 32,
  waiting: 8,
  out: 8,
  pending: 32,
  rate: 256,
  frame: 70_000,
  backlog: 280_000,
  fragments: 8,
  control: 16,
  handshake: 3000,
  answer: 4000,
  beat: 10_000,
  life: 600_000,
})
const plain = (address) => address?.replace(/^::ffff:/, '')

export function homeLines({
  privateKey,
  channel,
  visible,
  peer,
  handle,
  mark = () => {},
  lost = () => {},
  limits = LINE,
}) {
  const key = keyId(privateKey)
  const inbound = new Map(),
    outbound = new Map() // their key -> the line they opened to us, the line we opened to them
  const waiting = new Set()
  let count = 0

  // Open side: who may open a line, and what is sent down it.
  function accept(req, socket, head) {
    const address = plain(socket.remoteAddress)
    if (!visible() || waiting.size >= limits.waiting) return socket.destroy()
    const line = upgrade(req, socket, head, limits)
    if (!line) return
    waiting.add(line)
    const nonce = randomBytes(16).toString('hex'),
      timer = setTimeout(() => socket.destroy(), limits.handshake)
    line.once('close', () => {
      clearTimeout(timer)
      waiting.delete(line)
    })
    line.once('message', (msg) => {
      // Accept only a node that has been met and could not be reached, from the same address. The
      // nonce makes each proof valid for one line only.
      const who = typeof msg.key === 'string' ? peer(msg.key) : undefined
      if (
        msg.type !== 'line' ||
        msg.channel !== channel ||
        msg.to !== key ||
        msg.nonce !== nonce ||
        !validSignature(msg) ||
        !visible() ||
        who?.open !== false ||
        who.by ||
        plain(who.address) !== address ||
        (!inbound.has(msg.key) && inbound.size >= limits.in)
      )
        return socket.destroy()
      clearTimeout(timer)
      waiting.delete(line)
      inbound.get(msg.key)?.line.socket.destroy()
      const held = { line, asks: new Map(), next: 0 }
      inbound.set(msg.key, held)
      const beat = setInterval(() => (line.alive ? line.ping() : socket.destroy()), limits.beat)
      const end = setTimeout(() => line.close(), limits.life)
      line.on('message', (m) => {
        if (m.type === 'answer') held.asks.get(m.n)?.(m.body)
      })
      line.once('close', () => {
        clearInterval(beat)
        clearTimeout(end)
        for (const done of held.asks.values()) done(null)
        if (inbound.get(msg.key) === held) {
          inbound.delete(msg.key)
          mark(msg.key, false)
        }
      })
      line.send({ type: 'ready' })
      mark(msg.key, true)
    })
    line.send({ type: 'challenge', nonce })
  }
  function down(held, route, body) {
    return new Promise((resolve) => {
      if (held.asks.size >= limits.pending) return resolve(null)
      const n = ++held.next
      const done = (value) => {
        clearTimeout(timer)
        held.asks.delete(n)
        resolve(value ?? null)
      }
      const timer = setTimeout(done, limits.answer)
      held.asks.set(n, done)
      if (!held.line.send({ type: 'ask', n, route, body })) done(null)
    })
  }
  // Relay through an open node that knows both, when neither computer can be reached.
  function through({ address, port }, to, route, body) {
    return new Promise((resolve) => {
      const bytes = Buffer.from(JSON.stringify(body))
      const req = http.request(
        {
          host: address,
          port,
          method: 'POST',
          path: '/met/' + to + '/' + route,
          signal: AbortSignal.timeout(limits.answer + 500),
          headers: {
            'content-type': route === 'talk' ? 'application/octet-stream' : 'application/json',
            'content-length': bytes.length,
          },
        },
        async (res) => {
          try {
            const parts = []
            let length = 0
            for await (const part of res) {
              if ((length += part.length) > limits.frame) throw 0
              parts.push(part)
            }
            resolve(res.statusCode === 200 ? JSON.parse(Buffer.concat(parts)) : null)
          } catch {
            req.destroy()
            resolve(null)
          }
        },
      )
      req.on('error', () => resolve(null))
      req.end(bytes)
    })
  }

  // Unreachable side: one line to every open node that offers it.
  async function call({ beacon, address, port }) {
    const to = beacon.key
    if (!visible() || outbound.has(to) || outbound.size >= limits.out) return
    const held = {}
    outbound.set(to, held)
    const gone = () => {
      if (outbound.get(to) === held) outbound.delete(to)
    }
    try {
      const line = (held.line = await dialHome({ address, port }, limits))
      if (outbound.get(to) !== held) return line.socket.destroy()
      let since,
        busy = 0,
        budget = limits.rate
      const nothing = () => line.socket.destroy()
      let silent = setTimeout(nothing, limits.handshake)
      const second = setInterval(() => {
        budget = limits.rate
      }, 1000)
      line.socket.on('data', () => {
        if (since !== undefined) silent.refresh()
      })
      line.once('close', () => {
        clearTimeout(silent)
        clearInterval(second)
        gone()
        // the line had worked: call again soon, unlike after a refusal
        if (since !== undefined && performance.now() - since > limits.beat) lost()
      })
      line.on('message', async (msg) => {
        if (msg.type === 'challenge' && typeof msg.nonce === 'string')
          line.send(
            signed({ type: 'line', channel, key, to, nonce: msg.nonce.slice(0, 32) }, privateKey),
          )
        else if (msg.type === 'ready' && since === undefined) {
          since = performance.now()
          clearTimeout(silent)
          silent = setTimeout(nothing, limits.beat * 2.5)
        } else if (msg.type === 'ask' && since !== undefined && Number.isSafeInteger(msg.n)) {
          let body = null
          if (visible() && busy < limits.pending && --budget >= 0) {
            busy++
            try {
              body = await handle(to, msg.route, msg.body)
            } catch {
              // Declined without giving a reason.
            }
            busy--
          }
          line.send({ type: 'answer', n: msg.n, body })
        }
      })
    } catch {
      gone()
    }
  }

  // outgoing false: drop only the line opened to this computer and keep the line opened from it.
  function drop(id, outgoing = true) {
    for (const map of outgoing ? [inbound, outbound] : [inbound]) {
      const held = map.get(id)
      if (!held) continue
      map.delete(id)
      held.line?.socket.destroy()
      if (map === inbound) {
        for (const done of held.asks.values()) done(null)
        mark(id, false)
      }
    }
  }
  return {
    accept,
    call,
    drop,
    has: (id) => inbound.has(id),
    // The answer of the node's line, or of the open node beside it. null: there is no route, or the
    // request was declined.
    ask(to, route, body) {
      const held = inbound.get(to.beacon.key)
      if (held) return down(held, route, body)
      return to.by ? through(to, to.beacon.key, route, body) : Promise.resolve(null)
    },
    close() {
      for (const id of [...inbound.keys(), ...outbound.keys()]) drop(id)
      for (const line of waiting) line.socket.destroy()
    },
  }
}
