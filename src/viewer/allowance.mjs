// Count referenced assets and rendering work for a node description.
// Storage and scene construction use the same limits. Count each visible use without loading files.
import { LIMIT, PARTS, survey } from './lang.mjs'
import { imageInfo, readGlb } from './glb.mjs'

export function limits(phone) {
  return phone
    ? { outside: 1_500_000, gpu: 32_000_000, room: 10_000_000 }
    : { outside: 3_000_000, gpu: 64_000_000, room: 25_000_000 }
}

// One fetch per file, one GPU allocation per rendered occurrence. A definition
// is inert until reached by a use. Count its nested references as the renderer does.
export function references(doc, id = null) {
  const { defs, places } = survey(doc),
    start = id === null ? doc : places.get(id)
  const files = new Map()
  function scan(list, count) {
    for (const { tag, attrs, children } of list) {
      if (!PARTS.includes(tag)) continue
      if (tag === 'use') scan(defs.get(attrs.of)?.children ?? [], count)
      else if (tag === 'repeat') scan(children, count * Math.round(attrs.count ?? 6))
      else if (tag === 'group') scan(children, count)
      else if (attrs.file) files.set(attrs.file, (files.get(attrs.file) ?? 0) + count)
    }
  }
  if (start) scan(start.children, 1)
  return files
}
export function door(doc, id, sizes, phone) {
  let bytes = 0,
    exact = true
  for (const name of references(doc, id).keys()) {
    const n = sizes?.[name],
      max = /\.glb$/i.test(name) ? LIMIT.model : LIMIT.image
    if (Number.isSafeInteger(n) && n > 0 && n <= max) bytes += n
    else {
      bytes += max
      exact = false
    }
  }
  return { bytes, exact, ask: bytes > limits(phone).room }
}
const textureCost = ({ width, height }, side) => {
  const k = Math.min(1, side / Math.max(width, height))
  return Math.ceil(
    Math.max(1, Math.round(width * k)) * Math.max(1, Math.round(height * k)) * 4 * 1.33,
  )
}
export function cost(model, side) {
  if (!model.meshes) return 140 + textureCost(model, side)
  let bytes = 0
  for (const list of model.meshes)
    for (const p of list) {
      for (const k of ['position', 'normal', 'uv', 'index']) bytes += p[k]?.byteLength ?? 0
      bytes += (p.color?.length ?? 0) * 4
    }
  // An embedded image used as sRGB and as linear data needs both textures.
  const counted = new Set()
  for (const m of model.materials)
    for (const k of ['map', 'glowMap', 'bump', 'roughMap']) {
      const i = m[k],
        key = i + ':' + (k === 'map' || k === 'glowMap')
      if (i === undefined || counted.has(key)) continue
      counted.add(key)
      bytes += textureCost(model.images[i], Math.min(1024, side))
    }
  return bytes
}
export function fit(model, side, remaining) {
  for (;;) {
    const gpu = cost(model, side)
    if (gpu <= remaining) return { side, gpu }
    if (side <= 1) return null
    side = Math.max(1, Math.floor(side / 2))
  }
}
export function exterior(doc, files) {
  let bytes = 0,
    gpu = 0
  for (const [name, count] of references(doc)) {
    const b = files.get(name)
    bytes += b.length
    const model = /\.glb$/i.test(name) ? readGlb(b) : imageInfo(b)
    gpu += count * cost(model, 2048)
  }
  const cap = limits(false)
  return { bytes, gpu, ok: bytes <= cap.outside && gpu <= cap.gpu }
}
