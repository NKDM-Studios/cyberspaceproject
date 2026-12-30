// One FIFO for the entire program. Cores ask for a byte allowance through
// their existing private IPC link. The owner never joins this queue.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

const rates = Object.freeze([1, 2, 5, 10, 20, 50, 100])
const standard = 5,
  block = 16384
const valid = (bytes) => Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 131072
const busy = () => Error('Visitor upload queue full or closed')

// One pending block per response. Idle time buys no burst. The clock is
// monotonic and an in-flight rate change takes effect on the existing queue.
export function budget(initial = standard) {
  let rate = initial * 125,
    credit = 0,
    last = performance.now(),
    timer
  const queue = []
  function accrue() {
    const now = performance.now()
    credit = queue.length ? Math.min(131072, credit + Math.max(0, now - last) * rate) : 0
    last = now
  }
  function pump() {
    clearTimeout(timer)
    accrue()
    while (queue.length) {
      const item = queue[0]
      if (item.bytes > credit) {
        timer = setTimeout(pump, Math.max(1, Math.ceil((item.bytes - credit) / rate)))
        return
      }
      credit -= item.bytes
      queue.shift()
      item.signal?.removeEventListener('abort', item.cancel)
      item.resolve()
    }
    credit = 0
  }
  function take(bytes, signal) {
    if (!valid(bytes) || signal?.aborted || queue.length >= 1024) return Promise.reject(busy())
    return new Promise((resolve, reject) => {
      const item = {
        bytes,
        resolve,
        signal,
        cancel() {
          const i = queue.indexOf(item)
          if (i < 0) return
          queue.splice(i, 1)
          reject(busy())
          if (i === 0) pump()
        },
      }
      signal?.addEventListener('abort', item.cancel, { once: true })
      if (!queue.length) last = performance.now()
      queue.push(item)
      if (queue.length === 1) pump()
    })
  }
  function set(mbps) {
    if (!rates.includes(mbps)) throw Error('Unsupported rate')
    accrue()
    rate = mbps * 125
    pump()
  }
  return { take, set }
}

// Cover normal HTTP bytes and event streams alike. Keep only a bounded
// backlog for a slow or disconnected reader and respect socket backpressure.
function httpMeter(take) {
  let waiting = 0
  return (req, res, owner, allowed = () => true) => {
    if (owner && !Object.hasOwn(req.headers, 'x-node-visitor')) return
    const controller = new AbortController(),
      { signal } = controller
    const write = res.write.bind(res),
      end = res.end.bind(res),
      queue = []
    let draining = false,
      closing = false,
      pending = 0
    function cancel() {
      controller.abort()
      waiting -= pending
      queue.length = pending = 0
    }
    res.once('close', cancel)
    async function flush() {
      draining = true
      try {
        while (queue.length) {
          const { data, cb, last } = queue[0]
          for (let offset = 0; offset < data.length; offset += block) {
            const part = data.subarray(offset, offset + block)
            await take(part.length, signal)
            if (signal.aborted || res.destroyed) return
            // A queued response may outlive the owner's public selection.
            if (!allowed()) {
              res.destroy()
              return
            }
            if (!write(part)) await once(res, 'drain', { signal })
            if (signal.aborted) return
          }
          pending -= data.length
          waiting -= data.length
          queue.shift()
          if (last) end(cb)
          else cb?.()
        }
      } catch {
        res.destroy()
      } finally {
        draining = false
      }
    }
    function add(chunk, encoding, cb, last) {
      if (closing || signal.aborted) return false
      if (typeof chunk === 'function') {
        cb = chunk
        chunk = null
      }
      if (typeof encoding === 'function') {
        cb = encoding
        encoding = undefined
      }
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk ?? '', encoding)
      if (
        queue.length >= 64 ||
        pending + data.length > 8 * 1024 * 1024 ||
        waiting + data.length > 96 * 1024 * 1024
      ) {
        res.destroy()
        return false
      }
      pending += data.length
      waiting += data.length
      closing = last
      queue.push({ data, cb, last })
      if (!draining) void flush()
      return true
    }
    res.write = (data, encoding, cb) => add(data, encoding, cb, false)
    res.end = (data, encoding, cb) => {
      add(data, encoding, cb, true)
      return res
    }
  }
}

export function uploadHost(dir) {
  const file = join(dir, 'upload.json')
  let mbps = standard,
    broken = false,
    config = {}
  try {
    const st = fs.lstatSync(file, { throwIfNoEntry: false })
    if (st) {
      if (!st.isFile() || st.nlink !== 1 || st.size > 4096) throw Error('Upload settings')
      config = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (config?.v !== 1 || !rates.includes(config.mbps)) throw Error('Upload settings')
      mbps = config.mbps
    }
  } catch {
    broken = true
  }
  const shared = budget(mbps)
  function attach(proc) {
    const pending = new Map()
    const reply = (id, ok) => {
      if (proc.connected) proc.send({ type: 'upload-permit', id, ok }, () => {})
    }
    function request(m) {
      if (!Number.isSafeInteger(m?.id)) return
      if (m.type === 'upload-cancel') return pending.get(m.id)?.abort()
      if (m.type !== 'upload-block') return
      if (pending.has(m.id) || pending.size >= 512 || !valid(m.bytes)) return reply(m.id, false)
      const abort = new AbortController()
      pending.set(m.id, abort)
      const finish = (ok) => {
        pending.delete(m.id)
        if (!abort.signal.aborted) reply(m.id, ok)
      }
      shared.take(m.bytes, abort.signal).then(
        () => finish(true),
        () => finish(false),
      )
    }
    proc.on('message', request)
    proc.once('disconnect', () => {
      proc.off('message', request)
      for (const abort of pending.values()) abort.abort()
      pending.clear()
    })
    if (proc.connected) proc.send({ type: 'upload-host' }, () => {})
  }
  async function http(req, end, body, owner) {
    const reply = (status, data = {}) =>
      end(status, JSON.stringify(data), 'application/json', 'no-store')
    const { host, origin } = req.headers
    if (
      !owner ||
      Object.hasOwn(req.headers, 'x-node-visitor') ||
      !['localhost', '127.0.0.1', '[::1]'].some((h) => host === h + ':' + req.socket.localPort) ||
      ![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site']) ||
      (origin !== undefined && origin !== 'http://' + host)
    )
      return reply(403)
    if (!['GET', 'POST'].includes(req.method)) return reply(405)
    if (req.method === 'POST') {
      if (origin !== 'http://' + host) return reply(403)
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415)
      let value
      try {
        value = await body(req, 128)
      } catch (e) {
        return reply(e === 413 ? 413 : 400)
      }
      if (!rates.includes(value?.mbps) || Object.keys(value).length !== 1) return reply(422)
      if (broken) return reply(409)
      try {
        const temp = file + '.' + randomUUID(),
          next = { ...config, v: 1, mbps: value.mbps }
        fs.writeFileSync(temp, JSON.stringify(next) + '\n', {
          mode: 0o600,
          flag: 'wx',
          flush: true,
        })
        fs.renameSync(temp, file)
        config = next
        mbps = next.mbps
        shared.set(mbps)
      } catch {
        return reply(503)
      }
    }
    return reply(200, { mbps, rates, broken })
  }
  return { attach, http, response: httpMeter(shared.take) }
}

export function uploadPeer(ipc = process) {
  const fallback = budget(),
    pending = new Map()
  let attached = false,
    serial = 0
  ipc.on('message', (m) => {
    if (m?.type === 'upload-host') attached = true
    else if (m?.type === 'upload-permit') pending.get(m.id)?.(m.ok === true)
  })
  ipc.once('disconnect', () => {
    for (const finish of pending.values()) finish(false)
  })
  function take(bytes, signal) {
    if (!attached) return fallback.take(bytes, signal) // a standalone core
    if (!ipc.connected || !valid(bytes) || signal?.aborted || pending.size >= 512)
      return Promise.reject(busy())
    return new Promise((resolve, reject) => {
      const id = ++serial
      function cancel() {
        if (ipc.connected) ipc.send({ type: 'upload-cancel', id }, () => {})
        finish(false)
      }
      function finish(ok) {
        if (!pending.delete(id)) return
        signal?.removeEventListener('abort', cancel)
        if (ok) resolve()
        else reject(busy())
      }
      pending.set(id, finish)
      signal?.addEventListener('abort', cancel, { once: true })
      ipc.send({ type: 'upload-block', id, bytes }, (error) => {
        if (error) finish(false)
      })
    })
  }
  return { take, response: httpMeter(take) }
}
