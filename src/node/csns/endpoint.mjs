// Normalize a meeting point address and check its transport scheme.
// The point and guest gateway call this parser. Only loopback may use plain transport.
export function endpoint(url) {
  const u = new URL(url)
  if (
    u.username ||
    u.password ||
    u.search ||
    u.pathname !== '/' ||
    !['ws:', 'wss:', 'http:', 'https:'].includes(u.protocol)
  )
    throw Error('Expected a point origin')
  const secure = ['wss:', 'https:'].includes(u.protocol)
  if (!secure && !['127.0.0.1', '[::1]'].includes(u.hostname))
    throw Error('Plain transport is loopback only')
  return (secure ? 'https://' : 'http://') + u.host
}
