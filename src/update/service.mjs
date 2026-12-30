// Unattended updates of a node that runs as a Linux service. The running node only looks for a newer
// version and ends itself; the installer, a second copy of the program with higher rights, runs
// ahead of the next start. The node can never write its own program. The installer is the last
// version that proved to run, and the way back. See docs/UPDATES.md.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { Client } from './client.mjs'
import { atomic, bytes, positive, requireOk } from './pack.mjs'

const TRIES = 3,
  DAY = 86_400_000

function digest(file) {
  const sum = createHash('sha256'),
    part = Buffer.alloc(1 << 20),
    fd = fs.openSync(file, 'r')
  try {
    for (let n; (n = fs.readSync(fd, part));) sum.update(part.subarray(0, n))
  } finally {
    fs.closeSync(fd)
  }
  return sum.digest('hex')
}
// The mark belongs to the node's own folder and is not trusted: at most a small number is taken.
function marked(file) {
  let fd
  try {
    const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    if (!fs.fstatSync(fd).isFile()) return 0
    const part = Buffer.alloc(16)
    return Number(part.toString('latin1', 0, fs.readSync(fd, part, 0, 16, 0)).trim()) || 0
  } catch {
    return 0
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}
// Puts a file in place in one step, with the owner and rights of the one before.
function put(from, to, like) {
  const next = to + '.next',
    { uid, gid, mode } = fs.statSync(like)
  if (from !== next) fs.copyFileSync(from, next)
  fs.chownSync(next, uid, gid)
  fs.chmodSync(next, mode & 0o777)
  const fd = fs.openSync(next, 'r+')
  fs.fsyncSync(fd)
  fs.closeSync(fd)
  fs.renameSync(next, to)
}
// Written part by part: a service has little memory.
function assemble(client, binary, target) {
  const fd = fs.openSync(target, 'w', 0o700)
  try {
    for (const h of binary.chunks) fs.writeSync(fd, fs.readFileSync(client.cache(h)))
  } finally {
    fs.closeSync(fd)
  }
  requireOk(digest(target) === binary.hash, 'file hash')
}

// One pass ahead of a start: confirm or undo the previous change, then look for a newer version.
export async function install({ program, state, mark, installer = process.execPath }, source, say) {
  requireOk(
    [program, state, mark].every((p) => p && path.isAbsolute(p)) && program !== installer,
    'paths',
  )
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  const file = path.join(state, 'service.json')
  let kept = {}
  try {
    kept = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    // First run: installer and program are the same version.
  }
  const save = (changes) => atomic(file, bytes((kept = { ...kept, ...changes })))
  const client = new Client({
    ...source,
    dir: path.join(state, 'client'),
    versions: kept.installed ?? source.versions,
  })
  const { trial } = kept
  if (trial && digest(program) !== trial.hash) save({ trial: null, installed: trial.before })
  else if (trial && marked(mark) === trial.version) {
    put(program, installer, installer)
    save({ trial: null })
    say(`version ${trial.version} runs, kept`)
  } else if (trial && trial.tries >= TRIES) {
    put(installer, program, program)
    client.save({ holdProgram: trial.version, pending: null, offer: null })
    save({ trial: null, installed: trial.before })
    return say(`version ${trial.version} did not run, back to ${trial.before.program}`)
  } else if (trial) return save({ trial: { ...trial, tries: trial.tries + 1 } })

  client.versions = { ...(kept.installed ?? source.versions) }
  await client.look(true)
  // Asks once more, so that a release stopped in the meantime is not installed.
  if (client.state.pending) await client.look()
  const { pending, holdProgram } = client.state,
    before = client.versions
  if (!pending || pending.version <= Math.max(before.program, holdProgram ?? 0)) {
    client.tidy()
    return say(`version ${before.program} is current`)
  }
  const next = program + '.next',
    { bavail, bsize } = fs.statfsSync(path.dirname(program))
  requireOk(bavail * bsize > pending.binary.bytes * 3, 'no room')
  try {
    assemble(client, pending.binary, next)
    const told = JSON.parse(
      execFileSync(next, ['--version'], { encoding: 'utf8', timeout: 20000, maxBuffer: 65536 }),
    )
    requireOk(
      told.versions?.program === pending.version &&
        source.mirror.startsWith(told.mirror + '/') &&
        positive(told.root?.n),
      'wrong build',
    )
    save({
      trial: { version: pending.version, hash: pending.binary.hash, before, tries: 1 },
      installed: pending.versions,
    })
    put(next, program, program)
  } catch (e) {
    fs.rmSync(next, { force: true })
    client.save({ holdProgram: pending.version })
    throw e
  } finally {
    client.save({ pending: null, offer: null })
    client.tidy()
  }
  say(`version ${before.program} replaced by ${pending.version}`)
}

// Inside the running node. leave: ends the program; the service manager starts it again.
export class Watch {
  constructor({ source, dir, minutes, healthy, leave, clock = Date.now }) {
    requireOk(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440, 'minutes')
    Object.assign(this, { source, healthy, leave, clock })
    this.client = new Client({ ...source, dir })
    this.dir = dir
    setTimeout(() => this.confirm(), 20000).unref()
    setInterval(() => this.look(), minutes * 60000).unref()
  }
  confirm() {
    if (this.healthy()) atomic(path.join(this.dir, 'running'), this.source.versions.program + '\n')
  }
  async look() {
    await this.client.look().catch(() => {})
    const { offer, left } = this.client.state
    if (!offer || offer.unfit) return
    // If the installer turns a version down, the node does not end again for it the same day.
    if (left?.version === offer.version && this.clock() - left.at < DAY) return
    this.client.save({ left: { version: offer.version, at: this.clock() } })
    console.log(`updates: version ${offer.version} is out, restarting for it`)
    this.leave()
  }
}
