// The program folder is authoritative. localStorage is a quick copy for
// the viewer and the only copy when visiting from another computer.
import { locale, change, t } from './words.js'
import { prefs, preferences, viewOf, bookmarkOf } from './prefs.js'
import { local } from './host.js'

const get = (key) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const read = (key) => {
  try {
    return JSON.parse(get(key))
  } catch {
    return null
  }
}
const put = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {}
}
const time = (value) => (Number.isFinite(+value) && +value > 0 && +value <= 86400 ? +value : null)
function legacy() {
  const view = read('cyberspace')
  const old = local ? (read('cyberspace-bookmarks') ?? view?.bookmarks) : []
  const bookmarks = []
  if (Array.isArray(old))
    for (const item of old) {
      const b = bookmarkOf(item)
      if (b && !bookmarks.some((other) => other.address === b.address)) bookmarks.push(b)
      if (bookmarks.length === 100) break
    }
  return {
    language: locale,
    prefs: preferences(prefs),
    view: viewOf(view),
    larger: get('larger') === 'true',
    webSites: get('web-sites') !== '0',
    best: time(get('cyberspace-rings')),
    bookmarks,
  }
}

let state,
  owner = false,
  warning = false,
  pending = {},
  timer,
  sending,
  previousBest,
  previousWeb
export const saved = (key) => state?.[key]
function cache(fields) {
  for (const [key, value] of Object.entries(fields)) {
    switch (key) {
      case 'view':
        put('cyberspace', JSON.stringify(value))
        break
      case 'prefs':
        put('cyberspace-prefs', JSON.stringify(value))
        break
      case 'language':
        put('node-language', value)
        break
      case 'larger':
        put('larger', String(value))
        break
      case 'webSites':
        put('web-sites', value ? '1' : '0')
        previousWeb = get('web-sites')
        break
      case 'best':
        put('cyberspace-rings', value === null ? null : value.toFixed(2))
        previousBest = get('cyberspace-rings')
        break
      case 'bookmarks':
        if (local) put('cyberspace-bookmarks', JSON.stringify(value))
        break
    }
  }
}

async function request(data) {
  const response = await fetch('/settings', {
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
    signal: AbortSignal.timeout(6000),
    ...(data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify(data),
        }
      : {}),
  })
  if (!response.ok) throw Error('Settings ' + response.status)
  return response.json()
}
function report(failed) {
  warning = failed
  const message = document.querySelector('#memory-warning')
  if (message) message.hidden = !failed
}

export function remember(fields) {
  if (!state) return
  const changes = {}
  for (const [key, value] of Object.entries(fields)) {
    if (
      key === 'version' ||
      !Object.hasOwn(state, key) ||
      JSON.stringify(state[key]) === JSON.stringify(value)
    )
      continue
    state[key] = changes[key] = structuredClone(value)
  }
  if (!Object.keys(changes).length) return
  cache(changes)
  if (!owner) return
  Object.assign(pending, changes)
  clearTimeout(timer)
  timer = setTimeout(() => flush(), 180)
}

// The race and web places write their own small local keys. A storage event
// only reaches other tabs, so also check these two values in this window.
function collect() {
  const best = get('cyberspace-rings'),
    web = get('web-sites')
  if (best !== previousBest) {
    previousBest = best
    const n = time(best)
    if (n && (!state.best || n < state.best)) remember({ best: n })
  }
  if (web !== previousWeb) {
    previousWeb = web
    if (web === '0' || web === '1') remember({ webSites: web === '1' })
  }
}
export async function flush() {
  if (!owner) return !warning
  collect()
  clearTimeout(timer)
  if (sending) await sending
  if (!Object.keys(pending).length) return !warning
  const settings = pending
  pending = {}
  sending = request({ settings })
    .then(({ settings: next }) => {
      if (next.best && (!state.best || next.best < state.best)) {
        state.best = next.best
        cache({ best: next.best })
      }
      report(false)
    })
    .catch(() => {
      pending = { ...settings, ...pending }
      report(true)
    })
    .finally(() => {
      sending = null
    })
  await sending
  return !warning
}

export async function restore() {
  state = legacy()
  if (local && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    try {
      let result = await request()
      if (result.fresh) result = await request({ migrate: true, settings: state })
      state = result.settings
      owner = true
      cache(state)
      // The key editor mutates arrays in place. Keep its copy independent of the last saved value.
      Object.assign(prefs, structuredClone(state.prefs))
      if (locale !== state.language) await change(state.language, false)
    } catch {
      report(true)
    }
  }
  document.documentElement.classList.toggle('large', state.larger)
  addEventListener('wordschange', () => remember({ language: locale }))
  addEventListener('preferenceschange', () => remember({ prefs }))
  if (!owner) return
  setInterval(collect, 750)
  addEventListener('storage', collect)
  addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush()
  })
}

const make = (tag, textContent, props) =>
  Object.assign(document.createElement(tag), { textContent }, props)
const button = (text, onclick) =>
  make('button', text, { type: 'button', className: 'line', onclick })
// The settings panel and the holo use the same validated addresses and the
// same private settings. A flight or a look around is not a new bookmark.
export function currentBookmark() {
  const { state: place, inside } = globalThis.window?.viewer ?? {}
  const n = inside?.n ?? place?.selected
  if (n)
    return n.example
      ? null
      : bookmarkOf({
          address: n.key + (inside ? '/' + inside.id : ''),
          name: inside?.room?.name || n.name,
        })
  return bookmarkOf({ address: place?.place?.path, name: place?.place?.name })
}
export function saveBookmark() {
  const current = currentBookmark(),
    items = saved('bookmarks')
  if (!current || !items || items.length >= 100 || items.some((b) => b.address === current.address))
    return false
  remember({ bookmarks: [...items, current] })
  return true
}
export function removeBookmark(b) {
  remember({ bookmarks: (saved('bookmarks') ?? []).filter((other) => other.address !== b.address) })
}
export function openBookmark(b) {
  const current = bookmarkOf(b)
  if (!current || !globalThis.window?.viewer) return false
  const field = document.querySelector('#address'),
    form = document.querySelector('#go')
  if (!field || !form) return false
  window.viewer.settings?.close()
  field.value = 'cyber://' + current.address
  field.dataset.typed = '1'
  form.requestSubmit()
  return true
}
export function bookmarks(container) {
  const alert = make('p', t('memory.unsaved'), {
    id: 'memory-warning',
    role: 'status',
    hidden: !warning,
  })
  const list = make('div', '', { id: 'bookmarks' })
  const current = currentBookmark()
  const add = button(t('memory.addHere'), () => {
    saveBookmark()
    show()
  })
  add.id = 'bookmark-here'
  const note = make('p', '', { role: 'status' })
  function show() {
    const items = state.bookmarks
    add.disabled =
      !current || items.length >= 100 || items.some((b) => b.address === current.address)
    note.textContent = !current
      ? t('memory.noPlace')
      : items.length >= 100
        ? t('memory.full')
        : !items.length
          ? t('memory.empty')
          : ''
    note.hidden = !note.textContent
    list.replaceChildren(
      ...items.map((b) => {
        const row = make('div', '', { className: 'point' })
        const go = button(b.name, () => openBookmark(b))
        go.disabled = !window.viewer
        const del = button(t('assist.remove'), () => {
          remember({ bookmarks: state.bookmarks.filter((other) => other.address !== b.address) })
          show()
        })
        del.setAttribute('aria-label', t('program.remove') + b.name)
        row.append(go, del, make('bdi', 'cyber://' + b.address))
        return row
      }),
    )
  }
  show()
  container.append(make('h2', t('memory.bookmarks')), alert, add, note, list)
}
