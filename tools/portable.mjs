// Writes and checks the deliberately small portable ZIP: fixed names, no source tree, no keys,
// no timestamps of the build machine. The directory entry matters on extraction.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

const note = Buffer.from(
  [
    'Cyberspace Project',
    '',
    'Extract the whole ZIP. Open Cyberspace and double-click cyberspace.exe.',
    'Your private key and node stay in cyberspace-data. Keep that folder private.',
    'Stop your node before moving the entire Cyberspace folder or removing the drive.',
    'Keep a backup. Never run two copies with the same key.',
    '',
    'Entpacken Sie die ganze ZIP-Datei. Öffnen Sie Cyberspace und starten Sie cyberspace.exe per Doppelklick.',
    'Schlüssel und Knoten liegen in cyberspace-data. Geben Sie diesen Ordner nicht weiter.',
    'Beenden Sie den Knoten, bevor Sie den ganzen Ordner Cyberspace verschieben oder den Stick abziehen.',
    'Bewahren Sie eine Sicherung auf. Starten Sie nie zwei Kopien mit demselben Schlüssel.',
    '',
  ].join('\r\n'),
)
const names = [
  'Cyberspace/',
  'Cyberspace/cyberspace.exe',
  'Cyberspace/cyberspace-data/',
  'Cyberspace/START.txt',
]
const empty = Buffer.alloc(0)
const w = (n) => {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(n)
  return b
}
const d = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function layout(exe, packed) {
  const local = [],
    central = []
  let offset = 0
  ;[empty, exe, empty, note].forEach((body, i) => {
    const name = Buffer.from(names[i]),
      payload = i === 1 ? packed : body
    const header = Buffer.concat([
      w(20),
      w(0x800),
      w(i === 1 ? 8 : 0),
      w(0),
      w(33),
      d(crc32(body)),
      d(payload.length),
      d(body.length),
      w(name.length),
      w(0),
    ])
    local.push(d(0x04034b50), header, name, payload)
    central.push(
      d(0x02014b50),
      w(20),
      header,
      w(0),
      w(0),
      w(0),
      d(names[i].endsWith('/') ? 16 : 0),
      d(offset),
      name,
    )
    offset += 4 + header.length + name.length + payload.length
  })
  const dir = Buffer.concat(central)
  return Buffer.concat([
    ...local,
    dir,
    d(0x06054b50),
    w(0),
    w(0),
    w(names.length),
    w(names.length),
    d(dir.length),
    d(offset),
    w(0),
  ])
}
export const portableZip = (exe) => layout(exe, deflateRawSync(exe, { level: 4 }))

// Before a ZIP is offered, every header, name, size and checksum and the exact EXE are
// verified. Missing empty directories, extra files and unsafe paths are rejected.
export function checkPortable(zip, exe) {
  const pos = 30 + names[0].length,
    start = pos + 30 + names[1].length
  const compressed = zip.subarray(start, start + zip.readUInt32LE(pos + 18))
  const result = inflateRawSync(compressed, { maxOutputLength: exe.length, info: true })
  if (
    !result.buffer.equals(exe) ||
    result.engine.bytesWritten !== compressed.length ||
    !layout(exe, compressed).equals(zip)
  )
    throw Error(
      'Expected only the same Windows program, START.txt and an empty cyberspace-data folder',
    )
}
