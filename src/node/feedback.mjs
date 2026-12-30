// An explicit local action. The receiver comes only from the configuration
// of this process. No browser-supplied destinations, cookies or node data.
import { cleanImage, imageInfo } from '../viewer/glb.mjs'
import { outbox } from './feedback-queue.mjs'

const maxPicture = 2_000_000,
  limit = 2_032_768
function endpoint(value) {
  if (!value || value.length > 512) return ''
  try {
    const u = new URL(value)
    if (
      u.href !== value ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.pathname !== '/api/feedback'
    )
      return ''
    if (
      u.protocol === 'http:' &&
      u.hostname === '127.0.0.1' &&
      ((+u.port >= 17600 && +u.port <= 17999) ||
        (process.env.N0_ONLY === 'loopback' && +u.port >= 17550 && +u.port <= 17569))
    )
      return value
    if (
      process.env.N0_ONLY !== 'loopback' &&
      u.protocol === 'https:' &&
      !u.port &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(u.hostname)
    )
      return value
  } catch {
    /* an invalid setting disables feedback */
  }
  return ''
}

// Proof of the client, kept here because the single executable packages
// only src/. The receiving server verifies the same short-lived challenge.
const ascii = new TextEncoder()
async function proof({ token, difficulty, expires }) {
  if (
    typeof token !== 'string' ||
    token.length > 180 ||
    difficulty !== 12 ||
    !Number.isSafeInteger(expires)
  )
    throw Error('Invalid challenge')
  for (let n = 0; n < 131072 && Date.now() < expires; n += 32) {
    const hashes = await Promise.all(
      Array.from({ length: 32 }, (_, i) =>
        crypto.subtle.digest('SHA-256', ascii.encode(token + ':' + (n + i))),
      ),
    )
    const i = hashes.findIndex((hash) => new DataView(hash).getUint16(0) < 2 ** (16 - difficulty))
    if (i !== -1) return String(n + i)
    if (!(n % 1024)) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  throw Error('Challenge expired')
}

async function json(response) {
  const chunks = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.length
    if (total > 2048) throw Error('size')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}

async function submit(data, url, attempt = {}) {
  const options = {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  }
  let first
  // Only transient failures *before* submitting any content may be retried.
  try {
    first = await fetch(url + '/challenge', options)
  } catch (error) {
    attempt.retry =
      ['ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EAI_AGAIN', 'ETIMEDOUT'].includes(
        error.cause?.code,
      ) || error.name === 'TimeoutError'
    throw error
  }
  attempt.retry = [502, 503, 504].includes(first.status)
  attempt.rejected = first.status >= 400 && first.status < 500
  if (first.status !== 200) {
    await first.body?.cancel()
    return first.status === 429 ? 429 : 503
  }
  const c = await json(first)
  if (!/^\d{13}\.[0-9a-f-]{36}\.[a-f0-9]{64}$/.test(c.token) || c.expires > Date.now() + 300000)
    return 503
  data.set('token', c.token)
  data.set('nonce', await proof(c))
  attempt.posted = true
  const reply = await fetch(url, { ...options, method: 'POST', body: data })
  attempt.rejected = reply.status >= 400 && reply.status < 500
  if (reply.status !== 201) {
    await reply.body?.cancel()
    return [400, 413, 415, 429].includes(reply.status) ? reply.status : 503
  }
  return (await json(reply)).ok === true ? 201 : 503
}

async function readForm(req) {
  const type = req.headers['content-type'] || ''
  if (!/^multipart\/form-data;\s*boundary=(?:"[a-z0-9._-]{1,70}"|[a-z0-9._-]{1,70})$/i.test(type))
    throw 415
  if (+req.headers['content-length'] > limit) throw 413
  const chunks = []
  let total = 0
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    total += part.length
    if (total > limit) throw 413
    chunks.push(part)
  }
  const bytes = Buffer.concat(chunks),
    boundary = type.slice(type.indexOf('=') + 1).replaceAll('"', '')
  if (bytes.toString('latin1').split('--' + boundary, 9).length > 8) throw 400
  const input = await new Response(bytes, { headers: { 'Content-Type': type } }).formData()
  for (const [k, v] of input) {
    if (
      !['source', 'topic', 'text', 'email', 'picture', 'website'].includes(k) ||
      input.getAll(k).length !== 1 ||
      (k !== 'picture' && typeof v !== 'string')
    )
      throw 400
  }
  const { source, topic, text, email = '', picture, website } = Object.fromEntries(input)
  if (
    source !== 'app' ||
    website !== '' ||
    !['bug', 'idea', 'translation', 'other'].includes(topic)
  )
    throw 400
  if (
    !text?.trim() ||
    Array.from(text).length > 4000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\ufffd]/u.test(text)
  )
    throw 400
  if (
    email &&
    (email.length > 254 ||
      !/^[^\s@<>"\\]+@[^\s@<>"\\]+\.[^\s@<>"\\]+$/u.test(email) ||
      /[\x00-\x1f\x7f]/.test(email))
  )
    throw 400
  const data = new FormData()
  for (const [k, v] of Object.entries({ source, topic, text, website })) data.set(k, v)
  if (email) data.set('email', email)
  if (picture !== undefined) {
    if (!(picture instanceof Blob) || !picture.size) throw 400
    if (picture.size > maxPicture) throw 413
    try {
      const file = new Uint8Array(await picture.arrayBuffer())
      const ext = imageInfo(file, maxPicture).type
      if (
        !['png', 'jpg'].includes(ext) ||
        picture.type !== (ext === 'png' ? 'image/png' : 'image/jpeg')
      )
        throw 415
      data.set(
        'picture',
        new Blob([cleanImage(file, maxPicture)], { type: picture.type }),
        'view.' + ext,
      )
    } catch {
      throw 415
    }
  }
  return data
}

export function feedback({ dir, retryMs } = {}) {
  const address = endpoint(process.env.N0_FEEDBACK_URL)
  const queue = dir ? outbox({ dir, address, readForm, submit, retryMs }) : null
  let sending = false
  const handle = async (req, res) => {
    if (req.url !== '/feedback' && !(queue && req.url.startsWith('/feedback/'))) return false
    const reply = (status, data = { ok: status === 201 }) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        ...(status >= 400 ? { Connection: 'close' } : {}),
      })
      res.end(JSON.stringify(data))
      return true
    }
    const host = req.headers.host
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !['localhost', '127.0.0.1', '[::1]'].some((h) => host === h + ':' + req.socket.localPort) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return reply(403)
    if (req.url !== '/feedback') return queue.route(req, reply)
    if (req.method === 'GET') return reply(200, { address, queue: !!queue })
    // Keep the original transfer available to standalone clients. A full
    // program instance always requires an exact preview and approved outbox ID.
    if (queue) return reply(409)
    if (req.method !== 'POST' || !address) return reply(404)
    if (
      req.headers.origin !== 'http://' + host ||
      req.headers['x-cyberspace-feedback'] !== 'send' ||
      req.headers['x-cyberspace-recipient'] !== address
    )
      return reply(403)
    if (sending) return reply(429)
    sending = true
    try {
      let data
      try {
        data = await readForm(req)
      } catch (e) {
        return reply(typeof e === 'number' ? e : 400)
      }
      return reply(await submit(data, address))
    } catch {
      return reply(503)
    } finally {
      sending = false
    }
  }
  handle.close = () => queue?.close()
  return handle
}
