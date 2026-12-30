// Checks whether a website may be shown inside the program, when the owner is about to open it.
// Reads only the response headers. The browser loads the page itself, in a sandboxed frame.
import https from 'node:https'
import { lookup } from 'node:dns'
import { publicHost, publicAddress } from '../viewer/web-places.js'

// Only addresses in the public network, so that no page of the home network can be asked through
// this.
const outward = (host, options, done) =>
  lookup(host, { family: 4, all: true }, (error, list) => {
    const found = error ? [] : list.filter((a) => publicAddress(a.address))
    if (!found.length) return done(error ?? Error('No public address'))
    options.all ? done(null, found) : done(null, found[0].address, 4)
  })
const head = (url) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        lookup: outward,
        agent: false,
        timeout: 5000,
        headers: { Accept: 'text/html' },
      },
      (res) => {
        resolve({ code: res.statusCode, headers: res.headers })
        res.destroy()
      },
    )
    req.on('timeout', () => req.destroy(Error('Too slow')))
    req.on('error', reject)
    req.end()
  })
// X-Frame-Options always refuses a foreign origin. The newer frame-ancestors rule lists who may
// embed.
function allows(headers, origin) {
  const rules = [headers['content-security-policy'] ?? '']
    .flat()
    .join(',')
    .split(/[;,]/)
    .map((s) => s.trim().toLowerCase().split(/\s+/))
  const lists = rules.filter((r) => r[0] === 'frame-ancestors')
  if (!lists.length) return !headers['x-frame-options']
  const any = new Set(['*', 'http:', origin, origin.replace(/:\d+$/, ':*')])
  return lists.every((list) => list.slice(1).some((source) => any.has(source)))
}
export async function framed(to, origin, ask = head) {
  try {
    let url = new URL(to)
    for (let i = 0; i < 4; i++) {
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        (url.port && url.port !== '443') ||
        !publicHost(url.hostname)
      )
        return false
      const { code, headers } = await ask(url)
      if (code >= 300 && code < 400 && headers.location) {
        url = new URL(headers.location, url)
        continue
      }
      return code >= 200 && code < 300 && allows(headers, origin)
    }
  } catch {
    // Not reachable: the browser reports that itself.
  }
  return false
}
