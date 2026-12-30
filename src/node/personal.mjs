// Owner-only desktop actions. The HTTP client never supplies filesystem paths,
// shell arguments, shortcut targets or an executable. A move, a backup and
// removal finish offline, only after the parent and its node have stopped.
import fs from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { packed, home, userHome, homePointer, programVersion } from './self.mjs'
import { claim } from './lock.mjs'
import { transfer } from './move.mjs'
import { localized, t } from '../viewer/words.js'
import {
  check,
  manifest,
  received,
  preferences,
  decline,
  checkMove,
  relocate,
  removalPlan,
  removeProgram,
  placeProgram,
  options,
} from './personal-files.mjs'
import * as windows from './personal-windows.mjs'

export function legalSite(config) {
  try {
    if (config?.legal !== 'confirmed') return null
    const u = new URL(config.address)
    if (
      u.protocol === 'https:' &&
      u.pathname === '/' &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    )
      return u.origin
  } catch {}
  return null
}
function website() {
  try {
    return legalSite(
      JSON.parse(fs.readFileSync(resolve(import.meta.dirname, 'project.json'), 'utf8')),
    )
  } catch {
    return null
  }
}

function context(dir) {
  check(packed && process.platform === 'win32' && home() === dir)
  return {
    dir,
    exe: process.execPath,
    installedExe: windows.installedPath(),
    standard: userHome(),
    pointer: homePointer(),
    standardPointer: homePointer(null),
    get shortcuts() {
      const s = windows.shortcuts()
      Object.defineProperty(this, 'shortcuts', { value: s })
      return s
    },
    makeLink: windows.makeLink,
    removeOwnExecutable: (exe, hash) =>
      windows.finishRemoval(exe, hash, t('personal.done'), t('personal.failed')),
  }
}

function protect(req, { owner, port }) {
  const h = req.headers
  return (
    owner &&
    ['localhost', '127.0.0.1', '[::1]'].some((host) => h.host === host + ':' + port) &&
    h['sec-fetch-site'] === 'same-origin' &&
    (req.method === 'GET' ||
      (req.method === 'POST' &&
        h.origin === 'http://' + h.host &&
        h['content-type'] === 'application/json'))
  )
}
const timeout = (ms) => new Promise((_, no) => setTimeout(() => no(Error('Timeout')), ms).unref())
async function finish(task, res) {
  const p = spawn(process.execPath, ['--personal-worker'], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  try {
    const [ready] = await Promise.race([once(p, 'message'), timeout(12000)])
    check(ready === 'ready')
    p.send(task)
    const [ack] = await Promise.race([once(p, 'message'), timeout(12000)])
    check(ack === 'received')
    res.once('finish', () =>
      p.send('approved', (error) => {
        if (!error) process.exit(0)
      }),
    )
    res.once('close', () => {
      if (!res.writableFinished) p.kill()
    })
  } catch (e) {
    p.kill()
    throw e
  }
}

export function personalFiles({ dir, fixed, test, saved, updating }) {
  const available = !!(packed && process.platform === 'win32' && !test && !fixed)
  const token = randomUUID(),
    site = website()
  let busy = false,
    selection = null
  function state(count) {
    const out = { token, dir, site, available, packed, bytes: null, feedback: received(dir) }
    if (count)
      try {
        out.bytes = manifest(dir, false).bytes
      } catch {}
    if (!available) return out
    const p = preferences(dir),
      here = windows.installedPath() === process.execPath
    return {
      ...out,
      asked: p.asked,
      installed: p.installed,
      here,
      desktop: !!p.links.desktop,
      startup: !!p.links.startup,
    }
  }
  async function http(req, res, access) {
    const reply = (status, obj = {}) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(obj))
    }
    if (!protect(req, access)) return reply(403)
    if (req.method === 'GET') {
      try {
        return reply(200, state(req.headers['x-personal-size'] === '1'))
      } catch {
        return reply(409)
      }
    }
    if (!available) return reply(403)
    if (busy || updating()) return reply(409)
    busy = true
    let leaving = false
    try {
      const job = await access.body(req, 4096)
      const { action, desktop, startup } = job
      if (job.token !== token || updating()) return reply(403)
      const ctx = context(dir)
      if (action === 'open') await windows.reveal(dir)
      else if (action === 'keep') {
        check(saved())
        decline(dir)
      } else if (action === 'install') {
        check(saved() && job.confirm === true)
        placeProgram(ctx, desktop, startup)
      } else if (action === 'options') {
        check(job.confirm === true)
        options(ctx, desktop, startup)
      } else if (action === 'choose') {
        selection = null
        const backup = job.kind === 'backup'
        check(backup || job.kind === 'move')
        const parent = await windows.selectFolder(
          backup ? t('personal.backup') : t('personal.move'),
        )
        if (!parent) return reply(200, { cancel: true })
        const target = join(
          parent,
          backup
            ? 'Cyberspace-' + new Date().toISOString().replaceAll(/[-:.]/g, '') + '.cspmove'
            : 'Cyberspace Project',
        )
        const rel = relative(dir, target)
        check(!fs.existsSync(target) && (rel.startsWith('..') || isAbsolute(rel)))
        if (!backup) {
          checkMove(ctx, target)
          manifest(dir)
        }
        selection = { id: randomUUID(), target, kind: job.kind, time: Date.now() }
        return reply(200, { ticket: selection.id, target })
      } else if (['backup', 'move', 'remove'].includes(action)) {
        check(job.confirm === true && !updating())
        const task = { action, language: req.headers['x-view-language'], dir, port: access.port }
        if (action === 'remove') {
          check(job.typed === windows.title)
          task.feedback = ctx.feedback = job.feedback === true
          removalPlan(ctx)
        } else {
          check(
            selection &&
              selection.id === job.ticket &&
              selection.kind === action &&
              Date.now() - selection.time < 300000,
          )
          task.target = selection.target
          selection = null
          if (action === 'backup') {
            check(
              typeof job.passphrase === 'string' &&
                [...job.passphrase].length >= 12 &&
                Buffer.byteLength(job.passphrase) <= 1024,
            )
            task.passphrase = job.passphrase
          }
        }
        await finish(task, res)
        leaving = true
        return reply(200, { closing: true })
      } else return reply(422)
      return reply(200, state(false))
    } catch {
      return reply(409)
    } finally {
      if (!leaving) busy = false
    }
  }
  return { http }
}

export async function worker() {
  check(
    packed &&
      process.platform === 'win32' &&
      process.send &&
      process.connected &&
      process.argv.length === 3,
  )
  process.send('ready')
  const [task] = await Promise.race([once(process, 'message'), timeout(30000)])
  check(['backup', 'move', 'remove'].includes(task.action) && task.dir === home())
  process.send('received')
  const [yes] = await Promise.race([once(process, 'message'), timeout(30000)])
  check(yes === 'approved')
  if (process.connected) await Promise.race([once(process, 'disconnect'), timeout(30000)])
  await localized(task.language, async () => {
    try {
      await wait(600)
      check(!(await claim({ port: task.port, dir: task.dir, version: programVersion, busy: true })))
      const ctx = context(task.dir)
      ctx.feedback = task.feedback === true
      if (task.action === 'backup') {
        const bytes = Buffer.from(task.passphrase)
        task.passphrase = null
        try {
          await transfer('backup', ctx.dir, task.target, bytes)
        } finally {
          bytes.fill(0)
        }
      } else if (task.action === 'move') relocate(ctx, task.target)
      else return await removeProgram(ctx, removalPlan(ctx))
      await windows.message(t('personal.done') + '\n' + task.target + '\n' + t('personal.again'))
    } catch {
      await windows.message(t('personal.failed'))
    }
  })
}
