// Static asset rules and staging of update files. test-update uses the same header values on
// real HTTP responses.
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { CHUNK, sha, check, validRoot } from '../src/update/pack.mjs'

const common = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
}
const head = {
  ...common,
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
}
const part = {
  ...common,
  'Content-Type': 'application/octet-stream',
  'Cache-Control': 'public, max-age=31536000, immutable, no-transform',
}
const channels = /^(win32|darwin|linux)-(x64|arm64)$/
export function updateHeaders(path) {
  const [, channel, file, id, ...tail] = path.split('/')
  if (!channels.test(channel) || tail.length || !path.startsWith('/')) return
  if (file === 'head.json' && id === undefined) return head
  if (
    file === 'roots' &&
    /^[1-9]\d{0,15}\.json$/.test(id) &&
    Number.isSafeInteger(Number(id.slice(0, -5))) &&
    Number(id.slice(0, -5)) >= 2
  )
    return { ...part, 'Content-Type': 'application/json' }
  if (['objects', 'manifests'].includes(file) && /^[a-f0-9]{64}$/.test(id)) return part
}

export function headerFile(platforms) {
  const rules = []
  for (const platform of platforms) {
    if (!channels.test(platform)) throw Error('Unsupported channel')
    for (const pattern of ['head.json', 'objects/*', 'manifests/*', 'roots/*']) {
      const path = '/' + platform + '/' + pattern
      rules.push(
        path,
        ...Object.entries(
          updateHeaders(path.replace('*', pattern === 'roots/*' ? '2.json' : '0'.repeat(64))),
        ).map(([k, v]) => '  ' + k + ': ' + v),
      )
    }
  }
  return Buffer.from(rules.join('\n') + '\n')
}

// A staging directory is never a release directory. Only explicitly named channels and
// content-addressed regular files are copied. The client checks signatures and freshness.
export function updateFiles(source) {
  const files = new Map(),
    platforms = []
  function safe(file, dir) {
    const stat = lstatSync(file)
    if (
      stat.isSymbolicLink() ||
      (dir
        ? !stat.isDirectory()
        : !stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > CHUNK)
    )
      throw Error('Unsafe update path')
  }
  safe(source, true)
  for (const channel of readdirSync(source)) {
    if (!channels.test(channel)) throw Error('Unexpected channel')
    const root = join(source, channel)
    safe(root, true)
    if (
      !['head.json/manifests/objects', 'head.json/manifests/objects/roots'].includes(
        readdirSync(root).sort().join('/'),
      )
    )
      throw Error('Unexpected channel layout')
    platforms.push(channel)
    for (const dir of ['manifests', 'objects']) {
      safe(join(root, dir), true)
      for (const id of readdirSync(join(root, dir))) {
        const file = channel + '/' + dir + '/' + id
        if (!updateHeaders('/' + file)) throw Error('Unexpected name')
        safe(join(root, dir, id), false)
        const bytes = readFileSync(join(root, dir, id))
        if (sha(bytes) !== id) throw Error('Altered update content')
        files.set(file, bytes)
      }
    }
    safe(join(root, 'head.json'), false)
    const head = readFileSync(join(root, 'head.json'))
    if (head.length > 65536) throw Error('Head too large')
    const envelope = JSON.parse(head)
    const tip = JSON.parse(Buffer.from(envelope.payload, 'base64url'))
    if (!envelope.signatures?.length || (tip.id && !files.has(channel + '/manifests/' + tip.id)))
      throw Error('Incomplete update')
    // Validate public root transitions before staging them. Only the client has a pinned starting
    // root.
    if (readdirSync(root).includes('roots')) {
      const bridges = join(root, 'roots')
      safe(bridges, true)
      let n = 1,
        previous
      for (const id of readdirSync(bridges).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
        const file = channel + '/roots/' + id
        if (id !== ++n + '.json' || !updateHeaders('/' + file))
          throw Error('Unexpected root number')
        safe(join(bridges, id), false)
        const bytes = readFileSync(join(bridges, id))
        if (bytes.length > 65536) throw Error('Root too large')
        const next = JSON.parse(Buffer.from(JSON.parse(bytes).payload, 'base64url'))
        if (
          !validRoot(next) ||
          next.n !== n ||
          !validRoot(next.previous) ||
          next.previous.n !== n - 1 ||
          next.previous.root === next.root ||
          (previous && previous.root !== next.previous.root)
        )
          throw Error('Invalid transition')
        check(bytes, 'root', next.previous.root)
        check(bytes, 'root', next.root)
        previous = next
        files.set(file, bytes)
      }
      if (tip.root > n) throw Error('Missing root')
    } else if (tip.root > 1) throw Error('Missing root')
    files.set(channel + '/head.json', head)
  }
  if (!platforms.length) throw Error('Empty mirror')
  files.set('_headers', headerFile(platforms))
  return files
}
