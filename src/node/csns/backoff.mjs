// Revisit a suspended point infrequently. Avoid a crowd on the first second of the month.
// The caller verifies the pause notice before applying this delay.
export function waitTime(until, now = Date.now(), random = Math.random) {
  const d = new Date(until)
  if (
    !Number.isSafeInteger(until) ||
    until <= now ||
    until > now + 32 * 86400000 ||
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) !== until
  )
    return 0
  return Math.min(until, now + 300000) + Math.floor(random() * 30000)
}
