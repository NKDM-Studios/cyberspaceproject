// Produces the resources for a Windows build with Node built-ins. The native Windows resource
// editor keeps the manifest and edits only the build copy of the executable.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { productVersion } from '../src/node/self.mjs'

const words = (...values) => {
  const b = Buffer.alloc(2 * values.length)
  values.forEach((v, i) => b.writeUInt16LE(v, 2 * i))
  return b
}
const string = (text) => Buffer.from(text + '\0', 'utf16le')
const align = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])
function block(name, value, children = [], text = false) {
  const header = align(
    Buffer.concat([words(0, text ? value.length / 2 : value.length, Number(text)), string(name)]),
  )
  const result = Buffer.concat([header, align(value), ...children.map(align)])
  result.writeUInt16LE(result.length)
  return result
}
const product = 'Cyberspace Project'
export function versionInfo(number) {
  const digits = productVersion.split('.').map(Number).concat(number)
  const [a, b, c, d] = digits
  const fixed = words(
    0x04bd,
    0xfeef,
    0,
    1,
    b,
    a,
    d,
    c,
    b,
    a,
    d,
    c,
    0x3f,
    0,
    0,
    0,
    4,
    4,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  )
  const info = {
    CompanyName: 'NKDM Studios',
    FileDescription: product,
    ProductName: product,
    InternalName: 'cyberspace',
    OriginalFilename: 'cyberspace.exe',
    ProductVersion: productVersion,
    FileVersion: digits.join('.'),
  }
  const group = (name, children) => block(name, Buffer.alloc(0), children, true)
  return block('VS_VERSION_INFO', fixed, [
    group('StringFileInfo', [
      group(
        '040904b0',
        Object.entries(info).map(([k, v]) => block(k, string(v), [], true)),
      ),
    ]),
    group('VarFileInfo', [block('Translation', words(1033, 1200))]),
  ])
}

// Draws the viewer icon at one size as a 32-bit Windows DIB, bottom row first. Each pixel is
// supersampled so that the thin open ring stays legible at taskbar size.
function icon(n) {
  const mask = 4 * Math.ceil(n / 32),
    b = Buffer.alloc(40 + n * (4 * n + mask))
  b.writeUInt32LE(40)
  b.writeUInt32LE(n, 4)
  b.writeUInt32LE(n * 2, 8)
  b.writeUInt16LE(1, 12)
  b.writeUInt16LE(32, 14)
  b.writeUInt32LE(4 * n * n, 20)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let count = 0,
        red = 0,
        green = 0,
        blue = 0
      for (let v = 0; v < 4; v++)
        for (let u = 0; u < 4; u++) {
          const px = ((x + (u + 0.5) / 4) * 32) / n - 16,
            py = ((y + (v + 0.5) / 4) * 32) / n - 16
          const r = Math.hypot(px, py)
          if (r > 15.8) continue
          const lit =
            r < 5.75 || (Math.abs(r - 11.6) < 1.35 && Math.abs(Math.atan2(py, px) + 0.65) > 0.43)
          count++
          red += lit ? 253 : 16
          green += lit ? 203 : 31
          blue += lit ? 105 : 49
        }
      const p = 40 + (x + y * n) * 4
      if (count) {
        b[p] = blue / count
        b[p + 1] = green / count
        b[p + 2] = red / count
        b[p + 3] = Math.round((count * 255) / 16)
      } else b[40 + n * n * 4 + y * mask + (x >> 3)] |= 128 >> (x & 7)
    }
  return b
}
export function resources(number) {
  const sizes = [16, 24, 32, 48, 128, 256],
    group = [words(0, 1, sizes.length)]
  const entries = sizes.map((n, i) => {
    const bytes = icon(n),
      dim = n & 255
    group.push(
      Buffer.from([dim, dim, 0, 0]),
      words(1, 32, bytes.length & 65535, bytes.length >> 16, i + 1),
    )
    return { kind: 3, id: i + 1, value: bytes.toString('base64') }
  })
  entries.push(
    { kind: 14, id: 1, value: Buffer.concat(group).toString('base64') },
    { kind: 16, id: 1, value: versionInfo(number).toString('base64') },
  )
  return entries
}
// The same picture as an .ico file, for the helper beside the clock.
export function iconFile() {
  const sizes = [16, 20, 24, 32, 48],
    images = sizes.map(icon)
  let at = 6 + 16 * sizes.length
  const rows = images.map((bytes, i) => {
    const row = Buffer.alloc(16)
    row[0] = row[1] = sizes[i]
    row.writeUInt16LE(1, 4)
    row.writeUInt16LE(32, 6)
    row.writeUInt32LE(bytes.length, 8)
    row.writeUInt32LE(at, 12)
    at += bytes.length
    return row
  })
  return Buffer.concat([words(0, 1, sizes.length), ...rows, ...images])
}
export function windowsRuntime(node, work, number) {
  if (process.platform !== 'win32') throw Error('Windows is needed to edit Windows resources.')
  const copy = path.join(work, 'cyberspace-runtime.exe'),
    file = path.join(work, 'branding.json')
  if (path.relative(copy, node) === '')
    throw Error('The input node.exe must be separate from the build copy.')
  const b = fs.readFileSync(node),
    pe = b.readUInt32LE(60),
    optional = pe + 24,
    kind = b.readUInt16LE(optional)
  if (
    b.readUInt16LE() !== 0x5a4d ||
    b.readUInt32LE(pe) !== 0x4550 ||
    ![0x10b, 0x20b].includes(kind)
  )
    throw Error('Expected Windows node.exe')
  // Modifying the binary invalidates its upstream signature. The certificate table entry holds a
  // file offset, not an RVA. Unexpected overlays are rejected, and PE data is never cut.
  const table = optional + (kind === 0x20b ? 112 : 96) + 4 * 8
  const offset = b.readUInt32LE(table),
    length = b.readUInt32LE(table + 4)
  if (offset || length) {
    if (
      !offset ||
      length < 8 ||
      offset + length !== b.length ||
      b.readUInt32LE(offset) > length ||
      b.readUInt16LE(offset + 6) !== 2
    )
      throw Error('Unexpected Windows certificate table')
    b.fill(0, table, table + 8)
  }
  b.writeUInt32LE(0, optional + 64)
  // Never write through an existing link to the installed runtime.
  if (fs.existsSync(copy)) fs.unlinkSync(copy)
  fs.writeFileSync(copy, b.subarray(0, offset || b.length), { flag: 'wx' })
  fs.writeFileSync(file, JSON.stringify(resources(number)))
  const script = path.join(import.meta.dirname, 'brand-windows.ps1')
  const ps = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-File', script, copy, file], {
    cwd: work,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (r.status !== 0) throw Error('Cannot set Windows resources. ' + (r.error?.message ?? r.stderr))
  return copy
}
