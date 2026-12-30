// Prefer an app window, then try the ordinary browser. Only pass trusted loopback URLs.
// Report missing handlers and immediate failures to the caller, including a failed desktop opener.
import { spawn } from 'node:child_process'
import { browser } from './eyes.mjs'

function start(command, args) {
  return new Promise((done) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true })
    let timer
    function finish(ok) {
      clearTimeout(timer)
      child.unref()
      done(ok)
    }
    child.once('error', () => finish(false))
    child.once('exit', (code) => finish(code === 0))
    child.once('spawn', () => {
      timer = setTimeout(() => finish(true), 800)
    })
  })
}

export async function openWindow(url, again = false, run = start) {
  if (!/^http:\/\/localhost:\d{1,5}\/$/.test(url)) throw Error('Local viewer required')
  // Tests on a computer where somebody is working: nothing may open.
  if (process.env.N0_BROWSER === 'off') return true
  const own = process.env.N0_BROWSER === 'none' ? null : browser()
  if (
    own &&
    (await run(own, [
      '--app=' + url + (again ? '?start=again' : ''),
      '--window-size=1500,940',
      '--no-first-run',
      '--no-default-browser-check',
    ]))
  )
    return true
  const page = url + '?start=' + (again ? 'both' : 'browser')
  const usual = {
    win32: [process.env.ComSpec ?? 'cmd', '/d', '/c', 'start', '', page],
    darwin: ['open', page],
  }
  const [command, ...args] = usual[process.platform] ?? ['xdg-open', page]
  return run(command, args)
}
