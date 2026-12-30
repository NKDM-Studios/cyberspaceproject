// Owner window only: the name lookup panel. Typing never sends a prefix or a complete query to a
// meeting point.
import { formatAddress, normalizeName, nameKey, namePrefix } from '../node/names/address.mjs'
import { places, resolveArea } from '../node/names/areas.mjs'
import { locale, t, number, date } from './words.js'
import { showRegistry } from './names.js'
const homeRow = places.find((a) => a.id === 'home')
let active = null,
  latest = 0,
  items = [],
  rules = [],
  local = { peers: [] },
  stamp,
  refreshPanel
const rowUrl = (r, room = '', catalog = rules) =>
  formatAddress({ area: r.area, name: r.name, room }, catalog)
const usable = (r) => r.area === 'home' || (r.status !== 'frozen' && r.until > Date.now())
const due = (r) =>
  r.status === 'warning'
    ? t('names.warning', { date: date(r.until, { dateStyle: 'medium', timeStyle: 'short' }) })
    : ''
const request = async (path, body) => {
  const response = await fetch(path, {
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  if (!response.ok) throw Error()
  return response.json()
}
async function refreshDirectory() {
  if (!active) return
  const serial = ++latest,
    { real, update } = active
  const own = [...real.values()].find((n) => n.own && n.id)
  const keys = [
    ...new Set([own?.id, ...[...real.values()].map((n) => n.id)].filter(Boolean)),
  ].slice(0, 512)
  let next = [],
    catalog = []
  try {
    const [home, book] = await Promise.all([
      request('/home'),
      request('/names', { action: 'directory', keys }),
    ])
    if (serial !== latest) return
    showRegistry(book)
    local = home
    catalog = book.areas ?? []
    for (const entry of book.items ?? [])
      if ((usable(entry) || own?.id === entry.key) && rowUrl(entry, '', catalog)) next.push(entry)
    if (own && home.online && home.name) next.push({ area: 'home', name: home.name, key: own.id })
    for (const entry of home.peers) next.push({ ...entry, area: 'home' })
  } catch {
    if (serial !== latest) return
    local = { peers: [] }
  }
  rules = catalog
  const hash = JSON.stringify([next, rules])
  if (hash !== stamp) {
    stamp = hash
    items = next
    refreshPanel?.()
    update()
  }
}
export function attachDirectory(real, update) {
  active = { real, update }
  refreshDirectory()
  const timer = setInterval(() => {
    if (!document.hidden) refreshDirectory()
  }, 2200)
  addEventListener('pagehide', () => clearInterval(timer), { once: true })
}
const record = (n) =>
  n?.id
    ? items.find((row) => row.key === n.id && usable(row) && !(row.area === 'home' && n.via))
    : null
export function addressOfNode(n, room = '') {
  const r = record(n)
  return (r && rowUrl(r, room)) || 'cyber://' + n.key + (room ? '/' + room : '')
}
export function suggestions(n, text) {
  if (!n?.id || !items.some((r) => r.key === n.id)) return false
  const q = text.replace(/^cyber:\/\//, '').toLowerCase()
  const parts = q.split('/'),
    area = parts.length === 2 ? resolveArea(parts[0], rules) : null
  const prefix = namePrefix(parts.at(-1))
  return items.some(
    (r) =>
      r.key === n.id &&
      usable(r) &&
      (!n.via || r.area !== 'home') &&
      (r.name.startsWith(q) ||
        rowUrl(r)?.slice(8).startsWith(q) ||
        ((parts.length === 1 || r.area === area) && prefix && nameKey(r.name)?.startsWith(prefix))),
  )
}
export function nameNote(n) {
  const r = record(n)
  if (!r) return ''
  if (r.area === 'home') return t('names.local')
  if (n.own && due(r)) return due(r)
  if (r.area === 'company' && r.domain) return t('names.proof') + ' · ' + r.domain
  const months = Math.floor((Date.now() - r.since) / 2592000000)
  return months >= 1 ? t('names.months', { n: number(months) }) : t('names.new')
}
export function namePanel(panel) {
  const make = (tag, textContent, props) =>
    Object.assign(document.createElement(tag), { textContent }, props)
  const area = make('select', '', { id: 'name-area' })
  const input = make('input', '', {
    id: 'name-input',
    type: 'text',
    maxLength: 64,
    autocomplete: 'off',
    spellcheck: false,
  })
  const reply = make('p', '', { role: 'status', id: 'name-answer' })
  const button = make('button', t('names.get'), {
    id: 'name-claim',
    type: 'button',
    className: 'line',
    disabled: true,
  })
  const warning = make('p', t('names.local'))
  const grants = make('div', '', { id: 'name-grants' })
  const row = (text, element) => {
    const label = make('label', text)
    label.append(element)
    panel.append(label)
  }
  panel.append(make('h2', t('names.get')), grants)
  row(t('names.area'), area)
  row(t('names.label'), input)
  panel.append(warning, reply, button)
  let serial = 0,
    timer,
    action = 'claim'
  function report(text) {
    reply.textContent = text
  }
  // Only an explicit click on an existing, own grant can request renewal.
  // Merely opening the panel, typing a name or being online never signs it.
  function confirmations() {
    const own = active && [...active.real.values()].find((n) => n.own && n.id)
    grants.replaceChildren()
    if (!own) return
    for (const r of items) {
      if (r.key !== own.id || r.area === 'home') continue
      const url = rowUrl(r),
        confirm = make('button', t('names.confirm'), { type: 'button', className: 'line' })
      const release = make('button', t('names.release'), { type: 'button', className: 'line' })
      release.setAttribute('aria-label', t('names.release') + ' ' + url)
      confirm.setAttribute('aria-label', t('names.confirm') + ' ' + url)
      const info = make('p', url + (due(r) ? ' · ' + due(r) : ''))
      confirm.onclick = async () => {
        if (confirm.disabled || !usable(r)) return
        confirm.disabled = release.disabled = true
        ++serial
        clearTimeout(timer)
        try {
          const result = await request('/names', { action: 'renew', area: r.area, name: r.name })
          showRegistry(result)
          report(
            url +
              ' · ' +
              (result.status === 'active'
                ? t('names.confirmed')
                : result.status === 'operator'
                  ? t('operator.required')
                  : result.status === 'proof'
                    ? t('names.domain')
                    : t('names.no')),
          )
          await refreshDirectory()
        } catch {
          report(t('names.no'))
        } finally {
          confirm.disabled = release.disabled = false
        }
      }
      release.onclick = async () => {
        if (release.disabled || !window.confirm(t('names.releaseAsk', { address: url }))) return
        release.disabled = confirm.disabled = true
        ++serial
        clearTimeout(timer)
        try {
          const result = await request('/names', { action: 'release', area: r.area, name: r.name })
          showRegistry(result)
          if (result.status === 'released') {
            if (area.value === r.area && nameKey(input.value) === nameKey(r.name)) {
              input.value = ''
              button.disabled = true
            }
            report(t('names.returned'))
          } else report(result.status === 'proof' ? t('names.domain') : t('names.no'))
          await refreshDirectory()
        } catch {
          report(t('names.no'))
        } finally {
          confirm.disabled = release.disabled = false
        }
      }
      grants.append(info)
      if (r.area !== 'play' && usable(r)) grants.append(confirm)
      grants.append(release)
    }
  }
  let choicesHash
  refreshPanel = () => {
    confirmations()
    const hash = JSON.stringify(rules)
    if (hash !== choicesHash) ready()
  }
  function ready() {
    choicesHash = JSON.stringify(rules)
    const selected = area.value
    const choices = [homeRow, ...rules]
    area.replaceChildren(...choices.map((r) => new Option(r.labels[locale] ?? r.id, r.id)))
    if (choices.some((r) => r.id === selected)) area.value = selected
    if (!input.value) input.value = local.name || local.wanted || ''
    inspect()
  }
  async function inspect() {
    const seq = ++serial
    clearTimeout(timer)
    button.disabled = true
    action = 'claim'
    button.textContent = t('names.get')
    const a = area.value,
      name = normalizeName(input.value),
      home = a === 'home'
    warning.textContent = home ? t('names.local') : t('names.public')
    report(input.value && !name ? t('names.invalid') : '')
    if (!name || !a) return
    const url = rowUrl({ area: a, name })
    if (!url) return
    report(url)
    timer = setTimeout(async () => {
      try {
        const result = home
          ? await request('/home')
          : await request('/names', { action: 'available', address: url })
        if (seq !== serial) return
        const occupied = home
          ? [result, ...result.peers].some((r) => nameKey(r.name) === nameKey(name))
          : ['active', 'warning', 'frozen', 'waiting', 'draw'].includes(result.status)
        if (!home && !occupied && !['free', 'expired'].includes(result.status)) {
          report(t('names.no'))
          return
        }
        report(url + ' · ' + (occupied ? t('names.busy') : home ? t('names.free') : t('names.get')))
        button.disabled = occupied
      } catch {
        if (seq === serial) report(t('names.no'))
      }
    }, 170)
  }
  input.oninput = inspect
  area.onchange = inspect
  button.onclick = async () => {
    ++serial
    clearTimeout(timer)
    const a = area.value,
      name = normalizeName(input.value)
    if (!name || button.disabled) return
    button.disabled = area.disabled = input.disabled = true
    try {
      const data =
        a === 'home'
          ? await request('/home', { name })
          : await request('/names', { action, area: a, name })
      showRegistry(data)
      if (a === 'home' && data.name) {
        input.value = data.name
        report(
          rowUrl({ area: a, name: data.name }) + (data.conflict ? ' · ' + t('names.suffix') : ''),
        )
      } else if (data.status === 'active')
        report(rowUrl({ area: a, name }) + ' · ' + t('names.saved'))
      else if (data.status === 'waiting') {
        action = 'apply'
        button.textContent = t('names.apply')
        button.disabled = false
        report(rowUrl({ area: a, name }) + ' · ' + t('names.waiting'))
      } else if (data.status === 'young' && Number.isSafeInteger(data.eligibleAt))
        report(
          t('names.young', {
            v0: date(data.eligibleAt, { dateStyle: 'medium', timeStyle: 'short' }),
          }),
        )
      else if (data.status === 'applied') report(t('names.applied'))
      else
        report(
          data.status === 'taken'
            ? t('names.busy')
            : data.status === 'operator'
              ? t('operator.required')
              : data.status === 'proof'
                ? t('names.domain')
                : t('names.no'),
        )
      await refreshDirectory()
    } catch {
      report(t('names.no'))
    } finally {
      area.disabled = input.disabled = false
    }
  }
  refreshDirectory().then(refreshPanel)
}
