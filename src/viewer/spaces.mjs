// Input comes from /names directory (the checked, signed, open area rows)
// and the local count of verified home cards. Shows never inflate counts.
const MIN_HOME = 12,
  MIN_TOPIC = 5
const builtins = ['earth', 'web']
export const prepared = ['me', 'company', 'games', 'play', 'news']
export const spaceKeys = Object.freeze({
  central: 'space.central',
  earth: 'space.earth',
  web: 'space.web',
  me: 'space.me',
  company: 'space.company',
  games: 'space.games',
  play: 'space.play',
  news: 'space.news',
})
export const topicKeys = Object.freeze({
  other: 'topic.other',
  art: 'topic.art',
  science: 'topic.science',
  community: 'topic.community',
  learning: 'topic.learning',
  music: 'topic.music',
  nature: 'topic.nature',
  software: 'topic.software',
  trade: 'topic.trade',
  finance: 'topic.finance',
  media: 'topic.media',
  services: 'topic.services',
  education: 'topic.education',
  action: 'topic.action',
  strategy: 'topic.strategy',
  puzzle: 'topic.puzzle',
  sports: 'topic.sports',
  roleplay: 'topic.roleplay',
  simulation: 'topic.simulation',
  culture: 'topic.culture',
  games: 'topic.games',
  local: 'topic.local',
  technology: 'topic.technology',
  world: 'topic.world',
  prototype: 'topic.prototype',
})
const valid = (s) =>
  typeof s === 'string' &&
  /^[a-z][a-z0-9-]{0,22}[a-z0-9]$/.test(s) &&
  !s.includes('--') &&
  s !== 'constructor'
const acceptedTopic = (s) => typeof s === 'string' && Object.hasOwn(topicKeys, s)
const number = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
const get = (o, id) => (Object.hasOwn(o ?? {}, id) ? o[id] : undefined)

export function totals(nodes) {
  const counts = Object.create(null),
    topics = Object.create(null),
    seen = new Set()
  for (const n of nodes) {
    const p = n.presence
    if (!n.real || !n.id || n.away || seen.has(n.id) || !valid(p?.home) || !acceptedTopic(p.topic))
      continue
    seen.add(n.id)
    counts[p.home] = (counts[p.home] ?? 0) + 1
    const row = (topics[p.home] ??= Object.create(null))
    row[p.topic] = (row[p.topic] ?? 0) + 1
  }
  return { counts, topics }
}
export function destinations(registry, connected, data) {
  const out = new Map(builtins.map((id) => [id, { id, open: true, count: null }]))
  for (const id of prepared) out.set(id, { id, open: false, count: 0 })
  for (const row of registry ?? []) {
    const id = row?.id
    if (
      !valid(id) ||
      builtins.includes(id) ||
      ['prototype', 'central', 'home', 'city', 'land'].includes(id) ||
      row.open === false
    )
      continue
    const count = number(get(data?.counts, id))
    out.set(id, { id, count, open: !!connected && count >= MIN_HOME, labels: row.labels })
  }
  return out
}
export function exhibition(p, key, space, hidden, now = Date.now()) {
  if (
    !p ||
    !key ||
    p.home === 'play' ||
    p.home === space ||
    hidden.has(key) ||
    !Array.isArray(p.shows)
  )
    return null
  const { published, ageVerified } = p
  // Only the first locally attested sighting counts. A sender's own
  // claimed start date cannot establish age, even on a signed card.
  if (
    !Number.isSafeInteger(ageVerified) ||
    ageVerified <= 0 ||
    now - ageVerified < 7 * 86400000 ||
    !Number.isSafeInteger(published) ||
    published <= 0 ||
    published > now + 5 * 60000
  )
    return null
  const offer = p.shows.slice(0, 3).find((s) => s?.space === space && acceptedTopic(s.topic))
  if (!offer || (offer.room && !/^[a-zA-Z0-9_-]{1,48}$/.test(offer.room))) return null
  return { origin: p.home, published, topic: offer.topic, room: offer.room }
}
export function groupFor(data, space, topic) {
  return acceptedTopic(topic) && number(get(get(data?.topics, space), topic)) >= MIN_TOPIC
    ? topic
    : 'other'
}
export function members(nodes, id, dest, data, hidden = new Set(), now = Date.now()) {
  const groups = new Map()
  for (const node of nodes) {
    if (!node.real || !node.id) continue
    const p = node.presence
    let topic = 'other',
      show = null
    if (id === 'central') {
      if (dest.get(p?.home)?.open) continue
    } else {
      if (!dest.get(id)?.open || !p) continue
      if (
        p.home !== id &&
        !(show = exhibition(
          { ...p, published: node.published ?? p.published },
          node.id,
          id,
          hidden,
          now,
        ))
      )
        continue
      topic = groupFor(data, id, show?.topic ?? p.topic)
    }
    if (!groups.has(topic)) groups.set(topic, [])
    groups.get(topic).push({ node, show })
  }
  return groups
}
export function positions(groups, centre) {
  const result = [],
    keys = [...groups.keys()].sort()
  for (const [j, key] of keys.entries()) {
    const entries = groups.get(key).sort((a, b) => (a.node.id < b.node.id ? -1 : 1))
    const phase = (j * 2 * Math.PI) / keys.length
    const x = centre.x + (keys.length > 1 ? Math.cos(phase) * 880 : 0),
      y = centre.y + (keys.length > 1 ? Math.sin(phase) * 520 : 0)
    for (const [i, row] of entries.entries()) {
      const angle = i * 2.39996323,
        distance = 126 * Math.sqrt(i)
      result.push({
        ...row,
        key,
        x: x + distance * Math.cos(angle),
        y: y + distance * Math.sin(angle) * 0.72,
        z: centre.z + Math.sin(angle) * distance * 0.25,
      })
    }
  }
  return result
}
