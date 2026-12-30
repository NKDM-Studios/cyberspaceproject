// RFC 6455 JSON text messages, no extension negotiation. Both ends use
// this implementation. The built-in HTTP client handles TLS for wss://.
import http from 'node:http'
import https from 'node:https'
import { EventEmitter } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { isUtf8 } from 'node:buffer'

const magic = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
export const acceptKey = (key) =>
  createHash('sha1')
    .update(key + magic)
    .digest('base64')
const upgrading = (h) =>
  h.upgrade?.toLowerCase() === 'websocket' &&
  h.connection
    ?.toLowerCase()
    .split(',')
    .some((t) => t.trim() === 'upgrade')
const empty = Buffer.alloc(0)
const mask = (b, k) => {
  for (let i = 0; i < b.length; i++) b[i] ^= k[i & 3]
}

import { endpoint } from './endpoint.mjs'
export { endpoint }

class Line extends EventEmitter {
  constructor(socket, head, client, limits) {
    super()
    this.socket = socket
    this.client = client
    this.limits = limits
    this.alive = true
    this.heard = performance.now()
    this.parts = []
    this.total = 0
    this.rest = empty
    this.filled = 0 // bytes of an unfinished frame in rest
    this.need = 2 // and how many it takes to read on
    socket.setNoDelay(true)
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      this.ended = true
      this.emit('close')
    })
    socket.on('end', () => socket.end())
    socket.on('data', (data) => {
      this.heard = performance.now()
      this.parse(data)
    })
    // Give the caller time to attach listeners to the upgraded line.
    socket.pause()
    setImmediate(() => {
      if (head.length) this.parse(head)
      socket.resume()
    })
  }
  write(op, payload) {
    const n = payload.length
    if (this.ended || this.socket.destroyed) return false
    if (n > this.limits.frame || this.socket.writableLength + n > this.limits.backlog) {
      this.socket.destroy()
      return false
    }
    const header = (n < 126 ? 2 : n < 65536 ? 4 : 10) + (this.client ? 4 : 0)
    const b = Buffer.allocUnsafe(header + n)
    b[0] = 128 | op
    b[1] = (this.client ? 128 : 0) | (n < 126 ? n : n < 65536 ? 126 : 127)
    if (n >= 65536) b.writeBigUInt64BE(BigInt(n), 2)
    else if (n >= 126) b.writeUInt16BE(n, 2)
    payload.copy(b, header)
    if (this.client) {
      const key = randomBytes(4)
      key.copy(b, header - 4)
      mask(b.subarray(header), key)
    }
    this.socket.write(b)
    return true
  }
  send(data) {
    return this.write(1, Buffer.from(JSON.stringify(data)))
  }
  ping() {
    this.alive = false
    this.write(9, empty)
  }
  close(code = 1000) {
    if (this.ended) return
    const bytes = Buffer.alloc(2)
    bytes.writeUInt16BE(code)
    this.write(8, bytes)
    this.ended = true
    this.rest = empty
    this.filled = 0
    this.parts = []
    this.socket.end()
    // A fixed time. An idle timer would be renewed by a peer that keeps sending.
    setTimeout(() => this.socket.destroy(), 500)
  }
  parse(data) {
    if (this.ended) return
    let b = data
    if (this.filled) {
      // Grows by doubling up to what the frame needs: trickled bytes are copied a bounded number of
      // times.
      const size = this.filled + data.length
      if (size > this.rest.length) {
        const grown = Buffer.allocUnsafe(Math.max(size, Math.min(this.need, this.rest.length * 2)))
        this.rest.copy(grown, 0, 0, this.filled)
        this.rest = grown
      }
      data.copy(this.rest, this.filled)
      this.filled = size
      if (size < this.need) return
      b = this.rest.subarray(0, size)
    }
    this.need = 2
    while (!this.ended && b.length >= 2) {
      const op = b[0] & 15,
        fin = !!(b[0] & 128),
        masked = !!(b[1] & 128),
        base = b[1] & 127
      if (
        b[0] & 112 ||
        masked === this.client ||
        ![0, 1, 8, 9, 10].includes(op) ||
        (op >= 8 && (!fin || base > 125))
      )
        return this.close(1002)
      const h = base === 127 ? 10 : base === 126 ? 4 : 2
      if (b.length < h) {
        this.need = h
        break
      }
      const n = h === 10 ? Number(b.readBigUInt64BE(2)) : h === 4 ? b.readUInt16BE(2) : base
      if ((h === 10 && n < 65536) || (h === 4 && n < 126)) return this.close(1002)
      if (n > this.limits.frame) return this.close(1009)
      const off = h + (masked ? 4 : 0)
      if (b.length < off + n) {
        this.need = off + n
        break
      }
      const body = b.subarray(off, off + n)
      if (masked) mask(body, b.subarray(h, h + 4))
      b = b.subarray(off + n)
      this.need = 2
      if (op === 8) {
        const code = n >= 2 ? body.readUInt16BE() : 1000
        if (
          n === 1 ||
          code < 1000 ||
          code >= 5000 ||
          [1004, 1005, 1006, 1015].includes(code) ||
          (code > 1015 && code < 3000) ||
          !isUtf8(body.subarray(2))
        )
          return this.close(1002)
        return this.close(code)
      }
      // Control frames reach no listener, so they are counted here.
      const second = Math.floor(this.heard / 1000)
      if (op >= 9 && second !== this.second) {
        this.second = second
        this.control = 0
      }
      if (op >= 9 && ++this.control > this.limits.control) return this.close(1008)
      if (op === 9) {
        this.write(10, body)
        continue
      }
      if (op === 10) {
        this.alive = true
        continue
      }
      if ((op === 0) !== !!this.parts.length) return this.close(1002)
      this.total += n
      if (this.total > this.limits.frame || this.parts.length >= this.limits.fragments)
        return this.close(1009)
      this.parts.push(body)
      if (!fin) continue
      const bytes = this.parts.length === 1 ? body : Buffer.concat(this.parts)
      this.parts = []
      this.total = 0
      if (!isUtf8(bytes)) return this.close(1007)
      try {
        const text = bytes.toString(),
          msg = JSON.parse(text)
        // The guest protocol has only flat records with string values and
        // requires the compact browser encoding. Reject duplicate fields.
        if (this.limits.compact && JSON.stringify(msg) !== text) return this.close(1008)
        if (!msg || (typeof msg.type !== 'string' && !(this.limits.poses && Array.isArray(msg))))
          return this.close(1008)
        this.emit('message', msg, bytes.length)
      } catch {
        return this.close(1008)
      }
    }
    this.rest = b.length ? b : empty
    this.filled = b.length
  }
}

export function accept(req, socket, head, limits) {
  // A pose transport checks the exact room path and shard before accepting an upgrade.
  const allowed = limits.poses === true ? req.url.startsWith('/room/') : req.url === '/line'
  return upgrade(req, socket, head, limits, allowed && req.headers.origin === undefined)
}

// A browser can never switch to the peer protocol or omit its origin.
export function acceptGuest(req, socket, head, limits, origin) {
  const allowed =
    req.url === '/guest' &&
    typeof origin === 'string' &&
    origin.length > 0 &&
    req.headers.origin === origin &&
    req.headersDistinct.origin?.length === 1
  return upgrade(req, socket, head, limits, allowed)
}

function upgrade(req, socket, head, limits, allowed) {
  const h = req.headers,
    key = h['sec-websocket-key']
  // Node hands the socket over without an error listener. With an unfinished body it is not even a
  // socket.
  socket.on('error', () => socket.destroy())
  if (typeof socket.setNoDelay !== 'function') {
    socket.destroy()
    return null
  }
  if (
    !allowed ||
    req.method !== 'GET' ||
    !h.host ||
    !upgrading(h) ||
    h['sec-websocket-version'] !== '13' ||
    !/^[A-Za-z0-9+/]{22}==$/.test(key) ||
    Buffer.from(key, 'base64').toString('base64') !== key
  ) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    setTimeout(() => socket.destroy(), 500)
    return null
  }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
      'Sec-WebSocket-Accept: ' +
      acceptKey(key) +
      '\r\n\r\n',
  )
  return new Line(socket, head, false, limits)
}

export function dial(url, limits) {
  const origin = endpoint(url)
  return open(
    (options) => (origin.startsWith('https:') ? https : http).get(origin + '/line', options),
    limits,
  )
}

// Inside the home network, to an address that discovery has verified, never to one out of a
// message.
export const dialHome = ({ address, port }, limits) =>
  open((options) => http.get({ host: address, port, path: '/line', ...options }), limits)

function open(get, limits) {
  const key = randomBytes(16).toString('base64')
  return new Promise((resolve, reject) => {
    const req = get({
      agent: false,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
      },
    })
    const timer = setTimeout(() => req.destroy(Error('Upgrade timeout')), limits.handshake)
    req.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    req.on('response', (res) => {
      clearTimeout(timer)
      res.destroy()
      reject(Error('Upgrade refused'))
    })
    req.on('upgrade', (res, socket, head) => {
      clearTimeout(timer)
      const h = res.headers
      if (
        res.statusCode !== 101 ||
        !upgrading(h) ||
        h['sec-websocket-accept'] !== acceptKey(key) ||
        h['sec-websocket-extensions'] ||
        h['sec-websocket-protocol']
      ) {
        socket.destroy()
        return reject(Error('Invalid WebSocket handshake'))
      }
      resolve(new Line(socket, head, true, limits))
    })
  })
}
