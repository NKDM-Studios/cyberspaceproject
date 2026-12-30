// Read, constrain and reset local interface and control preferences.
// Settings and chat use these defaults. Do not overwrite any node description.
import { t as trText } from './words.js'
// The local program stores the settings; guests keep a copy in their browser.
// Flight and rendering only read `prefs`; settings.js is the page that changes them.

// action: [name, short name on the keyboard, first keys]. At most two keys each.
export const ACTIONS = {
  get forward() {
    return [trText('prefs.forward'), trText('prefs.fwd'), ['KeyW', 'ArrowUp']]
  },
  get back() {
    return [trText('prefs.back'), trText('prefs.back862'), ['KeyS', 'ArrowDown']]
  },
  get left() {
    return [trText('prefs.moveLeft'), trText('prefs.left'), ['KeyA', 'ArrowLeft']]
  },
  get right() {
    return [trText('prefs.moveRight'), trText('prefs.right'), ['KeyD', 'ArrowRight']]
  },
  get rollLeft() {
    return [trText('prefs.rollLeft'), trText('prefs.roll'), ['KeyQ']]
  },
  get rollRight() {
    return [trText('prefs.rollRight'), trText('prefs.roll'), ['KeyE']]
  },
  get up() {
    return [trText('prefs.up'), trText('prefs.up878'), ['Space']]
  },
  get down() {
    return [trText('prefs.down'), trText('prefs.down880'), ['KeyC']]
  },
  get fast() {
    return [trText('prefs.faster'), trText('prefs.fast'), ['ShiftLeft', 'ShiftRight']]
  },
  get level() {
    return [trText('prefs.levelOut'), trText('prefs.level'), ['KeyR']]
  },
  get home() {
    return [trText('prefs.home'), trText('prefs.home890'), ['KeyH']]
  },
  get overview() {
    return [trText('prefs.overview'), trText('prefs.overview893'), ['KeyO']]
  },
  get holo() {
    return [trText('holo.name'), trText('holo.name'), ['KeyM']]
  },
  get address() {
    return [trText('prefs.enterAddress'), trText('prefs.address'), ['KeyL', 'Slash']]
  },
  get settings() {
    return [trText('prefs.settings'), trText('prefs.settings900'), ['KeyP']]
  },
}
// Keys that always work besides the chosen ones. Not stored: older programs would reject the
// settings as damaged.
const ALWAYS = { down: ['ControlLeft'] }
export const keysFor = (action) =>
  ALWAYS[action] ? [...ALWAYS[action], ...prefs.keys[action]] : prefs.keys[action]
// value: [default, minimum, maximum].
export const RANGES = {
  speed: [1, 0.25, 4],
  boost: [3.2, 1.5, 8],
  glide: [1, 0.2, 4],
  roll: [90, 30, 240],
  look: [1, 0.2, 3],
  wheel: [15, 5, 40],
  stick: [1, 0.3, 3],
  dead: [14, 2, 40],
  fov: [50, 35, 95],
  glow: [1, 0, 2.5],
}
const FLAGS = { upright: false, invert: false, wheelBack: false, stickInvert: false },
  FINE = ['auto', 'low', 'high', 'full'],
  THEMES = ['blue', 'day', 'night', 'auto'] // auto: day or night, following the system setting.
export const first = () => ({
  ...Object.fromEntries(Object.entries(RANGES).map(([k, [v]]) => [k, v])),
  ...FLAGS,
  fine: 'auto',
  theme: 'blue',
  keys: Object.fromEntries(Object.entries(ACTIONS).map(([k, a]) => [k, [...a[2]]])),
})

const NAME = 'cyberspace-prefs'
export function preferences(old) {
  const out = first()
  if (!old || typeof old !== 'object') return out
  for (const [k, [, min, max]] of Object.entries(RANGES))
    if (Number.isFinite(old[k])) out[k] = Math.min(max, Math.max(min, old[k]))
  for (const k in FLAGS) if (typeof old[k] === 'boolean') out[k] = old[k]
  if (FINE.includes(old.fine)) out.fine = old.fine
  if (THEMES.includes(old.theme)) out.theme = old.theme
  for (const k in ACTIONS)
    if (Array.isArray(old.keys?.[k])) {
      const list = old.keys[k].filter(
        (c) => typeof c === 'string' && /^[A-Z][A-Za-z0-9]{0,39}$/.test(c) && !refused(c),
      )
      if (list.length || !old.keys[k].length) out.keys[k] = [...new Set(list)].slice(0, 2)
    }
  if (
    Object.keys(ACTIONS).some((k) => k !== 'holo' && out.keys[k].includes('KeyM')) &&
    !old.keys?.holo
  )
    out.keys.holo = []
  out.keys.holo = out.keys.holo.filter((code) => !reservedHolo(code))
  return out
}
export const reservedHolo = (code) => /^(Key[GT]|(?:Digit|Numpad)[1-9])$/.test(code)
// Keys reserved by the browser or the operating system.
export const refused = (code) =>
  /^Control/.test(code)
    ? trText('prefs.ctrlIsReservedCtrlW')
    : /^(Meta|Alt|OS|ContextMenu|F\d+|Escape|PrintScreen)/.test(code)
      ? trText('prefs.yourBrowserOrSystemUses')
      : null
export const prefs = first()
if (typeof window !== 'undefined') {
  try {
    Object.assign(prefs, preferences(JSON.parse(localStorage.getItem(NAME))))
  } catch {}
}
export const store = () => {
  try {
    localStorage.setItem(NAME, JSON.stringify(prefs))
  } catch {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('preferenceschange'))
}
export const actionOf = (code) => Object.keys(ACTIONS).find((k) => keysFor(k).includes(code))

// Shared by the browser's one-time import and the private settings file.
export function viewOf(old) {
  const view = {
    names: true,
    links: true,
    example: true,
    emptied: false,
    cities: true,
    order: 'earth',
    picked: false,
  }
  // emptied: the owner switched the example net off. Older files hold "example: false" without a
  // choice; they stay valid as they are, and main.js reads only this mark.
  for (const k of ['names', 'links', 'example', 'emptied', 'cities'])
    if (typeof old?.[k] === 'boolean') view[k] = old[k]
  // The program starts with the earth until its owner picks another order. Older files hold
  // "address" without a choice, because that was the start.
  if (['address', 'domain', 'earth', 'free'].includes(old?.order)) {
    view.picked = old.picked === true || !['address', 'earth'].includes(old.order)
    if (view.picked) view.order = old.order
  }
  if (Number.isSafeInteger(old?.crowd) && old.crowd >= 0 && old.crowd <= 100000)
    view.crowd = old.crowd
  return view
}
// A capital can have seven levels, Cyber Central has five. The conversation service accepts exactly
// the same city and office paths as bookmarks.
export const cityPath = (value) =>
  /^(?:central(?:\/[1-5]-\d{3})?|city\/[a-z]{2}(?:\/[1-7]-\d{3})?)$/.test(value)
export function bookmarkOf(value) {
  const raw = typeof value === 'string' ? value : value?.address
  if (typeof raw !== 'string' || raw.length > 72) return null
  const address = raw
    .trim()
    .toLowerCase()
    .replace(/^cyber:\/\//, '')
    .replace(/\/$/, '')
  if (
    !cityPath(address) &&
    !/^(?:land\/[a-z]{2}|[0-9a-hjkmnp-tv-z]{4}(?:-[0-9a-hjkmnp-tv-z]{4}){3}(?:\/[a-z][a-z0-9-]{0,30})?)$/.test(
      address,
    )
  )
    return null
  const text = typeof value?.name === 'string' ? value.name : ''
  const name = Array.from(
    text
      .toWellFormed()
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
      .trim(),
  )
    .slice(0, 72)
    .join('')
    .trim()
  return { address, name: name || address }
}

// Key labels in the keyboard layout of this computer.
const PRINT = {
  get Space() {
    return trText('prefs.space')
  },
  get ShiftLeft() {
    return trText('prefs.shift')
  },
  get ShiftRight() {
    return trText('prefs.rightShift')
  },
  get ControlLeft() {
    return trText('prefs.ctrl')
  },
  get ControlRight() {
    return trText('prefs.ctrl')
  },
  AltLeft: 'Alt',
  AltRight: 'AltGr',
  MetaLeft: 'Win',
  Enter: 'Enter',
  Tab: 'Tab',
  get CapsLock() {
    return trText('prefs.capsLock')
  },
  get Backspace() {
    return trText('prefs.backspace')
  },
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}
let layout = null
export const readLayout = async () => {
  try {
    layout = await navigator.keyboard?.getLayoutMap()
  } catch {}
}
export const print = (code) =>
  PRINT[code] ??
  (layout?.get(code) ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')).replace(
    /^./,
    (c) => (c === 'ß' ? c : c.toUpperCase()),
  )
export const keysOf = (...actions) =>
  actions.map((a) => (keysFor(a)[0] ? print(keysFor(a)[0]) : '–')).join(' ')
