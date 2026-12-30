// The light theme is a preference of the viewing user. It does not change what others see or how a
// node looks. dawn.js defines the themes (THEMES, setTheme). Without them there is no choice.
import * as dawn from './dawn.js'
import { DAY, DEEP } from './base.js'
import { prefs, store } from './prefs.js'
import { t as trText } from './words.js'

const NAMES = {
  get day() {
    return trText('theme.day')
  },
  get blue() {
    return trText('theme.blue')
  },
  get night() {
    return trText('theme.night')
  },
  get auto() {
    return trText('settings.auto')
  },
}
const known = Array.isArray(dawn.THEMES) ? dawn.THEMES : Object.keys(dawn.THEMES ?? {}),
  has = (k) => (k === 'auto' ? has('day') && has('night') : known.includes(k)),
  system = matchMedia('(prefers-color-scheme: light)')
const list = Object.keys(NAMES).filter(has)
export const themes =
  list.length > 1
    ? Object.defineProperties(
        {},
        Object.fromEntries(list.map((k) => [k, { enumerable: true, get: () => NAMES[k] }])),
      )
    : null // null: nothing to choose.
// ?theme=day applies to this visit only, until another theme is chosen.
let given = new URLSearchParams(location.search).get('theme')
export const chosen = () => (themes?.[given] ? given : themes?.[prefs.theme] ? prefs.theme : 'blue')
export const theme = () => (chosen() === 'auto' ? (system.matches ? 'day' : 'night') : chosen())

// Colours of the overlay UI and of the marks in space. The caller sets the light of the world.
export function dress(name = theme()) {
  const day = name === 'day',
    html = document.documentElement
  DAY.value = day ? 1 : 0
  name === 'blue' ? DEEP.value.set(0.0032, 0.0145, 0.032) : DEEP.value.set(0, 0, 0)
  html.classList.toggle('day', day)
  html.dataset.theme = name
  document.querySelector('meta[name=theme-color]').content = day ? '#ecf5fa' : '#07090b'
  mark()
  return name
}
const mark = () => {
  for (const b of document.querySelectorAll('#menu .light button'))
    b.setAttribute('aria-pressed', b.value === chosen())
}
export function choose(name, apply) {
  given = null
  prefs.theme = name
  store()
  apply()
}
export const follow = (apply) =>
  // The system switches between light and dark while the page is open.
  system.addEventListener('change', () => chosen() === 'auto' && apply())
export function menu(apply) {
  // Quick access in the view menu.
  if (!themes) return
  const make = (tag, props = {}, ...children) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...children)
    return e
  }
  document
    .querySelector('#menu')
    .prepend(
      make('h3', { id: 'lights' }),
      make(
        'div',
        { className: 'choice light', role: 'group' },
        ...list.map((value) =>
          make('button', { type: 'button', value, onclick: () => choose(value, apply) }),
        ),
      ),
    )
  mark()
  words()
}
export function words() {
  // Apply the texts again after a language change.
  const box = document.querySelector('#menu .light')
  if (!box) return
  document.querySelector('#lights').textContent = trText('theme.light')
  box.setAttribute('aria-label', trText('theme.light'))
  for (const b of box.children) b.textContent = NAMES[b.value]
}
dress() // Applied before the first frame to avoid a flash.
