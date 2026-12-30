// Interpret the public location and topic fields of a presence.
// The roster and server share this format. Keep private roster settings out of a public card.
export const topics = Object.freeze({
  me: ['other', 'art', 'science', 'community', 'learning', 'music', 'nature'],
  company: ['other', 'software', 'trade', 'finance', 'media', 'services', 'education'],
  games: ['other', 'action', 'strategy', 'puzzle', 'sports', 'roleplay', 'simulation'],
  news: ['other', 'culture', 'science', 'games', 'local', 'technology', 'world'],
  play: ['other', 'art', 'prototype', 'learning'],
})
export function presenceCard(input, { strict = false } = {}) {
  if (!input || input.v !== 1) return null
  const seen = new Set()
  function place(p, home = false) {
    if (
      !p ||
      typeof p.space !== 'string' ||
      seen.has(p.space) ||
      (p.room != null &&
        (home || typeof p.room !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(p.room)))
    )
      return null
    // A future area carries no free-form topic. It can only open when
    // the local signed directory also lists it. Reserved routes stay local.
    if (Object.hasOwn(topics, p.space)) {
      if (!topics[p.space].includes(p.topic)) return null
    } else if (
      p.topic !== 'other' ||
      !/^[a-z][a-z0-9-]{0,22}[a-z0-9]$/.test(p.space) ||
      p.space.includes('--') ||
      /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/.test(p.space) ||
      ['prototype', 'constructor', 'central', 'home', 'city', 'land', 'earth', 'web'].includes(
        p.space,
      )
    )
      return null
    seen.add(p.space)
    return { space: p.space, topic: p.topic, ...(p.room && { room: p.room }) }
  }
  const main = place({ space: input.home, topic: input.topic }, true)
  if (!main || !Array.isArray(input.shows) || input.shows.length > 3) return null
  // Play is a sandbox. Keep its home visible, but never forward a show.
  const shows = input.shows.map((p) => (main.space === 'play' ? null : place(p)))
  if (strict && shows.some((x) => !x)) return null
  return { v: 1, home: main.space, topic: main.topic, shows: shows.filter(Boolean) }
}
