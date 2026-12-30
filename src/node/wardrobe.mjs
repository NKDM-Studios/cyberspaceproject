// The owner's display choices are local. A blocked model cannot be obtained
// through the local cache, even by a second, older viewer tab.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { AVATAR_GLB_BYTES, isAvatarGlb } from '../viewer/avatar-glb.mjs'
import { setAside } from './damaged.mjs'
const encodedLimit = 4 * Math.ceil(AVATAR_GLB_BYTES / 3)
const peer = (k) =>
  typeof k === 'string' &&
  /^ed25519:[A-Za-z0-9_-]{43}$/.test(k) &&
  Buffer.from(k.slice(8), 'base64url').toString('base64url') === k.slice(8)
const digest = (b) => createHash('sha256').update(b).digest('hex')
const allowed = (value) =>
  Number.isInteger(value?.limit) &&
  value.limit >= 0 &&
  value.limit <= 12 &&
  Array.isArray(value.blocked) &&
  value.blocked.length <= 2048 &&
  value.blocked.every(peer)
const exact = (b, ...keys) => Object.keys(b).every((k) => k === 'action' || keys.includes(k))

export function wardrobe({ dir, store, conversation, owner, body, changed }) {
  const file = join(dir, 'avatar-view.json')
  // Preserve future fields on disk without exposing them to a client or a peer.
  let view = { limit: 12, blocked: [] },
    original = {},
    damaged = false,
    pending = 0
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat) {
      if (!stat.isFile() || stat.nlink !== 1) throw Error()
      // Damaged means content that no program version writes. Known fields of another type may come
      // from a newer format.
      const text = stat.size <= 160000 ? fs.readFileSync(file, 'utf8') : ''
      damaged = true
      const doc = JSON.parse(text)
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw Error()
      damaged = false
      const known = { ...view, ...doc }
      if (!allowed(known)) throw Error()
      original = doc
      view = { limit: known.limit, blocked: known.blocked }
    }
  } catch {
    view = { limit: 0, blocked: [] }
    original = damaged ? {} : null
  } // show no model until the owner chooses again
  const status = () => ({ ...store.list(), color: store.color?.() ?? null, view })
  const save = (next) => {
    if (!original || !allowed(next)) return false
    const bytes = JSON.stringify({ ...original, ...next })
    if (Buffer.byteLength(bytes) > 160000) return false
    const temp = join(dir, 'avatar-view-' + randomUUID() + '.new')
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true })
    if (damaged) setAside(file)
    fs.renameSync(temp, file)
    damaged = false
    view = next
    changed(view)
    return true
  }
  const eligible = (k, h) => view.limit && !view.blocked.includes(k) && conversation.mayFetch(k, h)
  return async (req, end) => {
    const send = (code, result = {}) =>
      end(code, JSON.stringify(result), 'application/json', 'no-store')
    const { host, origin } = req.headers
    if (
      !owner(req) ||
      !isIP(req.socket.remoteAddress) ||
      !['localhost', '127.0.0.1', '[::1]'].some((h) => host === h + ':' + req.socket.localPort) ||
      ![undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site']) ||
      (origin !== undefined && origin !== 'http://' + host)
    )
      return send(403)
    if (!['GET', 'POST'].includes(req.method)) return send(405)
    if (
      req.method === 'POST' &&
      (origin !== 'http://' + host ||
        req.headers['content-type']?.split(';')[0] !== 'application/json')
    )
      return send(403)
    try {
      if (req.method === 'GET') return send(200, status())
      const b = await body(req, encodedLimit + 256)
      if (!b || typeof b !== 'object' || Array.isArray(b)) return send(422)
      switch (b.action) {
        case 'limit':
          if (!exact(b, 'limit') || !save({ ...view, limit: b.limit })) return send(422)
          break
        case 'block': {
          if (!exact(b, 'key', 'value') || !peer(b.key) || typeof b.value !== 'boolean')
            return send(422)
          const ids = new Set(view.blocked)
          if (b.value) ids.add(b.key)
          else ids.delete(b.key)
          if (!save({ ...view, blocked: [...ids] })) return send(422)
          break
        }
        case 'save': {
          if (!exact(b, 'id', 'text') || typeof b.text !== 'string') return send(422)
          const before = store.model().hash
          const saved = store.save(b.id, b.text)
          if (before !== store.model().hash) conversation.modelChanged()
          return send(200, { ...status(), saved })
        }
        case 'saveGlb': {
          if (!exact(b, 'id', 'glb') || typeof b.glb !== 'string' || b.glb.length > encodedLimit)
            return send(422)
          const bytes = Buffer.from(b.glb, 'base64')
          if (bytes.toString('base64') !== b.glb) return send(422)
          const before = store.model().hash
          const saved = store.saveGlb(b.id, bytes)
          if (before !== store.model().hash) conversation.modelChanged()
          return send(200, { ...status(), saved })
        }
        case 'activate':
          if (!exact(b, 'id', 'hash') || !Object.hasOwn(b, 'id')) return send(422)
          if (
            Object.hasOwn(b, 'hash') &&
            (!/^[a-f0-9]{64}$/.test(b.hash) ||
              store.list().items.find((item) => item.id === b.id)?.hash !== b.hash)
          )
            return send(409)
          store.activate(b.id)
          conversation.modelChanged()
          changed(view)
          break
        case 'color':
          if (!exact(b, 'color') || !Object.hasOwn(b, 'color')) return send(422)
          store.paint(b.color)
          conversation.modelChanged()
          changed(view)
          break
        case 'read':
          if (!exact(b, 'id')) return send(422)
          return send(200, { text: store.read(b.id) })
        case 'readGlb':
          if (!exact(b, 'id')) return send(422)
          return send(200, { glb: store.readGlb(b.id).toString('base64') })
        case 'fetch': {
          if (
            !exact(b, 'key', 'hash') ||
            !peer(b.key) ||
            typeof b.hash !== 'string' ||
            !/^[a-f0-9]{64}$/.test(b.hash)
          )
            return send(422)
          if (!eligible(b.key, b.hash)) return send(403)
          if (pending >= 2) return send(429)
          pending++
          try {
            let bytes = store.cacheGet(b.hash)
            if (!bytes) {
              bytes = await conversation.fetchAvatar(b.key, b.hash)
              if (!Buffer.isBuffer(bytes) || digest(bytes) !== b.hash) return send(502)
              if (!eligible(b.key, b.hash)) return send(403)
              store.cachePut(b.hash, bytes)
            }
            if (!eligible(b.key, b.hash) || digest(bytes) !== b.hash) return send(403)
            return end(
              200,
              bytes,
              isAvatarGlb(bytes) ? 'model/gltf-binary' : 'text/plain; charset=utf-8',
              'no-store',
            )
          } catch {
            return send(502)
          } finally {
            pending--
          }
        }
        default:
          return send(422)
      }
      return send(200, status())
    } catch (error) {
      return send(error === 413 ? 413 : 422)
    }
  }
}
