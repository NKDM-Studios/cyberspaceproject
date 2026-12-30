// Coordinate workshop snapshots through the local studio page.
// serve.mjs schedules previews. Use a separate browser profile and keep drafts local.
import { t as trText } from '../viewer/words.js'
// A page (viewer/studio.html) renders real images of the draft. It runs in an installed Chrome or
// Edge, headless and with its own profile, stays warm and closes after some idle minutes. Without
// such a browser the owner's open viewer is asked to render.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'

const QUIET = 8 * 60_000
export function browser() {
  const { PROGRAMFILES: a, 'PROGRAMFILES(X86)': b, LOCALAPPDATA: c } = process.env,
    inside = [a, b, c].filter(Boolean)
  const list =
    {
      win32: [
        ...inside.map((p) => path.join(p, 'Google/Chrome/Application/chrome.exe')),
        ...inside.map((p) => path.join(p, 'Microsoft/Edge/Application/msedge.exe')),
      ],
      darwin: [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ],
    }[process.platform] ??
    [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge',
    ].flatMap((n) => (process.env.PATH ?? '').split(':').map((p) => path.join(p, n)))
  return (
    list.find((p) => {
      try {
        return fs.statSync(p).isFile()
      } catch {
        return false
      }
    }) ?? null
  )
}

export class Eyes {
  // url: address of the viewer. dir: location of the profile. ask: asks the open viewer to render
  // and returns true if there is one.
  constructor({ url, dir, ask }) {
    Object.assign(this, {
      url,
      dir,
      ask,
      key: randomBytes(16).toString('hex'),
      page: null,
      child: null,
      jobs: new Map(),
      last: 0,
      chain: Promise.resolve(),
      arrivals: [],
    })
    process.on('exit', () => this.child?.kill())
  }
  attach(res) {
    // The page has connected.
    this.page?.end()
    this.page = res
    res.write(': ready\n\n')
    res.on('close', () => {
      if (this.page === res) {
        this.page = null
        this.lose(trText('eyes.cameraStopped'))
      }
    })
    this.arrivals.splice(0).forEach((f) => f())
  }
  lose(why) {
    for (const j of this.jobs.values()) j.done({ ok: false, lost: true, error: why })
    this.jobs.clear()
  }
  done(id, answer) {
    const j = this.jobs.get(id)
    if (!j) return
    this.jobs.delete(id)
    j.done(answer)
  }
  async open() {
    if (this.page) return
    const come = new Promise((done) => this.arrivals.push(done)),
      late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('late')), ms).unref()),
      exe = process.env.N0_BROWSER === 'none' ? null : browser()
    if (exe) {
      this.child?.kill()
      const profile = path.join(this.dir, 'eyes')
      fs.mkdirSync(profile, { recursive: true })
      const child = (this.child = spawn(
        exe,
        [
          '--headless=new',
          `--user-data-dir=${profile}`,
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-extensions',
          '--disable-sync',
          '--disable-background-networking',
          '--disable-component-update',
          '--disable-default-apps',
          '--mute-audio',
          '--hide-scrollbars',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
          '--disable-backgrounding-occluded-windows',
          ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
          '--enable-gpu',
          '--ignore-gpu-blocklist',
          '--window-size=1200,800',
          `${this.url}studio.html?key=${this.key}`,
        ],
        { stdio: 'ignore', windowsHide: true },
      ))
      child.on('error', () => {})
      child.on('exit', () => {
        if (this.child === child) this.child = null
      })
      try {
        await Promise.race([come, late(20_000)])
        return
      } catch {
        child.kill()
      }
    }
    if (this.ask(this.key))
      try {
        await Promise.race([come, late(12_000)])
        return
      } catch {}
    throw new Error(trText('eyes.forPicturesInstallChromeOr', { v0: this.url }))
  }
  // Orders run one after the other. A page that hangs or breaks is replaced once.
  run(kind, order = {}, { seconds = 40, again = true } = {}) {
    const work = async () => {
      this.last = Date.now()
      clearTimeout(this.rest)
      try {
        for (let round = 0; ; round++) {
          await this.open()
          const id = randomBytes(6).toString('hex')
          const answer = await new Promise((done) => {
            const t = setTimeout(() => {
              this.jobs.delete(id)
              this.page?.end()
              this.page = null
              this.child?.kill()
              done({
                ok: false,
                lost: true,
                error: trText('eyes.noResponseAfterSeconds', { v0: seconds }),
              })
            }, seconds * 1000)
            this.jobs.set(id, {
              done: (a) => {
                clearTimeout(t)
                done(a)
              },
            })
            this.page.write(`event: job\ndata: ${JSON.stringify({ id, kind, ...order })}\n\n`)
          })
          if (answer.lost && again && round === 0) continue
          if (!answer.ok)
            throw Object.assign(new Error(answer.error), { lost: answer.lost, more: answer.stack })
          return answer
        }
      } finally {
        this.rest = setTimeout(() => this.close(), QUIET)
        this.rest.unref()
      }
    }
    const out = this.chain.then(work, work)
    this.chain = out.catch(() => {})
    return out
  }
  close() {
    this.page?.write('event: stop\ndata: 0\n\n')
    this.page?.end()
    this.page = null
    const c = this.child
    if (c) setTimeout(() => c.kill(), 1500).unref()
  }
}
