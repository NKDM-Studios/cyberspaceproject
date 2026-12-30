// Public evidence for one name, without sending unrelated entries.
// Node's standard SHA-256. Separate domains for the log and dictionary.
import { hash } from 'node:crypto'
import { encode } from '../net/protocol.mjs'

const sha = (bytes) => hash('sha256', bytes, 'base64url')
export const digest = (object) => sha(encode(object))
export const isHash = (h) => typeof h === 'string' && /^[A-Za-z0-9_-]{43}$/.test(h)
export function requireThat(condition, code = 'proof') {
  if (!condition) throw Object.assign(Error(code), { code })
}

// Log leaves are signed header digests. A history root covers all entries
// BEFORE its signed header. Keep completed subtrees for logarithmic proofs.
const join = (l, r) => sha('log:' + l + r)
const split = (n) => 2 ** Math.floor(Math.log2(n - 1))
export class History {
  #levels = [[]]
  at(seq) {
    return this.#levels[0][seq - 1] ?? ''
  }
  append(h) {
    for (let i = 0; ; i++) {
      const row = (this.#levels[i] ??= [])
      row.push(h)
      if (row.length % 2) return
      h = join(row.at(-2), row.at(-1))
    }
  }
  truncate(n) {
    for (const row of this.#levels) {
      row.length = n
      n = Math.floor(n / 2)
    }
  }
  root(n, start = 0) {
    if (!n) return ''
    const level = Math.log2(n)
    if (Number.isInteger(level)) return this.#levels[level][start / n]
    const left = split(n)
    return join(this.root(left, start), this.root(n - left, start + left))
  }
  path(seq, n, start = 0) {
    if (n <= 1 || !seq) return []
    const left = split(n)
    return seq <= start + left
      ? [this.root(n - left, start + left), ...this.path(seq, left, start)]
      : [this.root(left, start), ...this.path(seq, n - left, start + left)]
  }
}

export function checkHistory(stamp, base, path) {
  requireThat(Array.isArray(path) && path.length <= 53 && path.every(isHash))
  if (!base.seq || base.seq >= stamp.seq) return requireThat(path.length === 0)
  let i = 0
  function visit(n, seq) {
    if (n === 1) return base.hash
    const left = split(n),
      sibling = path[i++]
    return seq <= left
      ? join(visit(left, seq), sibling)
      : join(sibling, visit(n - left, seq - left))
  }
  requireThat(visit(stamp.seq - 1, base.seq) === stamp.history && i === path.length)
}

// Compressed binary trie, one per issuer. Its shape depends on the names,
// never on arrival order. Replacing a leaf copies only its path.
export const route = (id) => hash('sha256', 'name:' + id, 'hex')
const bit = (key, n) => (parseInt(key[n >> 2], 16) >> (3 - (n & 3))) & 1
const leaf = (key, value) => sha('leaf:' + key + value)
const fork = (n, l, r) => sha('fork:' + n + ':' + l + r)
const branch = (n, l, r) => ({ n, children: [l, r], hash: fork(n, l.hash, r.hash) })
function find(node, key, path) {
  while (node.children) {
    const i = bit(key, node.n)
    if (path) path.push([node.n, node.children[1 - i].hash])
    node = node.children[i]
  }
  return node
}
export function replace(root, key, value) {
  const update = { key, value, hash: leaf(key, value) }
  if (!root) return update
  const old = find(root, key)
  let n = 0
  if (old.key === key) n = 256
  else while (bit(key, n) === bit(old.key, n)) n++
  function put(node) {
    if (!node.children || node.n > n) {
      if (n === 256) return update
      return bit(key, n) ? branch(n, node, update) : branch(n, update, node)
    }
    const [l, r] = node.children
    return bit(key, node.n) ? branch(node.n, l, put(r)) : branch(node.n, put(l), r)
  }
  return put(root)
}
// A retired name must cease to be a neighbour in an absence proof too.
// As with insertion the old tree is immutable until a whole page commits.
export function remove(root, key) {
  if (!root) return
  if (!root.children) return root.key === key ? undefined : root
  const [left, right] = root.children
  if (bit(key, root.n)) {
    const next = remove(right, key)
    return next ? branch(root.n, left, next) : left
  }
  const next = remove(left, key)
  return next ? branch(root.n, next, right) : right
}
export const EMPTY = digest({ type: 'empty-name-index/2' })
export function witness(root, key) {
  const path = []
  if (!root) return { path, neighbor: null }
  const row = find(root, key, path)
  return { path, neighbor: row.key === key ? null : [row.key, row.value] }
}
export function checkWitness(root, key, value, path, neighbor) {
  requireThat(Array.isArray(path) && path.length <= 256)
  if (root === EMPTY) return requireThat(!value && neighbor === null && !path.length)
  let h
  if (value) {
    requireThat(neighbor === null)
    h = leaf(key, value)
  } else {
    requireThat(
      Array.isArray(neighbor) &&
        neighbor.length === 2 &&
        typeof neighbor[0] === 'string' &&
        /^[a-f0-9]{64}$/.test(neighbor[0]) &&
        neighbor[0] !== key &&
        isHash(neighbor[1]),
    )
    h = leaf(...neighbor)
  }
  let previous = 256
  for (let i = path.length - 1; i >= 0; i--) {
    requireThat(Array.isArray(path[i]) && path[i].length === 2)
    const [n, sibling] = path[i]
    requireThat(Number.isInteger(n) && n >= 0 && n < previous && isHash(sibling))
    if (neighbor) requireThat(bit(neighbor[0], n) === bit(key, n))
    h = bit(key, n) ? fork(n, sibling, h) : fork(n, h, sibling)
    previous = n
  }
  requireThat(h === root)
}
