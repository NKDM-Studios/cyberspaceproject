// The same parser runs in the node, viewer, language and website. Parsing
// identifies a destination. It says nothing about reachability or ownership.
import { areas, resolveArea } from './areas.mjs'

// Only ordinary area names pass through this reversible ordering. Domains,
// bare addresses and built-in places never change their representation.
const areaFirst = true
const order = (a, b) => (areaFirst ? [a, b] : [b, a])
const bare = /^[0-9a-hjkmnp-tv-z]{4}(?:-[0-9a-hjkmnp-tv-z]{4}){3}$/
const office = /^[1-9]-(?!000)\d{3}$/
function letters(input) {
  if (typeof input !== 'string' || input.length > 64) return ''
  // Admit only the intended alphabet before lowercasing. In particular,
  // Unicode compatibility mappings must not introduce Latin lookalikes.
  const word = input.replace(/[aou]\u0308/gi, (s) => s.normalize('NFC'))
  if (!/^[a-zA-Z0-9äöüÄÖÜßẞ.-]+$/.test(word)) return ''
  return word
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
}
export function normalizeName(input) {
  const name = letters(input)
  return /^[a-z0-9][a-z0-9.-]{1,30}[a-z0-9]$/.test(name) && !/[.-]{2}/.test(name) ? name : null
}
// Only names *inside* an area share this comparison. Keep the chosen spelling
// in the signed request and never apply this folding to DNS, rooms or keys.
export function nameKey(input) {
  return normalizeName(input)?.replace(/[.-]/g, '') ?? null
}
export function namePrefix(input) {
  return letters(input).replace(/[.-]/g, '')
}
function domain(input) {
  // A registered domain keeps its DNS identity. Replacing ü with ue here
  // would send a visitor to a different registrant.
  if (!/^[a-zA-Z0-9äöüÄÖÜßẞ.-]+$/.test(input)) return null
  let host
  try {
    host = new URL('https://' + input.toLowerCase()).hostname
  } catch {
    return null
  }
  const labels = host.split('.'),
    end = labels.at(-1)
  if (
    host.length > 253 ||
    labels.length < 2 ||
    !labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
  )
    return null
  return /^[a-z]{2,63}$/.test(end) || end.startsWith('xn--') ? host : null
}
function pathOf({ kind, area, name, room }) {
  let fields
  if (kind === 'name') fields = order(area, name)
  else if (kind === 'domain' || kind === 'address') fields = [name]
  else if (kind === 'central') fields = ['central']
  else fields = [kind, name]
  if (room) fields.push(room)
  return fields.join('/')
}
export function parseAddress(input, areaRows = areas) {
  if (
    typeof input !== 'string' ||
    !input ||
    input.length > 300 ||
    /[\s\\?#%:@]/.test(input.replace(/^cyber:\/\//i, ''))
  )
    return null
  const parts = input.replace(/^cyber:\/\//i, '').split('/')
  if (parts.length > 3 || parts.some((p) => !p)) return null
  const [first, second = '', third = ''] = parts
  let kind,
    area = '',
    name = '',
    room = ''
  const builtIn = resolveArea(first, areaRows)
  if (first.includes('.') || /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/i.test(first)) {
    if (third) return null
    if (first.includes('.')) {
      kind = 'domain'
      name = domain(first)
      if (!name) return null
    } else {
      kind = 'address'
      name = first.toLowerCase()
      if (!bare.test(name)) return null
    }
    room = second
  } else if (builtIn === 'central' || builtIn === 'land' || builtIn === 'city') {
    kind = area = builtIn
    if (kind === 'central') {
      if (third) return null
      room = second
    } else {
      if (!/^[a-zA-Z]{2}$/.test(second) || (kind === 'land' && third)) return null
      name = second.toLowerCase()
      room = third
    }
    if (room && !office.test(room)) return null
  } else {
    const [label, slug] = order(first, second)
    area = areaFirst ? builtIn : resolveArea(label, areaRows)
    name = normalizeName(slug)
    if (!area || !name || ['central', 'land', 'city'].includes(area)) return null
    kind = 'name'
    room = third
  }
  if (room && kind !== 'central' && kind !== 'city') {
    room = letters(room)
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(room)) return null
  }
  const path = pathOf({ kind, area, name, room }),
    url = 'cyber://' + path
  return url.length <= 300 ? { kind, area, name, room, path, url } : null
}
export function formatAddress(parts, areaRows = areas) {
  if (!parts || typeof parts !== 'object') return null
  const { kind = 'name', area = '', name = '', room = '' } = parts
  if (![area, name, room].every((v) => typeof v === 'string' && !v.includes('/'))) return null
  if (!['name', 'address', 'domain', 'central', 'city', 'land'].includes(kind)) return null
  if ((kind === 'central' && name) || (kind !== 'name' && area && area !== kind)) return null
  const value = parseAddress(pathOf({ kind, area, name, room }), areaRows)
  return value?.kind === kind ? value.url : null
}
