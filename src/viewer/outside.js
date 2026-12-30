// Opening external websites: the user is always asked first, then the page opens in the browser or
// in a sandboxed frame. The main view and the card use this. No website opens by itself.
import { watchPlayer } from './sound.js'
import { choose } from './program.js'
import { playerOf } from './video.mjs'
import { t } from './words.js'
export async function outside(href) {
  const to = new URL(href)
  if (to.protocol !== 'https:') return false
  const player = playerOf(to.href, true)
  const browser = { text: t('outside.browser'), value: 'browser' }
  const here = { text: t(player ? 'outside.play' : 'outside.app'), value: 'app' }
  // Playing a video inside the program is offered first. A website may refuse to be framed.
  let where = await choose(
    t(player ? 'outside.film' : 'outside.title'),
    t('outside.where', { v0: to.host }),
    player ? [here, browser] : [browser, here],
  )
  // The request reveals the address of this computer to the website, so it follows the choice.
  if (where === 'app' && !player && !(await framable(to)))
    where = await choose(t('outside.refuses'), to.host, [browser])
  if (where === 'browser') window.open(to.href, '_blank', 'noopener,noreferrer')
  if (where === 'app') pane(to, player)
  return !!where
}
// Whether a website allows framing can only be checked by the local program.
async function framable(to) {
  try {
    const r = await fetch('/frame?to=' + encodeURIComponent(to.href), { cache: 'no-store' })
    return r.ok && (await r.json())?.ok === true
  } catch {
    return false
  }
}
// A sandboxed frame: the website cannot reach the program, and its address stays visible above it.
function pane(to, player) {
  const make = (tag, props) => Object.assign(document.createElement(tag), props)
  const box = make('dialog', { className: 'panel web-pane' }),
    bar = make('header', {})
  // The embedded video player does not run without a referrer; other websites receive none.
  const frame = make('iframe', {
    title: to.host,
    referrerPolicy: player ? 'strict-origin-when-cross-origin' : 'no-referrer',
  })
  frame.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox',
  )
  if (player) frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture'
  frame.src = player ?? to.href
  const close = () => {
    box.close()
    box.remove()
  }
  bar.append(
    make('b', { textContent: to.host, dir: 'ltr' }),
    make('a', {
      className: 'line',
      href: to.href,
      target: '_blank',
      rel: 'noopener noreferrer',
      textContent: t('outside.browser'),
      onclick: () => setTimeout(close),
    }),
    make('button', {
      type: 'button',
      className: 'main',
      textContent: t('outside.back'),
      onclick: close,
    }),
  )
  box.append(bar, frame)
  box.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  watchPlayer(frame, box, bar, !!player)
  document.body.append(box)
  box.showModal()
}
// For links in a list: the address stays visible and can be copied, a plain click asks.
export const asked = (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  outside(e.currentTarget.href)
}
