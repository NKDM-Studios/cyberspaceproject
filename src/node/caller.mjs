// Decide who sends a request: the owner at this computer or a visitor.
// serve.mjs asks once per request. A request that came through a proxy never counts as the owner's.
import { isIP } from 'node:net'

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
const PROXIED = [
  'forwarded',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
]
const HOME_NAME = /^[a-z0-9-]+(\.(local|lan|home|internal|fritz\.box|home\.arpa))?$/i

// With --no-owner no request counts as the owner's, for computers that also run programs of others.
export function ownerCheck({ disabled = false } = {}) {
  return (req) =>
    !disabled &&
    LOOPBACK.has(req.socket.remoteAddress) &&
    !Object.hasOwn(req.headers, 'x-node-visitor') &&
    !PROXIED.some((name) => Object.hasOwn(req.headers, name)) &&
    LOCAL_HOST.test(req.headers.host ?? '')
}

// A public domain that resolves to this computer must not give a web page access to the program.
export function knownHost(header) {
  if (typeof header !== 'string') return false
  let name
  try {
    name = new URL('http://' + header).hostname
  } catch {
    return false
  }
  return isIP(name.replace(/^\[|\]$/g, '')) !== 0 || HOME_NAME.test(name)
}
