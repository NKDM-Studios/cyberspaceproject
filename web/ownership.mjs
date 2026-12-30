// Production host supplies the authenticated owner key and its DNSSEC verifier.
// Without the verifier this can prepare TXT but cannot confirm any binding.
import { publicHost, proofDomain } from '../src/viewer/web-places.js'

export function proofService({ domains, owner, lookup, testZone, changed = () => {} }) {
  const proofs = new Map(),
    cooldown = new Map()
  const bindings = () => [...proofs.values()].filter((b) => b.expires > Date.now())
  async function act({ action, domain, record } = {}) {
    const test = domain === proofDomain && !!testZone
    const key = owner()
    if (
      !(test || (publicHost(domain) && domains.has(domain))) ||
      !/^ed25519:[A-Za-z0-9_-]{43}$/.test(key)
    )
      throw Error('Unlisted host or no owner')
    const host = '_cyber.' + domain + '.',
      text = 'cyber-v1 ' + key
    const resolver = test ? testZone.lookup : lookup
    if (action === 'prepare')
      return {
        record: host + ' 300 IN TXT "' + text + '"',
        available: typeof resolver === 'function',
      }
    if (test && action === 'test' && typeof record === 'string' && record.length <= 200) {
      testZone.set(record.trim())
      return { ok: true }
    }
    if (action !== 'verify' || !resolver) throw Error('Verifier unavailable')
    if (!test && Date.now() - (cooldown.get(domain) || 0) < 30000) throw Error('Check later')
    cooldown.set(domain, Date.now())
    proofs.delete(domain)
    changed()
    try {
      const result = await resolver(host)
      if (
        result?.authenticated === true &&
        result.records?.length === 1 &&
        result.records[0] === text &&
        Number.isFinite(result.ttl) &&
        result.ttl > 0 &&
        key === owner()
      ) {
        proofs.set(domain, { key, domain, expires: Date.now() + Math.min(result.ttl, 300) * 1000 })
      }
    } catch {
      /* Missing, ambiguous or expired proof means no binding. */
    }
    changed()
    return { bindings: bindings() }
  }
  return { act, bindings }
}
