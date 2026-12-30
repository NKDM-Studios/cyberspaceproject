// Static glTF subset for a person. Same checks at import, receipt and draw.
// readGlb supplies the shared bounds-checked accessor and image readers.
// writeGlb rebuilds the published model without author, file or scene names.
import { readGlb, writeGlb, TYPES } from './glb.mjs'

export const AVATAR_GLB_BYTES = 1_000_000,
  AVATAR_TRIANGLES = 10_000,
  AVATAR_SIDE = 512
export const isAvatarGlb = (b) =>
  b instanceof Uint8Array && b[0] === 103 && b[1] === 108 && b[2] === 84 && b[3] === 70
const check = (ok, code) => {
  if (!ok) throw Error('avatar.glb.' + code)
}
const vector = (v, n) =>
  Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
const extensions = ['KHR_materials_unlit', 'EXT_texture_webp']
const list = (v, n) => Array.isArray(v) && v.length <= n

function envelope(bytes) {
  check(isAvatarGlb(bytes) && bytes.length >= 32 && bytes.length <= AVATAR_GLB_BYTES, 'size')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (i) => view.getUint32(i, true)
  const end = 20 + word(12)
  check(
    word(4) === 2 &&
      word(8) === bytes.length &&
      word(16) === 0x4e4f534a &&
      end % 4 === 0 &&
      end + 8 <= bytes.length &&
      word(end + 4) === 0x004e4942 &&
      word(end) % 4 === 0 &&
      end + 8 + word(end) === bytes.length,
    'header',
  )
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, end)))
  const length = doc?.buffers?.[0]?.byteLength
  check(
    doc?.asset?.version === '2.0' &&
      list(doc.buffers, 1) &&
      Number.isSafeInteger(length) &&
      length > 0 &&
      word(end) - length >= 0 &&
      word(end) - length < 4,
    'buffer',
  )
  check(
    list(doc.nodes, 500) &&
      list(doc.meshes, 300) &&
      list(doc.images ?? [], 1) &&
      list(doc.textures ?? [], 1) &&
      list(doc.scenes ?? [], 1) &&
      (doc.scene ?? 0) === 0 &&
      list(doc.animations ?? [], 0) &&
      list(doc.skins ?? [], 0) &&
      list(doc.cameras ?? [], 0) &&
      list(doc.accessors, 8000) &&
      list(doc.bufferViews, 8000),
    'structure',
  )
  for (const k of ['extensionsRequired', 'extensionsUsed']) {
    check(
      list(doc[k] ?? [], extensions.length) && (doc[k] ?? []).every((x) => extensions.includes(x)),
      'extension',
    )
  }
  const visit = (v, depth) => {
    if (!v || typeof v !== 'object') return
    check(depth < 16, 'structure')
    for (const [k, item] of Object.entries(v)) {
      check(
        ![
          'uri',
          'extras',
          'camera',
          'skin',
          'weights',
          'targets',
          'sparse',
          'script',
          '__proto__',
          'constructor',
        ].includes(k),
        'field',
      )
      if (k === 'extensions')
        check(item && Object.keys(item).every((x) => extensions.includes(x)), 'extension')
      visit(item, depth + 1)
    }
  }
  visit(doc, 0)
  for (const v of doc.bufferViews) {
    const at = v.byteOffset ?? 0
    check(
      v.buffer === 0 &&
        Number.isSafeInteger(at) &&
        at >= 0 &&
        Number.isSafeInteger(v.byteLength) &&
        v.byteLength > 0 &&
        at + v.byteLength <= length,
      'view',
    )
  }
  for (const v of doc.accessors) {
    check(
      Number.isSafeInteger(v.count) && v.count > 0 && v.count <= 3 * AVATAR_TRIANGLES,
      'accessor',
    )
  }
  for (const n of doc.nodes) {
    if (n.matrix !== undefined) {
      check(
        vector(n.matrix, 16) &&
          n.translation === undefined &&
          n.rotation === undefined &&
          n.scale === undefined &&
          n.matrix[3] === 0 &&
          n.matrix[7] === 0 &&
          n.matrix[11] === 0 &&
          n.matrix[15] === 1,
        'matrix',
      )
    } else {
      if (n.translation !== undefined) check(vector(n.translation, 3), 'translation')
      if (n.scale !== undefined)
        check(vector(n.scale, 3) && n.scale.every((v) => Math.abs(v) > 1e-8), 'scale')
      if (n.rotation !== undefined)
        check(vector(n.rotation, 4) && Math.abs(Math.hypot(...n.rotation) - 1) < 1e-4, 'rotation')
    }
  }
  let sourceVertices = 0
  for (const mesh of doc.meshes) {
    check(list(mesh.primitives, 100) && mesh.primitives.length, 'shape')
    for (const p of mesh.primitives) {
      const a = p.attributes
      check(
        (p.mode ?? 4) === 4 &&
          a &&
          Number.isInteger(a.POSITION) &&
          Object.keys(a).every((k) => ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].includes(k)),
        'primitive',
      )
      sourceVertices += doc.accessors[a.POSITION]?.count
      check(sourceVertices <= 3 * AVATAR_TRIANGLES, 'vertices')
    }
  }
  for (const m of doc.materials ?? []) {
    const color = m.pbrMetallicRoughness?.baseColorFactor
    if (color !== undefined)
      check(vector(color, 4) && color.every((v) => v >= 0 && v <= 1), 'material')
    if (m.emissiveFactor !== undefined)
      check(vector(m.emissiveFactor, 3) && m.emissiveFactor.every((x) => x === 0), 'light')
    check(
      !m.emissiveTexture &&
        !m.normalTexture &&
        !m.occlusionTexture &&
        !m.pbrMetallicRoughness?.metallicRoughnessTexture,
      'map',
    )
  }
  return doc
}

// Refuse animations, contradictory size headers and unsupported formats
// before the browser decoder is invoked. Browser dimensions are checked too.
function picture(image, mime) {
  const { bytes: b, width, height, type } = image
  check(TYPES[type] === mime && width <= AVATAR_SIDE && height <= AVATAR_SIDE, 'image')
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (type === 'png') {
    let pixels = false,
      done = false
    for (let i = 8; i < b.length;) {
      const n = v.getUint32(i),
        k = v.getUint32(i + 4)
      check(
        i + 12 + n <= b.length &&
          !done &&
          (i === 8 || k !== 0x49484452) &&
          ![0x6163544c, 0x6663544c, 0x66644154].includes(k),
        'png',
      )
      if (k === 0x49444154 && n) pixels = true
      if (k === 0x49454e44 && n === 0) done = true
      i += 12 + n
    }
    check(pixels && done, 'png')
  } else if (type === 'webp') {
    check(v.getUint32(4, true) === b.length - 8, 'webp')
    let pictures = 0
    for (let i = 12; i < b.length;) {
      const k = v.getUint32(i),
        n = v.getUint32(i + 4, true),
        at = i + 8
      if (k === 0x56503858) check(i === 12 && n === 10 && !(b[at] & 2), 'webp')
      if (k === 0x56503820 || k === 0x5650384c) {
        const lossless = k === 0x5650384c,
          raw = v.getUint32(at + 1, true)
        check(
          n >= 10 &&
            ++pictures === 1 &&
            width === (lossless ? (raw & 16383) + 1 : v.getUint16(at + 6, true) & 16383) &&
            height === (lossless ? ((raw >> 14) & 16383) + 1 : v.getUint16(at + 8, true) & 16383),
          'webp',
        )
      }
      i = at + n + (n & 1)
      check(i <= b.length, 'webp')
    }
    check(pictures === 1, 'webp')
  } else {
    check(type === 'jpg' && b.at(-2) === 255 && b.at(-1) === 217, 'jpeg')
    let frames = 0
    for (let i = 2; i < b.length;) {
      const k = b[i + 1]
      if (k === 255) {
        i++
        continue
      }
      if (k === 218) break
      if (k >= 192 && k <= 207 && ![196, 200, 204].includes(k)) frames++
      i += 2 + v.getUint16(i + 2)
    }
    check(frames === 1, 'jpeg')
  }
}

function pigment(r, g, b) {
  check(r >= 0 && g >= 0 && b >= 0 && r <= 1 && g <= 1 && b <= 1, 'color')
  check(!(r > b + 0.045 && g > b + 0.02 && r >= g * 0.95), 'gold')
}
export function parseAvatarGlb(bytes) {
  const doc = envelope(bytes)
  const model = readGlb(bytes, AVATAR_GLB_BYTES)
  check(model.triangles <= AVATAR_TRIANGLES && !model.clips.length, 'triangles')
  if (model.images.length) picture(model.images[0], doc.images[0].mimeType)
  for (const m of model.materials) pigment(...m.color)
  let textured = false
  for (const parts of model.meshes)
    for (const p of parts) {
      const size = p.index?.length ?? p.position.length / 3
      check(size > 0 && size % 3 === 0, 'faces')
      if (p.color)
        for (let i = 0; i < p.color.length; i += 3)
          pigment(p.color[i], p.color[i + 1], p.color[i + 2])
      if (model.materials[p.material]?.map !== undefined) {
        check(p.uv, 'uv')
        textured = true
      }
    }
  check(!model.images.length || textured, 'unused-image')
  const nodes = new Set(),
    meshes = new Set()
  function traverse(i, scale = 1) {
    check(!nodes.has(i), 'tree')
    nodes.add(i)
    const n = model.nodes[i]
    const linear = n.matrix
      ? [0, 4, 8].map((j) => Math.hypot(...n.matrix.slice(j, j + 3)))
      : n.s.map(Math.abs)
    scale *= Math.max(...linear)
    check(Math.min(...linear) > 1e-8 && scale >= 1e-10 && scale <= 1e10, 'scale')
    if (n.mesh !== undefined) meshes.add(n.mesh)
    for (const child of n.children) traverse(child, scale)
  }
  for (const i of model.roots) traverse(i)
  check(nodes.size === model.nodes.length && meshes.size === model.meshes.length, 'hidden')
  return model
}

export function cleanAvatarGlb(bytes) {
  // Use Uint8Array slicing semantics even when the caller supplied a Buffer.
  const source = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const clean = writeGlb(parseAvatarGlb(source))
  check(clean.length <= AVATAR_GLB_BYTES, 'size')
  return clean
}
