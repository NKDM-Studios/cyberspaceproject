// Private outbox in the program directory. Only a local, explicitly confirmed
// operation writes the approved content. Never store challenges or form tokens.
import { createHash, randomUUID } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'

const validId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const states = ['waiting', 'retry', 'rejected', 'uncertain']
const capacity = 16,
  maxTotal = 12_000_000,
  maxFile = 2_800_000,
  stateReserve = 768
async function payload(data) {
  const { source, topic, text, email, website, picture } = Object.fromEntries(data)
  const record = { source, topic, text, website }
  if (email) record.email = email
  if (picture)
    record.picture = {
      name: picture.name,
      type: picture.type,
      bytes: Buffer.from(await picture.arrayBuffer()).toString('base64'),
    }
  return record
}

function formOf(record) {
  const data = new FormData()
  for (const k of ['source', 'topic', 'text', 'website', 'email'])
    if (Object.hasOwn(record, k)) data.set(k, record[k])
  const p = record.picture
  if (p) data.set('picture', new Blob([Buffer.from(p.bytes, 'base64')], { type: p.type }), p.name)
  return data
}

export function outbox({ dir, address, readForm, submit, retryMs = 60_000 }) {
  if (!isAbsolute(dir)) throw Error('Feedback requires an absolute program directory')
  const folder = join(dir, 'feedback-outbox')
  const file = (id) => join(folder, id + '.json')
  const info = (name) => lstatSync(name, { throwIfNoEntry: false })
  function check(create = false) {
    if (!info(folder) && create) mkdirSync(folder, { mode: 0o700 })
    const s = info(folder)
    if (!s) return false
    if (!s.isDirectory() || s.isSymbolicLink()) throw 503
    return true
  }
  function ids() {
    if (!check()) return []
    return readdirSync(folder)
      .filter((n) => n.endsWith('.json') && validId.test(n.slice(0, -5)))
      .map((n) => n.slice(0, -5))
  }
  function stat(id) {
    const s = info(file(id))
    if (!s || !s.isFile() || s.nlink !== 1 || s.size > maxFile) throw 404
    return s
  }
  function load(id) {
    if (!validId.test(id) || !check()) throw 404
    stat(id)
    const item = JSON.parse(readFileSync(file(id), 'utf8'))
    if (
      item.v !== 1 ||
      item.id !== id ||
      !states.includes(item.state) ||
      !item.payload ||
      typeof item.payload.text !== 'string' ||
      typeof item.recipient !== 'string' ||
      !['bug', 'idea', 'other', 'translation'].includes(item.payload.topic) ||
      (item.payload.picture && !['image/png', 'image/jpeg'].includes(item.payload.picture.type)) ||
      item.digest !== hash(item.payload) ||
      !Number.isSafeInteger(item.time)
    )
      throw 503
    return item
  }
  function save(item, create = false) {
    check(true)
    const bytes = Buffer.from(JSON.stringify(item))
    if (bytes.length > maxFile) throw 413
    if (create) {
      const existing = ids()
      if (
        existing.length >= capacity ||
        existing.reduce((n, id) => n + stat(id).size, bytes.length) >
          maxTotal - capacity * stateReserve ||
        info(file(item.id))
      )
        throw 507
    } else stat(item.id)
    const tmp = join(folder, randomUUID() + '.tmp')
    writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true })
    try {
      renameSync(tmp, file(item.id))
    } catch (error) {
      unlinkSync(tmp)
      throw error
    }
  }
  function erase(id) {
    if (!check()) throw 404
    stat(id)
    unlinkSync(file(id))
  }
  const summary = ({ id, time, state, payload, recipient }) => ({
    id,
    time,
    state,
    recipient,
    topic: payload.topic,
    request: payload.topic === 'other' && payload.text.startsWith('[request] '),
  })
  // Bind the review to the actual recipient and state, including retries.
  const ticket = (item) => hash([item, address])
  const previews = new Map()
  let active = '',
    editing = false
  async function deliver(item, once = false) {
    if (active) throw 429
    if (!address) throw 409
    active = item.id
    try {
      // Reapply the validation to disk bytes before they can leave the program.
      const request = new Request('http://127.0.0.1/', {
        method: 'POST',
        body: formOf(item.payload),
      })
      const chunks = [Buffer.from(await request.arrayBuffer())]
      const data = await readForm({
        headers: Object.fromEntries(request.headers),
        iterator: () => chunks,
      })
      if (hash(await payload(data)) !== item.digest) throw 409
      // Record the uncertainty BEFORE contacting the service. A crash, timeout after
      // POST, unexpected response or refusal cannot trigger an automatic POST.
      item.state = 'uncertain'
      item.recipient = address
      item.revision = randomUUID()
      save(item)
      const attempt = {}
      let status
      try {
        status = await submit(data, address, attempt)
      } catch {
        status = 503
      }
      if (status === 201) erase(item.id)
      else {
        item.state =
          attempt.retry && once
            ? 'retry'
            : attempt.rejected
              ? 'rejected'
              : attempt.posted
                ? 'uncertain'
                : 'waiting'
        item.after = Date.now() + retryMs
        save(item)
      }
      return { id: item.id, state: status === 201 ? 'sent' : item.state, status }
    } finally {
      active = ''
    }
  }
  async function retry() {
    if (!address || active || editing) return
    try {
      for (const id of ids().slice(0, capacity)) {
        const item = load(id)
        if (item.state === 'retry' && item.recipient === address && Date.now() >= item.after) {
          await deliver(item) // explicit consent covered one additional attempt
          break
        }
      }
    } catch {
      /* Leave unreadable private files alone. No fallback destination. */
    }
  }
  const timer = address ? setInterval(retry, retryMs).unref() : null
  async function route(req, reply) {
    const [, base, op, id, ...extra] = req.url.split('/')
    const headers = req.headers
    if (base !== 'feedback' || extra.length || (id !== undefined && !validId.test(id)))
      return reply(404)
    if (
      req.method !== 'POST' ||
      headers.origin !== 'http://' + headers.host ||
      headers['x-cyberspace-feedback'] !== op
    )
      return reply(403)
    try {
      if (op === 'list' && !id) {
        const rows = ids()
          .slice(0, capacity)
          .map((id) => summary(load(id)))
          .sort((a, b) => a.time - b.time)
        return reply(200, { address, rows })
      }
      if (id) {
        if (active === id) return reply(409)
        const item = load(id)
        if (op === 'open')
          return reply(200, {
            ...summary(item),
            address,
            payload: item.payload,
            ticket: ticket(item),
          })
        if (headers['x-cyberspace-preview'] !== ticket(item)) return reply(409)
        if (op === 'delete') {
          erase(id)
          return reply(200, { ok: true })
        }
        if (op === 'deliver') {
          if (!address || headers['x-cyberspace-recipient'] !== address) return reply(409)
          const result = await deliver(item, headers['x-cyberspace-retry'] === 'once')
          return reply(result.status, result)
        }
      } else if (op === 'preview' || op === 'store') {
        if (editing) return reply(429)
        editing = true
        try {
          let data
          try {
            data = await payload(await readForm(req))
          } catch (error) {
            throw typeof error === 'number' ? error : 400
          }
          const digest = hash([address, data])
          if (op === 'preview') {
            const token = randomUUID()
            if (previews.size >= 32) previews.delete(previews.keys().next().value)
            previews.set(token, { digest, expires: Date.now() + 600_000 })
            return reply(200, { address, payload: data, ticket: token })
          }
          const token = headers['x-cyberspace-preview'],
            preview = previews.get(token)
          if (!preview || preview.digest !== digest || preview.expires < Date.now())
            return reply(409)
          const item = {
            v: 1,
            id: randomUUID(),
            time: Date.now(),
            state: 'waiting',
            recipient: '',
            payload: data,
            digest: hash(data),
          }
          save(item, true)
          previews.delete(token)
          return reply(201, { ...summary(item), ticket: ticket(item) })
        } finally {
          editing = false
        }
      }
      return reply(404)
    } catch (error) {
      return reply(typeof error === 'number' ? error : 503)
    }
  }
  return {
    route,
    close: () => {
      clearInterval(timer)
      previews.clear()
    },
  }
}
