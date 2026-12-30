// Resolve program resources in a checkout or packaged executable.
// Desktop startup and the process lock use these paths. Never resolve a visitor-supplied path here.
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { config } from '../update/source.mjs'
import { warning } from './startup-words.mjs'
import os from 'node:os'
import path from 'node:path'
import { isSea } from 'node:sea'

export const packed = isSea()
const here = import.meta.dirname,
  PARTS = { serve: 'serve.mjs', core: 'net/node.mjs', mcp: 'mcp.mjs' }
// Command that starts one part of the program as its own process: [command, first argument, ...]
export const command = (part) =>
  packed
    ? [process.execPath, '--' + part]
    : [process.execPath, '--no-warnings', path.join(here, PARTS[part])]

export const productVersion = '0.7.0'
// AGPL-3.0, section 13: users of the program can find its source from within it.
export const SOURCE = 'https://github.com/NKDM-Studios/cyberspaceproject'
// Where a newer version can be fetched by hand.
export const DOWNLOAD = 'https://cyberspaceproject.org/#download'
export const programVersion = config.versions.program

export function userHome({
  platform = process.platform,
  env = process.env,
  user = os.homedir(),
} = {}) {
  if (platform === 'win32')
    return path.win32.join(
      env.LOCALAPPDATA || path.win32.join(user, 'AppData', 'Local'),
      'Cyberspace Project',
    )
  if (platform === 'darwin')
    return path.posix.join(user, 'Library', 'Application Support', 'Cyberspace Project')
  return path.posix.join(
    env.XDG_DATA_HOME || path.posix.join(user, '.local', 'share'),
    'cyberspace-project',
  )
}

const executable = packed ? process.execPath : null
function stat(file) {
  try {
    return fs.lstatSync(file)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return null
  }
}
function portableFolder(exePath = executable) {
  if (!exePath) return null
  const dir = path.join(path.dirname(path.resolve(exePath)), 'cyberspace-data'),
    entry = stat(dir)
  if (!entry) return null
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error(warning('location'))
  return dir
}
export function homePointer(exePath = executable, options = {}) {
  return path.join(
    portableFolder(exePath) ?? path.dirname(userHome(options)),
    'cyberspace-home.json',
  )
}

// One local move notice at most. A missing drive must not start a fresh identity.
export function home(options = {}) {
  const { exePath = executable, platform = process.platform, env = process.env } = options
  if (
    !exePath &&
    !packed &&
    platform === process.platform &&
    env === process.env &&
    !Object.hasOwn(options, 'exePath')
  )
    return path.join(here, '..', '..', 'data')
  if (!exePath && (platform !== process.platform || env !== process.env)) return userHome(options)
  const dir = portableFolder(exePath) ?? userHome(options),
    pointer = homePointer(exePath, options),
    entry = stat(pointer)
  if (!entry) return dir
  if (entry.isFile() && !entry.isSymbolicLink() && entry.size < 32768) {
    const move = JSON.parse(fs.readFileSync(pointer, 'utf8'))
    if (
      move?.v === 1 &&
      typeof move.path === 'string' &&
      path.isAbsolute(move.path) &&
      !(process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(move.path)) &&
      stat(move.path)?.isDirectory()
    )
      return path.resolve(move.path)
  }
  throw new Error(warning('location'))
}

function notice(key, opt, fail = true) {
  showNotice(warning(key), opt, fail)
}
export function showNotice(message, opt, fail = true) {
  console.error(message)
  if (packed && process.platform === 'win32' && opt.open && !opt.test) {
    const shell = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    spawnSync(
      shell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Add-Type -AssemblyName System.Windows.Forms; ' +
          "[void][System.Windows.Forms.MessageBox]::Show($env:CYBERSPACE_NOTICE,'Cyberspace Project')",
      ],
      { env: { ...process.env, CYBERSPACE_NOTICE: message }, windowsHide: true, stdio: 'ignore' },
    )
  }
  if (
    packed &&
    process.platform === 'linux' &&
    opt.open &&
    !opt.test &&
    (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)
  ) {
    const choices = [
      ['zenity', '--info', '--no-markup', '--text', message],
      ['kdialog', '--msgbox', message],
      ['notify-send', 'Cyberspace Project', message],
      ['xmessage', '-center', message],
    ]
    for (const [command, ...args] of choices) {
      if (spawnSync(command, args, { stdio: 'ignore' }).status === 0) break
    }
  }
  if (fail) process.exit(1)
}

// Explorer and common extractors launch a single ZIP member under TEMP. There the
// empty adjacent folder is absent and every later write could be discarded.
export function fromArchive(exe, temp = os.tmpdir()) {
  const rel = path.relative(temp, path.dirname(exe))
  if (path.isAbsolute(rel) || rel.split(path.sep)[0] === '..') return false
  return rel.split(path.sep).some((p) => /(?:\.zip(?:$|[._-])|^Rar\$EX|^7zO[0-9a-f]+)/i.test(p))
}
export function zipGuard(args) {
  if (packed && process.platform === 'win32' && fromArchive(process.execPath))
    notice('archive', {
      open: !args.some((a) =>
        ['--no-open', '--mcp', '--stop', '--core', '--update-worker'].includes(a),
      ),
      test: args.includes('--test'),
    })
}
export function startupHome(opt) {
  try {
    return path.resolve(opt.dir ?? home())
  } catch {
    notice('location', opt)
  }
}
export function readyHome(dir, opt) {
  // Probe this directory only after winning the lock. Never switch to another.
  const probe = path.join(dir, '.write-' + randomUUID())
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const fd = fs.openSync(probe, 'wx', 0o600)
    try {
      fs.writeSync(fd, 'ok')
    } finally {
      fs.closeSync(fd)
      fs.unlinkSync(probe)
    }
  } catch {
    notice('location', opt)
  }
}
export function previousVersion(other, opt) {
  if (other.version > programVersion) notice('older', opt, false)
  else if (packed && other.version !== programVersion) notice('running', opt, false)
}
