// Read public docking instructions and mediate a visitor's transition to a game.
// main.js offers the transition. Do not open an external destination without consent.
import { t } from './words.js'

// serve.mjs binds public descriptions to the signed card of the tenant. A dock describes a small,
// finite game and never contains a URL or a script.
const allow = ['name', 'figure', 'colour']
const forms = ['light', 'crystal', 'ring', 'sphere', 'cube', 'pillar', 'wave']
const title = (s) =>
  typeof s === 'string' &&
  s.length <= 40 &&
  s === s.trim() &&
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} '’_-]*$/u.test(s)
const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
const exact = (v, keys) =>
  v &&
  Object.getPrototypeOf(v) === Object.prototype &&
  Object.keys(v).sort().join(' ') === keys &&
  Object.keys(v).length === keys.split(' ').length
function requireValue(ok) {
  if (!ok) throw Error('Invalid dock')
}
function level(m) {
  requireValue(
    exact(m, 'edges gates moves start') &&
      integer(m.start, 34) &&
      integer(m.moves, 96) &&
      m.moves >= 1 &&
      Array.isArray(m.edges) &&
      m.edges.length >= 1 &&
      m.edges.length <= 48 &&
      Array.isArray(m.gates) &&
      m.gates.length >= 1 &&
      m.gates.length <= 9 &&
      new Set([m.start, ...m.gates]).size === 1 + m.gates.length,
  )
  const neighbours = new Map()
  function link(a, b) {
    if (!neighbours.has(a)) neighbours.set(a, new Set())
    const links = neighbours.get(a)
    requireValue(!links.has(b))
    links.add(b)
  }
  for (const edge of m.edges) {
    requireValue(Array.isArray(edge) && edge.length === 2 && edge.every((n) => integer(n, 34)))
    const [a, b] = edge
    requireValue(
      Math.abs(a - b) === 7 || (Math.abs(a - b) === 1 && Math.floor(a / 7) === Math.floor(b / 7)),
    )
    link(a, b)
    link(b, a)
    Object.freeze(edge)
  }
  let steps = 0,
    from = m.start
  for (const to of m.gates) {
    const dist = new Map([[from, 0]])
    for (const [at, n] of dist)
      for (const next of neighbours.get(at) ?? []) if (!dist.has(next)) dist.set(next, n + 1)
    requireValue(integer(to, 34) && dist.has(to) && dist.size === neighbours.size)
    steps += dist.get(to)
    from = to
  }
  requireValue(steps <= m.moves)
  Object.freeze(m.edges)
  Object.freeze(m.gates)
  return Object.freeze(m)
}

export function readDock(source) {
  requireValue(
    typeof source === 'string' &&
      source.length <= 800 &&
      new TextEncoder().encode(source).length <= 1200,
  )
  const m = JSON.parse(source)
  // Compact canonical form avoids duplicate fields and ambiguous numbers.
  requireValue(JSON.stringify(m) === source && m?.v === 1 && title(m.title))
  if (m.kind === 'external') {
    requireValue(
      exact(m, 'app kind title v') &&
        typeof m.app === 'string' &&
        /^[a-z][a-z0-9-]{2,30}$/.test(m.app) &&
        !m.app.includes('--'),
    )
  } else {
    requireValue(
      m.kind === 'embedded' &&
        exact(m, 'ask game kind title v') &&
        Array.isArray(m.ask) &&
        m.ask.length <= 3 &&
        new Set(m.ask).size === m.ask.length &&
        m.ask.every((field) => allow.includes(field)),
    )
    level(m.game)
    Object.freeze(m.ask)
  }
  return Object.freeze(m)
}

export function atOffice(place) {
  const room = place?.room,
    tenant = room?.tenant,
    node = tenant?.node
  if (
    place?.kind !== 'office' ||
    tenant?.example ||
    tenant?.house ||
    !node?.real ||
    node.own ||
    node.example ||
    !/^ed25519:[A-Za-z0-9_-]{43}$/.test(node.id ?? '') ||
    !/^[1-9]-(?!000)\d{3}$/.test(room.id) ||
    room.id !== node.doc?.attrs?.office
  )
    return null
  const boxes = node.doc.children.filter((c) => c.tag === 'define' && c.attrs.id === 'dock-v1')
  const box = boxes[0],
    row = box?.children?.[0]
  if (
    boxes.length !== 1 ||
    box.attrs.show === 'me' ||
    box.attrs.show === 'hint' ||
    box.children.length !== 1 ||
    row.tag !== 'text' ||
    row.children.length ||
    !exact(row.attrs, 'value')
  )
    return null
  try {
    return readDock(row.attrs.value)
  } catch {
    return null
  }
}

export function disclose(manifest, allowed, values) {
  requireValue(manifest.kind === 'embedded')
  const player = {}
  for (const field of manifest.ask) {
    if (!Object.hasOwn(allowed, field) || allowed[field] !== true) continue
    const v = values[field]
    requireValue(
      field === 'name'
        ? title(v)
        : field === 'figure'
          ? forms.includes(v)
          : field === 'colour' && typeof v === 'string' && /^#[\da-f]{6}$/i.test(v),
    )
    player[field] = v
  }
  return player
}

export function externalTarget(manifest, accepted) {
  if (accepted !== true) return null
  const m = readDock(JSON.stringify(manifest))
  requireValue(m.kind === 'external')
  return 'cyber-game://open/' + m.app
}

// The pose stays in the trusted viewer. Dock messages cannot change the return position, request
// other services, submit a score or launch a program.
export function pauseFlight(flight) {
  const pos = flight.pos.clone(),
    quat = flight.quat.clone(),
    tilt = flight.tilt.clone()
  function stop() {
    flight.halt()
    flight.trip = null
    flight.keys.clear()
    flight.stick = null
    flight.look.x = flight.look.y = 0
    flight.pos.copy(pos)
    flight.quat.copy(quat)
    flight.tilt.copy(tilt)
  }
  stop()
  return stop
}

const el = (tag, text, props = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, props)
const button = (text, go, id = '') => el('button', text, { type: 'button', onclick: go, id })
const arrows = { ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'right' }

export function createDock({ flight, visitor, current, say }) {
  let session
  function leave() {
    const s = session
    if (!s) return
    session = null
    clearTimeout(s.timer)
    clearTimeout(s.limit)
    s.events.abort()
    s.port?.close()
    s.frame?.remove()
    s.box.close()
    s.box.remove()
    s.restore()
  }
  function show(place, m) {
    const node = place.room.tenant.node,
      key = node.id
    const valid = () =>
      current(node) &&
      place.room.tenant?.node === node &&
      node.id === key &&
      JSON.stringify(atOffice(place)) === JSON.stringify(m)
    if (session || !valid()) return
    const box = el('dialog', '', { id: 'dock', ariaLabel: m.title })
    const s = (session = { box, restore: pauseFlight(flight), events: new AbortController() })
    const { signal } = s.events
    const fail = () => {
      if (session === s) {
        leave()
        say(t('dock.unavailable'))
      }
    }
    const watch = (ms) => {
      clearTimeout(s.timer)
      s.timer = setTimeout(fail, ms)
    }
    const exit = button(t('dock.exit'), leave, 'dock-exit')
    const body = el('section', '')
    const head = el('div', '')
    head.append(el('strong', m.title), exit)
    box.append(
      el('style', STYLE),
      head,
      el('small', 'Cyber Central · ' + place.room.id + ' · ' + node.key),
      body,
    )
    box.oncancel = (e) => {
      e.preventDefault()
      leave()
    }
    addEventListener(
      'keydown',
      (e) => {
        if (session !== s) return
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          leave()
          return
        }
        if (s.frame && Object.hasOwn(arrows, e.key)) {
          e.preventDefault()
          if (!e.repeat) s.move?.(arrows[e.key])
        }
      },
      { capture: true, signal },
    )
    addEventListener('keyup', (e) => e.stopPropagation(), { capture: true, signal })
    for (const event of ['pagehide', 'popstate', 'hashchange'])
      addEventListener(event, leave, { signal })
    s.valid = valid
    document.body.append(box)
    try {
      box.showModal()
    } catch {
      return fail()
    }
    exit.focus()
    if (m.kind === 'external') {
      const target = externalTarget(m, true)
      body.append(
        el('p', t('dock.ask')),
        el('code', target),
        el('p', t('dock.external')),
        button(
          t('dock.open'),
          (e) => {
            if (!e.isTrusted || session !== s || !valid()) return fail()
            leave()
            location.assign(target)
          },
          'dock-launch',
        ),
      )
      return
    }
    const self = visitor() ?? {},
      values = {},
      checks = {}
    body.append(el('p', t('dock.rules')))
    for (const field of m.ask) {
      const label = el('label', '')
      const input = (checks[field] = el('input', '', { type: 'checkbox', id: 'dock-' + field }))
      const name = { name: t('design.name'), figure: t('dock.figure'), colour: t('design.colour') }[
        field
      ]
      let value
      if (field === 'figure') {
        value = el('select', '')
        const labels = [
          t('dock.light'),
          t('design.crystal'),
          t('design.ring'),
          t('design.sphere'),
          t('design.cube'),
          t('design.pillar'),
          t('design.wave'),
        ]
        forms.forEach((v, i) => value.append(el('option', labels[i], { value: v })))
        value.value = forms.includes(self.form) ? self.form : 'light'
      } else if (field === 'name')
        value = el('input', '', {
          type: 'text',
          maxLength: 40,
          value: title(self.name) ? self.name : t('live.guest'),
        })
      else
        value = el('input', '', {
          type: 'color',
          value: /^#[\da-f]{6}$/i.test(self.color) ? self.color : '#6ad5ff',
        })
      value.setAttribute('aria-label', name)
      values[field] = value
      label.append(input, el('span', name), value)
      body.append(label)
    }
    const note = el('p', t('dock.voluntary'))
    body.append(
      note,
      button(
        t('dock.enter'),
        (e) => {
          if (!e.isTrusted || session !== s || s.frame || !valid()) return fail()
          let player
          try {
            const pick = (k) =>
              Object.fromEntries(m.ask.map((f) => [f, (k === 'checked' ? checks : values)[f][k]]))
            player = disclose(m, pick('checked'), pick('value'))
          } catch {
            note.textContent = t('dock.nameHint')
            return
          }
          const frame = (s.frame = el('iframe', '', {
            title: m.title,
            tabIndex: -1,
            inert: true,
            referrerPolicy: 'no-referrer',
          }))
          frame.setAttribute('sandbox', 'allow-scripts')
          frame.setAttribute(
            'allow',
            "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'",
          )
          const status = el('p', t('dock.preparing'))
          status.setAttribute('role', 'status')
          status.id = 'dock-state'
          const pad = el('nav', '')
          const { port1, port2 } = new MessageChannel(),
            id = crypto.randomUUID()
          let phase = 'open',
            serial = 0
          s.port = port1
          s.limit = setTimeout(fail, 10 * 60 * 1000)
          function send(data) {
            phase = 'wait'
            watch(3000)
            port1.postMessage({ id, serial, ...data })
          }
          function move(key) {
            if (session !== s || phase !== 'turn') return
            serial++
            send({ type: 'key', key })
          }
          s.move = move
          for (const [key, glyph] of [
            ['left', '←'],
            ['up', '↑'],
            ['down', '↓'],
            ['right', '→'],
            ['reset', t('dock.reset')],
          ])
            pad.append(button(glyph, () => move(key), 'dock-' + key))
          port1.onmessageerror = fail
          port1.onmessage = ({ data }) => {
            if (session !== s) return
            if (data?.id !== id || data.v !== 1) return fail()
            if (phase === 'ready' && data.type === 'ready' && exact(data, 'id type v'))
              return send({ type: 'start', game: m.game, player })
            if (
              phase !== 'wait' ||
              !exact(data, 'at id left score serial type v') ||
              data.type !== 'state' ||
              data.serial !== serial ||
              !integer(data.at, 34) ||
              !integer(data.left, m.game.moves) ||
              !integer(data.score, m.game.gates.length)
            )
              return fail()
            phase = 'turn'
            watch(90000)
            status.dataset.score = String(data.score)
            status.dataset.at = String(data.at)
            status.textContent =
              data.score === m.game.gates.length
                ? t('dock.won')
                : !data.left
                  ? t('dock.lost')
                  : t('dock.score', { v0: data.score + 1, v1: m.game.gates.length, v2: data.left })
          }
          frame.onload = () => {
            if (session !== s) return
            if (phase !== 'open') return fail()
            phase = 'ready'
            frame.contentWindow.postMessage({ v: 1, type: 'hello', id }, '*', [port2])
          }
          watch(5000)
          frame.src = '/dock-host.html'
          body.replaceChildren(el('p', t('dock.move')), frame, status, pad)
          exit.focus()
        },
        'dock-enter',
      ),
    )
  }
  return {
    get active() {
      return !!session
    },
    leave,
    refresh() {
      if (session && !session.valid()) leave()
    },
    offer(place) {
      const m = atOffice(place)
      if (!m || !current(place.room.tenant.node)) return null
      return button(
        t('dock.game', { v0: m.title }),
        (e) => {
          if (e.isTrusted) show(place, m)
        },
        'dock-offer',
      )
    },
  }
}

const STYLE =
  '#dock{box-sizing:border-box;width:min(34rem,94vw);max-height:92dvh;overflow:auto;' +
  'margin:auto;color:var(--ink);background:var(--panel);border:1px solid var(--faint);' +
  'border-radius:16px;padding:clamp(12px,3vw,24px);font:16px/1.45 system-ui;text-align:left}' +
  '#dock::backdrop{background:var(--shade)}' +
  '#dock>div,#dock nav,#dock label{display:flex;align-items:center;gap:8px;' +
  'justify-content:space-between}' +
  '#dock strong,#dock code{overflow-wrap:anywhere}#dock small{color:var(--soft)}' +
  '#dock label{margin:8px 0}#dock span{flex:1}' +
  '#dock input,#dock select{font:inherit;max-width:60%;min-width:0}' +
  '#dock input[type=checkbox]{width:20px;height:20px;accent-color:var(--mark)}' +
  '#dock iframe{width:100%;height:auto;aspect-ratio:7/5;border:0;display:block;' +
  'pointer-events:none;border-radius:8px}' +
  '#dock button{display:inline-block;flex:none;min-height:44px;padding:6px 12px;' +
  'color:var(--ink);border:1px solid var(--mark-dim);background:var(--on);border-radius:10px;' +
  'font:inherit;cursor:pointer}' +
  '#dock button:hover,#dock button:focus-visible,#dock-enter{background:var(--hover)}' +
  '#dock nav button{flex:1;padding:6px 0}#dock p{margin:14px 0;font:inherit;color:inherit}' +
  '#dock button:focus-visible{outline:2px solid var(--mark);outline-offset:2px}'
