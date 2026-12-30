// The owner's network consent and the listeners it permits. With --ask (the single file) nothing
// listens outside this computer and no one is called until the owner agrees.
//   <dir>/network.json   { "home": true, "guests": false }
//   home: join the home network    guests: phones and tablets may connect
import fs from 'node:fs'
import net from 'node:net'
import { put } from './store.mjs'

export class Consent {
  constructor(file, { asks, lan, before }) {
    Object.assign(this, { file, asks, lan })
    this.word = {}
    if (asks) {
      try {
        this.word = JSON.parse(fs.readFileSync(file, 'utf8')) ?? {}
      } catch {}
      if (typeof this.word.home !== 'boolean' && before()) this.word.home = true
    } // a node that was visible before has already decided
  }
  get home() {
    return !this.asks || this.word.home === true
  }
  get guests() {
    return this.lan || (this.asks && this.home && this.word.guests === true)
  }
  state() {
    return {
      asks: this.asks,
      home: this.asks ? (this.word.home ?? null) : true,
      guests: this.guests,
    }
  }
  set({ home, guests }) {
    if (!this.asks) return false
    for (const [k, v] of Object.entries({ home, guests }))
      if (typeof v === 'boolean') this.word[k] = v
    put(this.file, JSON.stringify(this.word))
    return true
  }
}

// The usual port may be taken. A program without a window cannot report that, so it uses the next
// one.
const answers = (p) =>
  new Promise((done) => {
    const s = net.connect({ host: '127.0.0.1', port: p }),
      end = (v) => {
        s.destroy()
        done(v)
      }
    s.setTimeout(250, () => end(false))
    s.on('connect', () => end(true)).on('error', () => end(false))
  })
const opens = (p) =>
  new Promise((done) => {
    const s = net
      .createServer()
      .once('error', () => done(false))
      .listen(p, '127.0.0.1', () => s.close(() => done(true)))
  })
export async function freePort(first) {
  for (let p = first; p < first + 100; p += 10)
    if (
      (
        await Promise.all([p, p + 1].map(async (q) => !(await answers(q)) && (await opens(q))))
      ).every(Boolean)
    )
      return p
  return first
}

// The single file has no window for messages: the last start is logged to a small text file beside
// the data.
export function keepLog(file) {
  let left = 200_000
  try {
    fs.writeFileSync(file, new Date().toISOString() + '\n')
  } catch {
    return
  }
  for (const k of ['log', 'error', 'warn']) {
    const say = console[k].bind(console)
    console[k] = (...a) => {
      say(...a)
      const s = a.map((x) => x?.stack ?? String(x)).join(' ') + '\n'
      if ((left -= s.length) > 0)
        try {
          fs.appendFileSync(file, s)
        } catch {}
    }
  }
  process.on('uncaughtException', (e) => {
    console.error(e)
    process.exit(1)
  })
}
