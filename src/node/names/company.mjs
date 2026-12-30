// Operator-side policy for the company area. Only a signed book request
// can cause a TXT check. Looking up a name never contacts its website.
import { readFile } from 'node:fs/promises'
import { hash } from 'node:crypto'
import { keyId, validSignature } from '../net/protocol.mjs'
import { nameKey, normalizeName, parseAddress } from './address.mjs'
import { digest } from './proof.mjs'

async function localAssets() {
  const { proofService } = await import('../../../web/ownership.mjs')
  const { publicHost, proofDomain } = await import('../../viewer/web-places.js')
  const catalogue = JSON.parse(
    await readFile(new URL('../../../web/places.json', import.meta.url), 'utf8'),
  )
  return { proofService, publicHost, proofDomain, catalogue }
}

// The actual DNS name remains unchanged, even when a short alias omits www.
// Only the local, trusted catalogue can grant a short name to a subdomain.
// Never guess a registrable domain from the last two components of a host.
function reservations(catalogue, publicHost) {
  const sites = new Map(),
    reserved = new Map()
  if (!Array.isArray(catalogue?.places) || !catalogue.places.length)
    throw Error('Missing company reservations')
  for (const { domain, name } of catalogue.places) {
    if (!publicHost(domain) || sites.has(domain) || typeof name !== 'string' || !name.trim())
      throw Error('Invalid company reservation')
    const host = domain.replace(/^www\./, '')
    const labels = [
      host.split('.')[0],
      host.replaceAll('.', '-'),
      domain.replaceAll('.', '-'),
      name.trim().replace(/\s+/g, '-'),
    ]
    const names = new Set(labels.map(normalizeName).filter(Boolean))
    sites.set(domain, names)
    for (const alias of names) {
      const key = nameKey(alias)
      if (!reserved.has(key)) reserved.set(key, new Set())
      reserved.get(key).add(domain)
    }
  }
  // An ambiguous alias stays locked. Every listed host must still have
  // a unique address, even for long, non-Latin or very short brand names.
  for (const [domain, aliases] of sites) {
    if ([...aliases].some((alias) => reserved.get(nameKey(alias)).size === 1)) continue
    const alias = 'site-' + hash('sha256', domain, 'hex').slice(0, 20)
    if (reserved.has(nameKey(alias))) throw Error('Ambiguous company fallback')
    aliases.add(alias)
    reserved.set(nameKey(alias), new Set([domain]))
  }
  return {
    reserved: (name) => [...(reserved.get(nameKey(name)) ?? [])],
    names(domain) {
      if (sites.has(domain))
        return [...sites.get(domain)].filter((a) => reserved.get(nameKey(a)).size === 1)
      const labels = domain.split('.')
      const aliases = [normalizeName(domain.replaceAll('.', '-'))]
      if (labels.length === 2) aliases.unshift(normalizeName(labels[0]))
      return [...new Set(aliases.filter((a) => a && !reserved.has(nameKey(a))))]
    },
  }
}

const deny = () => ({ status: 403 })
const limited = () => ({ status: 429 })
const identifier = (s) =>
  typeof s === 'string' &&
  /^ed25519:[A-Za-z0-9_-]{43}$/.test(s) &&
  Buffer.from(s.slice(8), 'base64url').toString('base64url') === s.slice(8)
const fields = 'accept area at commitment issuer key op opening owner prev sig slot spare type'
function bounded(lookup) {
  if (typeof lookup !== 'function') return
  return async (host) => {
    const controller = new AbortController()
    let timer
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(Error('TXT timeout'))
        }, 3000)
      })
      return await Promise.race([lookup(host, { signal: controller.signal }), timeout])
    } finally {
      clearTimeout(timer)
    }
  }
}

// The issuer and verifier are local dependencies. No key is created, loaded
// from a file, or sent to the resolver. A test zone can only serve its fixed
// reserved name in an isolated run, never any public host.
export async function company({ book, issuer, lookup, testZone }, assets) {
  const { catalogue, proofService, publicHost, proofDomain } = assets ?? (await localAssets())
  const policy = reservations(catalogue, publicHost)
  const key = keyId(issuer),
    checks = new Map(),
    pending = new Set()
  const isolated = process.env.N0_ONLY === 'loopback' || !!process.env.N0_TEST_UDP
  if (testZone && !isolated) throw Error('Test zone requires loopback isolation')
  const allowed = (domain) => {
    const host = parseAddress(domain)
    return (
      host?.kind === 'domain' &&
      host.name === domain &&
      domain.length <= 246 &&
      ((testZone && domain === proofDomain) || publicHost(domain))
    )
  }
  const names = (domain) => (allowed(domain) ? policy.names(domain) : [])
  const verifier = (domain, owner) =>
    proofService({
      owner: () => owner,
      domains: new Set([domain]),
      testZone,
      lookup: isolated ? undefined : bounded(lookup),
    })
  async function prepare(domain, owner) {
    if (!names(domain).length || !identifier(owner)) throw Error('Invalid company or key')
    return verifier(domain, owner).act({ action: 'prepare', domain })
  }
  async function issue(input, cursor, age) {
    try {
      // Snapshot all primitives before the asynchronous lookup. The grant
      // must name the same owner and domain that were actually verified.
      const request = { ...input, opening: { ...input?.opening } },
        base = { seq: cursor?.seq, hash: cursor?.hash }
      const { accept, opening, ...action } = request
      const { name, domain } = opening,
        { area, owner, op } = action
      if (
        Object.keys(request).sort().join(' ') !== fields ||
        Object.keys(opening).sort().join(' ') !== 'domain name salt' ||
        Object.entries({ ...action, ...opening, accept }).some(
          ([k, v]) => k !== 'at' && (typeof v !== 'string' || v.length > 253),
        ) ||
        area !== 'company' ||
        action.type !== 'name-change/2' ||
        action.issuer !== key ||
        action.commitment !== digest({ type: 'name-opening/2', ...opening }) ||
        !['claim', 'renew', 'move', 'recover', 'release', 'apply'].includes(op) ||
        normalizeName(name) !== name ||
        !names(domain).some((alias) => nameKey(alias) === nameKey(name)) ||
        !identifier(owner) ||
        !identifier(action.spare) ||
        action.spare === owner ||
        !Number.isSafeInteger(action.at) ||
        Math.abs(Date.now() - action.at) > 300000 ||
        !validSignature(action)
      )
        return deny()
      if (op !== 'move') {
        if (action.key !== owner || accept !== '') return deny()
      } else if (
        !validSignature({ type: 'name-accept/2', key: owner, change: digest(action), sig: accept })
      )
        return deny()
      const current = book.lookup(area, name)
      const changed = () => ({ status: 409, packet: book.delta(base, area, name, 128) })
      const prior = book.delta(base, area, name, 128)
      if (
        !['delta', 'proof'].includes(prior.type) ||
        prior.more ||
        prior.entries?.length >= 128 ||
        action.prev !== (current.binding ?? '') ||
        (current.status === 'frozen' && op !== 'release') ||
        current.status === 'unknown'
      )
        return changed()
      if (op === 'claim' || op === 'apply') {
        if (!['free', 'expired'].includes(current.status)) return changed()
      } else if (
        !(
          ['active', 'warning'].includes(current.status) ||
          (op === 'release' && ['expired', 'frozen'].includes(current.status))
        ) ||
        current.domain !== domain ||
        action.key !== (op === 'recover' ? current.spare : current.owner) ||
        ((op === 'move' || op === 'recover') && owner !== current.spare)
      )
        return deny()

      // One in-flight proof per exact domain. Limit even independently
      // signed requests, since the web service instance is scoped to a key.
      const now = Date.now()
      for (const [host, until] of checks) if (until <= now) checks.delete(host)
      if (pending.has(domain) || pending.size >= 32 || checks.has(domain) || checks.size >= 4096)
        return limited()
      if (!isolated) checks.set(domain, now + 30000)
      pending.add(domain)
      try {
        const result = await verifier(domain, owner).act({ action: 'verify', domain })
        const at = Date.now()
        if (!result.bindings.some((b) => b.domain === domain && b.key === owner && b.expires > at))
          return deny()
        if ((book.lookup(area, name, at).binding ?? '') !== action.prev) return changed()
        // The book checks both signatures, ownership, previous binding,
        // term and spare again, synchronously, before appending.
        book.issue(request, issuer, at, { domainVerified: true, age })
        return { status: 200, packet: book.delta(base, area, name, 128) }
      } finally {
        pending.delete(domain)
      }
    } catch (error) {
      if (error.code === 'area-limit') return limited()
      if (error.code === 'young')
        return { status: 409, packet: { status: 'young', age: error.age } }
      if (error.code === 'lottery') return { status: 409, packet: { status: 'waiting' } }
      return deny()
    }
  }
  return { names, reserved: policy.reserved, prepare, issue }
}
