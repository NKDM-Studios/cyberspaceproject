// Validate a bounded list of anonymous light changes from the room.
// A malformed batch causes the client to discard the whole session.
export function applyLights(rows, delta, self) {
  if (!Array.isArray(delta) || delta.length > 1000) throw Error('room delta')
  for (const item of delta) {
    if (!Array.isArray(item) || ![1, 4, 7].includes(item.length)) throw Error('room row')
    const [id, ...v] = item
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9]{16}$/.test(id) ||
      id === self ||
      v.some((x) => !Number.isSafeInteger(x) || Math.abs(x) > 10000000) ||
      (v.length === 6 && Math.abs(Math.hypot(...v.slice(3)) - 100) >= 2)
    )
      throw Error('pose')
    if (!v.length) rows.delete(id)
    else rows.set(id, [id, ...v.slice(0, 3).map((n) => n / 10), ...v.slice(3).map((n) => n / 100)])
  }
  if (rows.size > 999 || [...rows.values()].filter((r) => r.length === 7).length > 32)
    throw Error('room overflow')
}
