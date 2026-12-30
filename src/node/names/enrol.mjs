// An explicit owner action, independent of lookups, discovery and typing.
// The only destination is a configured operator. The core signs a fixed
// claim for itself and never receives a URL or arbitrary bytes to sign.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { endpoint } from '../csns/wire.mjs'
import { keyId, validSignature } from '../net/protocol.mjs'
import { digest, isHash } from './proof.mjs'
import { change, KEY_WAIT, validAge } from './book.mjs'
import { normalizeName, parseAddress } from './address.mjs'
import { resolveArea } from './areas.mjs'

const running = new WeakSet()
const status = (value) => ({ status: value })
const unavailable = () => status('unavailable')
const publicKey = (value) =>
  typeof value === 'string' &&
  /^ed25519:[A-Za-z0-9_-]{43}$/.test(value) &&
  Buffer.from(value.slice(8), 'base64url').toString('base64url') === value.slice(8)
const host = (value) => {
  const parsed = parseAddress(value)
  return parsed?.kind === 'domain' && !parsed.room && parsed.name === value
}

export function bindEnrolment(privateKey, ipc = process) {
  const key = keyId(privateKey)
  ipc.on('message', (message) => {
    if (message?.type !== 'name-claim' || typeof message.id !== 'string' || message.id.length > 64)
      return
    const { id, area, name, issuer, spare, domain, prev, slot = '', op = 'claim' } = message
    let request = null
    if (
      (op === 'claim' ||
        (op === 'apply' && prev === '') ||
        (op === 'release' && isHash(prev)) ||
        (op === 'renew' && isHash(prev) && area !== 'play')) &&
      (prev === '' ? slot === '' : typeof slot === 'string' && /^[A-Za-z0-9_-]{32}$/.test(slot)) &&
      typeof area === 'string' &&
      /^[a-z][a-z0-9-]{0,22}[a-z0-9]$/.test(area) &&
      !area.includes('--') &&
      !['home', 'central', 'city', 'land'].includes(area) &&
      typeof name === 'string' &&
      normalizeName(name) === name &&
      (prev === '' || isHash(prev)) &&
      publicKey(issuer) &&
      publicKey(spare) &&
      ![key, issuer].includes(spare) &&
      (domain === '' || host(domain))
    ) {
      request = change(
        { op, area, name, issuer, prev, slot, owner: key, spare, domain },
        privateKey,
      )
    }
    if (ipc.connected) ipc.send({ type: 'name-signed', id, request }, () => {})
  })
}

function ask(core, fields) {
  return new Promise((resolve) => {
    const id = randomUUID()
    function done(value = null) {
      clearTimeout(timer)
      core.off('message', receive)
      core.off('disconnect', done)
      resolve(value)
    }
    function receive(m) {
      if (m?.type === 'name-signed' && m.id === id) done(m.request)
    }
    const timer = setTimeout(done, 2500)
    core.on('message', receive)
    core.once('disconnect', done)
    try {
      core.send({ type: 'name-claim', id, ...fields }, (error) => {
        if (error) done()
      })
    } catch {
      done()
    }
  })
}

// Public identifiers only. No fallback address. Never accept operator URLs,
// issuer keys or spare keys from HTTP input, search results or a replica.
function settings(dir, area) {
  const file = join(dir, 'name-enrol.json')
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 32768) return
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  )
  let config
  try {
    const current = fs.fstatSync(fd)
    if (
      !current.isFile() ||
      current.nlink !== 1 ||
      current.size !== stat.size ||
      current.ino !== stat.ino ||
      current.dev !== stat.dev
    )
      return
    const buffer = Buffer.alloc(stat.size + 1)
    if (fs.readSync(fd, buffer) !== stat.size) return
    config = JSON.parse(buffer.toString('utf8', 0, stat.size))
  } finally {
    fs.closeSync(fd)
  }
  if (!publicKey(config?.spare) || !config.operators || !Object.hasOwn(config.operators, area))
    return
  const url = config.operators[area]
  if (typeof url !== 'string' || url.length > 512) return
  const origin = endpoint(url)
  if (url !== origin && url !== origin + '/') return
  const test = process.env.N0_ONLY === 'loopback' || process.env.N0_TEST_UDP
  if (test ? !/^http:\/\/127\.0\.0\.1:17\d{3}$/.test(origin) : !origin.startsWith('https://'))
    return
  return { origin, spare: config.spare, domain: config.domain }
}

// A receipt is portable with this presence. It contains no spelling, domain,
// sibling keys, installation number or self-reported date of creation.
function ageFile(dir, owner, issuer) {
  const file = join(dir, 'name-age.json'),
    stat = fs.lstatSync(file, { throwIfNoEntry: false })
  let receipts = []
  if (stat) {
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw Error('Invalid receipt file')
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (data?.v !== 1 || !Array.isArray(data.receipts) || data.receipts.length > 128)
      throw Error('Invalid receipt list')
    receipts = data.receipts.filter((r) => validAge(r, owner, r?.key))
  }
  const age = receipts.find((r) => r.key === issuer)
  function remember(value) {
    if (!validAge(value, owner, issuer)) return unavailable()
    if (age && age.at <= value.at) return { status: 'young', eligibleAt: age.at + KEY_WAIT }
    const next = file + '.' + randomUUID()
    const kept = receipts.filter((r) => r.key !== issuer).slice(-127)
    fs.writeFileSync(next, JSON.stringify({ v: 1, receipts: [value, ...kept] }) + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.renameSync(next, file)
    return { status: 'young', eligibleAt: value.at + KEY_WAIT }
  }
  return { age, remember }
}

async function submit(origin, request, base, age) {
  const response = await fetch(origin + '/names/claim', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request, base, age }),
    signal: AbortSignal.timeout(5000),
  })
  if (![200, 409].includes(response.status)) {
    await response.body?.cancel()
    if (response.status === 403 && request.opening.domain) return status('proof')
    if (response.status === 429) return status('limit')
    return unavailable()
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 524288) throw Error('Name response too large')
    chunks.push(chunk)
  }
  const packet = JSON.parse(Buffer.concat(chunks).toString())
  if (response.status === 409 && packet?.status === 'young')
    return { status: 'young', age: packet.age }
  // An invitation to apply can only change a button. It is not a grant.
  if (response.status === 409 && packet?.status === 'waiting' && request.op === 'claim')
    return status('waiting')
  // Only Book.apply can establish a conflicting signed prefix. An unsupported
  // allegation must not disable later requests.
  if (packet?.type === 'conflict' || packet?.type === 'behind') return { packet }
  if (packet?.base?.seq !== base.seq || packet.base.hash !== base.hash) return unavailable()
  const delta =
    packet.type === 'delta' &&
    packet.more === false &&
    Array.isArray(packet.entries) &&
    packet.entries.length > 0 &&
    packet.entries.length <= 128
  if (delta || packet.type === 'proof') return { packet }
  return unavailable()
}

export function enrolment({ dir, core, registry, key, keys = [] }) {
  return async (input) => {
    if (!core?.connected || !registry?.book || !registry.rows || running.has(registry))
      return unavailable()
    // One writer for the program, including simultaneous requests from separate cores.
    running.add(registry)
    try {
      if (registry.state().status === 'conflict') return status('conflict')
      const area = resolveArea(input?.area, registry.rows),
        name = normalizeName(input?.name)
      const row = registry.rows.find((r) => r.id === area && r.open),
        op = input?.op ?? 'claim'
      if (
        !row ||
        !name ||
        !['claim', 'renew', 'release', 'apply'].includes(op) ||
        (op === 'renew' && area === 'play')
      )
        return status('invalid')
      const config = settings(dir, area)
      if (!config || config.spare === row.key || keys.includes(config.spare)) return unavailable()
      const { origin, spare } = config
      const domain = row.proof === 'domain' ? config.domain : ''
      if (row.proof !== 'none' && (row.proof !== 'domain' || !host(domain))) return status('proof')
      let previous = registry.book.lookup(area, name)
      if (previous.status === 'unknown') {
        await registry.sync({ area, name })
        previous = registry.book.lookup(area, name)
      }
      if (registry.state().status === 'conflict') return status('conflict')
      if (
        !registry.rows.includes(row) ||
        previous.status === 'unknown' ||
        registry.state().status === 'catching-up'
      )
        return unavailable()
      const existing = op === 'renew' || op === 'release'
      if (existing) {
        if (
          !(
            ['active', 'warning'].includes(previous.status) ||
            (op === 'release' && ['expired', 'frozen'].includes(previous.status))
          ) ||
          previous.spare !== spare ||
          previous.domain !== domain
        )
          return unavailable()
      } else if (!['free', 'expired'].includes(previous.status)) return status('taken')
      const fields = {
        op,
        area,
        name: existing ? previous.name : name,
        issuer: row.key,
        spare,
        domain,
        prev: previous.binding ?? '',
        slot: previous.slot ?? '',
      }
      const base = registry.book.head(area)
      const request = await ask(core, fields)
      if (
        !request ||
        request.owner !== request.key ||
        (key && request.key !== key) ||
        request.type !== 'name-change/2' ||
        (existing && request.key !== previous.owner) ||
        request.accept !== '' ||
        !['op', 'area', 'issuer', 'spare', 'prev'].every((k) => request[k] === fields[k]) ||
        (fields.slot && request.slot !== fields.slot)
      )
        return unavailable()
      const { accept, opening, ...action } = request
      if (
        opening?.name !== fields.name ||
        opening.domain !== domain ||
        request.commitment !== digest({ type: 'name-opening/2', ...opening })
      )
        return unavailable()
      if (registry.state().status === 'conflict') return status('conflict')
      if (!validSignature(action) || !registry.rows.includes(row)) return unavailable()
      const local = [...new Set([...keys, request.key])]
      if (!local.every(publicKey)) return unavailable()
      const receipt = existing ? null : ageFile(dir, request.key, row.key)
      if (!existing) {
        const owned = registry.quota
          ? registry.quota(local)
          : local.flatMap((k) => registry.book.owned(k))
        if (owned.length >= 3) return status('limit')
        if (owned.some((r) => r.owner !== request.key && r.spare === spare)) return unavailable()
        if (receipt.age && receipt.age.at + KEY_WAIT > Date.now())
          return { status: 'young', eligibleAt: receipt.age.at + KEY_WAIT }
      }
      const result = await submit(origin, request, base, receipt?.age)
      if (registry.state().status === 'conflict') return status('conflict')
      if (result.status === 'young') return receipt?.remember(result.age) ?? unavailable()
      if (!result.packet) return result
      if (!registry.rows.includes(row)) return unavailable()
      // Only a checked grant from the pinned issuer counts. A plain 200
      // response, a claim for a different name or a stale history cannot win.
      registry.acceptGrant(result.packet, area, fields.name)
      const now = registry.book.lookup(area, name)
      const bodies =
        result.packet.type === 'delta'
          ? result.packet.entries.map((e) => e.body)
          : [result.packet.body, result.packet.receipt]
      if (op === 'release' || op === 'apply') {
        const match = bodies.some(
          (b) => b?.request?.sig === request.sig && b.request.op === op && b.until === b.at,
        )
        if (!match || now.status !== 'free') return unavailable()
        if (op === 'release') registry.quota?.(local, request.slot)
        return status(op === 'release' ? 'released' : 'applied')
      }
      if (['active', 'warning', 'frozen'].includes(now.status) && now.owner !== request.key)
        return status('taken')
      if (
        now.status !== 'active' ||
        now.owner !== request.key ||
        now.spare !== spare ||
        now.domain !== domain
      )
        return unavailable()
      if (
        !bodies.some(
          (b) =>
            b?.request?.sig === request.sig &&
            now.at === b.at &&
            now.since === b.since &&
            now.until === b.until,
        )
      )
        return unavailable()
      registry.quota?.(local)
      return status('active')
    } catch {
      return registry.state().status === 'conflict' ? status('conflict') : unavailable()
    } finally {
      running.delete(registry)
    }
  }
}
