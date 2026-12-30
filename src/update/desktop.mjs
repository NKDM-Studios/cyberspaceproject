// Self-replacement of the single-file Windows program. A copy of it (the helper) verifies the new
// file, keeps the current one, swaps them, starts the new one and waits a minute for an answer.
// Otherwise the old file is restored and the bad version never retried. Beside the program only
// cyberspace.exe.next exists, briefly; helper and backup are in <dir>/updates.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { isSea } from 'node:sea'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from './client.mjs'
import { atomic, positive, requireOk, sha, validTrial } from './pack.mjs'

// Only the packaged program asks for newer versions. Replacing the file works on Windows so far;
// elsewhere the offer is shown with a link to the website.
export const packaged = isSea()
export const able = packaged && process.platform === 'win32'
const bytes = (file) => fs.readFileSync(file)
const digest = (file) => sha(bytes(file))
const helperOf = (dir) => path.join(dir, 'cyberspace-updater.exe')
const backupOf = (dir, slot) => {
  requireOk(slot === 'a' || slot === 'b', 'backup slot')
  return path.join(dir, 'previous-' + slot + '.exe')
}
const launch = (file, args) =>
  spawn(file, args, {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
    detached: true,
    cwd: path.dirname(file),
  })
const right = (request) =>
  requireOk(
    positive(request.port) &&
      request.port < 65535 &&
      Array.isArray(request.args) &&
      request.args.every((a) => typeof a === 'string') &&
      path.isAbsolute(request.dir) &&
      path.isAbsolute(request.file) &&
      /\.exe$/i.test(request.file),
    'request',
  )

async function replace(from, to) {
  // Windows may keep a lock on a program that has just exited.
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (e) {
      if (attempt >= 50 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
      await sleep(100)
    }
  }
}
// Another process of the same file may still run (the MCP server for the owner's AI): Windows
// forbids overwriting it, but allows moving it aside.
async function put(next, file) {
  try {
    await replace(next, file)
  } catch {
    fs.rmSync(file + '.old', { force: true })
    fs.renameSync(file, file + '.old')
    try {
      fs.renameSync(next, file)
    } catch (e) {
      fs.renameSync(file + '.old', file)
      throw e
    }
  }
}
async function discard(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return
  const ended = once(proc, 'exit').catch(() => {})
  if (proc.connected) proc.send('abort', () => {})
  await Promise.race([ended, sleep(700)])
  if (proc.exitCode === null && proc.signalCode === null) proc.kill()
}
function accept(proc) {
  if (proc.send)
    proc.send('accept', () => {
      if (proc.connected) proc.disconnect()
    })
  else proc.stdout.destroy()
  proc.unref()
}

// An explicitly signed successor can be written in any language. Its private stdout
// must contain exactly its expected decimal version on a line when ready. The child
// must stay alive. An ordinary build never falls back to this less extensive trial.
export async function versionTrial(file, args, program, timeout = 60000) {
  requireOk(positive(program), 'version')
  // A detached Windows console can discard its stdout handle even when a pipe was requested.
  const proc = spawn(file, args, {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
    detached: process.platform !== 'win32',
    env: { ...process.env, CYBERSPACE_UPDATE_TRIAL: 'stdout-v1' },
    cwd: path.dirname(file),
  })
  let deadline, stable
  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(Error('unhealthy successor'))
      proc.once('error', fail)
      proc.once('exit', fail)
      proc.stdout.once('error', fail)
      proc.stdout.once('end', () => {
        if (!stable) fail()
      })
      deadline = setTimeout(fail, timeout)
      let line = ''
      proc.stdout.on('data', (bytes) => {
        if (bytes.length > 32 || line.length + bytes.length > 32 || stable) return fail()
        line += bytes.toString('latin1')
        if (!line.includes('\n')) return
        if (line !== program + '\n' && line !== program + '\r\n') return fail()
        stable = setTimeout(resolve, 200)
      })
    })
    requireOk(proc.exitCode === null && proc.signalCode === null, 'successor stopped')
    return proc
  } catch (e) {
    await discard(proc)
    throw e
  } finally {
    clearTimeout(deadline)
    clearTimeout(stable)
  }
}

// The new program must identify itself and its node must have its address. A served page alone is
// not enough.
async function trial({ file, args, port }, expected, mode) {
  requireOk(validTrial(mode), 'unknown trial')
  if (mode === 'stdout-v1') return versionTrial(file, ['--serve', ...args], expected.program)
  const deadline = performance.now() + 60000,
    proc = launch(file, ['--serve', ...args])
  let failed = false,
    reported
  proc.on('error', () => {
    failed = true
  })
  proc.on('exit', () => {
    failed = true
  })
  proc.on('message', (value) => {
    reported = value
  })
  try {
    while (performance.now() < deadline && !failed) {
      if (reported) {
        requireOk(
          reported.pid === proc.pid && reported.versions?.program === expected.program,
          'wrong build',
        )
        try {
          const r = await fetch('http://127.0.0.1:' + port + '/world.json', {
            redirect: 'error',
            signal: AbortSignal.timeout(1500),
          })
          if (r.ok && (await r.json()).me?.address && !failed) return proc
        } catch {
          // It may still be starting.
        }
      }
      await sleep(60)
    }
    throw Error('unhealthy')
  } catch (e) {
    await discard(proc)
    throw e
  }
}

// cyberspace-updater.exe --update-worker: started by the program itself, which waits at the other
// end of a private IPC channel.
export async function worker(source) {
  requireOk(able && process.send, 'private helper')
  const [request] = await once(process, 'message')
  right(request)
  const { file, port, dir, mode } = request,
    client = new Client({ ...source, dir }),
    next = file + '.next',
    original = digest(file)
  requireOk(
    path.resolve(process.execPath).toLowerCase() === path.resolve(helperOf(dir)).toLowerCase() &&
      original === digest(process.execPath),
    'installation changed',
  )
  const back = mode === 'rollback' || mode === 'recover',
    previous = mode === 'recover' ? client.state.transition?.backup : client.state.backup
  const candidate = back
    ? { content: bytes(backupOf(dir, previous.slot)), versions: previous.versions }
    : await client.program()
  if (back) requireOk(sha(candidate.content) === previous.hash, 'damaged backup')
  const slot = previous?.slot === 'a' ? 'b' : 'a',
    backup = { slot, hash: original, versions: source.versions }
  const room = (folder) => {
    const s = fs.statfsSync(folder)
    return s.bavail * s.bsize
  }
  // also enough space to restore the old file
  requireOk(Math.min(room(dir), room(path.dirname(file))) > candidate.content.length * 3, 'no room')
  atomic(next, candidate.content)
  atomic(backupOf(dir, slot), bytes(file))
  requireOk(
    digest(next) === sha(candidate.content) && digest(backupOf(dir, slot)) === original,
    'damaged copy',
  )
  client.save({
    transition: {
      backup: mode === 'recover' ? previous : backup,
      version: candidate.versions.program,
    },
  })
  process.channel.ref()
  const ended = once(process, 'disconnect')
  process.send('prepared') // the program now exits
  await ended
  await sleep(100)
  let proc,
    changed = false
  const hold = (n) => Math.max(n, client.state.holdProgram || 0)
  try {
    requireOk(
      digest(file) === original && digest(next) === sha(candidate.content),
      'installation changed',
    )
    await put(next, file)
    changed = true
    proc = await trial(request, candidate.versions, candidate.trial)
    client.save({
      pending: null,
      transition: null,
      backup: back ? null : backup,
      holdProgram: back ? hold(source.versions.program) : null,
      recovery: back ? 'back' : '',
      news: back ? '' : client.state.notes || '',
    })
    accept(proc)
  } catch {
    await discard(proc)
    if (changed) {
      atomic(next, bytes(backupOf(dir, slot)))
      requireOk(digest(next) === original, 'cannot restore')
      await put(next, file)
    } else fs.rmSync(next, { force: true })
    try {
      client.save({
        pending: null,
        transition: null,
        ...(changed && { holdProgram: hold(candidate.versions.program) }),
        recovery: changed ? 'failed' : 'locked',
      })
    } finally {
      accept(await trial(request, source.versions))
    }
  }
}

// Runs inside the program. ready: a promise that delays opening the browser until it is known which
// program will answer.
export class Updates {
  constructor({ source, port, dir, name = '', page = '', changes = '', swap = able }) {
    Object.assign(this, { source, port, dir, name, page, changes, swap, busy: false })
    this.ready = new Promise((done) => {
      this.settled = done
    })
    this.client = new Client({ ...source, dir })
    const { pending, transition, mode } = this.client.state
    if (!swap) this.run()
    else if (process.send) {
      // On trial: the helper is monitoring.
      this.busy = true
      process.once('disconnect', () => {
        if (this.busy) process.exit(1)
      })
      process.once('message', (answer) => {
        if (answer !== 'accept') process.exit(1)
        this.run()
      })
      process.send({ pid: process.pid, versions: source.versions })
    } else if (pending && pending.version <= source.versions.program) {
      this.client.save({ pending: null })
      this.run()
    } // the user has put a newer file there
    else if (transition) this.change('recover').catch(() => {})
    else if (mode !== 'off' && pending) this.change('apply').catch(() => {})
    else this.run()
  }
  run() {
    // the helper has written to it in the meantime
    if (this.busy) this.client = new Client({ ...this.source, dir: this.dir })
    this.busy = false
    this.settled()
    this.cancel = this.client.background()
    if (!this.swap) return
    setTimeout(() => {
      try {
        const keep = this.client.state.backup?.slot
        for (const f of [
          process.execPath + '.old',
          process.execPath + '.next',
          helperOf(this.dir),
          ...['a', 'b'].filter((s) => s !== keep).map((s) => backupOf(this.dir, s)),
        ])
          if (!this.busy) fs.rmSync(f, { force: true })
        this.client.tidy()
      } catch {
        // Retried next time.
      }
    }, 8000).unref()
  }
  status() {
    const s = this.client.status(),
      { recovery, notice, backup, news, holdProgram } = this.client.state,
      { version, name, bytes, unfit } = s.offer ?? {}
    return {
      version: this.source.versions.program,
      name: this.name || String(this.source.versions.program),
      page: this.page,
      changes: this.changes,
      mode: s.mode,
      swap: this.swap,
      offer: s.offer && { version, name, bytes, unfit },
      loading: s.loading,
      seen: !!this.client.state.head,
      pending: s.pending,
      notes: s.offer ? s.notes : news || '',
      checking: s.checking,
      busy: this.busy,
      halted: s.halted,
      back: !!backup,
      held: holdProgram || null,
      recovery: recovery || '',
      warning:
        this.client.warning ||
        (s.warning && ![recovery, notice].includes(s.warning) ? s.warning : ''),
      run: process.pid,
    }
  }
  async act(action) {
    requireOk(!this.busy, 'busy')
    const { mode, pending, offer } = this.client.state
    if (['off', 'ask', 'auto'].includes(action) && (this.swap || action !== 'auto')) {
      this.client.mode(action)
      this.client.look().catch(() => {})
    } else if (action === 'check') await this.client.look().catch(() => {})
    else if (action === 'load' && this.swap && mode !== 'off' && offer && !offer.unfit)
      this.client.look(true).catch(() => {})
    else if (action === 'apply' && this.swap && mode !== 'off' && pending)
      await this.change('apply', true)
    else if (action === 'back' && this.client.state.backup) await this.change('rollback', true)
    else throw Error('action')
    return this.status()
  }
  async change(mode, seen = false) {
    // seen: a page is already open, so no second one is opened.
    requireOk(!this.busy, 'busy')
    this.busy = true
    this.cancel?.()
    if (this.client.work) await this.client.work.catch(() => {})
    let leaving = false,
      waiting
    const failed = () => {
      if (leaving || !this.busy) return
      clearTimeout(waiting)
      this.run()
      this.client.warning = 'unprepared'
    }
    try {
      const helper = helperOf(this.dir)
      atomic(helper + '.next', bytes(process.execPath))
      await replace(helper + '.next', helper)
      const args = process.argv.slice(2).filter((a) => !seen || a !== '--open')
      if (!args.some((a) => /^--port(=|$)/.test(a))) args.push('--port', String(this.port))
      const proc = launch(helper, ['--update-worker'])
      proc.on('error', failed)
      proc.on('exit', failed)
      waiting = setTimeout(() => {
        if (!leaving) proc.kill()
      }, 120000)
      proc.once('message', (m) => {
        if (m === 'prepared') {
          leaving = true
          process.exit(0)
        }
      })
      proc.send({ mode, file: process.execPath, port: this.port, dir: this.dir, args }, (e) => {
        if (e) failed()
      })
    } catch (e) {
      failed()
      throw e
    }
  }
}
