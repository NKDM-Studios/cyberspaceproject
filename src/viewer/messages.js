// Messages to the visitor: shown briefly at the lower edge and kept in a list that stays in this
// browser. main.js calls the returned function with the final text.
import { sound } from './sound.js'
import { t, locale } from './words.js'

const KEY = 'cyberspace-messages',
  KEPT = 100,
  SHOWN = 6000
const make = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children)
  return e
}

export function messages() {
  const line = document.querySelector('#say'),
    open = document.querySelector('#log-button'),
    panel = document.querySelector('#log')
  let list = [],
    unread = 0,
    timer
  const sound = (m) => typeof m.text === 'string' && Number.isFinite(m.at)
  try {
    list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
      .filter(sound)
      .slice(-KEPT)
  } catch {
    /* Start with an empty list. */
  }
  const store = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(list))
    } catch {
      /* Storage is not available, for example in a private window. */
    }
  }
  function when(at) {
    const d = new Date(at),
      today = d.toDateString() === new Date().toDateString()
    return d.toLocaleString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      ...(today ? {} : { day: '2-digit', month: '2-digit' }),
    })
  }
  function draw() {
    const close = make('button', {
      type: 'button',
      className: 'x',
      title: t('main.close'),
      ariaLabel: t('main.close'),
      onclick: hide,
    })
    const clear = make('button', {
      type: 'button',
      className: 'line',
      textContent: t('log.clear'),
      onclick: () => {
        list = []
        store()
        draw()
      },
    })
    const rows = [...list]
      .reverse()
      .map((m) =>
        make(
          'li',
          {},
          make('time', { textContent: when(m.at) }),
          make('span', { textContent: m.text, dir: 'auto' }),
          make('small', { textContent: m.times > 1 ? m.times + ' ×' : '' }),
        ),
      )
    panel.replaceChildren(
      make('header', {}, make('h2', { textContent: t('log.title') }), close),
      rows.length ? make('ol', {}, ...rows) : make('p', { textContent: t('log.empty') }),
      ...(rows.length ? [clear] : []),
    )
  }
  const mark = () => open.classList.toggle('unread', unread > 0)
  function show() {
    unread = 0
    mark()
    draw()
    line.classList.remove('on')
    panel.hidden = false
    open.setAttribute('aria-expanded', 'true')
  }
  function hide() {
    panel.hidden = true
    open.setAttribute('aria-expanded', 'false')
    open.focus({ preventScroll: true })
  }
  open.onclick = () => (panel.hidden ? show() : hide())
  line.onclick = () => {
    if (open.getClientRects().length) show()
  }
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Escape' && !panel.hidden) {
        e.preventDefault()
        e.stopImmediatePropagation()
        hide()
      }
    },
    true,
  )
  addEventListener('wordschange', () => {
    if (!panel.hidden) draw()
  })
  // A flight closes the list.
  document.querySelector('#view').addEventListener('pointerdown', () => {
    if (!panel.hidden) {
      panel.hidden = true
      open.setAttribute('aria-expanded', 'false')
    }
  })

  return function say(text, problem = false) {
    text = String(text ?? '').trim()
    if (!text) return
    sound(problem === true ? 'problem' : 'notice')
    const last = list.at(-1),
      now = Date.now()
    if (last?.text === text && now - last.at < 60000) {
      last.at = now
      last.times = (last.times || 1) + 1
    } else list.push({ at: now, text })
    list = list.slice(-KEPT)
    store()
    line.textContent = text
    clearTimeout(timer)
    if (!panel.hidden) return draw()
    unread++
    mark()
    line.classList.add('on')
    timer = setTimeout(() => line.classList.remove('on'), SHOWN)
  }
}
