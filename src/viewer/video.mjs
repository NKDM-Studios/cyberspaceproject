// Turns a YouTube link into the player address. Nothing is uploaded or requested: the player loads
// only after the visitor chooses to watch it here. Used by outside.js.
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
])
export function playerOf(href, events = false) {
  const url = new URL(href)
  if (!HOSTS.has(url.hostname)) return null
  const [first, second] = url.pathname.split('/').filter(Boolean)
  const id =
    url.hostname === 'youtu.be'
      ? first
      : first === 'watch'
        ? url.searchParams.get('v')
        : ['embed', 'shorts', 'live'].includes(first)
          ? second
          : null
  if (!/^[\w-]{11}$/.test(id ?? '')) return null
  const player = new URL('https://www.youtube-nocookie.com/embed/' + id),
    at = /^(\d{1,6})s?$/.exec(url.searchParams.get('t') ?? '')
  player.searchParams.set('autoplay', '1')
  if (at) player.searchParams.set('start', at[1])
  if (events) player.searchParams.set('enablejsapi', '1')
  return player.href
}
