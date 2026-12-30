// An avatar is a static shape in the node language. Only the tags and attributes listed here pass,
// even if a later version adds node features.
import { ELEMENTS, LIMIT, LangError, readMarkup, walk } from './lang.mjs'

export const AVATAR_BYTES = 16384,
  AVATAR_PARTS = 400
const shapes = {
  group: [],
  repeat: ['count', 'on', 'r', 'step'],
  use: ['of'],
  ball: ['r'],
  box: ['size'],
  tube: ['r', 'top', 'height'],
  ring: ['r', 'width', 'arc'],
  line: ['end', 'bend', 'width'],
  shape: ['points', 'depth'],
}
const children = Object.keys(shapes)
const grammar = {
  avatar: {
    attrs: { name: ELEMENTS.node.attrs.name },
    need: ['name'],
    inside: ['define', ...children],
  },
  define: { attrs: { id: ELEMENTS.define.attrs.id }, need: ['id'], inside: children },
}
for (const [tag, extra] of Object.entries(shapes)) {
  const spec = ELEMENTS[tag],
    keys = ['color', 'material', 'at', 'turn', 'scale', ...extra]
  grammar[tag] = {
    attrs: Object.fromEntries(keys.map((k) => [k, spec.attrs[k]])),
    need: spec.need,
    inside: tag === 'group' || tag === 'repeat' ? children : undefined,
  }
}
function fail(node, code) {
  throw new LangError(node?.line ?? 1, 'avatar.' + code)
}

// Keeps neutral tones and the blue to teal range in sRGB. The presence gold is never allowed, even
// on an invisible template. Peaks are capped before rendering.
function tone(node) {
  const rgb = node.attrs.color
    .slice(1)
    .match(/../g)
    .map((c) => parseInt(c, 16))
  const [r, g, b] = rgb,
    top = Math.max(...rgb),
    delta = top - Math.min(...rgb)
  if (delta <= 12) rgb.fill(Math.round((r + g + b) / 3))
  else {
    const hue =
      60 * (top === r ? (g - b) / delta : top === g ? 2 + (b - r) / delta : 4 + (r - g) / delta)
    if (hue < 170 || hue > 225) fail(node, 'color')
  }
  const cap = 204 / Math.max(204, top)
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(v * cap)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function parseAvatar(text) {
  if (
    typeof text !== 'string' ||
    text.length > AVATAR_BYTES ||
    !text.isWellFormed() ||
    new TextEncoder().encode(text).length > AVATAR_BYTES
  )
    fail(null, 'bytes')
  if (text.includes('<!--') || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cf}]/u.test(text))
    fail(null, 'text')
  const root = readMarkup(text, {}, 'avatar', grammar)
  const name = root.attrs.name.trim()
  if (
    !/^[\p{L}\p{M}\p{N} _'’.-]+$/u.test(name) ||
    !/[\p{L}\p{N}]/u.test(name) ||
    name.includes('..')
  )
    fail(root, 'name')
  root.attrs.name = name
  const defs = new Map()
  let raw = 0
  walk(root, (node) => {
    const { tag, attrs: a } = node
    if (tag === 'define') {
      if (defs.has(a.id)) fail(node, 'duplicate')
      defs.set(a.id, node.children)
    } else if (!['avatar', 'repeat', 'group', 'use'].includes(tag) && ++raw > AVATAR_PARTS)
      fail(node, 'parts')
    if (a.color) a.color = tone(node)
    if (tag === 'repeat' && !Number.isInteger(a.count ?? 6)) fail(node, 'count')
    if (tag === 'line' && a.end?.every((n) => n === 0)) fail(node, 'line')
    if (tag === 'tube' && a.r === 0 && !(a.top > 0)) fail(node, 'tube')
  })
  let drawn = 0,
    steps = 0
  // Counts every occurrence in nested templates and repeats without expanding geometry. The node
  // parser already rejects cyclic uses.
  function visit(nodes, many, depth) {
    for (const node of nodes) {
      const { tag, attrs: a, children } = node
      if (tag === 'define') continue
      steps += many
      if (steps > AVATAR_PARTS * LIMIT.depth || depth > LIMIT.depth) fail(node, 'depth')
      if (tag === 'use') {
        if (!defs.has(a.of)) fail(node, 'unknown')
        visit(defs.get(a.of), many, depth + 1)
      } else if (tag === 'group') visit(children, many, depth + 1)
      else if (tag === 'repeat') visit(children, many * (a.count ?? 6), depth + 1)
      else if ((drawn += many) > AVATAR_PARTS) fail(node, 'parts')
    }
  }
  visit(root.children, 1, 1)
  if (!drawn) fail(root, 'empty')
  return root
}
