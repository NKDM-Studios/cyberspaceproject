// Packs the Linux program into one archive that runs after unpacking: starter, program,
// libatomic, license and a short text.
//   node tools/pack-linux.mjs <packed program> <libatomic.so.1> <target .tar.gz>
// The archive is written byte by byte, so it is identical on every system and the starter
// stays executable.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { productVersion, SOURCE } from '../src/node/self.mjs'

const [program, library, target] = process.argv.slice(2),
  root = join(import.meta.dirname, '..')
if (!target?.endsWith('.tar.gz')) throw Error('Name the program, libatomic.so.1 and the archive')
const elf = (file) => {
  const bytes = readFileSync(file)
  if (bytes.readUInt32BE(0) !== 0x7f454c46 || bytes.readUInt16LE(18) !== 62)
    throw Error('Not made for Linux x64: ' + file)
  return bytes
}
const starter = `#!/bin/sh
# Starts Cyberspace. lib/ holds libatomic, which some small Linux systems lack; the one of the system is taken first.
here=$(CDPATH= cd -- "$(dirname -- "$(readlink -f -- "$0")")" && pwd) || exit 1
export LD_LIBRARY_PATH="\${LD_LIBRARY_PATH:+$LD_LIBRARY_PATH:}$here/lib"
exec "$here/cyberspace.bin" "$@"
`
const text = `Cyberspace Project ${productVersion}, Linux x64

Starten / Start
  ./cyberspace

Menüeintrag hinzufügen oder entfernen / Add or remove a menu entry
  ./menu.sh add
  ./menu.sh remove

Server ohne Bildschirm / Server without a screen
  ./cyberspace --name "Mein Knoten"

Beenden / Stop
  ./cyberspace --stop

Quelltext und Anleitung / Source and guide
  ${SOURCE}

lib/libatomic.so.1 is part of GCC, unchanged, GPL-3.0 with the GCC Runtime Library Exception 3.1.
Source: https://gcc.gnu.org/
`
const folder = 'cyberspace-linux-x64/'
const files = [
  ['cyberspace', Buffer.from(starter), 0o755],
  ['cyberspace.bin', elf(program), 0o755],
  ['lib/libatomic.so.1', elf(library), 0o644],
  ['menu.sh', readFileSync(join(root, 'tools/cyberspace-menu.sh')), 0o755],
  ['cyberspace.svg', readFileSync(join(root, 'tools/cyberspace.svg')), 0o644],
  ['cyberspace.service', readFileSync(join(root, 'tools/cyberspace.service')), 0o644],
  [
    'LICENSE',
    readFileSync(join(root, existsSync(join(root, 'LICENSE')) ? 'LICENSE' : 'site/github/LICENSE')),
    0o644,
  ],
  ['README.txt', Buffer.from(text), 0o644],
]
function header(name, size, mode, kind) {
  const h = Buffer.alloc(512),
    octal = (value, at, length) => h.write(value.toString(8).padStart(length - 1, '0'), at)
  h.write(name, 0)
  octal(mode, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  octal(size, 124, 12)
  octal(0, 136, 12)
  h.fill(' ', 148, 156)
  h.write(kind, 156)
  h.write('ustar\u000000', 257)
  h.write(
    h
      .reduce((sum, b) => sum + b, 0)
      .toString(8)
      .padStart(6, '0') + '\0 ',
    148,
  )
  return h
}
const parts = [header(folder, 0, 0o755, '5'), header(folder + 'lib/', 0, 0o755, '5')]
for (const [name, bytes, mode] of files)
  parts.push(
    header(folder + name, bytes.length, mode, '0'),
    bytes,
    Buffer.alloc((512 - (bytes.length % 512)) % 512),
  )
const archive = gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]), { level: 9 })
writeFileSync(target, archive)
console.log({
  version: productVersion,
  bytes: archive.length,
  sha256: createHash('sha256').update(archive).digest('hex'),
})
