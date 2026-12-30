// Incomplete downloads are private to this process, never readable as files or served to anyone. A
// fresh encrypted request authenticates the owner again and verifies the complete hash before use.
const LIMIT = 12000000,
  COUNT = 24,
  AGE = 300000
export function fragments(now = Date.now) {
  const entries = new Map()
  let bytes = 0,
    epoch = 0
  function remove(k) {
    const row = entries.get(k)
    if (!row) return
    entries.delete(k)
    bytes -= row.data.length
    return row.data
  }
  function take(k) {
    const valid = entries.get(k)?.until > now(),
      bytes = remove(k)
    if (valid) return bytes
  }
  function keep(k, remote, data) {
    if (!data.length || data.length > LIMIT) return
    remove(k)
    while (entries.size >= COUNT || bytes + data.length > LIMIT) remove(entries.keys().next().value)
    entries.set(k, { remote, data: Buffer.from(data), until: now() + AGE })
    bytes += data.length
  }
  function clear(remote) {
    epoch++
    for (const [k, row] of entries) if (!remote || row.remote === remote) remove(k)
  }
  function sweep() {
    for (const [k, row] of entries) if (row.until <= now()) remove(k)
  }
  return {
    take,
    keep,
    clear,
    sweep,
    get epoch() {
      return epoch
    },
    get bytes() {
      return bytes
    },
  }
}
