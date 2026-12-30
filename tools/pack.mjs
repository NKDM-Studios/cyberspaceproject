// Builds one executable from the program: Node, server, viewer and three.js, with no other
// files. Uses Node 26 built-ins only and downloads nothing.
//   node tools/pack.mjs [--out _temp/pack] [--console] [--zip]      for this system
//   node tools/pack.mjs --source <file>                             with another
//        src/update/source.json: where the file gets newer versions, see docs/UPDATES.md
//   node tools/pack.mjs --target linux --executable <node of that system> --out <folder>
//        for another system; start and check the result there
// The sources are included unchanged, src/node/app.mjs is the entry point. --console keeps the
// console window on Windows, to show messages. Method: single executable application with a
// virtual file system; the window subsystem is set in the finished file.
import { portableZip } from './portable.mjs'
import { iconFile, windowsRuntime } from './brand-windows.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'

const root = path.resolve(import.meta.dirname, '..'),
  { values: opt } = parseArgs({
    options: {
      out: { type: 'string', default: path.join(root, '_temp', 'pack') },
      target: { type: 'string', default: process.platform },
      executable: { type: 'string' },
      console: { type: 'boolean' },
      source: { type: 'string' },
      zip: { type: 'boolean' },
    },
  })
if (
  !['win32', 'darwin', 'linux'].includes(opt.target) ||
  (opt.target !== process.platform && !opt.executable)
)
  throw new Error(
    '--target win32, darwin or linux; another system needs --executable, the Node of that system',
  )
if (opt.zip && opt.target !== 'win32') throw Error('--zip is only for the Windows program')
const out = path.resolve(opt.out),
  work = path.join(out, 'build'),
  file = path.join(out, opt.target === 'win32' ? 'cyberspace.exe' : 'cyberspace'),
  node = path.resolve(opt.executable ?? process.execPath)
const sha = (b) => createHash('sha256').update(b).digest('hex'),
  assets = {},
  list = []
const KIND = /\.(mjs|js|json|html|css|svg|woff2|png|jpg|webp|glb)$/i
;(function collect(rel) {
  for (const f of fs
    .readdirSync(path.join(root, rel), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const name = `${rel}/${f.name}`,
      full = path.join(root, name)
    // Skip test leftovers and node data.
    if (/^[._]/.test(f.name) || f.name === 'data' || /^test\b/.test(f.name)) continue
    if (f.isDirectory()) {
      collect(name)
      continue
    }
    if (!f.isFile() || !(KIND.test(f.name) || f.name === 'LICENSE')) continue
    const bytes = fs.readFileSync(full)
    if (bytes.includes('PRIVATE KEY-----')) throw new Error('A private key in ' + name)
    assets[name] = full
    list.push({ name, bytes: bytes.length, sha256: sha(bytes) })
  }
})('src')
{
  const name = 'web/places.json',
    full = path.join(root, name),
    bytes = fs.readFileSync(full)
  assets[name] = full
  list.push({ name, bytes: bytes.length, sha256: sha(bytes) })
}
for (const must of [
  'src/node/app.mjs',
  'src/node/serve.mjs',
  'src/node/mcp.mjs',
  'src/node/net/node.mjs',
  'src/viewer/index.html',
  'src/viewer/vendor/three/LICENSE',
])
  if (!assets[must]) throw new Error('Missing: ' + must)
if (opt.source) {
  const bytes = fs.readFileSync(opt.source),
    name = 'src/update/source.json'
  if (bytes.includes('PRIVATE')) throw new Error('Only the public part belongs in the program')
  assets[name] = path.resolve(opt.source)
  Object.assign(
    list.find((f) => f.name === name),
    { bytes: bytes.length, sha256: sha(bytes) },
  )
}
const source = JSON.parse(fs.readFileSync(assets['src/update/source.json'], 'utf8'))
fs.mkdirSync(work, { recursive: true })
if (opt.target === 'win32') {
  // The helper beside the clock, made with the compiler that comes with Windows.
  const name = 'src/node/tray.bin',
    full = path.join(work, 'tray.exe'),
    ico = path.join(work, 'tray.ico')
  fs.writeFileSync(ico, iconFile())
  const compiler = path.join(
    process.env.SystemRoot,
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  )
  const made = spawnSync(
    compiler,
    [
      '/nologo',
      '/target:winexe',
      '/platform:anycpu',
      '/optimize+',
      '/reference:System.Web.Extensions.dll',
      '/win32icon:' + ico,
      '/out:' + full,
      path.join(root, 'tools', 'tray.cs'),
    ],
    { cwd: work, windowsHide: true, encoding: 'utf8' },
  )
  if (made.status !== 0)
    throw new Error('tools/tray.cs: ' + (made.error?.message ?? made.stdout + made.stderr))
  const bytes = fs.readFileSync(full)
  assets[name] = full
  list.push({ name, bytes: bytes.length, sha256: sha(bytes) })
}
{
  // The license of the program. In the published copy it is in the root.
  const own = [path.join(root, 'LICENSE'), path.join(root, 'site', 'github', 'LICENSE')].find((f) =>
    fs.existsSync(f),
  )
  if (!own) throw new Error('Missing LICENSE')
  assets['LICENSE'] = own
  const bytes = fs.readFileSync(own)
  list.push({ name: 'LICENSE', bytes: bytes.length, sha256: sha(bytes) })
}
// License text of Node: the file next to the Node binary that is packed. Otherwise the newest
// copy kept in tools/licences, with a note about the version at the top of the file.
const beside = path.join(path.dirname(node), 'LICENSE'),
  kept = fs
    .readdirSync(path.join(root, 'tools', 'licences'))
    .filter((f) => /^node-[\d.]+\.txt$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  own = kept.find((f) => f === `node-${process.version.slice(1)}.txt`),
  last = own ?? kept.at(-1)
const licence = path.join(work, 'LICENSE-node.txt'),
  exact = fs.existsSync(beside) || !!own
fs.writeFileSync(
  licence,
  fs.existsSync(beside)
    ? fs.readFileSync(beside)
    : (own
        ? ''
        : `This program contains Node.js ${process.version}. The text below is the licence file of Node.js ${last.slice(5, -4)}; parts that came later (libffi among them) are not named in it.\n\n`) +
        fs.readFileSync(path.join(root, 'tools', 'licences', last), 'utf8'),
)
assets['LICENSE-node.txt'] = licence
if (!exact)
  console.log(
    `Licence text of Node ${last.slice(5, -4)} instead of ${process.version.slice(1)}: put the right one into tools/licences/node-${process.version.slice(1)}.txt before the file is given to others`,
  )
const executable =
  opt.target === 'win32' ? windowsRuntime(node, work, source.versions.program) : node
const main = path.join(work, 'main.mjs'),
  config = path.join(work, 'sea.json')
fs.writeFileSync(main, "await import('./src/node/app.mjs');\n")
fs.writeFileSync(path.join(work, 'files.json'), JSON.stringify(list, null, 1))
// The name of main is stored in the file: a full Windows path there prevents startup on Linux
// and macOS.
fs.writeFileSync(
  config,
  JSON.stringify(
    {
      main: path.basename(main),
      mainFormat: 'module',
      output: file,
      executable,
      disableExperimentalSEAWarning: true,
      useVfs: true,
      useCodeCache: false,
      useSnapshot: false,
      execArgv: ['--no-warnings', '--use-system-ca'],
      execArgvExtension: 'none',
      assets,
    },
    null,
    1,
  ),
)
const made = spawnSync(process.execPath, ['--build-sea', config], {
  cwd: work,
  encoding: 'utf8',
  windowsHide: true,
})
if (made.status !== 0)
  throw new Error(`Node could not build the file: ${made.error?.message ?? made.stderr}`)
const exe = fs.readFileSync(file)
if (opt.target === 'win32' && !opt.console) {
  // Set the Windows GUI subsystem so that no console window opens. This must happen before
  // signing.
  const pe = exe.readUInt32LE(60),
    at = pe + 24 + 68
  if (
    exe.toString('latin1', 0, 2) !== 'MZ' ||
    exe.readUInt32LE(pe) !== 0x4550 ||
    exe.readUInt16LE(at) !== 3
  )
    throw new Error('Unexpected form of the executable')
  exe.writeUInt16LE(2, at)
  fs.writeFileSync(file, exe)
}
if (process.platform !== 'win32' && opt.target !== 'win32') fs.chmodSync(file, 0o755)
let portable
if (opt.zip) {
  const archive = path.join(out, 'cyberspace-portable.zip'),
    zip = portableZip(exe)
  fs.writeFileSync(archive, zip)
  portable = { file: archive, bytes: zip.length, sha256: sha(zip) }
}
console.log(
  JSON.stringify(
    {
      file,
      portable,
      target: opt.target,
      node: process.version,
      files: list.length,
      licence: exact ? 'exact' : 'of another version',
      version: source.versions.program,
      updates: source.mirror && source.root ? source.mirror : 'none: this file cannot renew itself',
      bytes: exe.length,
      sha256: sha(exe),
    },
    null,
    2,
  ),
)
