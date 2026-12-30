// Private settings. Only the local application can read or change them.
// A missing file permits a single migration. A broken file never does.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { languages } from '../viewer/words.js'
import { first, preferences, viewOf, bookmarkOf } from '../viewer/prefs.js'

const limit = 48 * 1024
const defaults = () => ({
  version: 1,
  language: 'en',
  prefs: first(),
  view: viewOf(),
  larger: false,
  webSites: true,
  best: null,
  bookmarks: [],
})
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// Version 1 is also read by early, exact-schema builds. Keep extensions in a
// separate owner file, never in the browser response or the strict v1 file.
function split(raw, schema) {
  const known = { ...schema },
    extra = Object.create(null)
  for (const [k, v] of Object.entries(raw)) {
    if (!Object.hasOwn(schema, k)) {
      extra[k] = v
      continue
    }
    if (object(v) && object(schema[k])) {
      const [a, b] = split(v, schema[k])
      known[k] = a
      if (Object.keys(b).length) extra[k] = b
    } else known[k] = v
  }
  return [known, extra]
}
function valid(value) {
  if (
    !object(value) ||
    !isDeepStrictEqual(Object.keys(value).sort(), Object.keys(defaults()).sort())
  )
    return false
  const { version, language, prefs, view, larger, webSites, best, bookmarks } = value
  if (
    version !== 1 ||
    !languages.includes(language) ||
    typeof larger !== 'boolean' ||
    typeof webSites !== 'boolean'
  )
    return false
  if (best !== null && !(Number.isFinite(best) && best > 0 && best <= 86400)) return false
  if (!isDeepStrictEqual(view, viewOf(view)) || !isDeepStrictEqual(prefs, preferences(prefs)))
    return false
  return (
    Array.isArray(bookmarks) &&
    bookmarks.length <= 100 &&
    bookmarks.every((b) => object(b) && isDeepStrictEqual(b, bookmarkOf(b))) &&
    new Set(bookmarks.map((b) => b.address)).size === bookmarks.length
  )
}

const parse = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
async function readBody(req) {
  if (+req.headers['content-length'] > limit) throw 413
  const chunks = []
  let total = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length
    if (total > limit) throw 413
    chunks.push(chunk)
  }
  return parse(Buffer.concat(chunks))
}

export function memory(dir) {
  const file = join(dir, 'settings.json')
  function save(value) {
    const bytes = Buffer.from(JSON.stringify(value) + '\n')
    if (bytes.length > limit) throw Error('Settings too large')
    const temp = join(dir, 'settings-' + randomUUID() + '.new')
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(temp, file)
  }
  function load() {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat) return { fresh: true, settings: defaults() }
    if (!stat.isFile() || stat.nlink !== 1) throw Error('Regular settings file expected')
    const bytes = stat.size <= limit ? fs.readFileSync(file) : null
    let value
    if (bytes)
      try {
        value = parse(bytes)
      } catch {
        // Keep the original below.
      }
    if (object(value) && (value.version === 1 || value.version === undefined)) {
      const schema = defaults()
      if (object(value.view) && Object.hasOwn(value.view, 'crowd')) schema.view.crowd = 0
      const [known, extra] = split(value, schema)
      if (valid(known) && !isDeepStrictEqual(known, value)) {
        if (Object.keys(extra).length) {
          const more = join(dir, 'settings-additions.json'),
            st = fs.lstatSync(more, { throwIfNoEntry: false })
          if (st && (!st.isFile() || st.nlink !== 1 || st.size > limit))
            throw Error('Invalid settings extension')
          const previous = st ? parse(fs.readFileSync(more)) : {}
          const next = { ...previous, ...extra }
          for (const k of ['prefs', 'view'])
            if (object(extra[k])) next[k] = { ...previous[k], ...extra[k] }
          if (extra.prefs?.keys) next.prefs.keys = { ...previous.prefs?.keys, ...extra.prefs.keys }
          const tmp = join(dir, 'settings-extra-' + randomUUID() + '.new'),
            content = JSON.stringify(next)
          if (Buffer.byteLength(content) > limit) throw Error('Settings additions too large')
          fs.writeFileSync(tmp, content, { flag: 'wx', mode: 0o600, flush: true })
          fs.renameSync(tmp, more)
        }
        save(known)
        value = known
      }
    }
    if (valid(value)) return { fresh: false, settings: value }
    if (Number.isInteger(value?.version) && value.version > 1) throw Error('Newer settings version')
    const settings = defaults()
    fs.copyFileSync(
      file,
      join(dir, 'settings-damaged-' + randomUUID() + '.json'),
      fs.constants.COPYFILE_EXCL,
    )
    save(settings)
    return { fresh: false, recovered: true, settings }
  }
  return async (req, res) => {
    if (req.url !== '/settings') return false
    const reply = (status, data = {}) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        ...(status >= 400 ? { Connection: 'close' } : {}),
      })
      res.end(JSON.stringify(data))
      return true
    }
    const { host, origin } = req.headers
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !['localhost', '127.0.0.1', '[::1]'].some((h) => host === h + ':' + req.socket.localPort) ||
      ![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site']) ||
      (origin !== undefined && origin !== 'http://' + host)
    )
      return reply(403)
    if (!['GET', 'POST'].includes(req.method)) return reply(405)
    let request
    if (req.method === 'POST') {
      if (origin !== 'http://' + host) return reply(403)
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415)
      try {
        request = await readBody(req)
      } catch (e) {
        return reply(e === 413 ? 413 : 400)
      }
      if (
        !object(request) ||
        !object(request.settings) ||
        !Object.keys(request.settings).length ||
        Object.keys(request).some((k) => !['migrate', 'settings'].includes(k)) ||
        ('migrate' in request && request.migrate !== true) ||
        'version' in request.settings
      )
        return reply(422)
    }
    // Reading, checking and replacing are synchronous only for this bounded local file.
    // Always start from the latest disk state. A stale browser cannot repeat migration.
    try {
      const current = load()
      if (!request || (request.migrate && !current.fresh)) return reply(200, current)
      const next = { ...current.settings, ...request.settings }
      if (!valid(next)) return reply(422)
      if (
        current.settings.best !== null &&
        (next.best === null || next.best > current.settings.best)
      )
        next.best = current.settings.best
      if (current.fresh || !isDeepStrictEqual(next, current.settings)) save(next)
      return reply(200, { fresh: false, settings: next })
    } catch {
      return reply(503)
    }
  }
}
