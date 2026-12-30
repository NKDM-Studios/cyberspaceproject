// Holographic quick navigation panel: search field, bookmarks, recent places and known nodes.
// A click flies there, Shift jumps. The native address form moves into the open panel, so there is
// only one search field.
import { t, picker, number } from './words.js'
import { keysOf, actionOf } from './prefs.js'
import { paintProjection } from './holo-light.js'
import { navigation } from './holo-content.js'
import { trail as makeTrail } from './trail.js'
export { savedHints } from './holo-content.js'

function el(tag, cls = '', text = '') {
  const x = document.createElement(tag)
  x.className = cls
  x.textContent = text
  return x
}
const button = (name, fn, cls = '') => {
  const b = el('button', cls, name)
  b.type = 'button'
  b.onclick = fn
  return b
}
// Search icon with a star, in the thin line style of the arc menu.
const lens =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="14" cy="14" r="8.5"/><path d="m20.3 20.3 6 6"/>' +
  '<path class="star" d="M14 8.6q.7 4.7 5.4 5.4-4.7.7-5.4 5.4-.7-4.7-5.4-5.4 4.7-.7 5.4-5.4z"/></svg>'

export function mountHolo(viewer, actions) {
  const trail = makeTrail(viewer, actions)
  const get = (id) => document.getElementById(id)
  const form = get('go'),
    field = get('address'),
    hints = get('hints'),
    whole = get('places')
  const home = document.createComment('address bar')
  form.before(home)
  const panel = el('section'),
    shade = el('div'),
    launch = button('', toggle)
  shade.id = 'holo-shade'
  shade.hidden = true
  shade.onclick = close
  panel.id = 'holo'
  panel.hidden = true
  panel.tabIndex = -1
  panel.setAttribute('role', 'dialog')
  launch.id = 'holo-button'
  launch.innerHTML = lens
  const caption = el('span')
  launch.append(caption)
  launch.setAttribute('aria-controls', 'holo')
  launch.setAttribute('aria-expanded', 'false')
  const header = el('header'),
    end = button('', close, 'x')
  const body = el('div', 'holo-body'),
    middle = el('div', 'holo-columns'),
    foot = el('footer')
  const who = el('bdi'),
    keys = el('p', 'holo-keys'),
    language = picker(),
    doors = el('span', 'holo-doors')
  foot.append(who, keys, language, doors)
  // The list of all places moves into the columns. A click on it closes the panel.
  middle.append(whole)
  whole.addEventListener('click', close)
  body.append(middle)
  const air = el('div', 'holo-air'),
    light = el('canvas', 'holo-light')
  light.setAttribute('aria-hidden', 'true')
  header.append(end)
  panel.append(air, light, header, body, foot)
  // The round buttons are positioned relative to the panel, so it must precede them in the DOM.
  document.body.append(shade, panel)
  get('full-button')?.before(launch)
  if (!launch.isConnected) document.body.append(launch)
  function label() {
    caption.textContent = t('holo.name')
    panel.setAttribute('aria-label', t('holo.name'))
    launch.title = t('holo.name') + ' · ' + t('holo.search') + ' · ' + keysOf('holo')
    launch.setAttribute('aria-label', launch.title)
    end.title = t('main.close')
    end.setAttribute('aria-label', end.title)
    keys.textContent = t('holo.keys')
  }
  label()
  addEventListener('preferenceschange', label)
  addEventListener('wordschange', () => {
    label()
    if (open) field.placeholder = t('holo.search')
    prior = ''
    refresh()
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)'),
    touch = matchMedia('(pointer: coarse)')
  // The light frame is painted once per size, not continuously.
  new ResizeObserver(() => {
    const w = Math.round(light.clientWidth * devicePixelRatio),
      h = Math.round(light.clientHeight * devicePixelRatio)
    if (!w || (light.width === w && light.height === h)) return
    light.width = w
    light.height = h
    paintProjection(light.getContext('2d'), 0, 0, w, h)
  }).observe(light)
  const metrics = { frames: 0, ms: 0, max: 0, updates: 0, opens: 0, openTime: 0 }
  let open = false,
    raf = 0,
    model,
    prior = '',
    before,
    keyTarget,
    jump = false,
    finish
  function frame() {
    if (!open) return
    const start = performance.now()
    if (viewer.settings.active || viewer.design.active || viewer.renderer.xr?.isPresenting)
      return close()
    if (metrics.frames % 30 === 0) refresh()
    const cost = performance.now() - start
    metrics.frames++
    metrics.ms += cost
    metrics.max = Math.max(cost, metrics.max)
    raf = requestAnimationFrame(frame)
  }
  // The flight may start later, after a room has faded out or a map has loaded.
  function leap(tries = 90) {
    if (viewer.flight.trip) viewer.flight.trip.t = 1
    else if (tries) requestAnimationFrame(() => leap(tries - 1))
  }
  function run(item, quick = false) {
    if (!item || item.disabled) return
    if (item.id === 'save') {
      item.go()
      refresh()
      return
    }
    close()
    item.go()
    if (quick) leap()
  }
  function row(item) {
    const b = button('', (e) => run(item, e.shiftKey), 'holo-go')
    const name = el('b', '', item.title)
    name.dir = 'auto'
    b.append(el('i'), name)
    if (item.note) b.append(el('span', '', item.note))
    b.dataset.holo = item.id
    b.disabled = !!item.disabled
    if (item.address) b.title = 'cyber://' + item.address
    if (!item.remove) return b
    const line = el('div', 'holo-row'),
      drop = button(
        '',
        () => {
          item.remove()
          refresh()
          field.focus()
        },
        'x',
      )
    drop.title = t('assist.remove96', { v0: item.title })
    drop.setAttribute('aria-label', drop.title)
    line.append(b, drop)
    return line
  }
  function section(title, items, extra) {
    const s = el('section')
    s.append(el('h2', '', title), ...items.map(row))
    if (extra) s.append(extra)
    return s
  }
  // All other known nodes, those currently online first.
  function nodes() {
    const here = (n) => (viewer.stateOf?.(n)?.here ? 1 : 0)
    return [...viewer.real.values()]
      .filter((n) => !n.own && n.real)
      .sort((a, b) => !!a.away - !!b.away || here(b) - here(a) || a.name.localeCompare(b.name))
      .map((n) => ({
        id: 'node-' + n.key,
        title: n.name,
        address: n.key,
        go: () => viewer.visit(n),
        note: n.away ? t('away.off') : here(n) ? t('main.someoneIn') : t('main.hereNow'),
      }))
  }
  function refresh() {
    if (!open) return
    model = navigation(viewer, trail)
    const others = nodes(),
      trips = viewer.voyage?.list?.() ?? [],
      marks = new Set(model.places.map((p) => p.address)),
      recent = trail.recent().filter((p) => !marks.has(p.address))
    const stamp = JSON.stringify([model, others, trips, recent])
    if (stamp === prior) return
    prior = stamp
    const selected = document.activeElement?.dataset?.holo
    const wide = el('div'),
      narrow = el('nav')
    const save = model.save.disabled
      ? null
      : row({ ...model.save, title: t('holo.save'), note: model.here.name })
    const empty = model.places.length ? save : (save ?? el('p', '', t('memory.empty')))
    wide.append(section(t('memory.bookmarks'), model.places, empty))
    if (recent.length) wide.append(section(t('holo.recent'), recent))
    wide.append(
      section(
        t('holo.nodes') + (others.length ? ' · ' + number(others.length) : ''),
        others.slice(0, 8),
        others.length ? null : el('p', '', t('main.nobodyHereYet')),
      ),
    )
    whole.hidden = !whole.onclick
    wide.append(whole)
    narrow.append(section(t('holo.to'), model.routes))
    if (trips.length) narrow.append(section(t('voyage.route'), trips))
    middle.replaceChildren(wide, narrow)
    who.textContent = model.who
    doors.replaceChildren(...[model.leave, model.settings].filter(Boolean).map(row))
    if (selected)
      panel
        .querySelector('[data-holo="' + CSS.escape(selected) + '"]')
        ?.focus({ preventScroll: true })
    metrics.updates++
  }
  const finding = () => panel.classList.toggle('finding', open && !!field.value.trim())
  function show() {
    if (
      open ||
      viewer.settings.active ||
      viewer.design.active ||
      document.querySelector('dialog[open]') ||
      viewer.renderer.xr?.isPresenting ||
      document.body.classList.contains('starting')
    )
      return
    const start = performance.now()
    keyTarget = document.activeElement
    before = field.placeholder
    clearTimeout(finish)
    panel.classList.remove('falling')
    panel.inert = false
    if (field === keyTarget) field.blur()
    open = true
    prior = ''
    jump = false
    viewer.flight.keys?.clear()
    header.insertBefore(form, end)
    body.append(hints)
    field.value = ''
    field.placeholder = t('holo.search')
    launch.setAttribute('aria-expanded', 'true')
    document.body.classList.add('holo-open')
    panel.hidden = shade.hidden = false
    finding()
    refresh()
    // On a phone the keyboard would cover the list, so the field is focused only after a touch.
    ;(touch.matches ? panel : field).focus({ preventScroll: true })
    body.scrollTop = 0
    raf = requestAnimationFrame(frame)
    metrics.opens++
    metrics.openTime = performance.now() - start
  }
  function close() {
    if (!open) return
    open = false
    cancelAnimationFrame(raf)
    if (panel.contains(document.activeElement)) document.activeElement.blur()
    hints.hidden = true
    form.append(hints)
    home.after(form)
    field.placeholder = before
    actions.line()
    panel.classList.remove('finding')
    document.body.classList.remove('holo-open')
    panel.hidden = shade.hidden = true
    launch.setAttribute('aria-expanded', 'false')
    if (!reduced.matches && !viewer.renderer.xr?.isPresenting) {
      panel.inert = true
      panel.classList.add('falling')
      finish = setTimeout(() => panel.classList.remove('falling'), 155)
    }
    if (keyTarget?.isConnected && keyTarget !== field && keyTarget !== document.body)
      keyTarget.focus({ preventScroll: true })
  }
  function toggle() {
    open ? close() : show()
  }
  // Beside the panel, the right mouse button and the wheel still control the flight.
  shade.addEventListener('mousedown', (e) => {
    if (e.button !== 2) return
    e.preventDefault()
    get('view').dispatchEvent(
      new MouseEvent('mousedown', {
        button: 2,
        buttons: 2,
        clientX: e.clientX,
        clientY: e.clientY,
      }),
    )
  })
  shade.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      get('view').dispatchEvent(
        new WheelEvent('wheel', { deltaY: e.deltaY, deltaMode: e.deltaMode }),
      )
    },
    { passive: false },
  )
  // While the panel is open, the field keeps its text when the focus moves away.
  form.addEventListener(
    'focusout',
    (e) => {
      if (open) e.stopImmediatePropagation()
    },
    true,
  )
  field.addEventListener('focus', () => {
    if (open && field.value.trim()) {
      field.dataset.typed = '1'
      actions.suggest()
    }
  })
  field.addEventListener('input', () => {
    if (open) {
      finding()
      body.scrollTop = 0
    }
  })
  form.addEventListener(
    'submit',
    (e) => {
      if (!open) return
      // Without a hit the panel stays open and the list reports it.
      if (!field.value.trim()) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (!hints.querySelector('button') && !/[:/.-]/.test(field.value)) return
      const quick = jump
      // Not a microtask: the form still has to read the text.
      setTimeout(() => {
        close()
        if (quick) leap()
      })
    },
    true,
  )
  hints.addEventListener('click', (e) => {
    if (!open || !e.target.closest('button')) return
    queueMicrotask(() => {
      close()
      if (e.shiftKey) leap()
    })
  })
  const choices = () =>
    [...body.querySelectorAll('button:enabled')].filter(
      (b) => b.getClientRects().length && !b.matches('.x'),
    )
  panel.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter') jump = e.shiftKey
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (!step || e.target.matches('select')) return
      e.preventDefault()
      e.stopPropagation()
      const list = choices(),
        at = list.indexOf(document.activeElement) + step
      if (at < 0 || (document.activeElement === field && step < 0)) field.focus()
      else list[Math.min(at, list.length - 1)]?.focus()
    },
    true,
  )
  function keyboard(e) {
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      viewer.settings.listening
    )
      return
    const action = actionOf(e.code)
    if (open && e.code === 'Escape') {
      e.stopImmediatePropagation()
      e.preventDefault()
      close()
      return
    }
    if (
      e.target.closest?.('input,textarea,select,dialog,[contenteditable]') ||
      viewer.settings.active
    )
      return
    if (action === 'holo') {
      e.stopImmediatePropagation()
      e.preventDefault()
      if (!e.repeat) toggle()
      return
    }
    if (!open) return
    if (action === 'address') {
      e.preventDefault()
      e.stopImmediatePropagation()
      field.focus()
      return
    }
    if (/^(Digit|Numpad)[1-9]$/.test(e.code)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) run(model.places[Number(e.code.at(-1)) - 1], e.shiftKey)
    }
  }
  addEventListener('keydown', keyboard, true)
  return {
    show,
    close,
    toggle,
    refresh,
    trail,
    metrics,
    search: (text) => actions.localHints(text, true),
    content: () => navigation(viewer, trail),
    get open() {
      return open
    },
  }
}
