// Strict readers for images and glTF models, shared by the node (incoming and outgoing checks) and
// the viewer. A model is read into plain arrays and can be written again from them. Unknown data
// (names, programs, authors, extras) is dropped, which cleans the file. External references are
// never resolved.
import { t as trText } from './words.js'

export const MODEL = {
  bytes: 3_000_000,
  picture: 1_500_000,
  triangles: 60_000,
  vertices: 180_000,
  nodes: 500,
  depth: 32,
  meshes: 300,
  materials: 64,
  images: 12,
  side: 4096,
  channels: 300,
  keys: 60_000,
}
const fail = (m) => {
  throw new Error(m)
}
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength),
  ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n))
const joined = (parts) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
export const TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  glb: 'model/gltf-binary',
}

// Images: only size and type are read. The browser decodes them later.
function chunks(b, type) {
  // The chunks of an image file, with bounds checks.
  const v = view(b),
    out = []
  if (type === 'png')
    for (let at = 8; at < b.length;) {
      if (at + 12 > b.length) fail(trText('glb.damagedImage'))
      const n = v.getUint32(at)
      if (at + 12 + n > b.length) fail(trText('glb.damagedImage'))
      out.push({ id: ascii(b, at + 4, 4), at: at + 8, n, all: b.subarray(at, at + 12 + n) })
      at += 12 + n
      if (out.at(-1).id === 'IEND') break
      if (out.length > 5000) fail(trText('glb.damagedImage'))
    }
  if (type === 'webp')
    for (let at = 12; at < b.length - 7;) {
      const n = v.getUint32(at + 4, true),
        end = at + 8 + n + (n & 1)
      if (at + 8 + n > b.length) fail(trText('glb.damagedImage'))
      out.push({ id: ascii(b, at, 4), at: at + 8, n, all: b.subarray(at, Math.min(end, b.length)) })
      at = end
    }
  if (type === 'jpg')
    for (let at = 2; ;) {
      if (at + 4 > b.length || b[at] !== 0xff) fail(trText('glb.damagedImage'))
      const id = b[at + 1]
      if (id === 0xff) {
        at++
        continue
      }
      if (id === 0xda) {
        out.push({ id, at, n: b.length - at, all: b.subarray(at) })
        break
      }
      const n = v.getUint16(at + 2)
      if (n < 2 || at + 2 + n > b.length) fail(trText('glb.damagedImage'))
      out.push({ id, at: at + 4, n: n - 2, all: b.subarray(at, at + 2 + n) })
      at += 2 + n
    }
  return out
}
export function imageInfo(b, max = MODEL.picture) {
  if (!b?.length) fail(trText('glb.theFileIsEmpty'))
  if (b.length > max)
    fail(trText('glb.imageSizeMBLimitMB', { v0: (b.length / 1e6).toFixed(1), v1: max / 1e6 }))
  const v = view(b),
    type =
      b.length > 30 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a
        ? 'png'
        : b[0] === 0xff && b[1] === 0xd8
          ? 'jpg'
          : b.length > 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP'
            ? 'webp'
            : fail(trText('glb.chooseAPNGJPEGOr'))
  const list = chunks(b, type)
  let width, height
  if (type === 'png') {
    const h = list[0]
    if (h?.id !== 'IHDR' || h.n !== 13) fail(trText('glb.damagedImage'))
    width = v.getUint32(h.at)
    height = v.getUint32(h.at + 4)
  }
  if (type === 'jpg') {
    const h = list.find((c) => c.id >= 0xc0 && c.id <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(c.id))
    if (!h || h.n < 6) fail(trText('glb.damagedImage'))
    height = v.getUint16(h.at + 1)
    width = v.getUint16(h.at + 3)
  }
  if (type === 'webp') {
    if (list.some((c) => c.id === 'ANIM' || c.id === 'ANMF'))
      fail(trText('glb.pleaseUseAStillImage'))
    const h =
        list.find((c) => ['VP8X', 'VP8L', 'VP8 '].includes(c.id)) ??
        fail(trText('glb.damagedImage')),
      u24 = (at) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)
    if (h.n < 10) fail(trText('glb.damagedImage'))
    if (h.id === 'VP8X') {
      width = u24(h.at + 4) + 1
      height = u24(h.at + 7) + 1
    } else if (h.id === 'VP8L') {
      const n = v.getUint32(h.at + 1, true)
      width = (n & 0x3fff) + 1
      height = ((n >> 14) & 0x3fff) + 1
    } else {
      width = v.getUint16(h.at + 6, true) & 0x3fff
      height = v.getUint16(h.at + 8, true) & 0x3fff
    }
  }
  if (!width || !height) fail(trText('glb.damagedImage'))
  if (width > MODEL.side || height > MODEL.side)
    fail(trText('glb.imageSizeMaximumSide', { v0: width, v1: height, v2: MODEL.side }))
  return { type, width, height, bytes: b.length }
}
// Removes all image metadata (location, camera, time, author, programs). Only the orientation is
// kept.
export function cleanImage(b, max) {
  const { type } = imageInfo(b, max),
    list = chunks(b, type)
  if (type === 'png')
    return joined([
      b.subarray(0, 8),
      ...list
        .filter((c) =>
          ['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'IDAT', 'IEND'].includes(c.id),
        )
        .map((c) => c.all),
    ])
  if (type === 'webp') {
    const keep = list
        .filter((c) => ['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(c.id))
        .map((c) => {
          const a = c.all.length & 1 ? joined([c.all, new Uint8Array(1)]) : c.all.slice()
          if (c.id === 'VP8X') a[8] &= 0x10
          return a
        }),
      body = joined(keep),
      head = b.slice(0, 12)
    view(head).setUint32(4, body.length + 4, true)
    return joined([head, body])
  }
  let turned = 1
  const exif = list.find((c) => c.id === 0xe1 && ascii(b, c.at, 4) === 'Exif')
  if (exif)
    try {
      const v = view(b),
        base = exif.at + 6,
        little = v.getUint16(base) === 0x4949,
        dir = base + v.getUint32(base + 4, little),
        n = v.getUint16(dir, little)
      for (let i = 0; i < n; i++)
        if (v.getUint16(dir + 2 + i * 12, little) === 0x112)
          turned = v.getUint16(dir + 10 + i * 12, little)
    } catch {}
  const note =
    turned > 1 && turned < 9
      ? [
          Uint8Array.of(
            0xff,
            0xe1,
            0,
            34,
            69,
            120,
            105,
            102,
            0,
            0,
            77,
            77,
            0,
            42,
            0,
            0,
            0,
            8,
            0,
            1,
            1,
            18,
            0,
            3,
            0,
            0,
            0,
            1,
            0,
            turned,
            0,
            0,
            0,
            0,
            0,
            0,
          ),
        ]
      : []
  return joined([
    b.subarray(0, 2),
    ...note,
    ...list
      .filter((c) => !(c.id >= 0xe1 && c.id <= 0xed) && c.id !== 0xef && c.id !== 0xfe)
      .map((c) => c.all),
  ])
}

// Models: glTF 2 in a single file (.glb).
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 },
  UNIT = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const READ = {
  5120: ['getInt8', 127],
  5121: ['getUint8', 255],
  5122: ['getInt16', 32767],
  5123: ['getUint16', 65535],
  5125: ['getUint32', 1],
  5126: ['getFloat32', 1],
}
const WORKS = [
  'KHR_materials_unlit',
  'KHR_materials_emissive_strength',
  'EXT_texture_webp',
  'KHR_mesh_quantization',
]

// Returns { nodes: [{ t, r, s, mesh, children }], roots, meshes: [[{ position, normal, uv, color,
// index, material }]], materials, images, clips, triangles }.
export function readGlb(b, max = MODEL.bytes) {
  if (!b || b.length < 28 || ascii(b, 0, 4) !== 'glTF') fail(trText('glb.expectedAGlbModelGlTF'))
  if (b.length > max)
    fail(trText('glb.modelSizeMBLimitMB', { v0: (b.length / 1e6).toFixed(1), v1: max / 1e6 }))
  const v = view(b)
  if (v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== b.length)
    fail(trText('glb.theModelIsDamagedOr'))
  let json,
    bin = new Uint8Array(0)
  for (let at = 12, i = 0; at + 8 <= b.length; i++) {
    const n = v.getUint32(at, true),
      kind = v.getUint32(at + 4, true)
    if (at + 8 + n > b.length) fail(trText('glb.damagedModel'))
    const part = b.subarray(at + 8, at + 8 + n)
    if (!i) {
      if (kind !== 0x4e4f534a) fail(trText('glb.damagedModel'))
      try {
        json = JSON.parse(new TextDecoder().decode(part))
      } catch {
        fail(trText('glb.damagedModel'))
      }
    } else if (kind === 0x004e4942) bin = part
    at += 8 + n
  }
  const missing = (json?.extensionsRequired ?? []).filter((e) => !WORKS.includes(e))
  if (missing.length)
    fail(
      missing.some((e) => /draco|meshopt/i.test(e))
        ? trText('glb.exportTheModelWithoutCompression')
        : trText('glb.unsupportedModelFeature', { v0: missing[0].slice(0, 60) }),
    )
  const arr = (k, most) => {
    const a = json[k] ?? []
    if (!Array.isArray(a) || a.length > most)
      fail(trText('glb.tooManyInTheModel', { v0: k, v1: most }))
    return a
  }
  const nodesIn = arr('nodes', MODEL.nodes),
    meshesIn = arr('meshes', MODEL.meshes),
    matsIn = arr('materials', MODEL.materials),
    imagesIn = arr('images', MODEL.images),
    textures = arr('textures', 100),
    views = arr('bufferViews', 8000),
    accessors = arr('accessors', 8000),
    clipsIn = arr('animations', 20)
  if ((json.buffers ?? []).length > 1 || json.buffers?.[0]?.uri)
    fail(trText('glb.includeAllResourcesInThe'))
  const int = (n, most) => {
      if (!Number.isInteger(n) || n < 0 || n >= most) fail(trText('glb.damagedModel'))
      return n
    },
    finite = (n, d, lo = -1e6, hi = 1e6) =>
      Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d,
    vec = (a, d, lo, hi) =>
      Array.isArray(a) && a.length === d.length ? a.map((n, i) => finite(n, d[i], lo, hi)) : d
  const slice = (i) => {
    const w = views[int(i, views.length)],
      at = w.byteOffset ?? 0,
      n = w.byteLength
    int(at, bin.length + 1)
    int(n, bin.length + 1)
    if (at + n > bin.length || (w.buffer ?? 0) !== 0) fail(trText('glb.damagedModel'))
    return { at, n, step: w.byteStride }
  }
  // Limit on all numbers read, against files that reference the same data repeatedly.
  let budget = MODEL.vertices * 14 + MODEL.keys * 5
  function numbers(i, kinds, whole = false, most = MODEL.vertices) {
    const a = accessors[int(i, accessors.length)],
      per = SIZE[a.type],
      unit = UNIT[a.componentType]
    if (!kinds.includes(a.type) || !unit || a.sparse || a.bufferView === undefined)
      fail(trText('glb.theModelContainsAnInvalid'))
    const w = slice(a.bufferView),
      at = a.byteOffset ?? 0,
      step = w.step ?? per * unit,
      count = int(a.count, most + 1)
    if (
      !Number.isInteger(at) ||
      at < 0 ||
      !Number.isInteger(step) ||
      step < per * unit ||
      step > 252 ||
      (count && at + step * (count - 1) + per * unit > w.n)
    )
      fail(trText('glb.damagedModel'))
    if ((budget -= count * per) < 0) fail(trText('glb.modelTooLarge'))
    const out = whole ? new Uint32Array(count) : new Float32Array(count * per),
      d = new DataView(bin.buffer, bin.byteOffset + w.at, w.n),
      [get, top] = READ[a.componentType]
    if (whole && (per > 1 || ![5121, 5123, 5125].includes(a.componentType)))
      fail(trText('glb.damagedModel'))
    for (let j = 0, o = 0; j < count; j++)
      for (let k = 0, p = at + j * step; k < per; k++, p += unit) {
        let x = d[get](p, true)
        if (!whole) {
          if (a.normalized && top > 1) x = Math.max(x / top, -1)
          if (!Number.isFinite(x) || Math.abs(x) > 1e7)
            fail(trText('glb.theModelContainsInvalidNumbers'))
        }
        out[o++] = x
      }
    return { out, per, count }
  }
  const images = imagesIn.map((m) => {
    if (m.uri !== undefined || m.bufferView === undefined) fail(trText('glb.embedImagesInTheModel'))
    const w = slice(m.bufferView),
      bytes = bin.slice(w.at, w.at + w.n)
    return { ...imageInfo(bytes, max), bytes }
  })
  const tex = (t) => {
    if (!t || t.texCoord) return undefined
    const x = textures[int(t.index, textures.length)],
      i = x.extensions?.EXT_texture_webp?.source ?? x.source
    return i === undefined ? undefined : int(i, images.length)
  }
  const materials = matsIn.map((m) => {
    const p = m.pbrMetallicRoughness ?? {},
      c = vec(p.baseColorFactor, [1, 1, 1, 1], 0, 1),
      e = m.extensions ?? {},
      unlit = !!e.KHR_materials_unlit
    return {
      color: c.slice(0, 3),
      opacity: m.alphaMode === 'BLEND' ? c[3] : 1,
      blend: m.alphaMode === 'BLEND',
      cut: m.alphaMode === 'MASK' ? finite(m.alphaCutoff ?? 0.5, 0.5, 0, 1) : 0,
      metal: finite(p.metallicFactor ?? 1, 1, 0, 1),
      rough: finite(p.roughnessFactor ?? 1, 1, 0, 1),
      glow: vec(m.emissiveFactor, [0, 0, 0], 0, 1),
      power: finite(e.KHR_materials_emissive_strength?.emissiveStrength ?? 1, 1, 0, 8),
      both: !!m.doubleSided,
      unlit,
      map: tex(p.baseColorTexture),
      roughMap: tex(p.metallicRoughnessTexture),
      bump: tex(m.normalTexture),
      bumpBy: finite(m.normalTexture?.scale ?? 1, 1, -4, 4),
      glowMap: tex(m.emissiveTexture),
    }
  })
  let triangles = 0
  const meshes = meshesIn.map((m) => {
    const list = m.primitives ?? []
    if (!Array.isArray(list) || list.length > 100) fail(trText('glb.damagedModel'))
    return list
      .filter((p) => (p.mode ?? 4) === 4 && p.attributes?.POSITION !== undefined)
      .map((p) => {
        const a = p.attributes,
          pos = numbers(a.POSITION, ['VEC3']),
          n = pos.count,
          more = (id, kinds) => {
            if (a[id] === undefined) return undefined
            const x = numbers(a[id], kinds)
            if (x.count !== n) fail(trText('glb.damagedModel'))
            return x
          }
        const color = more('COLOR_0', ['VEC3', 'VEC4'])
        let index =
          p.indices === undefined
            ? undefined
            : numbers(p.indices, ['SCALAR'], true, MODEL.triangles * 3).out
        if (index && index.some((i) => i >= n)) fail(trText('glb.damagedModel'))
        triangles += Math.floor((index?.length ?? n) / 3)
        if (triangles > MODEL.triangles)
          fail(trText('glb.moreThanTrianglesInThe', { v0: MODEL.triangles }))
        return {
          position: pos.out,
          normal: more('NORMAL', ['VEC3'])?.out,
          uv: more('TEXCOORD_0', ['VEC2'])?.out,
          color: color && (color.per === 3 ? color.out : color.out.filter((_, i) => i % 4 < 3)),
          index,
          material: p.material === undefined ? undefined : int(p.material, materials.length),
        }
      })
  })
  const nodes = nodesIn.map((n) => {
    const out = {
      t: vec(n.translation, [0, 0, 0]),
      r: vec(n.rotation, [0, 0, 0, 1], -1, 1),
      s: vec(n.scale, [1, 1, 1]),
      mesh: n.mesh === undefined ? undefined : int(n.mesh, meshes.length),
      children: (n.children ?? []).map((c) => int(c, nodesIn.length)),
    }
    if (n.matrix) out.matrix = vec(n.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    return out
  })
  const parent = new Map()
  nodes.forEach((n, i) =>
    n.children.forEach((c) => {
      if (parent.has(c)) fail(trText('glb.damagedModel'))
      parent.set(c, i)
    }),
  )
  const scene = json.scenes?.[json.scene ?? 0],
    roots = (scene?.nodes ?? nodes.map((_, i) => i).filter((i) => !parent.has(i))).map((i) =>
      int(i, nodes.length),
    )
  let drawn = 0,
    visits = 0
  const go = (i, deep) => {
    if (deep > MODEL.depth || ++visits > MODEL.nodes) fail(trText('glb.tooManyLevelsOfNested'))
    const m = nodes[i].mesh
    if (m !== undefined)
      for (const p of meshes[m]) drawn += Math.floor((p.index?.length ?? p.position.length / 3) / 3)
    nodes[i].children.forEach((c) => go(c, deep + 1))
  }
  roots.forEach((i) => go(i, 0))
  if (!drawn) fail(trText('glb.noVisibleTrianglesInThe'))
  if (drawn > MODEL.triangles) fail(trText('glb.moreThanTrianglesInThe', { v0: MODEL.triangles }))
  let channels = 0,
    keys = 0
  const clips = clipsIn
    .map((c) => ({
      channels: (c.channels ?? [])
        .filter(
          (k) =>
            ['translation', 'rotation', 'scale'].includes(k.target?.path) &&
            k.target.node !== undefined,
        )
        .map((k) => {
          if (++channels > MODEL.channels)
            fail(trText('glb.moreThanImagesInThe', { v0: MODEL.channels }))
          const s = c.samplers[int(k.sampler, c.samplers?.length ?? 0)],
            per = k.target.path === 'rotation' ? 4 : 3,
            times = numbers(s.input, ['SCALAR'], false, 5000).out,
            values = numbers(s.output, [per === 4 ? 'VEC4' : 'VEC3'], false, 15000).out
          if ((keys += times.length) > MODEL.keys) fail(trText('glb.tooManyAnimationsInThe'))
          const cubic = s.interpolation === 'CUBICSPLINE',
            flat = cubic
              ? Float32Array.from(
                  { length: times.length * per },
                  (_, i) => values[(Math.floor(i / per) * 3 + 1) * per + (i % per)],
                )
              : values
          if (
            flat.length !== times.length * per ||
            times.some((t, i) => t < 0 || (i && t <= times[i - 1]))
          )
            fail(trText('glb.damagedModel'))
          return {
            node: int(k.target.node, nodes.length),
            path: k.target.path,
            step: s.interpolation === 'STEP',
            times,
            values: flat,
          }
        }),
    }))
    .filter((c) => c.channels.length)
  return { nodes, roots, meshes, materials, images, clips, triangles: drawn, bytes: b.length }
}

export function writeGlb({ nodes, roots, meshes, materials, images, clips = [] }) {
  const parts = [],
    bufferViews = [],
    accessors = []
  let size = 0
  const put = (bytes) => {
    const pad = (4 - (bytes.length % 4)) % 4
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length })
    parts.push(bytes, new Uint8Array(pad))
    size += bytes.length + pad
    return bufferViews.length - 1
  }
  const raw = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
    seen = new Map()
  const acc = (a, type, componentType, more = {}) => {
    if (seen.has(a)) return seen.get(a)
    accessors.push({
      bufferView: put(raw(a)),
      componentType,
      count: a.length / SIZE[type],
      type,
      ...more,
    })
    seen.set(a, accessors.length - 1)
    return accessors.length - 1
  }
  const box = (p) => {
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], p[i])
      hi[i % 3] = Math.max(hi[i % 3], p[i])
    }
    return { min: lo, max: hi }
  }
  const paint = (c) => {
      const n = c.length / 3,
        o = new Uint8Array(n * 4)
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++)
          o[i * 4 + k] = Math.round(Math.min(1, Math.max(0, c[i * 3 + k])) * 255)
        o[i * 4 + 3] = 255
      }
      return o
    },
    painted = new Map()
  const used = new Set(),
    json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: roots }] }
  json.nodes = nodes.map((n) => {
    const o = {}
    if (n.matrix) o.matrix = n.matrix
    else {
      if (n.t.some((x) => x)) o.translation = n.t
      if (n.r[3] !== 1) o.rotation = n.r
      if (n.s.some((x) => x !== 1)) o.scale = n.s
    }
    if (n.mesh !== undefined) o.mesh = n.mesh
    if (n.children.length) o.children = n.children
    return o
  })
  json.meshes = meshes.map((m) => ({
    primitives: m.map((p) => {
      const attributes = { POSITION: acc(p.position, 'VEC3', 5126, box(p.position)) }
      if (p.normal) attributes.NORMAL = acc(p.normal, 'VEC3', 5126)
      if (p.uv) attributes.TEXCOORD_0 = acc(p.uv, 'VEC2', 5126)
      if (p.color) {
        if (!painted.has(p.color)) painted.set(p.color, paint(p.color))
        attributes.COLOR_0 = acc(painted.get(p.color), 'VEC4', 5121, { normalized: true })
      }
      const o = { attributes }
      if (p.index) {
        const wide = p.position.length / 3 > 65535,
          key = p.index
        if (!painted.has(key))
          painted.set(key, wide ? Uint32Array.from(p.index) : Uint16Array.from(p.index))
        o.indices = acc(painted.get(key), 'SCALAR', wide ? 5125 : 5123)
      }
      if (p.material !== undefined) o.material = p.material
      return o
    }),
  }))
  if (materials.length)
    json.materials = materials.map((m) => {
      const o = {
          pbrMetallicRoughness: {
            baseColorFactor: [...m.color, m.opacity],
            metallicFactor: m.metal,
            roughnessFactor: m.rough,
          },
        },
        e = {},
        t = (i) => ({ index: i })
      if (m.map !== undefined) o.pbrMetallicRoughness.baseColorTexture = t(m.map)
      if (m.roughMap !== undefined) o.pbrMetallicRoughness.metallicRoughnessTexture = t(m.roughMap)
      if (m.bump !== undefined) o.normalTexture = { index: m.bump, scale: m.bumpBy }
      if (m.glowMap !== undefined) o.emissiveTexture = t(m.glowMap)
      if (m.glow.some((x) => x)) o.emissiveFactor = m.glow
      if (m.power !== 1) {
        e.KHR_materials_emissive_strength = { emissiveStrength: m.power }
        used.add('KHR_materials_emissive_strength')
      }
      if (m.unlit) {
        e.KHR_materials_unlit = {}
        used.add('KHR_materials_unlit')
      }
      if (m.blend) o.alphaMode = 'BLEND'
      else if (m.cut) {
        o.alphaMode = 'MASK'
        o.alphaCutoff = m.cut
      }
      if (m.both) o.doubleSided = true
      if (Object.keys(e).length) o.extensions = e
      return o
    })
  if (images.length) {
    json.images = images.map((i) => ({
      mimeType: TYPES[i.type],
      bufferView: put(cleanImage(i.bytes, MODEL.bytes)),
    }))
    json.textures = images.map((i, k) =>
      i.type === 'webp'
        ? (used.add('EXT_texture_webp'), { extensions: { EXT_texture_webp: { source: k } } })
        : { source: k },
    )
  }
  if (clips.length)
    json.animations = clips.map((c) => {
      const samplers = []
      return {
        channels: c.channels.map((k) => {
          samplers.push({
            input: acc(k.times, 'SCALAR', 5126, { min: [k.times[0]], max: [k.times.at(-1)] }),
            output: acc(k.values, k.path === 'rotation' ? 'VEC4' : 'VEC3', 5126),
            interpolation: k.step ? 'STEP' : 'LINEAR',
          })
          return { sampler: samplers.length - 1, target: { node: k.node, path: k.path } }
        }),
        samplers,
      }
    })
  if (used.size) json.extensionsUsed = [...used]
  if (used.has('EXT_texture_webp')) json.extensionsRequired = ['EXT_texture_webp']
  Object.assign(json, { accessors, bufferViews, buffers: [{ byteLength: size }] })
  let text = new TextEncoder().encode(JSON.stringify(json))
  if (text.length % 4) text = joined([text, new Uint8Array(4 - (text.length % 4)).fill(32)])
  const head = new Uint8Array(20),
    h = view(head),
    mid = new Uint8Array(8),
    total = 28 + text.length + size
  h.setUint32(0, 0x46546c67, true)
  h.setUint32(4, 2, true)
  h.setUint32(8, total, true)
  h.setUint32(12, text.length, true)
  h.setUint32(16, 0x4e4f534a, true)
  view(mid).setUint32(0, size, true)
  view(mid).setUint32(4, 0x004e4942, true)
  return joined([head, text, mid, ...parts])
}
export const cleanGlb = (b) => writeGlb(readGlb(b))
