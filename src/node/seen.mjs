// Minimum age for shows comes from signed cards actually seen on this node.
// Day buckets, a local random salt, no names/hosts, no history of visits.
// Round up so that a day boundary can never shorten the seven days.
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import fs from 'node:fs'

const DAY = 86400000,
  MAX = 20000
export function sight(dir, now = Date.now) {
  const folder = join(dir, 'cache'),
    file = join(folder, 'shows.json')
  let salt = randomBytes(16).toString('hex'),
    last,
    timer,
    record = true
  const days = new Map()
  try {
    const s = fs.lstatSync(file)
    if (!s.isFile() || s.size > 1400000) throw Error()
    const old = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (old.v !== 1 || !/^[a-f0-9]{32}$/.test(old.salt) || !Array.isArray(old.days)) throw Error()
    salt = old.salt
    for (const [k, d] of old.days.slice(-MAX))
      if (/^[a-f0-9]{32}$/.test(k) && Number.isSafeInteger(d)) days.set(k, d)
  } catch (e) {
    if (e.code !== 'ENOENT') record = false
  }
  function save() {
    clearTimeout(timer)
    timer = null
    if (!record) return
    try {
      fs.mkdirSync(folder, { recursive: true })
      if (!fs.lstatSync(folder).isDirectory()) return
      const tmp = file + '.' + randomBytes(8).toString('hex')
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, salt, days: [...days] }), {
        flag: 'wx',
        mode: 0o600,
      })
      fs.renameSync(tmp, file)
    } catch {
      /* No persistent observation means a longer wait after restart. */
    }
  }
  function seen(d) {
    if (!d.presence || !/^ed25519:[A-Za-z0-9_-]{43}$/.test(d.key)) return d
    const today = Math.ceil(now() / DAY)
    if (last !== today) {
      last = today
      for (const [k, day] of days) if (day > today || day < today - 60) days.delete(k)
    }
    const key = createHash('sha256').update(salt).update(d.key).digest('hex').slice(0, 32)
    if (!days.has(key)) {
      if (days.size >= MAX) days.delete(days.keys().next().value)
      days.set(key, today)
      timer ??= setTimeout(save, 1000).unref()
    }
    // Return a private copy. Never sign, relay or mutate the source card.
    d.presence = { ...d.presence, ageVerified: days.get(key) * DAY }
    return d
  }
  return Object.assign(seen, { save })
}
