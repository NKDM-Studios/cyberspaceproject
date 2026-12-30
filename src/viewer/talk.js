// Talking with people nearby. Messages are transient: only the owner's node keeps the inbox and
// the preferences. No message is put into a scene, an AI prompt or browser storage.
import { sound } from './sound.js'
import { avatarButton } from './wardrobe.js'
import { t, date, number } from './words.js'
import { actionOf, print } from './prefs.js'

const make = (tag, cls = '', text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const button = (label, action, fn, cls = '') => {
  const b = make('button', cls, label)
  b.type = 'button'
  b.dataset.action = action
  b.onclick = fn
  return b
}
const nameOf = (p) => plain(p.name || t('main.unnamed'))
const plain = (text) =>
  String(text ?? '').replace(
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\p{Cs}]/gu,
    '\ufffd',
  )
const belongs = (list, key) => list.some((p) => p.key === key)
const asPerson = (e) => ({ key: e.from, name: e.name })
const count = (s) => [...s].length
const clip = (s) => (count(s) > 95 ? [...s].slice(0, 94).join('') + '…' : s)
const stamp = (time, full) => {
  const d = new Date(time)
  if (!Number.isFinite(d.getTime())) return make('span')
  const label = make(
    'time',
    '',
    date(d, full ? { dateStyle: 'short', timeStyle: 'short' } : { timeStyle: 'short' }),
  )
  label.dateTime = d.toISOString()
  return label
}

// A link is always a complete, visible HTTPS address. No preview is fetched, no name is resolved,
// no rich text is used and the address bar is not changed.
export function messageText(source) {
  const block = make('p', 'talk-text')
  block.dir = 'auto'
  const text = plain(source)
  for (const word of text.split(/(\s+)/u)) {
    let href
    if (
      /^https:\/\/[^/?#\\]/i.test(word) &&
      !/^https:\/\/[^/?#]*@/i.test(word) &&
      !/[<>"'\\\ufffd]/.test(word)
    ) {
      try {
        const url = new URL(word)
        if (url.protocol === 'https:' && !url.username && !url.password) href = url.href
      } catch {
        // Plain text.
      }
    }
    if (!href) {
      block.append(word)
      continue
    }
    const link = button(
      href,
      'link',
      (e) => {
        if (e.isTrusted) window.open(href, '_blank', 'noopener,noreferrer')
      },
      'talk-link',
    )
    link.setAttribute('role', 'link')
    link.dir = 'ltr'
    block.append(link)
  }
  return block
}

const drawings = {
  room: 'M6 17H4V4h16v13h-8l-5 4v-4z M8 9h8 M8 12.5h5',
  people:
    'M3 19v-2a5 5 0 0 1 5-5h1a5 5 0 0 1 5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M16 13q5 0 5 6',
  notes: 'M2.5 5h19v14h-19z M3 6l9 7 9-7',
  privacy: 'M12 2.5 20 6v5q0 6-8 10-8-4-8-10V6z M9 12l2 2 4-5',
  hello:
    'M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4 M8 8a6 6 0 0 0 0 8 M16 8a6 6 0 0 1 0 8 M5 5a10 10 0 0 0 0 14 M19 5a10 10 0 0 1 0 14',
}
function icon(kind) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', drawings[kind])
  svg.append(path)
  return svg
}

export function mountTalk({ viewer, say, place }) {
  const { live, stage, flight } = viewer
  const launcher = make('button', 'panel'),
    caption = make('span'),
    badge = make('small')
  launcher.id = 'talk-open'
  launcher.type = 'button'
  launcher.append(icon('room'), caption, badge)
  const panel = make('section', 'panel'),
    top = make('header'),
    title = make('h2'),
    tabs = make('nav')
  panel.id = 'talk'
  panel.hidden = true
  panel.setAttribute('aria-labelledby', 'talk-title')
  title.id = 'talk-title'
  const closeButton = button('', 'close', () => close(true), 'x')
  const status = make('p', 'talk-status'),
    content = make('div', 'talk-scroll'),
    bottom = make('div', 'talk-bottom')
  const sky = make('div')
  sky.id = 'talk-sky'
  sky.setAttribute('aria-live', 'polite')
  sky.setAttribute('aria-atomic', 'false')
  status.setAttribute('role', 'status')
  top.append(title, closeButton)
  panel.append(top, tabs, status, content, bottom)
  document.body.append(sky, launcher, panel)
  launcher.setAttribute('aria-controls', panel.id)
  launcher.setAttribute('aria-expanded', 'false')

  let data,
    here = '',
    tab = 'room',
    target,
    viewStamp,
    page = '',
    lastFocus
  let unread = false,
    presented = new Set(),
    lastHello,
    timer,
    announceTimer
  const blocked = new Set(),
    pending = new Set(),
    greetings = new Map(),
    lights = new Map()
  const visitors = () => data.visitors.filter((p) => p.key !== data.self && !ignored(p.key))
  const nodes = () => data.nodes.filter((p) => p.key !== data.self && !ignored(p.key))
  const ignored = (key) => blocked.has(key) || belongs(data.settings.ignored, key)
  const known = (key) => belongs(data.settings.known, key)
  const allowed = (key) =>
    !ignored(key) &&
    (key === data.self ||
      data.settings.mode === 'all' ||
      (data.settings.mode === 'known' && known(key)))
  const active = () =>
    data?.online &&
    !document.body.matches('.starting,.designing,.setting,.riding') &&
    !document.querySelector('dialog[open]')
  const names = () => ({
    room: t('talk.conversation'),
    people: t('talk.people'),
    notes: t('talk.messages'),
    privacy: t('talk.privacy'),
  })
  const hot = (code) => (actionOf(code) ? '' : ' · ' + print(code))
  const notice = (text) => {
    if (panel.hidden) return say(text)
    status.textContent = text
    clearTimeout(announceTimer)
    announceTimer = setTimeout(() => {
      status.textContent = ''
    }, 3800)
  }
  function close(focus) {
    panel.hidden = true
    launcher.setAttribute('aria-expanded', 'false')
    if (focus)
      (lastFocus?.isConnected && lastFocus !== document.body ? lastFocus : launcher).focus()
  }
  function show(next = tab, to = null) {
    if (!data) return say(t('program.addressCurrentlyUnreachable'))
    if (panel.hidden) lastFocus = document.activeElement
    panel.hidden = false
    launcher.setAttribute('aria-expanded', 'true')
    status.textContent = ''
    tab = next
    target = to
    render()
  }
  function labels() {
    caption.textContent = t('talk.chat')
    launcher.title = t('talk.chat') + ' · ' + t('talk.nearby') + hot('KeyT')
    launcher.setAttribute('aria-label', launcher.title)
    closeButton.title = t('main.close')
    closeButton.setAttribute('aria-label', closeButton.title)
    tabs.setAttribute('aria-label', t('talk.nearby'))
    tabs.replaceChildren(
      ...Object.entries(names()).map(([key, text]) => {
        const b = button(text, 'tab', () => show(key))
        b.dataset.tab = key
        b.prepend(icon(key))
        return b
      }),
    )
    document.querySelector('#talk-card')?.remove()
    viewStamp = null
    render()
  }
  labels()
  launcher.onclick = () =>
    panel.hidden ? show(unread ? 'notes' : tab, unread ? null : target) : close(true)

  async function request(payload) {
    const options = {
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    }
    if (payload)
      Object.assign(options, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    const res = await fetch('/talk', options)
    const result = await res.json()
    if (!res.ok && !result.error) throw Error()
    return result
  }
  async function send(payload) {
    const id = [payload.action, payload.to, payload.id].join('/')
    if (pending.has(id)) return false
    pending.add(id)
    const blocking = payload.action === 'ignore' && payload.value
    if (blocking) {
      blocked.add(payload.to)
      clearLight(payload.to)
      render()
    }
    try {
      const result = await request(payload)
      if (!result.ok) {
        notice(
          result.error === 'limit'
            ? t('talk.youVeReachedTheLimit')
            : result.error === 'unavailable'
              ? t('talk.recipientUnreachable')
              : t('talk.couldnTSend'),
        )
        return false
      }
      await refresh()
      return true
    } catch {
      notice(t('talk.couldnTSend'))
      return false
    } finally {
      pending.delete(id)
      if (blocking) {
        blocked.delete(payload.to)
        render()
      }
    }
  }

  // A light follows the projected position of the other user. Without a body, the same short lived
  // light is stacked above the centre of the view.
  function onScreen(p) {
    const body = live.others.get(p?.avatar)?.body
    if (!body?.visible) return null
    const projected = body.position.clone().project(stage.camera)
    const x = ((1 + projected.x) * innerWidth) / 2,
      y = ((1 - projected.y) * innerHeight) / 2
    return projected.z > -1 &&
      projected.z < 1 &&
      x > 0 &&
      x < innerWidth &&
      y > 0 &&
      y < innerHeight
      ? { x, y }
      : null
  }
  function clearLight(key) {
    const old = lights.get(key)
    if (!old) return
    old.el.remove()
    clearTimeout(old.timeout)
    lights.delete(key)
  }
  let frame
  function follow() {
    frame = null
    for (const [key, { el }] of lights) {
      const at = onScreen(data.visitors.find((v) => v.key === key))
      el.classList.toggle('attached', !!at)
      if (at) {
        el.style.left = at.x + 'px'
        el.style.top = at.y + 'px'
        const span = Math.min(140, innerWidth / 2 - 12)
        el.style.setProperty(
          '--shift',
          Math.max(span - at.x, Math.min(0, innerWidth - span - at.x)) + 'px',
        )
        el.classList.toggle('below', at.y < 165)
      }
    }
    if (lights.size) frame = requestAnimationFrame(follow)
  }
  function light(event) {
    const { from, kind } = event,
      hello = kind === 'hello'
    if (hello) {
      const o = live.others.get(visitors().find((v) => v.key === from)?.avatar)
      if (o) o.wave = performance.now()
    }
    clearLight(from)
    if (lights.size >= 3) clearLight(lights.keys().next().value)
    const el = make('div', 'talk-light' + (hello ? ' wave' : '')),
      body = make('div', 'talk-air')
    body.append(make('bdi', '', nameOf(event)))
    if (hello) {
      body.prepend(icon('hello'))
      body.append(button(t('talk.hello'), 'hello', () => greet(asPerson(event))))
      lastHello = { key: from, time: performance.now() }
    } else body.append(make('bdi', '', clip(plain(event.text))))
    el.append(body)
    sky.append(el)
    lights.set(from, { el, timeout: setTimeout(() => clearLight(from), hello ? 5500 : 6800) })
    if (!frame) follow()
  }
  function greet(p) {
    if (!data?.online || !p || ignored(p.key)) return
    const now = performance.now()
    if (now - (greetings.get(p.key) ?? -Infinity) < 3000)
      return notice(t('talk.youVeReachedTheLimit'))
    greetings.set(p.key, now)
    clearLight(p.key)
    send({ action: 'hello', to: p.key }).then((ok) => {
      if (ok) notice(t('talk.hello') + ' · ' + nameOf(p))
    })
  }
  function helloButton(p) {
    const b = button(t('talk.hello'), 'hello', () => greet(p), 'talk-hello')
    b.prepend(icon('hello'))
    b.title = t('talk.hello') + hot('KeyG')
    b.disabled = !data.online
    return b
  }
  function ignoreButton(p) {
    return button(t('talk.ignore'), 'ignore', () =>
      send({ action: 'ignore', to: p.key, value: true }),
    )
  }
  function noteButton(p, reply = false) {
    const b = button(
      reply ? t('talk.reply') : t('talk.leaveAMessage'),
      reply ? 'reply' : 'compose',
      () => {
        show('notes', p)
        bottom.querySelector('textarea')?.focus()
      },
      'line',
    )
    b.disabled = !data.online || !allowed(p.key)
    return b
  }
  function identity(p) {
    const wrap = make('div', 'talk-who'),
      line = make('bdi', '', nameOf(p))
    const key = make(
      'bdi',
      'talk-id',
      p.address ? 'cyber://' + plain(p.address).replace(/^cyber:\/\//i, '') : plain(p.key),
    )
    key.dir = 'ltr'
    wrap.append(line, key)
    return wrap
  }
  function person(p, nearby) {
    const row = make('article', 'talk-person'),
      buttons = make('div', 'talk-actions')
    const friend = known(p.key)
    if (nearby) buttons.append(helloButton(p))
    else {
      const node = viewer.real.get(p.address)
      if (node && !node.own)
        buttons.append(
          button(
            t('main.flyThere'),
            'visit',
            () => {
              close(false)
              viewer.visit(node)
            },
            'line',
          ),
        )
    }
    buttons.append(
      avatarButton(p),
      noteButton(p),
      button(friend ? t('talk.removeKnown') : t('talk.markAsKnown'), 'known', () =>
        send({ action: 'known', to: p.key, value: !friend }),
      ),
      ignoreButton(p),
    )
    row.append(identity(p), buttons)
    return row
  }

  // Drafts stay in this document, keyed by destination, so a change of room never sends an
  // unfinished message to another audience.
  const drafts = new Map()
  function composer(to) {
    const form = make('form', 'talk-compose'),
      field = make('textarea'),
      key = to ? 'note' : 'chat'
    const destination = to ? 'note:' + to.key : 'chat:' + here,
      max = to ? 1000 : 280
    field.id = 'talk-' + key
    field.rows = to ? 4 : 2
    field.dir = 'auto'
    field.autocomplete = 'off'
    field.value = drafts.get(destination) ?? ''
    const actions = make('div', 'talk-actions'),
      meter = make('small'),
      submit = button('', key)
    submit.type = 'submit'
    submit.className = 'main'
    if (to) {
      const cancel = button('', 'cancel', () => {
        drafts.delete(destination)
        show('notes')
      })
      form.append(identity(to))
      actions.append(cancel)
    }
    actions.append(meter, submit)
    form.append(field, actions)
    let sending = false
    function update() {
      const n = count(field.value)
      meter.textContent = number(n) + ' / ' + number(max)
      field.setAttribute('aria-invalid', String(n > max))
      field.disabled = !data.online || (to ? !allowed(to.key) : !here || !visitors().length)
      submit.disabled = sending || field.disabled || n > max || !field.value.trim()
      field.placeholder = to ? t('talk.note') : t('talk.message')
      field.setAttribute('aria-label', field.placeholder)
      submit.textContent = t('talk.send')
      if (to) actions.firstChild.textContent = t('talk.cancel')
    }
    field.oninput = () => {
      if (field.value) drafts.set(destination, field.value)
      else drafts.delete(destination)
      update()
    }
    field.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (!to || e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!submit.disabled) form.requestSubmit()
      }
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      update()
      if (
        !form.isConnected ||
        submit.disabled ||
        (to ? ignored(to.key) : place().place !== here || 'chat:' + here !== destination)
      )
        return
      sending = true
      update()
      const text = field.value
      const ok = await send(to ? { action: 'note', to: to.key, text } : { action: 'chat', text })
      sending = false
      if (ok && drafts.get(destination) === text) {
        field.value = ''
        drafts.delete(destination)
      }
      if (ok && to && form.isConnected && !field.value) {
        target = null
        if (panel.hidden) render()
        else show('notes')
        notice(t('talk.messageSent'))
      }
      update()
    }
    form.update = update
    update()
    return form
  }

  function entry(e, inbox) {
    const own = e.from === data.self,
      person = asPerson(e),
      hello = e.kind === 'hello'
    const item = make('article', 'talk-entry' + (own ? ' own' : ''))
    const heading = make('div', 'talk-by'),
      actions = make('div', 'talk-actions')
    const sender = make('bdi', '', nameOf(e))
    sender.title = plain(e.from)
    heading.append(sender, stamp(e.time, inbox))
    item.append(heading)
    if (inbox) item.append(make('bdi', 'talk-id', plain(e.from)))
    if (!hello) item.append(messageText(e.text))
    else {
      heading.prepend(icon('hello'))
      heading.append(make('span', '', t('talk.hello')))
    }
    if (inbox) {
      actions.append(
        noteButton(person, true),
        button(t('talk.deleteMessage'), 'delete', () => send({ action: 'delete', id: e.id })),
      )
    } else if (hello && !own) actions.append(helloButton(person))
    if (!own) actions.append(ignoreButton(person))
    if (actions.children.length) item.append(actions)
    return item
  }
  function privacy() {
    const { mode, notes, known, ignored } = data.settings,
      choices = make('div', 'talk-modes')
    for (const [value, label] of [
      ['all', t('talk.everyone')],
      ['known', t('talk.peopleIKnow')],
      ['quiet', t('talk.doNotDisturb')],
    ]) {
      const b = button(label, 'mode', () => send({ action: 'mode', value }))
      b.value = value
      b.setAttribute('aria-pressed', String(mode === value))
      choices.append(b)
    }
    const switcher = button(
      t('talk.allowMessages'),
      'notes',
      () => send({ action: 'notes', value: !notes }),
      'switch',
    )
    switcher.setAttribute('role', 'switch')
    switcher.setAttribute('aria-checked', String(notes))
    content.append(make('h3', '', t('talk.conversation')), choices, switcher)
    for (const [title, list, action, label] of [
      [t('talk.peopleIKnow2052'), known, 'known', t('talk.removeKnown')],
      [t('talk.ignored'), ignored, 'ignore', t('talk.stopIgnoring')],
    ]) {
      content.append(make('h3', '', title + ' · ' + number(list.length)))
      for (const p of list) {
        const row = make('article', 'talk-person')
        row.append(
          identity(p),
          button(label, action, () => send({ action, to: p.key, value: false }), 'line'),
        )
        content.append(row)
      }
    }
  }
  function card() {
    const footer = document.querySelector('#card footer')
    if (!footer || !data) return
    const selected = viewer.state.selected
    const p =
      selected?.real &&
      !selected.own &&
      data.online &&
      nodes().find((p) => p.address === selected.key || p.key === selected.id)
    const prev = footer.querySelector('#talk-card')
    if (prev?.to === p?.key) {
      if (prev) prev.disabled = !allowed(p.key)
      return
    }
    prev?.remove()
    if (p) {
      const b = noteButton(p)
      b.id = 'talk-card'
      b.to = p.key
      footer.append(b)
    }
  }
  function render() {
    if (!data) return
    if (target && ignored(target.key)) target = null
    const nearby = visitors(),
      inbox = data.notes.filter((n) => !ignored(n.from))
    const events = data.events.filter((e) => allowed(e.from))
    const n = nearby.length
    badge.hidden = !n
    if (n) badge.textContent = number(n)
    if (!panel.hidden && tab === 'notes' && !target) unread = false
    launcher.classList.toggle('has-mail', unread && !!inbox.length)
    launcher.classList.toggle('online', !!data.online)
    card()
    if (panel.hidden) return
    title.textContent = target ? t('talk.leaveAMessage') : t('talk.nearby')
    for (const b of tabs.children) {
      b.setAttribute('aria-pressed', String(tab === b.dataset.tab))
      b.classList.toggle('has-mail', unread && b.dataset.tab === 'notes')
    }
    const newPage = tab + ':' + (target?.key ?? (tab === 'room' ? here : ''))
    const changed = page !== newPage
    page = newPage
    // A movement update must not replace a focused button or a draft.
    const people = nearby.map(({ key, name, address }) => [key, name, address])
    const signature = JSON.stringify([
      page,
      data.online,
      data.settings,
      tab === 'people'
        ? [people, nodes()]
        : tab === 'notes'
          ? inbox
          : tab === 'room'
            ? [people, events]
            : null,
    ])
    if (viewStamp === signature) return
    const first = viewStamp == null
    viewStamp = signature
    const atBottom = content.scrollHeight - content.scrollTop - content.clientHeight < 28
    const scroll = content.scrollTop
    const previous = content.contains(document.activeElement) ? document.activeElement : null
    if (changed) {
      bottom.replaceChildren()
      if (tab === 'room' || target) bottom.append(composer(target))
    } else bottom.firstChild?.update()
    content.replaceChildren()
    if (!data.online) content.append(make('p', 'talk-empty', t('talk.private')))
    if (tab === 'room') {
      if (!n && data.online)
        content.append(
          make(
            'p',
            'talk-empty',
            data.settings.mode === 'quiet' ? t('talk.doNotDisturb') : t('talk.noOtherVisitorsHere'),
          ),
        )
      if (n) {
        content.append(make('h3', '', t('talk.inThisRoom') + ' · ' + number(n)))
        for (const p of nearby) {
          const row = make('article', 'talk-visitor')
          row.append(make('bdi', '', nameOf(p)), helloButton(p), ignoreButton(p))
          content.append(row)
        }
      }
      if (events.length) content.append(...events.map((e) => entry(e, false)))
    } else if (tab === 'people') {
      content.append(make('h3', '', t('talk.visitors') + ' · ' + number(n)))
      if (!n) content.append(make('p', 'talk-empty', t('talk.nobodyNearby')))
      const list = nodes()
      content.append(
        ...nearby.map((p) => person(p, true)),
        make('h3', '', t('page.nodes', { count: list.length })),
        ...list.map((p) => person(p, false)),
      )
    } else if (tab === 'notes') {
      if (!target && !inbox.length) content.append(make('p', 'talk-empty', t('talk.noMessages')))
      if (!target)
        content.append(...[...inbox].sort((a, b) => b.time - a.time).map((e) => entry(e, true)))
    } else privacy()
    if (previous && !changed)
      tabs.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true })
    content.scrollTop =
      tab === 'room' && (changed || first || atBottom) ? content.scrollHeight : changed ? 0 : scroll
  }

  function apply(next) {
    live.social?.(next)
    if (next.place !== here || !next.online) {
      for (const key of lights.keys()) clearLight(key)
      lastHello = null
    }
    here = next.place || ''
    const oldNotes = new Set(data?.notes.map((note) => note.id))
    if (next.notes.some((n) => !oldNotes.has(n.id))) unread = true
    if (!next.online || next.settings.mode === 'quiet') lastPlace = undefined
    for (const [key, time] of greetings) if (performance.now() - time >= 3000) greetings.delete(key)
    const previous = data
    data = next
    const arrived =
      previous &&
      next.online &&
      next.place === previous.place &&
      next.visitors.some(
        (p) =>
          p.key !== next.self && !previous.visitors.some((v) => v.key === p.key) && allowed(p.key),
      )
    if (arrived && active()) sound('notice')
    for (const key of lights.keys()) if (!allowed(key)) clearLight(key)
    for (const e of next.events) {
      if (
        presented.has(e.id) ||
        e.from === data.self ||
        !allowed(e.from) ||
        !active() ||
        Date.now() - e.time > 8000
      )
        continue
      light(e)
      sound('notice')
    }
    presented = new Set(next.events.map((e) => e.id))
    render()
  }
  let serial = 0,
    applied = 0,
    lastPlace,
    lastTime = -Infinity,
    polling = false,
    posting = false,
    stopped = false
  async function refresh(payload) {
    const order = ++serial
    let snapshot
    try {
      snapshot = await request(payload)
    } catch {
      return
    }
    if (stopped || order <= applied || !snapshot?.settings) return
    applied = order
    apply(snapshot)
  }
  function pulse() {
    if (!data?.online || data.settings.mode === 'quiet' || posting || stopped) return
    const position = place(),
      spot = position.place
    const now = performance.now()
    if (spot === lastPlace && now - lastTime < 1150) return
    lastTime = now
    lastPlace = spot
    posting = true
    refresh({ action: 'presence', ...position }).finally(() => {
      posting = false
    })
  }
  function poll() {
    if (polling || stopped) return
    polling = true
    refresh().finally(() => {
      polling = false
      pulse()
    })
  }

  // Name tags work even if a user has no mesh. A short click on their projected body does the same
  // greeting as the keyboard.
  const before = flight.onPick
  function pick(x, y) {
    if (active()) {
      let pick,
        best = matchMedia('(pointer:coarse)').matches ? 28 : 18
      for (const p of visitors()) {
        const at = onScreen(p)
        if (!at) continue
        const distance = Math.hypot(x - at.x, y - at.y)
        if (distance < best) {
          best = distance
          pick = p
        }
      }
      if (pick) return greet(pick)
    }
    return before.call(flight, x, y)
  }
  function greetTag(e) {
    if (!active()) return
    const tag = e.target.closest?.('[data-avatar]')
    const p = tag && visitors().find((v) => v.avatar === tag.dataset.avatar)
    if (p) greet(p)
  }
  function shortcut(e) {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      document.querySelector('dialog[open]') ||
      document.body.matches('.starting,.designing,.setting,.riding')
    )
      return
    if (e.key === 'Escape' && !panel.hidden) {
      e.preventDefault()
      e.stopImmediatePropagation()
      close(true)
      return
    }
    if (
      e.repeat ||
      e.target.closest?.('input, textarea, select, [contenteditable]') ||
      actionOf(e.code)
    )
      return
    if (e.code === 'KeyT') {
      e.preventDefault()
      show('room')
      bottom.querySelector('textarea')?.focus()
      return
    }
    if (e.code !== 'KeyG' || !active()) return
    const list = visitors()
    const d = (p) =>
      live.others.get(p.avatar)?.body.position.distanceTo(stage.camera.position) ?? Infinity
    const p =
      (lastHello &&
        performance.now() - lastHello.time < 10000 &&
        list.find((v) => v.key === lastHello.key)) ||
      list.sort((a, b) => d(a) - d(b))[0]
    e.preventDefault()
    if (p) greet(p)
    else notice(t('talk.nobodyNearby'))
  }
  flight.onPick = pick
  const tags = document.querySelector('#tags'),
    nodeCard = document.querySelector('#card')
  const obs = new MutationObserver(card)
  if (nodeCard) obs.observe(nodeCard, { childList: true })
  tags?.addEventListener('click', greetTag)
  addEventListener('keydown', shortcut, true)
  addEventListener('wordschange', labels)
  const pollTimer = setInterval(poll, 900)
  timer = setInterval(pulse, 250)
  poll()
  return () => {
    stopped = true
    clearInterval(timer)
    clearInterval(pollTimer)
    clearTimeout(announceTimer)
    for (const key of lights.keys()) clearLight(key)
    if (frame) cancelAnimationFrame(frame)
    obs.disconnect()
    tags?.removeEventListener('click', greetTag)
    removeEventListener('keydown', shortcut, true)
    removeEventListener('wordschange', labels)
    if (flight.onPick === pick) flight.onPick = before
    document.querySelector('#talk-card')?.remove()
    panel.remove()
    launcher.remove()
    sky.remove()
  }
}
