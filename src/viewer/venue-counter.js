// Local counter and list of nearby visitors in a rented room, opened by the venue room. The list
// is visible only to the person viewing it.
import { t, date } from './words.js'

// Only the visitor's own program knows who is nearby. The place description cannot set presence, a
// destination key, an endpoint or a chat mode.
async function local(action) {
  const request = action
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      }
    : {}
  const response = await fetch('/talk', {
    ...request,
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(action ? 12000 : 2200),
  })
  if (!response.ok) return { error: response.status === 429 ? 'limit' : 'unavailable' }
  return response.json()
}
const match = (list, key) => Array.isArray(list) && list.some((person) => person.key === key)
const denied = () => ({ error: 'unavailable' })
const busy = new WeakSet()
export function openCounter({
  room,
  contents,
  taken,
  isOpen,
  read = local,
  post = local,
  now = Date.now,
  aiLabel = () => t('office.ai'),
}) {
  const tenant = room?.tenant,
    node = tenant?.node,
    key = node?.id,
    address = node?.key
  const desk = contents?.counter
  let closed = false
  const attached = () =>
    !closed &&
    !!desk &&
    !!node?.real &&
    !node.own &&
    !tenant.example &&
    !tenant.house &&
    room.tenant === tenant &&
    tenant.node === node &&
    room.id === contents.office &&
    node.id === key &&
    node.key === address &&
    /^ed25519:[A-Za-z0-9_-]{43}$/.test(key) &&
    typeof isOpen === 'function' &&
    isOpen(room.id, taken)
  if (!attached()) return null
  const destination = 'central/' + room.id
  const missing = (status) => ({ status, events: [] })
  async function snapshot() {
    if (!attached()) return missing('closed')
    let state
    try {
      state = await read()
    } catch {
      return missing('unknown')
    }
    if (!attached()) return missing('closed')
    if (!state?.settings || state.error) return missing('unknown')
    const { mode, guest, ignored, known } = state.settings
    if (
      guest ||
      !state.online ||
      !['all', 'known'].includes(mode) ||
      match(ignored, key) ||
      (mode === 'known' && !match(known, key))
    )
      return missing('blocked')
    if (state.place !== destination) return missing('outside')
    const peer = state.nodes?.find((p) => p.key === key && p.address === address)
    if (!peer) return missing('offline')
    const here = state.visitors?.some((p) => p.key === key && p.address === address)
    const next = Date.parse(desk.next)
    // An AI statement is approved public text. It never creates a chat message or appears as a live
    // person. The owner decides whether to add it.
    return {
      status: here ? 'here' : 'away',
      name: peer.name,
      next: !here && Number.isFinite(next) && next > now() ? next : null,
      automated: !here && desk.ai ? aiLabel() + ' · ' + desk.ai : '',
      events: here
        ? (state.events ?? [])
            .filter((e) => e.from === key || e.from === state.self)
            .slice(-8)
            .map((e) => ({ own: e.from === state.self, kind: e.kind, text: e.text }))
        : [],
    }
  }
  async function send(action, text) {
    if (!attached() || busy.has(node)) return denied()
    busy.add(node)
    try {
      const latest = await snapshot()
      const note = action === 'note'
      if (
        !['hello', 'chat', 'note'].includes(action) ||
        !attached() ||
        latest.status !== (note ? 'away' : 'here')
      )
        return denied()
      if (
        action !== 'hello' &&
        (typeof text !== 'string' ||
          !text.trim() ||
          text.length > 2000 ||
          [...text].length > (note ? 1000 : 280))
      )
        return { error: 'invalid' }
      // A room chat has no private recipient; a note or greeting has exactly one. The audience is
      // never switched automatically.
      const body =
        action === 'chat'
          ? { action, text }
          : note
            ? { action, to: key, text }
            : { action, to: key }
      const ack = await post(body)
      return ack?.ok === true
        ? { ok: true }
        : ack?.error === 'limit'
          ? { error: 'limit' }
          : denied()
    } catch {
      return denied()
    } finally {
      busy.delete(node)
    }
  }
  return {
    snapshot,
    send,
    close() {
      closed = true
    },
  }
}

export function counterPanel(container, options) {
  const service = openCounter(options)
  container.replaceChildren()
  if (!service) return null
  const el = (tag, text = '') => {
    const e = document.createElement(tag)
    e.textContent = text
    Object.assign(e.style, {
      minWidth: '0',
      maxWidth: '100%',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      unicodeBidi: 'plaintext',
    })
    return e
  }
  const title = el('h3', options.contents.counter.name)
  const status = el('p'),
    schedule = el('p'),
    agent = el('p'),
    log = el('div'),
    info = el('p')
  const greet = el('button', t('talk.hello')),
    field = el('textarea'),
    send = el('button')
  status.setAttribute('role', 'status')
  info.setAttribute('role', 'status')
  field.rows = 3
  greet.type = send.type = 'button'
  container.append(title, status, schedule, agent, log, greet, field, send, info)
  let mode = '',
    disposed = false,
    reading = false,
    sending = false,
    last = 0
  // Separate drafts, so that private text never becomes a room message if the tenant arrives while
  // the user types.
  const drafts = new Map()
  Object.assign(container.style, { display: 'grid', gap: '6px', minWidth: '0' })
  Object.assign(log.style, { maxHeight: '9em', overflow: 'auto' })
  field.style.font = 'inherit'
  field.onkeydown = (e) => e.stopPropagation()
  field.oninput = () => drafts.set(mode, field.value)
  const labels = {
    here: t('office.here'),
    away: t('office.away'),
    outside: t('office.inside'),
    offline: t('talk.recipientUnreachable'),
    blocked: t('office.blocked'),
    unknown: t('office.unknown'),
    closed: t('office.unknown'),
  }
  function render(s) {
    if (disposed) return
    const here = s.status === 'here',
      ready = here || s.status === 'away'
    if (mode !== s.status) {
      field.value = drafts.get(s.status) ?? ''
      info.textContent = ''
    }
    mode = s.status
    status.textContent = labels[mode]
    schedule.textContent = s.next
      ? t('office.next', { v0: date(s.next, { dateStyle: 'short', timeStyle: 'short' }) })
      : ''
    agent.textContent = s.automated ?? ''
    log.replaceChildren(
      ...s.events.map((e) =>
        el(
          'p',
          (e.own ? t('assist.you') : s.name) +
            ' · ' +
            (e.kind === 'hello' ? t('talk.hello') : e.text),
        ),
      ),
    )
    for (const item of [schedule, agent, log]) item.hidden = !item.textContent
    greet.hidden = !here
    send.hidden = field.hidden = !ready
    field.maxLength = here ? 560 : 2000
    const label = here ? t('office.all') : t('office.note')
    field.setAttribute('aria-label', label)
    field.placeholder = label
    send.textContent = label
  }
  async function refresh() {
    if (disposed) return
    if (reading) {
      if (Date.now() - last > 3000) render({ status: 'unknown', events: [] })
      return
    }
    reading = true
    try {
      const current = await service.snapshot()
      last = Date.now()
      render(current)
    } finally {
      reading = false
    }
  }
  async function write(action) {
    if (sending || disposed) return
    const audience = mode
    sending = greet.disabled = field.disabled = send.disabled = true
    const result = await service.send(action, field.value)
    if (disposed) return
    sending = greet.disabled = field.disabled = send.disabled = false
    await refresh()
    if (result.ok && action !== 'hello') {
      drafts.delete(audience)
      if (mode === audience) field.value = ''
    }
    info.textContent = result.ok
      ? t('talk.messageSent')
      : result.error === 'limit'
        ? t('talk.youVeReachedTheLimit')
        : t('talk.couldnTSend')
  }
  greet.onclick = () => void write('hello')
  send.onclick = () => void write(mode === 'here' ? 'chat' : 'note')
  render({ status: 'unknown', events: [] })
  void refresh()
  const timer = setInterval(refresh, 1000)
  return {
    refresh,
    dispose() {
      disposed = true
      clearInterval(timer)
      service.close()
      drafts.clear()
      container.replaceChildren()
    },
  }
}
