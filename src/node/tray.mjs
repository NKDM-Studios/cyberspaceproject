// The symbol beside the Windows clock, there as long as the program runs. A small helper, packed
// into the program by tools/pack.mjs, draws it. serve.mjs says what the menu holds and what a click
// does. Only the fixed words below are accepted from the helper.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'

const CLICKS = /^(open|vanish|end|travel (main|[a-f0-9]{32}))$/
const packedHelper = path.join(import.meta.dirname, 'tray.bin')

// The helper lies in the owner's data folder under the hash of its content. A file that differs is
// never started.
function helper(dir) {
  if (process.platform !== 'win32' || !fs.existsSync(packedHelper)) return null
  const bytes = fs.readFileSync(packedHelper),
    folder = path.join(dir, 'tray'),
    leaf = 'tray-' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.exe',
    file = path.join(folder, leaf)
  fs.mkdirSync(folder, { recursive: true })
  if (!fs.lstatSync(folder).isDirectory()) return null
  try {
    fs.writeFileSync(file, bytes, { flag: 'wx' })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  if (!fs.lstatSync(file).isFile() || !bytes.equals(fs.readFileSync(file))) return null
  for (const old of fs.readdirSync(folder))
    if (/^tray-[a-f0-9]{16}\.exe$/.test(old) && old !== leaf)
      try {
        fs.unlinkSync(path.join(folder, old))
      } catch {
        // Still running in a program that is just ending.
      }
  return file
}

export class Tray {
  constructor({ dir, enabled, menu, click, program = null }) {
    this.menu = menu
    this.click = click
    this.file = path.join(dir, 'tray', 'choice.json')
    this.choice = { shown: true, told: false }
    this.tries = 0
    try {
      Object.assign(this.choice, JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } catch {
      // Nothing chosen so far.
    }
    try {
      this.program = enabled ? (program ?? helper(dir)) : null
    } catch (e) {
      console.error('tray: ' + e.message)
    }
    this.start()
  }
  state() {
    return { supported: !!this.program, shown: this.choice.shown !== false }
  }
  keep(change) {
    Object.assign(this.choice, change)
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(this.choice))
  }
  set(shown) {
    if (typeof shown !== 'boolean' || !this.program) throw Error('tray')
    this.keep({ shown })
    if (shown) this.start()
    else this.stop()
    return this.state()
  }
  start() {
    if (this.child || !this.state().supported || !this.state().shown) return
    const child = spawn(this.program, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    this.child = child
    this.last = ''
    child.stdin.on('error', () => {})
    const gone = () => {
      if (this.child !== child) return
      this.stop()
      if (++this.tries < 4) setTimeout(() => this.start(), 5000 * this.tries).unref()
    }
    child.once('error', gone)
    child.once('exit', gone)
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line === 'ready') this.there = true
      if (line === 'front' || line === 'missing') this.answer?.(line === 'front')
      if (CLICKS.test(line))
        Promise.resolve(this.click(line)).catch((e) => console.error('tray: ' + e.message))
    })
    this.timer = setInterval(() => this.refresh(), 2000)
    this.timer.unref()
    this.refresh()
  }
  stop() {
    clearInterval(this.timer)
    this.child?.stdin.end()
    this.child = null
    this.there = false
    this.answer?.(false)
  }
  send(message) {
    this.child?.stdin.write(JSON.stringify(message) + '\n')
  }
  async refresh() {
    const next = await this.menu(),
      text = JSON.stringify(next)
    if (text === this.last) return
    this.last = text
    this.send(next)
  }
  // Brings the window with this mark in its title forward. False when there is none.
  front(mark) {
    if (!this.there) return Promise.resolve(false)
    this.answer?.(false)
    return new Promise((done) => {
      const timer = setTimeout(() => this.answer?.(false), 4000)
      this.answer = (found) => {
        clearTimeout(timer)
        this.answer = null
        done(found)
      }
      this.send({ front: mark })
    })
  }
  // Said once per computer: closing the window does not end the program.
  tell(text) {
    if (!this.there || this.choice.told) return
    this.keep({ told: true })
    this.send({ balloon: text })
  }
}
