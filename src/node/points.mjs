// Read and validate the owner's selected meeting points.
// The core and name synchronization use this list. Keep it outside the public description.
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { endpoint } from './csns/wire.mjs'
import { keyPattern } from './csns/cards.mjs'

// The default meeting point. It is entered once, at the very first start; if the user removes it,
// the list stays empty. Nothing is sent to it before the owner has made the node visible.
const HOUSE = 'https://csp.nkdm.studio#ed25519:bXEaCFgnSnvdpl6iGgslZ5qGkyZGm03SrPyhZXXYqUQ'

export function point(entry) {
  if (
    typeof entry !== 'string' ||
    entry.length > 512 ||
    !/^https?:\/\/[^\/\\#?@\s]+\/?#[^#\s]+$/.test(entry)
  )
    throw Error('point.format')
  const [origin, key] = entry.split('#')
  if (
    !keyPattern.test(key) ||
    Buffer.from(key.slice(8), 'base64url').toString('base64url') !== key.slice(8)
  )
    throw Error('point.key')
  let url
  try {
    url = endpoint(origin)
  } catch (e) {
    throw Error('point.url: ' + e.message)
  }
  if (process.env.N0_TEST_UDP && !/^http:\/\/127\.0\.0\.1:17\d{3}$/.test(url))
    throw Error('point.local')
  return { url, key }
}
export function readPoints(file) {
  if (!file) return []
  const s = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!s) return []
  if (!s.isFile() || s.nlink !== 1 || s.size > 16384) throw Error('point.file')
  const items = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  if (!Array.isArray(items) || items.length > 12) throw Error('point.limit')
  const list = items.map(point)
  if (new Set(list.map((p) => p.key)).size !== list.length) throw Error('point.duplicate')
  return list
}
export function firstPoint(file, env = process.env) {
  if (
    env.N0_CHANNEL ||
    env.N0_TEST_UDP ||
    env.N0_ONLY === 'loopback' ||
    fs.lstatSync(file, { throwIfNoEntry: false })
  )
    return false
  fs.writeFileSync(file, JSON.stringify([HOUSE], null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  return true
}
export function changePoint(file, { action, value }) {
  const list = readPoints(file)
  const { key, url } = point(value)
  const index = list.findIndex((p) => p.key === key)
  if (action === 'add' && index < 0) {
    if (list.length >= 12) throw Error('point.limit')
    list.push({ url, key })
  } else if (action === 'remove' && index >= 0 && list[index].url === url) list.splice(index, 1)
  else throw Error('point.duplicate')
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      list.map((p) => p.url + '#' + p.key),
      null,
      2,
    ) + '\n',
    { flag: 'wx', mode: 0o600 },
  )
  fs.renameSync(tmp, file)
}
