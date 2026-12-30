// Build an ordinary room in the existing language. The browser and the node both check the budget.
// Visitors of a published room need neither this importer nor a special renderer.
import { LIMIT, parse, write, survey, walk } from './lang.mjs'

const icon = (tag, attrs, children = []) => ({ tag, attrs, children })
const decimals = (x) => Math.round(x * 1000) / 1000
const title = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim()
export const labelOf = (filename, n) =>
  title(
    String(filename)
      .split(/[\\/]/)
      .at(-1)
      .replace(/\.[^.]+$/, '')
      .replace(/[_]+/g, ' '),
  ) || String(n + 1)
export function doorTo(value) {
  if (value == null || value === '') return ''
  if (
    typeof value !== 'string' ||
    value.length > 300 ||
    !/^https:\/\/[^/?#@\s]+(?:[/?#]|$)/i.test(value) ||
    /[\p{Cc}\p{Cf}\s"'<>\\]|%(?:0[0-9a-f]|1[0-9a-f]|7f)/iu.test(value)
  )
    throw Error('link')
  let url
  try {
    url = new URL(value)
  } catch {
    throw Error('link')
  }
  const host = url.hostname
  if (
    url.username ||
    url.password ||
    url.port ||
    url.href.length > 300 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host) ||
    /(?:^|\.)(?:local|localhost|internal|lan|home|localdomain|onion|arpa)$/.test(host)
  )
    throw Error('link')
  return url.href
}
export function allowance(count) {
  if (!Number.isInteger(count) || count < 1 || count > LIMIT.files) throw Error('limit')
  return {
    bytes: Math.min(LIMIT.image, Math.floor(2_800_000 / count)),
    pixels: Math.floor(5_400_000 / count),
    side: 1536,
  }
}
export function fit(width, height, count) {
  const { pixels, side } = allowance(count)
  if (
    ![width, height].every((x) => Number.isSafeInteger(x) && x > 0 && x <= 32768) ||
    width * height > 64_000_000 ||
    Math.max(width / height, height / width) > 24
  )
    throw Error('image')
  const k = Math.min(1, side / Math.max(width, height), Math.sqrt(pixels / (width * height)))
  return [Math.max(1, Math.floor(width * k)), Math.max(1, Math.floor(height * k))]
}
export function appendRoom(doc, name, images) {
  const { files } = survey(doc)
  const budget = allowance(images.length)
  if (files.size + images.length > LIMIT.files || !title(name)) throw Error('limit')
  const room = title(name),
    ids = new Set()
  walk(doc, (n) => {
    if (n.attrs.id) ids.add(n.attrs.id)
  })
  let id = 'gallery'
  for (let i = 2; ids.has(id); i++) id = 'gallery-' + i
  const r = Math.max(7.5, images.length * 0.7),
    size = Math.ceil(r * 1.35)
  const walls = images.map(({ file, width, height, label, href, bytes }, i) => {
    if (
      !Number.isInteger(bytes) ||
      !bytes ||
      bytes < 0 ||
      bytes > budget.bytes ||
      ![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= budget.side) ||
      width * height > budget.pixels ||
      Math.max(width / height, height / width) > 24 ||
      !title(label)
    )
      throw Error('image')
    const angle = (i * 2 * Math.PI) / images.length,
      to = doorTo(href)
    const w = decimals(Math.min(3.76, (2.52 * width) / height)),
      h = decimals((w * height) / width)
    const caption = title(label)
    const parts = [
      icon('box', { size: [4.22, 4.14, 0.08], color: '#163746', material: 'matte' }),
      icon('box', {
        size: [w + 0.1, h + 0.1, 0.035],
        at: [0, 0.28, 0.065],
        color: '#7eb9c6',
        material: 'metal',
      }),
      icon('image', { file, width: w, at: [0, 0.28, 0.095] }),
      icon('box', {
        size: [3.8, 0.025, 0.02],
        at: [0, 1.88, 0.06],
        color: '#9bd8e4',
        material: 'light',
      }),
      icon('text', {
        value: caption,
        at: [0, -1.3, 0.09],
        width: 3.88,
        height: decimals(Math.min(0.27, 4.4 / Math.max(1, [...caption].length))),
        color: '#e4f4fa',
      }),
    ]
    if (to) {
      const host = new URL(to).hostname,
        short = host.length > 26 ? host.slice(0, 23) + '…' : host
      parts.push(
        icon('ring', {
          at: [-1.6, -1.72, 0.1],
          turn: [90, 0, 0],
          width: 0.045,
          r: 0.16,
          color: '#76ddeb',
          material: 'light',
          to,
        }),
        icon('text', {
          value: '↗ ' + short,
          at: [0.2, -1.72, 0.1],
          height: 0.18,
          width: 3.2,
          color: '#9fe5ee',
          to,
        }),
      )
    }
    return icon(
      'group',
      {
        at: [decimals(Math.sin(angle) * r), 0, decimals(-Math.cos(angle) * r)],
        turn: [0, decimals((-360 * i) / images.length), 0],
      },
      parts,
    )
  })
  const place = icon('place', { id, name: room, size, color: '#215d72', color2: '#7ec7d8' }, walls)
  const result = write({ ...doc, children: [...doc.children, place] })
  parse(result)
  return { id, text: result }
}
