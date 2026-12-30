// Generates small synthetic test files: a PNG picture and a GLB model.
// No external assets are read.
import { deflateSync, crc32 } from 'node:zlib'
import { writeGlb } from '../src/viewer/glb.mjs'

const chunk = (id, data) => {
  const b = Buffer.alloc(12 + data.length)
  b.writeUInt32BE(data.length)
  b.write(id, 4, 'latin1')
  data.copy(b, 8)
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length)
  return b
}
export function png(
  w = 320,
  h = 200,
  paint = (x, y) => [40 + 200 * x, 90 + 120 * y, 160 * (1 - x)],
  notes = {},
) {
  const raw = Buffer.alloc(h * (w * 3 + 1))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      paint(x / w, y / h, x, y).forEach((c, k) => {
        raw[y * (w * 3 + 1) + 1 + x * 3 + k] = c
      })
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  head[9] = 2
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    ...Object.entries(notes).map(([k, v]) => chunk('tEXt', Buffer.from(`${k}\0${v}`))),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
// A twisted band with vertex colours and a small rotating plate with a texture.
export function glb({ parts = 240, picture = png(64, 64) } = {}) {
  const position = [],
    normal = [],
    color = [],
    index = []
  for (let i = 0; i <= parts; i++) {
    const t = (i / parts) * Math.PI * 2
    for (const s of [-1, 1]) {
      const w = t / 2,
        r = 1 + s * 0.28 * Math.cos(w)
      position.push(Math.cos(t) * r, s * 0.28 * Math.sin(w), Math.sin(t) * r)
      normal.push(-Math.cos(t) * Math.sin(w), Math.cos(w), -Math.sin(t) * Math.sin(w))
      color.push(0.9, 0.45 + 0.3 * Math.sin(t), 0.2 + 0.2 * s)
    }
    if (i < parts) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  }
  const plate = {
    position: Float32Array.of(-0.4, -0.4, 0, 0.4, -0.4, 0, 0.4, 0.4, 0, -0.4, 0.4, 0),
    normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1),
    uv: Float32Array.of(0, 1, 1, 1, 1, 0, 0, 0),
    index: Uint32Array.of(0, 1, 2, 0, 2, 3),
    material: 1,
  }
  const material = {
      color: [1, 1, 1],
      opacity: 1,
      blend: false,
      cut: 0,
      metal: 0.6,
      rough: 0.3,
      glow: [0, 0, 0],
      power: 1,
      both: true,
      unlit: false,
      bumpBy: 1,
    },
    node = { t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], children: [] }
  return Buffer.from(
    writeGlb({
      roots: [0, 1],
      nodes: [
        { ...node, mesh: 0 },
        { ...node, mesh: 1 },
      ],
      meshes: [
        [
          {
            position: Float32Array.from(position),
            normal: Float32Array.from(normal),
            color: Float32Array.from(color),
            index: Uint32Array.from(index),
            material: 0,
          },
        ],
        [plate],
      ],
      materials: [material, { ...material, metal: 0, map: 0 }],
      images: [{ type: 'png', bytes: new Uint8Array(picture) }],
      clips: [
        {
          channels: [
            {
              node: 1,
              path: 'rotation',
              step: false,
              times: Float32Array.of(0, 1, 2),
              values: Float32Array.of(0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, -1),
            },
          ],
        },
      ],
    }),
  )
}
