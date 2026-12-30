// Optional public operator data of a node: text and one explicit HTTPS link. No URL lookup, no
// location derived from a name and no executable markup.
export const operatorLimits = Object.freeze({
  name: 120,
  address: 500,
  contact: 300,
  text: 2400,
  href: 700,
})
const allowed = new Set(Object.keys(operatorLimits))
export function operatorField(field, value) {
  if (!allowed.has(field) || typeof value !== 'string') throw Error('operator.invalid')
  if (
    value.length > operatorLimits[field] ||
    /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(
      ['address', 'text', 'contact'].includes(field) ? value.replaceAll('\n', '') : value,
    )
  )
    throw Error('operator.invalid')
  const s = value.trim()
  if (!s) return ''
  if (field !== 'href') return s
  if (!/^https:\/\/[^/?#@\s]+(?:[/?#][^\s]*)?$/i.test(s) || /[<>"'\\]/.test(s))
    throw Error('operator.invalid')
  let u
  try {
    u = new URL(s)
  } catch {
    throw Error('operator.invalid')
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.hostname.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(u.hostname) ||
    /(?:^|\.)(?:\d+|local|localhost|internal|home|lan)$/.test(u.hostname) ||
    u.href.length > operatorLimits.href
  )
    throw Error('operator.invalid')
  return u.href
}
export function operatorValues(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('operator.invalid')
  const result = {}
  for (const [field, value] of Object.entries(input)) {
    const text = operatorField(field, value)
    if (text) result[field] = text
  }
  return result
}
export const completeOperator = (a) =>
  !!(a && (a.href || a.text || (a.name && a.address && a.contact)))
// Removes contact data from templates and from a builder's read of another node. The display button
// stays the only way to see it.
export function withoutOperator(doc) {
  return { ...doc, children: doc.children.filter((c) => c.tag !== 'operator') }
}
export function operatorOf(doc) {
  const tags = doc?.children?.filter((c) => c.tag === 'operator') ?? []
  if (tags.length !== 1) return null
  const { show, ...attrs } = tags[0].attrs
  if (show && show !== 'all') return null
  try {
    const value = operatorValues(attrs)
    return Object.keys(value).length ? value : null
  } catch {
    return null
  }
}
