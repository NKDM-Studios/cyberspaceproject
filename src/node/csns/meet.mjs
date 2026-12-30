// CSNS-1 point. Only this process holds the point identity. A front-end terminates TLS. The origin
// binds exclusively to IPv4 loopback.
//   node src/node/csns/meet.mjs --port 8743 --dir <private folder> [--peer <url>#<key>] [--proxy]
//                               [--guestOrigin <origin>]
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { identity } from './installed.mjs'
import { authentic } from './cards.mjs'
import { accept, acceptGuest, dial, endpoint } from './wire.mjs'
import { pointFile } from './history-file.mjs'
import { LIMIT, pointCore } from './point.mjs'
export { LIMIT }

export async function startPoint({
  port = 0,
  dir,
  privateKey,
  proxy = false,
  observe,
  guestOrigin,
  nameAuthority,
  registry,
  versions,
}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Bad point port')
  privateKey ??= identity(dir)
  const known = new Map()
  const names =
    registry ??
    (nameAuthority
      ? await (
          await import('../names/sync.mjs')
        ).replica({
          dir: path.join(dir, 'names'),
          authority: nameAuthority,
          sources: () => [...known.values()],
        })
      : null)
  const storage = pointFile(dir)
  const point = pointCore({
    archive: storage.archive,
    privateKey,
    proxy,
    observe,
    guestOrigin,
    names,
    known,
    accept,
    acceptGuest,
    dial,
    versions,
  })
  const server = http.createServer(
    {
      maxHeaderSize: LIMIT.header,
      headersTimeout: LIMIT.headersMs,
      requestTimeout: LIMIT.headersMs,
    },
    (req, res) =>
      point.request(req, (code, data) => {
        res.writeHead(code, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(JSON.stringify(data))
      }),
  )
  server.maxConnections = LIMIT.lines
  server.on('upgrade', point.upgrade)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const info = { key: point.key, url: 'http://127.0.0.1:' + server.address().port }
  const sweep = setInterval(point.sweep, 1000),
    check = setInterval(point.heartbeat, LIMIT.heartbeat)
  return {
    info,
    addPeer: point.addPeer,
    status: point.status,
    totals: point.totals,
    stop() {
      clearInterval(sweep)
      clearInterval(check)
      point.stop()
      server.close()
      storage.close()
    },
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      dir: { type: 'string' },
      peer: { type: 'string', multiple: true },
      proxy: { type: 'boolean' },
      guestOrigin: { type: 'string' },
      nameAuthority: { type: 'string' },
    },
  })
  if (!values.dir || !values.port)
    throw Error(
      'Expected --port <n> --dir <store> [--peer <url>#<public-key>] [--proxy] [--guestOrigin <origin>]',
    )
  const point = await startPoint({ ...values, port: Number(values.port) })
  console.log(JSON.stringify(point.info))
  for (const target of values.peer ?? []) {
    const url = endpoint(target)
    let key = target.split('#')[1]
    if (!key) {
      const claim = await fetch(url + '/point', {
        redirect: 'error',
        signal: AbortSignal.timeout(LIMIT.handshake),
      }).then((r) => r.json())
      if (!authentic(claim, claim.key, LIMIT.clock)) throw Error('Invalid point identity')
      key = claim.key
    }
    point.addPeer({ key, url })
  }
}
