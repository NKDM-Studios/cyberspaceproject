// Waiting holds only a ticket at the originating point: no filenames, addresses or stale offers in
// the queue. A line has one active turn per host. A second request joins the tail behind others.
const LONGEST = 180000 // one turn ends after three minutes, whatever the visitor sends
const MAX = 4096,
  HOST = 512,
  LINE = 24,
  ACTIVE = 10
const ticket = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
export function turns(admit, available, now = Date.now) {
  const lanes = new Map(),
    byLine = new Map()
  let count = 0
  function note(t, place) {
    t.line.send({ type: 'turn', from: t.to, id: t.id, place })
    t.report = now()
    t.place = place
  }
  function forget(t) {
    const held = byLine.get(t.line)
    if (!held?.delete(t.id)) return
    if (!held.size) byLine.delete(t.line)
    count--
    const lane = lanes.get(t.to)
    if (lane.active.get(t.line) === t) lane.active.delete(t.line)
    else lane.wait.delete(t)
    if (!lane.wait.size && !lane.active.size && !lane.recent.length) lanes.delete(t.to)
  }
  function advance(lane) {
    const at = now()
    // Leave room under the existing 32 pairs per line even when tiny downloads finish immediately.
    lane.recent = lane.recent.filter((x) => x > at - 2100)
    if (lane.active.size >= ACTIVE || lane.recent.length >= 18) return
    for (const t of lane.wait) {
      if (lane.active.has(t.line)) continue
      if (t.expires < at || !available(t)) {
        note(t, -1)
        forget(t)
        continue
      }
      lane.wait.delete(t)
      lane.active.set(t.line, t)
      lane.recent.push(at)
      t.expires = at + 30000
      t.end = at + LONGEST
      if (t.place) note(t, 0)
      else admit(t.line, { to: t.to, body: t.body })
      t.body = null
      if (lane.active.size >= ACTIVE || lane.recent.length >= 18) break
    }
  }
  function join(line, to, id, body) {
    if (!ticket(id) || body.length > 1024) return
    const held = byLine.get(line) ?? new Map()
    if (held.has(id)) return
    const lane = lanes.get(to) ?? { active: new Map(), wait: new Set(), recent: [] }
    const t = { line, to, id, body, expires: now() + 1800000 }
    if (
      count >= MAX ||
      held.size >= LINE ||
      lane.wait.size + lane.active.size >= HOST ||
      (!lanes.has(to) && lanes.size >= MAX)
    )
      return note(t, -1)
    lanes.set(to, lane)
    byLine.set(line, held)
    held.set(id, t)
    count++
    lane.wait.add(t)
    advance(lane)
    if (lane.wait.has(t)) {
      t.body = null
      note(t, lane.wait.size)
    }
  }
  function done(line, id) {
    const t = byLine.get(line)?.get(id)
    if (!t) return
    const lane = lanes.get(t.to)
    forget(t)
    advance(lane)
  }
  function touch(line, to) {
    const t = lanes.get(to)?.active.get(line)
    if (t) t.expires = Math.min(now() + 30000, t.end)
  }
  function leave(line) {
    const held = byLine.get(line)
    if (held) for (const t of held.values()) forget(t)
  }
  function sweep() {
    const at = now()
    for (const [to, lane] of lanes) {
      for (const t of lane.active.values()) if (t.expires < at || !available(t)) forget(t)
      advance(lane)
      let n = 0
      for (const t of lane.wait) {
        if (t.expires < at || !available(t)) {
          note(t, -1)
          forget(t)
          continue
        }
        if (++n !== t.place || at - t.report >= 2000) note(t, n)
      }
      if (!lane.active.size && !lane.wait.size && !lane.recent.length) lanes.delete(to)
    }
  }
  return {
    join,
    done,
    touch,
    leave,
    sweep,
    get size() {
      return count
    },
  }
}
