// Locate the running program and claim its instance record.
// Desktop and workshop entry points use this record. Never take over another live instance.
import { t as trText } from '../viewer/words.js'
// One computer is one node. The first program that starts holds a named pipe (Windows) or a socket
// (elsewhere) for the whole computer, whatever its port and folder. Later starts are told where it
// runs. Only tests bypass this: --test with its own N0_CHANNEL.
import { packed, programVersion } from './self.mjs'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const nameOf = (test) =>
  'cyberspace-node' +
  (test ? `-${String(process.env.N0_CHANNEL).replace(/[^\w-]/g, '')}-${test}` : '')
// Elsewhere the socket lies in a folder that only this user can enter, never openly in the shared
// temporary folder.
function ownFolder() {
  const dir = path.join(os.tmpdir(), 'cyberspace-' + process.getuid())
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const s = fs.lstatSync(dir)
  if (!s.isDirectory() || s.uid !== process.getuid() || s.mode & 0o077)
    throw new Error(trText('lock.unableToDetermineWhetherThe'))
  return dir
}
const door = (test) =>
  process.platform === 'win32'
    ? `\\\\.\\pipe\\${nameOf(test)}`
    : path.join(ownFolder(), nameOf(test) + '.sock')
export const testing = (test, port) => {
  if (!test) return null
  if (!process.env.N0_CHANNEL) throw new Error(trText('lock.testRequiresASeparateN0'))
  return String(port)
}

// An old reader sends nothing. A replacement asks on the same local pipe, never at
// a URL supplied by another process. A reply is bound to the pid and the folder.
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
function exchange(test, request) {
  return new Promise((done) => {
    const s = net.connect(door(test))
    let text = ''
    const end = (v) => {
      s.destroy()
      done(v)
    }
    if (request) s.once('connect', () => s.write(JSON.stringify(request) + '\n'))
    s.setTimeout(3000, () => end(null))
    s.setEncoding('utf8')
    s.on('data', (d) => {
      text += d
      if (text.length > 32768) end(null)
    })
    s.on('error', () => end(null))
    s.on('end', () => {
      try {
        end(JSON.parse(text))
      } catch {
        end(null)
      }
    })
  })
}
export async function running(test) {
  const at = await exchange(test)
  return at &&
    Number.isInteger(at.port) &&
    at.port > 0 &&
    at.port <= 65535 &&
    (!test || String(at.port) === String(test)) &&
    Number.isInteger(at.pid) &&
    typeof at.dir === 'string'
    ? at
    : null
}
function sameFolder(a, b) {
  return typeof a === 'string' && !path.relative(a, b)
}
function listener(facts) {
  const info = { ...facts, pid: process.pid, version: programVersion, packed }
  return net.createServer((c) => {
    let line = '',
      answered = false
    const finish = (reply) => {
      answered = true
      clearTimeout(timer)
      c.end(JSON.stringify(reply))
    }
    const timer = setTimeout(() => finish(info), 60)
    c.on('error', () => {})
    c.once('close', () => clearTimeout(timer))
    c.setEncoding('utf8')
    c.on('data', (chunk) => {
      if (answered) return
      line += chunk
      if (line.length > 32768) return c.destroy()
      if (!line.includes('\n')) return
      let req
      try {
        req = JSON.parse(line)
      } catch {
        return c.destroy()
      }
      if (
        facts.busy ||
        !packed ||
        req?.op !== 'replace' ||
        req.pid !== process.pid ||
        !Number.isSafeInteger(req.version) ||
        req.version <= programVersion ||
        !sameFolder(req.dir, facts.dir)
      )
        return finish(info)
      finish({ stopping: process.pid })
      // Same exit path as /stop. The server's exit hook also ends the core.
      setTimeout(() => process.exit(0), 50)
    })
  })
}
// Returns null if this program now holds the lock, otherwise the details of the running one.
export async function claim(facts, test) {
  let replaced = null
  for (let i = 0; i < (replaced ? 22 : 3); i++) {
    const server = listener(facts)
    const held = await new Promise((done) =>
      server
        .once('error', (e) => done(e.code))
        .listen({ path: door(test), exclusive: true }, () => done(null)),
    )
    if (held === null) {
      server.unref()
      if (process.platform !== 'win32')
        process.on('exit', () => fs.rmSync(door(test), { force: true }))
      return null
    }
    const other = await running(test)
    if (other) {
      if (replaced === other.pid) {
        await wait(200)
        continue
      }
      if (
        other.busy ||
        replaced ||
        !packed ||
        !other.packed ||
        !Number.isSafeInteger(other.version) ||
        programVersion <= other.version ||
        !sameFolder(other.dir, facts.dir)
      )
        return other
      const reply = await exchange(test, {
        op: 'replace',
        pid: other.pid,
        version: programVersion,
        dir: facts.dir,
      })
      if (reply?.stopping !== other.pid) return other
      replaced = other.pid
      await wait(350)
      continue
    }
    if (process.platform !== 'win32') fs.rmSync(door(test), { force: true })
    else await wait(300)
  }
  throw new Error(trText('lock.unableToDetermineWhetherThe'))
}
