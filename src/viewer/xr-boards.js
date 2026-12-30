// Stereo controls in world space. A plane is one draw call. Its 2D canvas is
// a texture only: no DOM overlay, HTML, external image, URL or rich text.
import * as T from './vendor/three/three.module.js'
import { paintHolo } from './xr-holo.js'
import { t, face, locale } from './words.js'

const W = 1024,
  H = 664,
  WIDTH = 0.62,
  HEIGHT = (WIDTH * H) / W,
  DIST = 0.83
const kinds = [
  'card',
  'places',
  'rooms',
  'address',
  'menu',
  'people',
  'office',
  'privacy',
  'chat',
  'keys',
]
const clips =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\p{Cs}]/gu
const clean = (value, n = 280) =>
  Array.from(
    String(value ?? '')
      .slice(0, n * 2)
      .replace(clips, ' '),
  )
    .slice(0, n)
    .join('')
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const item = (id, label, go, lit = false) => ({ id, label, go, lit })
const color = (rgb, k = 1) => new T.Color().fromArray(rgb).multiplyScalar(k).getStyle()
const palette = (m) => ({
  ink: color(m.writing),
  faint: color(m.shaft, 0.7),
  accent: color(m.breath),
  top: color(m.glass, 0.58),
  base: color(m.inner, 0.8),
  face: color(m.glass, 0.92),
  line: color(m.breath, 0.39),
  dark: color(m.inner, 0.34),
  active: color(m.shaft),
})
const fit = (ctx, text, max) => {
  if (ctx.measureText(text).width <= max) return text
  const parts = Array.from(text)
  let a = 0,
    b = parts.length
  while (a + 1 < b) {
    const m = (a + b) >> 1
    if (ctx.measureText(parts.slice(0, m).join('') + '…').width > max) b = m
    else a = m
  }
  return parts.slice(0, a).join('') + '…'
}

// Drawing and interaction are kept apart. Hit rectangles use the same texture coordinates that are
// used to paint the labels, also on the angled keyboard.
class Board {
  constructor(parent, geometry, canvas) {
    canvas.width = W
    canvas.height = H
    this.ctx = canvas.getContext('2d')
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    this.mesh = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({
        map,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    )
    this.mesh.name = 'XR board'
    this.mesh.renderOrder = 990
    this.mesh.scale.set(WIDTH, HEIGHT, 1)
    this.mesh.frustumCulled = false
    parent.add(this.mesh)
  }
  render(model, mood, over) {
    const { mesh, ctx: g } = this,
      c = palette(mood),
      zones = []
    mesh.name = 'XR ' + model.kind
    mesh.userData.kind = model.kind
    mesh.visible = true
    const box = (x, y, w, h, r, fill, stroke) => {
      g.beginPath()
      g.roundRect(x, y, w, h, r)
      if (fill) {
        g.fillStyle = fill
        g.fill()
      }
      if (stroke) {
        g.strokeStyle = stroke
        g.lineWidth = 2
        g.stroke()
      }
    }
    const label = (s, x, y, max, size, ink, weight = 500, align = 'left') => {
      const text = clean(s, 340)
      g.font = weight + ' ' + size + 'px ' + face(text)
      g.direction = /[\u0600-\u08ff]/u.test(text) ? 'rtl' : 'ltr'
      g.fillStyle = ink
      g.textBaseline = 'middle'
      g.textAlign = align
      const line = fit(g, text, max)
      if (model.kind === 'holo' || model.kind === 'find') {
        g.strokeStyle = '#011321'
        g.lineJoin = 'round'
        g.lineWidth = 4
        g.strokeText(line, x, y)
      }
      g.fillText(line, x, y)
    }
    function key(a, x, y, w, h, compact = false) {
      const hover = a.go && over === a.id
      const active = !!(a.go && (a.lit || hover))
      box(
        x,
        y,
        w,
        h,
        13,
        active ? (hover ? c.active : c.accent) : a.go ? c.face : c.base,
        hover ? c.ink : a.go ? c.line : null,
      )
      label(
        a.label,
        x + w / 2,
        y + h / 2,
        w - 18,
        compact ? 39 : 36,
        active ? c.dark : a.go ? c.ink : c.faint,
        active ? 650 : 500,
        'center',
      )
      if (a.go) zones.push({ ...a, x, y, w, h })
    }
    g.clearRect(0, 0, W, H)
    if (model.kind === 'holo' || model.kind === 'find') {
      paintHolo({ model, ctx: g, box, label, over, zones, rtl: locale === 'ar' })
      this.zones = zones
      this.over = over
      this.model = model
      mesh.material.map.needsUpdate = true
      return
    }
    const glass = g.createLinearGradient(0, 0, W, H)
    glass.addColorStop(0, c.top)
    glass.addColorStop(1, c.base)
    box(3, 3, W - 6, H - 6, 29, glass, c.line)
    box(43, 3, 118, 4, 2, c.accent)
    label(model.strap, 44, 52, W - 298, 27, c.accent, 600)
    label(model.title, 42, 115, W - 282, 50, c.ink, 600)
    key(model.menu, W - 211, 42, 76, 76, true)
    key(model.close, W - 119, 42, 76, 76, true)
    box(43, 164, W - 86, 2, 1, c.line)
    const rows = model.rows
    const pitch = model.kind === 'keys' ? 87 : 88
    let y = H - 33 - pitch * rows.length
    const lines = model.lines || []
    const step = Math.min(62, (y - 187) / Math.max(1, lines.length))
    for (let i = 0; i < lines.length; i++)
      label(
        lines[i],
        44,
        186 + (i + 0.5) * step,
        W - 88,
        step < 44 ? 33 : 39,
        i === 0 ? c.ink : c.faint,
      )
    for (const row of rows) {
      const gap = 12,
        w = (W - 86 + gap) / row.length - gap
      row.forEach((a, i) => key(a, 43 + i * (w + gap), y, w, pitch - 12, model.kind === 'keys'))
      y += pitch
    }
    this.zones = zones
    this.over = over
    this.model = model
    mesh.material.map.needsUpdate = true
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.material.map.dispose()
    this.mesh.material.dispose()
  }
}

const letterRows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm.-/']
const symbolRows = ['1234567890', ':.,?!@#()_', '-+/&%*=;()']
const extraRows = {
  de: ['äöüßÄÖÜẞ', 'éèêëâàáã', 'çñíóúøåæ'],
  tr: ['çğıöşüÇĞİ', 'ÖŞÜıâîû', 'éàèù'],
  uk: ['йцукенгшщз', 'хїфівапрол', 'джєячсмить', 'бюґ'],
  ar: ['ضصثقفغعهخح', 'جدشسيبلاتن', 'مكطئءؤرلىة', 'وزظاآإأ'],
  hi: ['अआइईउऊएऐओऔ', 'कखगघचछजझटठ', 'डढणतथदधनपफ', 'बभमयरलवशषस', 'हािीुूेैोौ', '्ंःृड़'],
  ja: [
    'あいうえおかきくけこ',
    'さしすせそたちつてと',
    'なにぬねのはひふへほ',
    'まみむめもやゆよわを',
    'らりるれろんっゃゅょ',
  ],
  latin: ['àáâäãåæçčć', 'èéêëęìíîïł', 'ñńóôöòõøßś', 'ùúûüÿźż'],
}
const extra = () => extraRows[locale] ?? extraRows.latin

// Never invoke cloud recognition, language-pack installation or automatic
// microphone activation. Check the browser's on-device capability first.
async function localVoice() {
  const C = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition
  if (!C?.available || !('processLocally' in C.prototype)) return null
  const language = new Intl.Locale(locale).maximize()
  const lang = language.language + '-' + language.region
  if ((await C.available({ langs: [lang], processLocally: true })) !== 'available') return null
  return () => {
    const voice = new C()
    voice.processLocally = true
    if (voice.processLocally !== true) throw Error('Local speech unavailable')
    voice.lang = lang
    voice.continuous = false
    voice.interimResults = false
    return voice
  }
}

export function createXRBoards(
  viewer,
  {
    scene = () => viewer.inside?.room.scene ?? viewer.stage.scene,
    theme,
    select,
    choose,
    exit = () => viewer.xr?.end(),
    canvas = () => document.createElement('canvas'),
    request = (...args) => fetch(...args),
    voiceSupport = localVoice,
    now = () => performance.now(),
  },
) {
  const { live, stage, town, flight } = viewer
  const root = new T.Group(),
    panels = [],
    cast = new T.Raycaster(),
    cursor = V()
  root.name = 'XR controls'
  const head = V(),
    orient = new T.Quaternion(),
    ahead = V()
  let session,
    testing = false,
    geometry,
    marker,
    layout = [],
    current,
    page = 0,
    dirty = true,
    anchor = true
  let data,
    age = -Infinity,
    previous,
    wrapped,
    serial = 0,
    posting,
    hot,
    stamp = '',
    socialStamp = '',
    previousRoom
  let field = 'address',
    shift = false,
    alphabet = 0,
    draft = '',
    address = '',
    pending,
    who,
    chatText = '',
    info = ''
  let voiceFactory,
    voice,
    voiceTimer,
    extraPage = 0,
    pressed = false
  const lastHello = new Map(),
    muted = new Set()
  const first = () => (viewer.holo ? 'holo' : 'menu')
  const selected = () => viewer.inside?.n ?? viewer.state.selected
  const room = () => viewer.state.place?.room
  const chosen = () => selected() ?? viewer.mine ?? viewer.real.values().next().value
  const ready = () =>
    !!session && !testing && (!session.visibilityState || session.visibilityState === 'visible')
  const locked = () =>
    viewer.design?.active ||
    viewer.settings?.active ||
    viewer.xr?.activeRide ||
    globalThis.document?.body?.matches?.('.starting,.designing,.setting,.riding') ||
    globalThis.document?.querySelector?.('dialog[open]')
  const authenticated = () =>
    live.authenticated === true && !live.guest && viewer.design?.me?.online === true
  const fresh = () => authenticated() && data?.online && now() - age <= 4000
  const ignored = (key) => muted.has(key) || data.settings.ignored.some((p) => p.key === key)
  const allowed = (key) =>
    key === data.self ||
    (!ignored(key) &&
      (data.settings.mode === 'all' ||
        (data.settings.mode === 'known' && data.settings.known.some((p) => p.key === key))))
  const online = () => fresh() && data.place && data.settings.mode !== 'quiet'
  const nearby = () =>
    online() ? data.visitors.filter((p) => p.key !== data.self && allowed(p.key)) : []
  const person = () => nearby().find((p) => p.key === who)
  const status = () =>
    !fresh()
      ? t(authenticated() && !data?.online ? 'program.disconnected' : 'talk.private')
      : data.settings.mode === 'quiet'
        ? t('talk.doNotDisturb')
        : t('talk.nobodyNearby')
  const setInfo = (text) => {
    info = text
    dirty = true
  }
  const text = () => (field === 'address' ? address : draft)
  const update = (value) => {
    if (field === 'address') address = clean(value, 160)
    else draft = clean(value)
    setInfo('')
  }
  function stopVoice() {
    const v = voice
    voice = null
    clearTimeout(voiceTimer)
    if (v) {
      v.onresult = v.onend = v.onerror = null
      try {
        v.abort()
      } catch {}
    }
    dirty = true
  }
  function dictate() {
    if (!ready() || !voiceFactory || locked()) return
    if (voice) return stopVoice()
    try {
      const v = (voice = voiceFactory())
      v.onresult = (e) => {
        if (v !== voice || !ready() || locked()) return
        const part = e.results?.[0]?.[0]?.transcript
        if (part) update(text() + (text() && field === 'chat' ? ' ' : '') + part)
        stopVoice()
      }
      v.onerror = () => {
        stopVoice()
        setInfo(t('talk.couldnTSend'))
      }
      v.onend = stopVoice
      voiceTimer = setTimeout(stopVoice, 10000)
      v.start()
      dirty = true
    } catch {
      stopVoice()
      setInfo(t('talk.couldnTSend'))
    }
  }
  function accept(next) {
    if (!next?.settings || !session) return
    if (next.place !== data?.place || !next.online || next.settings.mode === 'quiet') {
      draft = chatText = ''
      who = null
      if (field === 'chat' && voice) stopVoice()
    }
    // Never retain private inbox entries. Chat belongs to this place only.
    data = {
      online: next.online,
      settings: next.settings,
      self: next.self,
      place: next.place,
      events: next.events,
      visitors: next.visitors,
    }
    age = now()
    // Poses change all the time. Repaint only when a label or permission
    // changes. No text from an inbox or a message goes into the stamp.
    const key = JSON.stringify([
      data.online,
      data.place,
      data.settings.mode,
      data.settings.ignored.map((p) => p.key),
      data.settings.known.map((p) => p.key),
      data.visitors.map((p) => [p.key, p.name, p.address]),
      data.events.map((e) => e.id),
    ])
    if (
      key !== socialStamp &&
      ['menu', 'people', 'chat', 'privacy', 'person', 'read', 'write', 'all'].includes(current)
    )
      dirty = true
    socialStamp = key
  }
  async function send(action, personKey, body) {
    if (!ready() || locked() || posting || !online()) return
    if (live.xrPlace && live.xrPlace()?.place !== data.place)
      return setInfo(t('talk.recipientUnreachable'))
    const p = person()
    if (action !== 'chat' && (!p || p.key !== personKey)) return
    if (action === 'hello') {
      if (now() - (lastHello.get(p.key) ?? -Infinity) < 3000)
        return setInfo(t('talk.youVeReachedTheLimit'))
      lastHello.set(p.key, now())
    }
    if (action === 'chat' && (!body.trim() || draft !== body || !nearby().length)) return
    const payload =
      action === 'chat'
        ? { action, text: body }
        : { action, to: p.key, ...(action === 'ignore' ? { value: true } : {}) }
    const controller = (posting = new AbortController()),
      timeout = setTimeout(() => controller.abort(), 9000)
    const before = data.place
    dirty = true
    try {
      const reply = await request('/talk', {
        method: 'POST',
        mode: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await reply.json()
      if (posting !== controller || data.place !== before) return
      if (!reply.ok || !result.ok)
        return setInfo(
          t(
            result.error === 'limit'
              ? 'talk.youVeReachedTheLimit'
              : result.error === 'unavailable'
                ? 'talk.recipientUnreachable'
                : 'talk.couldnTSend',
          ),
        )
      if (action === 'ignore') {
        muted.add(p.key)
        who = null
        if (current === 'person') open('people')
      }
      if (action === 'chat' && draft === body) {
        draft = ''
        if (current === 'write') open('chat')
      }
      setInfo(
        action === 'ignore'
          ? t('talk.ignored')
          : action === 'hello'
            ? t('talk.hello') + ' · ' + p.name
            : t('talk.messageSent'),
      )
    } catch {
      if (posting === controller) setInfo(t('talk.couldnTSend'))
    } finally {
      clearTimeout(timeout)
      if (posting === controller) {
        posting = null
        dirty = true
      }
    }
  }

  const motion = globalThis.matchMedia?.('(prefers-reduced-motion:no-preference)')
  let fade
  // The head-up board only fades. Neither texture nor geometry changes.
  function open(kind) {
    if (voice) stopVoice()
    if (ready() && motion?.matches && !locked()) {
      if (!kind && current === 'holo' && root.visible && panels.length) {
        fade = { start: now(), out: true, from: panels[0].mesh.material.opacity }
        marker.visible = false
        return
      }
      fade = kind === 'holo' && current !== 'holo' ? { start: now() } : null
    } else fade = null
    page = 0
    hot = info = ''
    current = kind
    dirty = anchor = true
    if (!kind) root.visible = false
    if (kind === 'address' || kind === 'write' || kind === 'find') {
      field = kind === 'write' ? 'chat' : 'address'
      shift = false
      alphabet = extraPage = 0
    }
  }
  function card(n) {
    if (n?.real && viewer.real.get(n.key) !== n) return setInfo(t('main.thatNodeIsAway'))
    select(n)
    open('card')
  }
  function office(r) {
    if (!r) return setInfo(t('main.noMatchForThatName'))
    choose(town.card(r), true)
    open('office')
  }
  function jump(action) {
    if (viewer.inside || locked()) return
    const before = flight.trip
    action()
    // Only the route produced by this explicit choice can take effect.
    // Step to its endpoint without playing a desktop camera animation.
    const trip = flight.trip
    if (trip && trip !== before) {
      flight.trip = null
      trip.t = 1
      flight.pos.copy(trip.curve.getPoint(1))
      town.was?.copy(flight.pos)
      trip.then?.()
    }
    open(null)
  }
  function rooms(n) {
    const parent = viewer.inside?.n === n ? viewer.inside.room.place : n?.doc
    return (parent?.children ?? []).filter(
      (c) =>
        c.tag === 'place' &&
        c.attrs.id &&
        c.attrs.show !== 'hint' &&
        (n.own || c.attrs.show !== 'me'),
    )
  }
  function useAddress() {
    const raw = address
      .trim()
      .toLowerCase()
      .replace(/^cyber:\/\//, '')
      .replace(/\/$/, '')
    const [key, id] = raw.split('/')
    const miss = () => setInfo(t('main.noMatchForThatName'))
    if (!key || raw.split('/').length > 2 || /[<>"'\\?#:]/u.test(raw)) return miss()
    if (key === 'central') {
      if (id) return office(town.byId.get(id))
      if (!viewer.inside) return jump(() => town.visit())
    }
    const names = [...viewer.real.values()].filter((n) => n.name?.toLowerCase() === key)
    const n = viewer.real.get(key) ?? (names.length === 1 ? names[0] : null)
    if (!n) return miss()
    if (id) {
      if (!rooms(n).some((r) => r.attrs.id === id)) return miss()
      viewer.enter(n, id)
      open(null)
    } else card(n)
  }
  function titles() {
    return {
      menu: t('page.title'),
      address: t('space.address'),
      card: t('main.place'),
      rooms: t('main.rooms'),
      places: t('program.placesAndNodes'),
      office: t('program.offices'),
      chat: t('talk.conversation'),
      keys: t('design.text'),
      people: t('talk.visitors'),
      person: t('talk.hello'),
      privacy: t('talk.privacy'),
      write: t('talk.message'),
      read: t('talk.inThisRoom'),
      confirm: t('town.drafts'),
    }
  }
  function model(kind) {
    const labels = titles(),
      m = {
        kind,
        title: labels[kind],
        lines: [],
        rows: [],
        strap: 'CYBERSPACE    /    ' + (kind === 'keys' ? 'ABC' : labels[kind]),
        menu: item('menu', '≡', () => open(kind === 'menu' ? 'all' : first())),
        close: item('close', '×', () => open(null)),
      }
    const row = (...values) => m.rows.push(values)
    const link = (key, label = labels[key], lit = false) => item(key, label, () => open(key), lit)
    const back = (key) => link(key, t('program.back'))
    const n = chosen()
    const away = () => setInfo(t('main.thatNodeIsAway'))
    function list(items, empty) {
      const count = Math.ceil(items.length / 3)
      const idx = Math.min(count - 1, Math.max(0, page))
      if (!items.length) {
        m.lines.push(empty)
        return
      }
      for (const entry of items.slice(idx * 3, idx * 3 + 3)) row(entry)
      if (count > 1)
        row(
          item(
            'prev',
            '‹',
            idx > 0 &&
              (() => {
                page = idx - 1
                dirty = true
              }),
          ),
          item('number', idx + 1 + ' / ' + count),
          item(
            'next',
            '›',
            idx < count - 1 &&
              (() => {
                page = idx + 1
                dirty = true
              }),
          ),
        )
    }
    function paragraph(s, limit = 30) {
      const parts = Array.from(clean(s)),
        lines = []
      while (parts.length) lines.push(parts.splice(0, limit).join(''))
      const begin = Math.min(page, Math.max(0, Math.ceil(lines.length / 5) - 1))
      m.lines = lines.slice(begin * 5, begin * 5 + 5)
      if (lines.length > 5)
        row(
          item(
            'prev',
            '‹',
            begin > 0 &&
              (() => {
                page--
                dirty = true
              }),
          ),
          item('number', begin + 1 + ' / ' + Math.ceil(lines.length / 5)),
          item(
            'next',
            '›',
            (begin + 1) * 5 < lines.length &&
              (() => {
                page++
                dirty = true
              }),
          ),
        )
    }
    switch (kind) {
      case 'holo': {
        const nav = viewer.holo.content()
        // The camera never flies without a choice in XR. A room has its own
        // origin. Leave it before choosing an outside destination.
        const action = (a) => {
          if (!a) return null
          const lockedIn = viewer.inside && !['back', 'leave', 'save'].includes(a.id)
          const run = () => {
            if (a.id === 'save') {
              a.go()
              dirty = true
              return
            }
            if (a.id === 'leave' || a.id === 'back') {
              a.go()
              open(null)
              return
            }
            if (a.id === 'home' && viewer.mine) return jump(() => viewer.visit(viewer.mine))
            jump(a.go)
          }
          return item(
            a.id,
            (a.number ? a.number + '   ' : '') + a.title,
            !a.disabled && !lockedIn && run,
          )
        }
        m.title = t('holo.name')
        m.search = item('find', t('holo.search'), () => open('find'))
        m.close = item('close', t('main.close'), () => open(null))
        m.labels = [t('holo.to'), t('holo.places'), nav.here.title]
        m.routes = nav.routes.map(action)
        m.here = nav.here
        m.fly = action(nav.here.fly)
        m.save = action(nav.save)
        m.who = nav.who
        m.leave = action(nav.leave)
        m.settings = link('menu', nav.settings.title)
        const n = Math.max(1, Math.ceil(nav.places.length / 4))
        page = Math.min(n - 1, page)
        m.list = nav.places.slice(page * 4, page * 4 + 4).map(action)
        if (!m.list.length) m.empty = t(nav.placeKnown ? 'memory.empty' : 'memory.noPlace')
        if (n > 1) {
          m.pages = page + 1 + ' / ' + n
          m.prev = item(
            'prev',
            '‹',
            page > 0 &&
              (() => {
                page--
                dirty = true
              }),
          )
          m.next = item(
            'next',
            '›',
            page + 1 < n &&
              (() => {
                page++
                dirty = true
              }),
          )
        }
        break
      }
      case 'find': {
        m.query = address || t('holo.search')
        m.keys = model('keys').rows
        m.back = link('holo', t('program.back'))
        const hits = address.trim() ? viewer.holo.search(address).slice(0, 3) : []
        const selectHit = (h) => {
          if (viewer.inside) return setInfo(t('main.exit'))
          if (h.place) jump(h.place)
          else card(h)
        }
        m.go = item(
          'go',
          t('main.enter'),
          address.trim() && (() => (hits[0]?.place ? selectHit(hits[0]) : useAddress())),
        )
        m.hits = hits.map((h, i) => item('find' + i, h.name, () => selectHit(h)))
        if (address.trim() && !hits.length) m.strap = t('main.noMatchForThatName')
        break
      }
      case 'menu': {
        m.strap = 'XR    /    ' + t('page.viewOptions')
        m.lines = [
          viewer.inside?.room.name ||
            selected()?.name ||
            viewer.state.place?.name ||
            t('page.view'),
        ]
        const hello =
          online() &&
          data.events.findLast((e) => e.kind === 'hello' && e.from !== data.self && allowed(e.from))
        if (hello) m.lines = [t('talk.hello') + ' · ' + hello.name]
        row(link('address', labels.address, true), link('places'))
        row(link('card', n?.name || labels.card), link('office'))
        row(link('people'), link('chat'))
        row(
          viewer.inside
            ? item('out', t('main.exit'), () => {
                viewer.leave()
                open(null)
              })
            : link('privacy'),
          item('exit', t('xr.end'), exit),
        )
        break
      }
      case 'places': {
        const choices = [
          item(
            'central',
            t('launch.cyberCentral'),
            !viewer.inside && (() => jump(() => town.visit())),
            true,
          ),
        ]
        for (const candidate of viewer.real.values())
          choices.push(
            item(
              'node:' + candidate.key,
              (candidate.own ? t('main.yourNode') + '  ·  ' : '') + candidate.name,
              () => card(candidate),
            ),
          )
        list(choices, t('main.nobodyHereYet'))
        row(
          link('address'),
          item('free', t('town.vacantOffice'), () => office(town.free())),
        )
        break
      }
      case 'card':
        if (n) {
          m.title = n.name || t('main.unnamed')
          m.strap = n.example ? t('main.example') : n.own ? t('main.yourNode') : t('main.hereNow')
          m.lines = [n.example ? t('main.fictionalNodeFromTheSample') : 'cyber://' + n.key]
          if (n.doc?.attrs?.line) m.lines.push(n.doc.attrs.line)
          if (n.own)
            m.lines.push(
              t(authenticated() ? 'main.yourNodeVisibleToOthers' : 'main.yourNodeVisibleOnlyTo'),
            )
          row(
            viewer.inside
              ? item('leave', t('main.exit'), () => {
                  viewer.leave()
                  open(null)
                })
              : item(
                  'visit',
                  t('main.flyThere'),
                  () =>
                    n.real && viewer.real.get(n.key) !== n ? away() : jump(() => viewer.visit(n)),
                  true,
                ),
            link('rooms'),
          )
        } else m.lines = [t('main.nobodyHereYet')]
        row(link('places'), link('address'))
        break
      case 'rooms':
        list(
          rooms(n).map((p) =>
            item('room:' + p.attrs.id, p.attrs.name || p.attrs.id, () => {
              if ((n.real && viewer.real.get(n.key) !== n) || !rooms(n).includes(p)) return away()
              viewer.enter(n, p.attrs.id)
              open(null)
            }),
          ),
          t('main.noFurtherDetails'),
        )
        row(back('card'))
        break
      case 'office': {
        const r = room() ?? town.free?.()
        if (!r) {
          m.lines = [t('main.noFurtherDetails')]
          row(link('places'))
          break
        }
        const own = r.tenant?.node && r.tenant.node === viewer.mine
        m.title = t('town.office') + r.id
        m.strap = t('launch.cyberCentral') + '    /    ' + labels.office
        m.lines = [r.tenant?.name || t('town.vacantOffice'), 'cyber://central/' + r.id]
        if (r.tenant?.example) m.lines.push(t('main.example'))
        if (!r.tenant && r.hall) m.lines.push(t('program.offices') + ' · ' + r.hall.rooms.length)
        if (
          (!r.tenant || own) &&
          viewer.mine &&
          viewer.design?.doc &&
          live.authenticated &&
          !live.guest
        ) {
          const label = t(
            own
              ? 'town.giveUpOffice'
              : viewer.design.doc.attrs.office
                ? 'town.moveHere'
                : 'town.takeThisOffice',
          )
          row(
            item(
              'reserve',
              label,
              () => {
                pending = { r, own, label, office: viewer.design.doc.attrs.office }
                open('confirm')
              },
              !own,
            ),
          )
        }
        row(
          item('visit', t('main.flyThere'), !viewer.inside && (() => jump(() => town.go(r)))),
          link('places'),
        )
        break
      }
      case 'confirm': {
        const p = pending
        m.title = t('town.office') + p.r.id
        m.lines = [p.label + '?', t('town.onlyYouCanSeeIt')]
        row(
          item('cancel', t('talk.cancel'), () => open('office')),
          item(
            'confirm',
            p.label,
            () => {
              if (
                !live.authenticated ||
                live.guest ||
                !viewer.mine ||
                viewer.design?.doc?.attrs.office !== p.office ||
                town.byId.get(p.r.id) !== p.r ||
                (p.own ? p.r.tenant?.node !== viewer.mine : !!p.r.tenant)
              )
                return away()
              if (p.own) town.leave(p.r)
              else town.take(p.r)
              open('office')
              setInfo(t('town.drafts') + ' · ' + p.r.id)
            },
            true,
          ),
        )
        break
      }
      case 'people': {
        const people = nearby()
        list(
          people.map((p) =>
            item('person:' + p.key, p.name + ' · ' + p.address, () => {
              who = p.key
              open('person')
            }),
          ),
          status(),
        )
        row(link('chat'), link('privacy'))
        break
      }
      case 'person': {
        const p = person()
        if (!p) m.lines = [t('talk.recipientUnreachable')]
        else {
          m.title = p.name
          m.lines = [p.address, t('talk.inThisRoom')]
          row(
            item('hello', t('talk.hello'), !posting && (() => send('hello', p.key)), true),
            item('ignore', t('talk.ignore'), !posting && (() => send('ignore', p.key))),
          )
        }
        row(back('people'), link('chat'))
        break
      }
      case 'privacy':
        m.lines = fresh()
          ? [
              t(
                { all: 'talk.everyone', quiet: 'talk.doNotDisturb', known: 'talk.peopleIKnow' }[
                  data.settings.mode
                ],
              ),
              t('talk.ignored') + ' · ' + data.settings.ignored.length,
            ]
          : [t('talk.private')]
        row(link('people'), link('chat'))
        break
      case 'chat': {
        const events = online()
          ? data.events
              .filter((e) => allowed(e.from))
              .slice(-30)
              .reverse()
          : []
        list(
          events.map((e) =>
            item(
              'message:' + e.id,
              e.name + ' · ' + (e.kind === 'hello' ? t('talk.hello') : e.text),
              () => {
                chatText = e.id
                open('read')
              },
            ),
          ),
          nearby().length ? t('talk.noMessages') : status(),
        )
        row(
          link('people'),
          item('compose', t('talk.message'), nearby().length && (() => open('write')), true),
        )
        break
      }
      case 'read': {
        const msg = online() && data.events.find((e) => e.id === chatText && allowed(e.from))
        if (msg) {
          m.title = msg.name
          paragraph(msg.kind === 'hello' ? t('talk.hello') : msg.text, 22)
        } else m.lines = [t('talk.noMessages')]
        row(back('chat'))
        break
      }
      case 'write':
      case 'address': {
        const write = kind === 'write'
        m.strap =
          (write ? t('talk.inThisRoom') : t('program.nameOrAddress')) +
          '    /    ' +
          Array.from(text()).length +
          ' / ' +
          (write ? 280 : 160)
        paragraph(text() || (write ? t('talk.message') : t('main.nameOrCyber')), 22)
        row(
          back(write ? 'chat' : 'menu'),
          item('clear', '⌫ ×', () => {
            update('')
            page = 0
          }),
          item(
            write ? 'send' : 'go',
            write ? t('talk.send') : t('main.enter'),
            text().trim() &&
              (write
                ? nearby().length && !posting && (() => send('chat', null, draft))
                : useAddress),
            true,
          ),
        )
        break
      }
      case 'keys': {
        m.title = field === 'address' ? t('prefs.enterAddress') : t('talk.message')
        m.strap = voice ? '●    ' + locale.toUpperCase() : 'ABC    /    123'
        const letters =
          alphabet === 1
            ? symbolRows
            : alphabet === 2
              ? extra().slice(extraPage * 3, extraPage * 3 + 3)
              : letterRows
        const write = (value) => {
          update(text() + value)
          page = Math.max(0, Math.ceil(Array.from(text()).length / 110) - 1)
        }
        for (const keys of letters)
          row(
            ...Array.from(keys, (k) => {
              const value = shift ? k.toLocaleUpperCase(locale) : k
              return item('key:' + k, value, () => write(value))
            }),
          )
        row(
          item(
            'shift',
            '⇧',
            () => {
              shift = !shift
              dirty = true
            },
            shift,
          ),
          item('numbers', alphabet === 1 ? 'ABC' : '123', () => {
            alphabet = alphabet === 1 ? 0 : 1
            dirty = true
          }),
          item('extra', alphabet === 2 ? 'ABC' : 'Åあ', () => {
            if (alphabet !== 2) {
              alphabet = 2
              extraPage = 0
            } else if ((extraPage + 1) * 3 < extra().length) extraPage++
            else alphabet = 0
            dirty = true
          }),
          item('space', '␣', () => write(' ')),
          item('delete', '⌫', () => {
            update(Array.from(text()).slice(0, -1).join(''))
            page = Math.max(0, Math.ceil(Array.from(text()).length / 110) - 1)
          }),
        )
        if (voiceFactory)
          row(item('voice', voice ? '■' : '●  ' + locale.toUpperCase(), dictate, !!voice))
        break
      }
    }
    if (info && current === kind) m.strap = info
    return m
  }

  function drawPanels(camera, previewFov) {
    if (!current) {
      root.visible = false
      return
    }
    const world = scene()
    if (root.parent !== world) {
      world.add(root)
      anchor = true
    }
    root.visible = true
    const mood = theme()
    geometry ??= new T.PlaneGeometry(1, 1)
    if (!marker) {
      marker = new T.Mesh(
        new T.RingGeometry(0.0035, 0.0058, 20),
        new T.MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          fog: false,
          toneMapped: false,
        }),
      )
      marker.renderOrder = 991
      marker.name = 'XR cursor'
      root.add(marker)
    }
    marker.material.color.fromArray(mood.writing)
    marker.visible = false
    const grid = current === 'all',
      typing = current === 'address' || current === 'write'
    if (!testing) layout = grid ? kinds : typing ? [current, 'keys'] : [current]
    const holo = current === 'holo' || current === 'find'
    let distance = grid ? 1.72 : holo ? 0.96 : DIST,
      scale = holo ? 1.25 : 1
    if (testing) {
      camera.getWorldPosition(head)
      camera.getWorldQuaternion(orient)
      distance = Math.max(2, camera.near * 1.35)
      // One 2064×2208 eye. Leave space for the eye offset as well.
      const size = 2 * distance * Math.tan((Math.min(96, previewFov ?? camera.fov) * Math.PI) / 360)
      scale = (0.86 * size * Math.min(0.92, camera.aspect)) / ((grid ? 4.25 : 1.55) * WIDTH)
    }
    if (anchor) {
      root.position.copy(head)
      root.quaternion.copy(orient)
      if (!testing) {
        const gaze = new T.Euler().setFromQuaternion(orient, 'YXZ')
        root.rotation.set(T.MathUtils.clamp(gaze.x, -0.4, 0.4), gaze.y, 0, 'YXZ')
      }
      anchor = false
    }
    for (let i = 0; i < Math.max(panels.length, layout.length); i++) {
      const board = (panels[i] ??= new Board(root, geometry, canvas()))
      if (i >= layout.length) {
        board.mesh.visible = false
        continue
      }
      const kind = layout[i],
        mesh = board.mesh
      const x = grid ? (i < 3 ? i - 1 : i < 7 ? i - 4.5 : i - 8) : 0
      const y = grid ? (i < 3 ? 1 : i < 7 ? 0 : -1) : typing ? (i === 0 ? 0.37 : -0.67) : -0.12
      mesh.scale.set(scale * WIDTH, scale * HEIGHT, 1)
      mesh.position.set(x * WIDTH * 1.055 * scale, y * HEIGHT * 1.065 * scale, -distance)
      if (!fade) mesh.material.opacity = 1
      mesh.rotation.set(!testing && typing && i === 1 ? 0.26 : 0, 0, 0)
      board.render(model(kind), mood, hot?.index === i ? hot.id : null)
    }
    root.updateMatrixWorld(true)
    dirty = false
  }

  function hit(ray) {
    if (!root.visible) return
    cast.ray.copy(ray)
    for (let i = 0; i < layout.length; i++) {
      const b = panels[i],
        h = cast.intersectObject(b.mesh, false)[0]
      if (!h) continue
      const x = h.uv.x * W,
        y = (1 - h.uv.y) * H
      const zone = b.zones.find((k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)
      return { index: i, zone, id: zone?.id, point: h.point }
    }
  }
  function hover() {
    let found
    for (const o of root.parent.children) {
      if (!o.visible || o.name !== 'XR pointer') continue
      const dir = ahead.set(0, 0, -1).applyQuaternion(o.quaternion)
      found = hit(new T.Ray(o.position, dir))
      if (found?.zone) break
    }
    marker.visible = !!found
    if (found) {
      marker.position.copy(root.worldToLocal(found.point))
      marker.quaternion.copy(panels[found.index].mesh.quaternion)
    }
    if (found?.id === hot?.id && found?.index === hot?.index) return
    for (const i of new Set([hot?.index, found?.index])) {
      const b = panels[i]
      if (b?.mesh.visible) b.render(b.model, theme(), i === found?.index ? found.id : null)
    }
    hot = found
  }
  function pick(ray) {
    if (!ready() || locked()) return false
    if (fade) return true
    const h = hit(ray)
    if (h) {
      if (current === 'all') open(layout[h.index] === 'keys' ? 'address' : layout[h.index])
      else h.zone?.go()
      return true // The panel area between buttons counts as a hit.
    }
    // A visitor hit leads to a card first. A greeting needs another choice.
    let nearest = Infinity,
      visitor
    for (const p of nearby()) {
      const other = live.others.get(p.avatar)
      if (!other?.body?.visible || other.key !== p.key) continue
      const sphere = new T.Sphere(other.body.position, Math.max(1, other.body.scale.x) * 1.25)
      const point = ray.intersectSphere(sphere, cursor)
      if (point && point.distanceTo(ray.origin) < nearest) {
        nearest = point.distanceTo(ray.origin)
        visitor = p
      }
    }
    if (visitor) {
      who = visitor.key
      open('person')
      return true
    }
    return false
  }
  function frame(time, xr) {
    if (!ready() || locked()) {
      if (voice) stopVoice()
      root.visible = false
      anchor = dirty = true
      return
    }
    const pose = xr.getViewerPose(stage.renderer.xr.getReferenceSpace())?.transform
    if (!pose) {
      root.visible = false
      return
    }
    head.copy(pose.position).applyQuaternion(flight.quat).add(flight.pos)
    orient.copy(pose.orientation).premultiply(flight.quat)
    const a = Array.from(session.inputSources ?? []).some((s) => s.gamepad?.buttons?.[4]?.pressed)
    if (a && !pressed) open(current === 'holo' ? null : first())
    pressed = a
    if (previousRoom !== viewer.inside) {
      previousRoom = viewer.inside
      draft = chatText = ''
      age = -Infinity
      open(null)
    }
    if (!current) return
    if (!anchor && (current === 'holo' || current === 'find')) {
      if (!root.position.equals(head)) {
        root.position.copy(head)
        root.updateMatrixWorld(true)
      }
    } else if (!anchor && head.distanceTo(root.position) > 0.55) {
      open(null)
      return
    }
    const next =
      theme().name +
      '/' +
      locale +
      '/' +
      !!fresh() +
      '/' +
      selected()?.key +
      '/' +
      room()?.id +
      (current === 'holo'
        ? '/' +
          viewer.state.place?.path +
          '/' +
          live.hereNow?.count +
          '/' +
          live.hereNow?.self +
          '/' +
          live.hereNow?.place
        : '')
    if (next !== stamp) {
      dirty = true
      stamp = next
    }
    if (dirty) drawPanels()
    if (fade) {
      const t = motion.matches ? Math.min(1, Math.max(0, now() - fade.start) / 150) : 1
      const material = panels[0].mesh.material
      if (t < 1) {
        material.opacity = fade.out ? fade.from * (1 - t) : t
        return
      }
      material.opacity = 1
      const out = fade.out
      fade = null
      if (out) {
        current = null
        root.visible = false
        return
      }
    }
    hover()
  }
  function visibility() {
    if (!ready()) {
      root.visible = false
      stopVoice()
      draft = chatText = ''
      open(null)
    }
  }
  function start(next) {
    end()
    session = next
    previousRoom = viewer.inside
    session.addEventListener?.('visibilitychange', visibility)
    // Share the desktop's filtered, owner-only stream. No new presence
    // heartbeat, polling loop or disclosure to a different endpoint.
    if (live.authenticated && typeof live.social === 'function') {
      previous = live.social
      wrapped = live.social = function (snapshot) {
        previous.call(this, snapshot)
        accept(snapshot)
      }
    }
    const token = serial
    Promise.resolve()
      .then(() => (token === serial ? voiceSupport() : null))
      .then((factory) => {
        if (token === serial) {
          voiceFactory = factory
          dirty = true
        }
      })
      .catch(() => {})
    open(first())
  }
  function end() {
    serial++
    session?.removeEventListener?.('visibilitychange', visibility)
    if (wrapped && live.social === wrapped) live.social = previous
    if (posting) posting.abort()
    stopVoice()
    session = wrapped = previous = voiceFactory = posting = null
    data = who = pending = previousRoom = null
    draft = address = chatText = stamp = socialStamp = ''
    age = -Infinity
    muted.clear()
    lastHello.clear()
    pressed = testing = false
    open(null)
    root.removeFromParent()
    for (const b of panels) b.dispose()
    panels.length = 0
    layout = []
    marker?.removeFromParent()
    marker?.geometry.dispose()
    marker?.material.dispose()
    geometry?.dispose()
    marker = geometry = null
  }

  // Stereo inspection on this machine only. Uses the offices of the real city and the current node,
  // with no example visitors or messages and no active actions.
  function preview(count = 10, { camera = stage.camera, fov } = {}) {
    if (session) throw Error('Leave XR before inspecting boards')
    if (!Number.isInteger(count) || count < 1 || count > 10) throw RangeError('Board count')
    end()
    testing = true
    layout = count === 1 ? [first()] : kinds.slice(0, count)
    open(count === 1 ? first() : 'all')
    drawPanels(camera, fov)
    return layout.slice()
  }
  return {
    start,
    end,
    frame,
    pick,
    open,
    preview,
    root,
    get current() {
      return current
    },
    get count() {
      return root.visible ? layout.length : 0
    },
  }
}
