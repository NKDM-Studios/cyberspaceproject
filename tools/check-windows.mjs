// Read the actual resource tree of the finished Windows file. This never runs
// an installer or asks Windows to open a firewall prompt.
import assert from 'node:assert/strict'
import { resources } from './brand-windows.mjs'
import { productVersion } from '../src/node/self.mjs'
export function checkWindows(bytes, number) {
  const b = bytes,
    pe = b.readUInt32LE(60),
    optional = pe + 24
  assert.equal(b.readUInt16LE(), 0x5a4d)
  assert.equal(b.readUInt32LE(pe), 0x4550)
  assert.equal(b.readUInt16LE(optional + 68), 2, 'Expected a graphical application')
  const tables = optional + (b.readUInt16LE(optional) === 0x20b ? 112 : 96)
  assert.equal(
    b.readBigUInt64LE(tables + 32),
    0n,
    'The upstream Windows signature still has a directory entry',
  )
  const sections = Array.from({ length: b.readUInt16LE(pe + 6) }, (_, i) => {
    const at = optional + b.readUInt16LE(pe + 20) + i * 40
    return {
      start: b.readUInt32LE(at + 12),
      bytes: b.readUInt32LE(at + 16),
      offset: b.readUInt32LE(at + 20),
    }
  })
  const locate = (rva) => {
    const section = sections.find((s) => rva >= s.start && rva < s.start + s.bytes)
    assert.ok(section)
    return rva - section.start + section.offset
  }
  const root = locate(b.readUInt32LE(tables + 16)),
    entries = new Map()
  function visit(base, ids = []) {
    const dir = root + base,
      items = b.readUInt16LE(dir + 12) + b.readUInt16LE(dir + 14)
    assert.ok(ids.length < 3)
    for (let i = 0; i < items; i++) {
      const id = b.readUInt32LE(dir + 16 + i * 8),
        value = b.readUInt32LE(dir + 20 + i * 8)
      if (value & 0x80000000) visit(value & 0x7fffffff, [...ids, id])
      else {
        const pos = locate(b.readUInt32LE(root + value)),
          len = b.readUInt32LE(root + value + 4)
        entries.set([...ids, id].join('/'), b.subarray(pos, pos + len))
      }
    }
  }
  visit(0)
  const expected = resources(number)
  for (const item of expected) {
    const key = [item.kind, item.id, 1033].join('/')
    assert.ok(
      entries.get(key)?.equals(Buffer.from(item.value, 'base64')),
      'Windows resource ' + key,
    )
  }
  const info = entries.get('16/1/1033').toString('utf16le')
  for (const word of [
    'NKDM Studios',
    'Cyberspace Project',
    productVersion + '.' + number,
    'cyberspace.exe',
  ])
    assert.ok(info.includes(word + '\0'))
  assert.ok(entries.has('24/1/1033'), 'Application manifest')
  assert.equal([...entries.keys()].filter((k) => /^(3|14|16)\//.test(k)).length, 8)
  return true
}
