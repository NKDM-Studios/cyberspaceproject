// Tests the portable build on Windows. Needs a build with --zip, a second copy built with the
// next versions.program and an empty absolute --out folder. No browser, real user folders,
// certificate store changes or shared discovery port.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { checkWindows } from './check-windows.mjs'
import { checkPortable } from './portable.mjs'
import { connect } from './mcp-client.mjs'
import { running } from '../src/node/lock.mjs'
import { warning } from '../src/node/startup-words.mjs'
import { home, homePointer, fromArchive } from '../src/node/self.mjs'

const { values: opt } = parseArgs({
  options: Object.fromEntries(
    ['exe', 'new', 'zip', 'out', 'port'].map((k) => [k, { type: 'string' }]),
  ),
})
assert.equal(process.platform, 'win32')
for (const k of ['exe', 'new', 'zip', 'out'])
  assert.ok(opt[k] && path.isAbsolute(opt[k]), 'Expected absolute --' + k)
const port = Number(opt.port),
  tag = String(port)
assert.ok(Number.isInteger(port) && port >= 17000 && port < 17996)
assert.ok(!fs.existsSync(opt.out), 'Choose a fresh test directory')
const out = fs.mkdirSync(opt.out, { recursive: true }) && opt.out
const prefix = path.join(out, 'Test user Ä'),
  std = path.join(prefix, 'Local', 'Cyberspace Project')
const env = {
  SystemRoot: process.env.SystemRoot,
  PATH: '',
  USERPROFILE: prefix,
  HOME: prefix,
  LOCALAPPDATA: path.dirname(std),
  APPDATA: path.join(prefix, 'Roaming'),
  TEMP: out,
  TMP: out,
  TMPDIR: out,
  N0_CHANNEL: process.env.N0_CHANNEL || 'portable-' + process.pid,
  N0_ONLY: 'loopback',
  N0_TEST_UDP: String(port + 1),
  N0_BROWSER: 'none',
}
assert.notEqual(env.N0_CHANNEL, 'cyberspace-n0')
process.env.N0_CHANNEL = env.N0_CHANNEL
const args = ['--test', '--port', tag],
  children = []
const executes = {
  cwd: out,
  env,
  windowsHide: true,
  encoding: 'utf8',
  timeout: 15000,
  maxBuffer: 8 * 1024 * 1024,
}
const run = (exe, flags = []) => spawnSync(exe, flags, executes)
function copy(file, dir, name = 'cyberspace.exe') {
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, name)
  fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL)
  return dest
}
const old = copy(opt.exe, path.join(out, 'Einzeldatei')),
  next = copy(opt.new, path.join(out, 'Neue Datei'))
const archive = copy(opt.zip, path.join(out, 'ZIP'), 'cyberspace-portable.zip')
function mark(file) {
  fs.writeFileSync(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n')
  assert.match(fs.readFileSync(file + ':Zone.Identifier', 'utf8'), /ZoneId=3/)
}
mark(old)
mark(archive)
const version = (file) => JSON.parse(run(file, ['--version']).stdout).versions.program
const first = version(old),
  second = version(next)
assert.ok(second > first)
assert.ok(checkWindows(fs.readFileSync(old), first) && checkWindows(fs.readFileSync(next), second))
assert.match(run(old, ['--licenses']).stdout, /Node\.js/)
console.log(
  'PASS Windows product and file version, application icon, no upstream certificate, Node licence',
)
const zip = fs.readFileSync(archive),
  program = fs.readFileSync(old)
checkPortable(zip, program)
assert.throws(() => checkPortable(zip, fs.readFileSync(next)))
assert.throws(() => checkPortable(Buffer.concat([zip, Buffer.from('x')]), program))
const ps = path.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const unpacked = path.join(out, 'Erster Ort ü')
const unpack = spawnSync(
  ps,
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
      '[System.IO.Compression.ZipFile]::ExtractToDirectory($env:ARCHIVE,' +
      '$env:DESTINATION)',
  ],
  { ...executes, env: { ...env, ARCHIVE: archive, DESTINATION: unpacked } },
)
assert.equal(unpack.status, 0, unpack.stderr)
const base = path.join(unpacked, 'Cyberspace'),
  exe = path.join(base, 'cyberspace.exe'),
  portable = path.join(base, 'cyberspace-data')
assert.deepEqual(fs.readdirSync(portable), [])
assert.ok(fs.readFileSync(exe).equals(program))
mark(exe)
console.log('PASS ZoneId=3 on test copies of file, ZIP and extracted file')
const note = fs.readFileSync(path.join(base, 'START.txt'), 'utf8')
assert.ok(note.includes('Extract') && note.includes('Entpacken'))
assert.equal(home({ exePath: exe, env }), portable)
assert.equal(homePointer(exe), path.join(portable, 'cyberspace-home.json'))
const temporary = copy(opt.exe, path.join(out, 'Temp1_cyberspace-portable.zip', 'Cyberspace'))
assert.equal(fromArchive(temporary, out), true)
assert.equal(fromArchive(exe, out), false)
const unsafe = run(temporary, [...args, '--no-open'])
assert.equal(unsafe.status, 1, unsafe.stderr)
assert.ok(unsafe.stderr.includes(warning('archive')))
assert.ok(!fs.existsSync(std))
console.log(
  'PASS Windows unpacked the ZIP, invalid packages rejected, direct launch from a temporary ZIP extraction refused',
)
const blocked = path.join(out, 'Nicht beschreibbar')
fs.mkdirSync(blocked)
// A child process with read but no write permission. No ACL of this computer is changed.
const self = new URL('../src/node/self.mjs', import.meta.url)
const probe = run(process.execPath, [
  '--permission',
  '--allow-fs-read=' + path.resolve(import.meta.dirname, '..', 'src'),
  '--allow-fs-read=' + blocked,
  '--input-type=module',
  '-e',
  'import {readyHome} from ' +
    JSON.stringify(self.href) +
    '; readyHome(process.argv[1],{test:true})',
  blocked,
])
assert.equal(probe.status, 1, probe.stderr)
assert.ok(probe.stderr.includes(warning('location')), probe.stderr)
assert.ok(!fs.existsSync(std))
console.log('PASS write rejected with a clear message, no fallback, no ACL changes')

const checkPort = (p) =>
  new Promise((resolve, reject) => {
    const server = net
      .createServer()
      .once('error', reject)
      .listen(p, '127.0.0.1', () => server.close(resolve))
  })
for (const p of [port, port + 1, port + 2]) await checkPort(p)
assert.equal(await running(tag), null, 'Dedicated test channel is already in use')
async function start(file, extra = []) {
  const before = performance.now()
  const child = spawn(file, [...args, '--no-open', ...extra], {
    cwd: out,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.push(child)
  let log = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (data) => {
      log += data
    })
  child.over = new Promise((resolve) => child.once('exit', resolve))
  for (let i = 0; i < 80; i++) {
    await wait(100)
    if (child.exitCode !== null) throw Error('Program exited during start. ' + log)
    const info = await running(tag)
    if (info?.pid !== child.pid) continue
    const world = await fetch('http://127.0.0.1:' + port + '/world.json', {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    })
      .then((r) => r.json())
      .catch(() => null)
    if (world?.me?.address) {
      console.log('READY', path.relative(out, file), Math.round(performance.now() - before), 'ms')
      return { child, info, address: world.me.address }
    }
  }
  throw Error('No answer. ' + log)
}
async function stop(file, node) {
  const response = run(file, [...args, '--stop'])
  assert.equal(response.status, 0, response.stderr)
  assert.equal(await node.child.over, 0)
  await wait(250)
  assert.equal(await running(tag), null)
}
try {
  const user = await start(old)
  assert.equal(user.info.dir, std)
  assert.equal(user.info.version, first)
  const retry = run(old, [...args, '--no-open', '--dir', path.join(out, 'untouched')])
  assert.equal(retry.status, 0, retry.stderr)
  assert.equal((await running(tag)).pid, user.child.pid)
  assert.ok(!fs.existsSync(path.join(out, 'untouched')))
  const wrong = run(next, [...args, '--no-open', '--dir', path.join(out, 'untouched')])
  assert.equal(wrong.status, 0, wrong.stderr)
  assert.equal((await running(tag)).pid, user.child.pid)
  assert.ok(!fs.existsSync(path.join(out, 'untouched')))
  const fresh = await start(next)
  assert.equal(await user.child.over, 0)
  assert.equal(fresh.info.version, second)
  assert.equal(fresh.address, user.address)
  const stale = run(old, [...args, '--no-open'])
  assert.equal(stale.status, 0, stale.stderr)
  assert.ok(stale.stderr.includes(warning('older')), stale.stderr)
  assert.equal((await running(tag)).pid, fresh.child.pid)
  await stop(next, fresh)
  console.log(
    'PASS default user profile, second start, foreign folder protected, newer file takes over, older file warns, same address',
  )
  const usb = await start(exe, ['--name', 'Portable'])
  assert.notEqual(usb.address, user.address)
  assert.equal(usb.info.dir, portable)
  const again = run(exe, [...args, '--no-open'])
  assert.equal(again.status, 0, again.stderr)
  assert.equal((await running(tag)).pid, usb.child.pid)
  const ai = await connect(args, { env, bare: true, program: [exe, '--mcp'] })
  try {
    const overview = await ai.call('overview')
    assert.ok(!overview.error && overview.text.includes('Portable'))
  } finally {
    ai.close()
  }
  await stop(exe, usb)
  const destination = path.join(out, 'Anderer Ort ö', 'Cyberspace')
  // Copy to another path, as after a drive change. No test data is renamed or deleted.
  fs.cpSync(base, destination, { recursive: true, errorOnExist: true, force: false })
  const movedFile = path.join(destination, 'cyberspace.exe'),
    moved = await start(movedFile)
  assert.equal(moved.address, usb.address)
  assert.equal(moved.info.dir, path.join(destination, 'cyberspace-data'))
  await stop(movedFile, moved)
  console.log(
    'PASS portable data, spaces and umlauts, --mcp, --stop, second start, copy to a new path keeps the address',
  )
  const pointer = homePointer(exe)
  fs.writeFileSync(pointer, JSON.stringify({ v: 1, path: path.join(out, 'disconnected') }))
  const missing = run(exe, [...args, '--no-open'])
  assert.equal(missing.status, 1, missing.stderr)
  assert.ok(missing.stderr.includes(warning('location')))
  fs.writeFileSync(pointer, JSON.stringify({ v: 1, path: moved.info.dir }))
  const redirected = await start(exe)
  assert.equal(redirected.info.dir, moved.info.dir)
  assert.equal(redirected.address, usb.address)
  await stop(exe, redirected)
  console.log(
    'PASS explicit move pointer, disconnected target cannot create a replacement identity',
  )
} finally {
  for (const child of children) if (child.exitCode === null) child.kill()
}
