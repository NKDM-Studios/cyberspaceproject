// Meeting point counters stay in RAM. The only output is four integers.
// No IPs, names, routes, peer pairs, message bodies or persistent log.
import { createHmac, randomBytes } from 'node:crypto'

const day = 86400
export function pointTotals({ now = Date.now, capacity = 100000 } = {}) {
  const second = () => Math.floor(now() / 1000)
  const salt = randomBytes(32),
    recent = new Map(),
    buckets = new Uint32Array(day)
  let started = second(),
    cursor = started,
    visits = 0
  function advance() {
    const at = second()
    if (at < cursor || at - cursor >= day) {
      if (at < cursor) started = at
      cursor = at
      visits = 0
      recent.clear()
      buckets.fill(0)
    }
    while (cursor < at) {
      const i = ++cursor % day
      visits -= buckets[i]
      buckets[i] = 0
    }
    for (const [stamp, when] of recent) {
      if (when > at - day) break
      recent.delete(stamp)
    }
    return at
  }
  // The same node can be learned via two points and repeat a publication.
  // Refresh only its process-local equality token, with no public key or
  // stable cross-point identifier. Also touch it when its last route goes.
  function seen(key, entered = false) {
    const at = advance()
    const stamp = createHmac('sha256', salt).update(key).digest('base64url')
    recent.delete(stamp)
    if (recent.size >= capacity) {
      recent.delete(recent.keys().next().value)
      started = at
    }
    recent.set(stamp, at)
    if (entered) {
      buckets[at % day]++
      visits++
    }
  }
  function summary(online) {
    const at = advance()
    return {
      online,
      seen24: Math.max(online, recent.size),
      visits24: visits,
      coverageSeconds: Math.min(day, at - started),
    }
  }
  return { seen, summary }
}
