// Read the node identity and the public facade from bounded local files.
// The network core uses these readers. Never follow a visitor's path into private storage.
import fs from 'node:fs'
import path from 'node:path'
import { generateKeyPairSync, createPrivateKey } from 'node:crypto'
import { digest } from './hash.mjs'

// fs.lstat does not expose the Windows hidden bit. Use only the system
// attribute query via Node's built-in FFI. Fail closed if unavailable.
let attributes
if (process.platform === 'win32') {
  const { dlopen } = await import('node:ffi')
  const system = dlopen('kernel32.dll', {
    GetFileAttributesW: { arguments: ['buffer'], return: 'uint32' },
  })
  attributes = (name) => system.functions.GetFileAttributesW(Buffer.from(name + '\0', 'utf16le'))
}

export function inspect(name, directory, hidden = false) {
  const st = fs.lstatSync(name, { bigint: true })
  const flags = attributes?.(name) ?? 0
  if (
    st.isSymbolicLink() ||
    flags & 0x400 ||
    (!hidden && (flags & 6 || path.basename(name).startsWith('.'))) ||
    (directory ? !st.isDirectory() : !st.isFile() || st.nlink !== 1n)
  ) {
    throw new Error('Public folder or file rejected')
  }
  return st
}

function checkDirectory(dir) {
  const root = path.parse(dir).root
  if (dir === root || (process.platform === 'win32' && !/^[A-Za-z]:/.test(dir))) {
    throw new Error('Choose a local public directory below the volume root')
  }
  let parent = root
  for (const part of dir.slice(root.length).split(path.sep)) {
    parent = path.join(parent, part)
    // The way there may be hidden (AppData, .local/share), a link never. The
    // public folder itself must be plain to see.
    inspect(parent, true, parent !== dir)
  }
  if (fs.realpathSync.native(dir) !== dir && process.platform !== 'win32') {
    throw new Error('Directory alias refused')
  }
}

export function identity(dir) {
  checkDirectory(dir)
  const state = path.join(path.dirname(dir), '.n0-' + path.basename(dir))
  if (!fs.existsSync(state)) fs.mkdirSync(state, { mode: 0o700 })
  inspect(state, true, true)
  const file = path.join(state, 'identity.pem')
  const counter = path.join(state, 'sequence')
  if (!fs.existsSync(file)) {
    const { privateKey } = generateKeyPairSync('ed25519')
    fs.writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), {
      mode: 0o600,
      flag: 'wx',
    })
  }
  inspect(file, false, true)
  const privateKey = createPrivateKey(fs.readFileSync(file))
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Invalid identity')
  let seq = 0
  if (fs.existsSync(counter)) {
    inspect(counter, false, true)
    seq = Number(fs.readFileSync(counter, 'utf8'))
    if (!Number.isSafeInteger(seq) || seq < 1) throw new Error('Invalid sequence')
  }
  return {
    privateKey,
    next() {
      if (!Number.isSafeInteger(++seq)) throw new Error('Sequence exhausted')
      const tmp = counter + '.' + process.pid + '.' + seq
      fs.writeFileSync(tmp, String(seq), { mode: 0o600, flag: 'wx', flush: true })
      fs.renameSync(tmp, counter)
      return seq
    },
  }
}

// No URL is ever mapped to a path. Check both file identity and metadata on
// the descriptor and on the path. Do not follow links or read special files.
export function facadeReader(dir) {
  const file = path.join(dir, 'facade.glb')
  let previous
  const stamp = (s) => [s.dev, s.ino, s.ctimeNs, s.mtimeNs, s.size].join('/')
  return () => {
    try {
      checkDirectory(dir)
      const st = inspect(file, false)
      if (st.size > 3_000_000n || st.size < 12n) return { status: 413 }
      const id = stamp(st)
      if (previous?.id === id) return previous
      const fd = fs.openSync(
        file,
        fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
      )
      try {
        if (stamp(fs.fstatSync(fd, { bigint: true })) !== id) return { status: 403 }
        const bytes = Buffer.alloc(Number(st.size))
        if (fs.readSync(fd, bytes) !== bytes.length) return { status: 403 }
        checkDirectory(dir)
        if (
          stamp(inspect(file, false)) !== id ||
          stamp(fs.fstatSync(fd, { bigint: true })) !== id
        ) {
          return { status: 403 }
        }
        if (
          bytes.toString('latin1', 0, 4) !== 'glTF' ||
          bytes.readUInt32LE(4) !== 2 ||
          bytes.readUInt32LE(8) !== bytes.length
        )
          return { status: 422 }
        previous = { status: 200, id, bytes, hash: digest(bytes) }
        return previous
      } finally {
        fs.closeSync(fd)
      }
    } catch (error) {
      return { status: error.code === 'ENOENT' ? 404 : 403 }
    }
  }
}
