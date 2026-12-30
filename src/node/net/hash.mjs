// Unkeyed BLAKE3-256 for bounded N0 buffers. The Node crypto provider here
// does not offer it. Compression and tree as defined in the BLAKE3 paper.
// Independent implementation, no native add-ons. Signatures use node:crypto.
const iv = Uint32Array.of(
  0x6a09e667,
  0xbb67ae85,
  0x3c6ef372,
  0xa54ff53a,
  0x510e527f,
  0x9b05688c,
  0x1f83d9ab,
  0x5be0cd19,
)
const schedules = [Array.from({ length: 16 }, (_, i) => i)]
for (let i = 1; i < 7; i++) {
  schedules.push(
    [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8].map((j) => schedules[i - 1][j]),
  )
}
const rotate = (v, n) => (v >>> n) | (v << (32 - n))
function mix(v, a, b, c, d, x, y) {
  v[a] += v[b] + x
  v[d] = rotate(v[d] ^ v[a], 16)
  v[c] += v[d]
  v[b] = rotate(v[b] ^ v[c], 12)
  v[a] += v[b] + y
  v[d] = rotate(v[d] ^ v[a], 8)
  v[c] += v[d]
  v[b] = rotate(v[b] ^ v[c], 7)
}

export function digest(data) {
  if (!(data instanceof Uint8Array) || data.length > 3_000_000)
    throw new RangeError('N0 hash input')
  const state = new Uint32Array(16)
  const block = new Uint32Array(16)
  function compress(chain, index, size, flags) {
    state.set(chain)
    state.set(iv, 8)
    state[12] = index
    state[13] = 0
    state[14] = size
    state[15] = flags
    for (const order of schedules) {
      for (let i = 0; i < 8; i++) {
        const col = i & 3,
          diagonal = i >> 2
        mix(
          state,
          col,
          4 + ((col + diagonal) % 4),
          8 + ((col + 2 * diagonal) % 4),
          12 + ((col + 3 * diagonal) % 4),
          block[order[2 * i]],
          block[order[2 * i + 1]],
        )
      }
    }
    for (let i = 0; i < 8; i++) chain[i] = state[i] ^ state[i + 8]
    return chain
  }
  function tree(first, count, root) {
    const chain = iv.slice()
    if (count > 1) {
      const split = 2 ** Math.floor(Math.log2(count - 1))
      const left = tree(first, split, 0)
      const right = tree(first + split, count - split, 0)
      block.set(left)
      block.set(right, 8)
      return compress(chain, 0, 64, 4 | root)
    }
    const start = first * 1024,
      end = Math.min(start + 1024, data.length)
    let pos = start
    do {
      const size = Math.min(64, end - pos)
      block.fill(0)
      for (let j = 0; j < size; j++) block[j >> 2] |= data[pos + j] << (8 * (j % 4))
      const flags = (pos === start ? 1 : 0) | (pos + size === end ? 2 | root : 0)
      compress(chain, first, size, flags)
      pos += 64
    } while (pos < end)
    return chain
  }
  const words = tree(0, Math.max(1, Math.ceil(data.length / 1024)), 8)
  const bytes = new Uint8Array(32),
    view = new DataView(bytes.buffer)
  words.forEach((v, i) => view.setUint32(4 * i, v, true))
  return 'blake3:' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
