// Settings panel: sections on an orbit, changes apply immediately while the space keeps running.
// Values and keys are kept in prefs.js, settings of the space (names, links, order) are passed in
// through space. main.js owns the panel.
import { t as trText, locale } from './words.js'
import { soundRows } from './sound.js'
import { parts } from './program.js'
import * as THREE from 'three'
import { chosen as chosenLight, choose as chooseLight } from './theme.js'
import {
  prefs,
  first,
  store,
  RANGES,
  ACTIONS,
  actionOf,
  keysFor,
  reservedHolo,
  refused,
  print,
  readLayout,
} from './prefs.js'

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children.filter((c) => c != null))
  return e
}
const n1 = (v, digits = 1) =>
    v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  times = (v) => n1(v, v < 1 ? 2 : 1) + ' ×',
  percent = (v) => Math.round(v * 100) + ' %'
const touch = matchMedia('(pointer: coarse)').matches

// Key code and width in quarter keys. The layout follows the European form, the labels follow the
// operating system.
const BOARD = [
  [
    ['Backquote'],
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => ['Digit' + n]),
    ['Minus'],
    ['Equal'],
    ['Backspace', 8],
  ],
  [
    ['Tab', 6],
    ...[...'QWERTYUIOP'].map((c) => ['Key' + c]),
    ['BracketLeft'],
    ['BracketRight', 5],
    ['Enter', 5],
  ],
  [
    ['CapsLock', 7],
    ...[...'ASDFGHJKL'].map((c) => ['Key' + c]),
    ['Semicolon'],
    ['Quote'],
    ['Backslash'],
  ],
  [
    ['ShiftLeft', 5],
    ['IntlBackslash'],
    ...[...'ZXCVBNM'].map((c) => ['Key' + c]),
    ['Comma'],
    ['Period'],
    ['Slash'],
    ['ShiftRight', 11],
  ],
  [
    ['ControlLeft', 5],
    ['MetaLeft', 5],
    ['AltLeft', 5],
    ['Space', 24],
    ['AltRight', 5],
    ['ArrowLeft'],
    ['ArrowUp'],
    ['ArrowDown'],
    ['ArrowRight'],
  ],
]

export class Settings {
  constructor({ flight, space, owner, say, themes, onPicture, onLight, onOpen, onClose }) {
    Object.assign(this, {
      flight,
      space,
      say,
      onPicture,
      onLight,
      onOpen,
      onClose,
      active: false,
      page: 0,
      listening: null,
    })
    const own = parts(owner),
      tabbed = (id, name, says = () => '') => ({
        id,
        get name() {
          return name()
        },
        get says() {
          return says()
        },
        sheets: own[id],
        sheet: 0,
      })
    this.pages = [
      ...(owner
        ? [
            tabbed('me', () => trText('presence.yours')),
            tabbed('net', () => trText('settings.network')),
          ]
        : []),
      {
        id: 'flight',
        get name() {
          return trText('settings.flight')
        },
        get says() {
          return trText('settings.changesTakeEffectImmediatelyEven')
        },
        gauge: 'attitude',
        keys: ['speed', 'boost', 'glide', 'roll', 'upright'],
        rows: () => [
          this.range('speed', trText('settings.speed'), times),
          this.range('glide', trText('settings.glide'), times),
          ...(touch
            ? []
            : [
                this.range('boost', trText('settings.speedBoostWithShift'), times),
                this.range(
                  'roll',
                  trText('settings.roll'),
                  (v) => Math.round(v) + trText('settings.perSecond'),
                ),
                this.flag('upright', trText('settings.levelOutAfterARoll')),
              ]),
        ],
      },
      {
        id: 'look',
        get name() {
          return trText('settings.lookAround')
        },
        get says() {
          return touch
            ? trText('settings.adjustTheWayYourFinger')
            : trText('settings.holdTheRightMouseButton')
        },
        keys: ['look', 'invert', 'wheel', 'wheelBack'],
        rows: () => [
          this.range(
            'look',
            touch ? trText('settings.speed') : trText('settings.mouseSpeed'),
            times,
          ),
          this.flag('invert', trText('settings.invertVerticalAxis')),
          ...(touch
            ? []
            : [
                this.range('wheel', trText('settings.scrollStep'), (v) => Math.round(v) + ' %'),
                this.flag('wheelBack', trText('settings.reverseScrolling')),
              ]),
        ],
      },
      ...(touch
        ? []
        : [
            {
              id: 'keys',
              get name() {
                return trText('settings.keys')
              },
              get says() {
                return trText('settings.chooseAnActionThenPress')
              },
              wide: true,
              keys: ['keys'],
              rows: () => this.keyboard(),
            },
          ]),
      {
        id: 'devices',
        get name() {
          return trText('settings.devices')
        },
        get says() {
          return trText('settings.gamepadsAndJoysticksIncludingThrottles')
        },
        gauge: 'sticks',
        keys: ['stick', 'dead', 'stickInvert'],
        rows: () => [
          (this.devices = el('p', { className: 'devices' })),
          this.range('stick', trText('settings.lookSpeed'), times),
          this.range('dead', trText('settings.deadZone'), (v) => Math.round(v) + ' %'),
          this.flag('stickInvert', trText('settings.invertVerticalAxis')),
        ],
      },
      {
        id: 'picture',
        get name() {
          return trText('design.image')
        },
        get says() {
          return trText('settings.automaticAdjustsImageDetailTo')
        },
        keys: ['theme', 'fov', 'glow', 'fine'],
        rows: () => [
          ...(themes
            ? [
                this.choice(trText('theme.light'), themes, chosenLight, (v) => {
                  chooseLight(v, this.onLight)
                }),
              ]
            : []),
          this.range('fov', trText('settings.fieldOfView'), (v) => Math.round(v) + '°'),
          this.range('glow', trText('settings.glow'), percent),
          this.choice(
            trText('settings.detail'),
            {
              auto: trText('settings.auto'),
              low: trText('settings.low'),
              high: trText('settings.high'),
              full: trText('settings.ultra'),
            },
            () => prefs.fine,
            (v) => {
              prefs.fine = v
              this.changed('fine')
            },
          ),
        ],
      },
      {
        id: 'space',
        get name() {
          return trText('design.room')
        },
        get says() {
          return trText('settings.chooseWhatYouSeeAnd')
        },
        rows: () => [
          this.choice(
            trText('main.layout'),
            space.orders,
            () => space.get('order'),
            (v) => space.arrange(v),
          ),
          ...Object.entries({
            names: trText('settings.names'),
            links: trText('settings.connections'),
            cities: trText('settings.cities'),
            example: trText('program.sampleNetwork'),
          }).map(([k, name]) =>
            this.toggle(
              name,
              () => space.get(k),
              () => space.toggle(k),
            ),
          ),
        ],
      },
      {
        id: 'sound',
        get name() {
          return trText('sound.name')
        },
        rows: () => soundRows(this, el, trText),
      },
      tabbed('program', () => trText('settings.program')),
    ]
    const box = (this.box = document.querySelector('#settings'))
    this.tabs = this.pages.map((p, i) =>
      el(
        'button',
        { type: 'button', role: 'tab', onclick: () => this.show(i) },
        el('i'),
        el('span', { textContent: p.name }),
      ),
    )
    this.title = el('h1')
    this.lead = el('p', { className: 'lead' })
    this.gauge = el('canvas', { width: 264, height: 264 })
    this.body = el('div', { className: 'rows' })
    this.sheets = el('div', {
      className: 'sheets',
      role: 'tablist',
      onkeydown: (e) => {
        const list = [...this.sheets.children],
          d = { ArrowRight: 1, ArrowLeft: -1 }[e.code] * (document.dir === 'rtl' ? -1 : 1)
        if (!d) return
        e.preventDefault()
        e.stopPropagation()
        const next = (list.indexOf(document.activeElement) + d + list.length) % list.length
        this.show(this.page, next)
        this.sheets.children[next].focus()
      },
    })
    this.reset = el('button', {
      type: 'button',
      className: 'line',
      textContent: trText('settings.reset'),
      onclick: () => {
        const f = first(),
          p = this.pages[this.page]
        for (const k of p.keys) prefs[k] = f[k]
        store()
        this.onPicture()
        if (p.keys.includes('theme')) chooseLight(prefs.theme, this.onLight)
        this.show(this.page)
      },
    })
    box.append(
      el(
        'nav',
        { role: 'tablist', ariaLabel: trText('settings.sections') },
        el('i', { className: 'halo' }),
        el('i', { className: 'dial' }),
        el('i', { className: 'path' }),
        ...this.tabs,
      ),
      (this.main = el(
        'div',
        { className: 'page', role: 'tabpanel' },
        el('header', {}, el('div', {}, this.title, this.lead), this.gauge),
        this.sheets,
        this.body,
        el(
          'footer',
          {},
          this.reset,
          el('button', {
            type: 'button',
            className: 'line',
            textContent: trText('settings.done'),
            onclick: () => this.close(),
          }),
        ),
      )),
    )
    box.querySelector('nav').addEventListener('keydown', (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code]
      if (d) {
        e.preventDefault()
        e.stopPropagation()
        this.show((this.page + d + this.pages.length) % this.pages.length)
        this.tabs[this.page].focus()
      }
    })
    box
      .querySelector('nav')
      .addEventListener(
        'wheel',
        (e) =>
          this.show(Math.min(this.pages.length - 1, Math.max(0, this.page + Math.sign(e.deltaY)))),
        { passive: true },
      )
    // A new key binding is captured before any other listener receives it.
    addEventListener(
      'keydown',
      (e) => {
        if (!this.listening) return
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.repeat) this.take(e.code)
      },
      true,
    )
    addEventListener('pointermove', (e) => {
      if (this.active) {
        box.style.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3))
        box.style.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3))
      }
    })
  }
  relabel() {
    this.tabs.forEach((tab, i) => {
      tab.querySelector('span').textContent = this.pages[i].name
    })
    this.reset.textContent = trText('settings.reset')
    this.box.querySelector('nav').setAttribute('aria-label', trText('settings.sections'))
    this.box.querySelector('footer button:last-child').textContent = trText('settings.done')
    if (this.active) {
      this.show(this.page)
      this.box.querySelector('[data-language]')?.focus({ preventScroll: true })
    }
  }
  // page: index or id. sheet: id of a tab on that page.
  open(page = this.page, sheet) {
    if (typeof page === 'string') page = this.pages.findIndex((p) => p.id === page)
    const tab = this.pages[page]?.sheets?.findIndex((s) => s.id === sheet)
    if (tab >= 0) this.pages[page].sheet = tab
    if (this.active) return this.show(this.pages[page] ? page : 0)
    this.active = true
    this.box.hidden = false
    readLayout().then(
      () => this.active && !this.listening && this.pages[this.page].wide && this.show(this.page),
    )
    this.show(this.pages[page] ? page : 0)
    this.flight.keys.clear()
    this.backdrop = [...document.body.children].filter(
      (e) => e !== this.box && !e.inert && !e.matches('dialog, #say, #lost, #sound-button'),
    )
    for (const e of this.backdrop) e.inert = true
    requestAnimationFrame(() => this.box.classList.add('on'))
    this.onOpen()
    this.tabs[this.page].focus({ preventScroll: true })
    const draw = () => {
      if (!this.active) return
      this.draw()
      requestAnimationFrame(draw)
    }
    draw()
  }
  close() {
    if (!this.active) return
    this.active = false
    this.listening = null
    this.box.classList.remove('on')
    document.activeElement?.blur?.()
    setTimeout(() => {
      if (!this.active) this.box.hidden = true
    }, 320)
    for (const e of this.backdrop) e.inert = false
    this.onClose()
    document.querySelector('#gear').focus({ preventScroll: true })
  }
  show(i, sheet) {
    const p = this.pages[i],
      turn = i !== this.page || sheet != null || !this.body.children.length,
      step = Math.min(7.5, 52 / (this.pages.length - 1))
    if (sheet != null) p.sheet = sheet
    this.page = i
    this.listening = null
    this.devices = null
    this.box.style.setProperty('--turn', i)
    this.tabs.forEach((t, k) => {
      t.style.setProperty('--a', `${(k - i) * step}deg`)
      t.setAttribute('aria-selected', k === i)
      t.tabIndex = k === i ? 0 : -1
      t.style.opacity = Math.max(0.8, 1 - Math.abs(k - i) * 0.13)
    })
    this.title.textContent = p.name
    this.lead.textContent = p.says
    this.lead.hidden = !p.says
    this.gauge.hidden = !p.gauge
    this.box.classList.toggle('wide', !!p.wide)
    this.reset.hidden = !p.keys
    this.box.classList.toggle('sheeted', !!p.sheets)
    this.sheets.replaceChildren(
      ...(p.sheets ?? []).map((s, k) => {
        const chosen = k === p.sheet,
          pick = () => {
            this.show(i, k)
            this.sheets.children[k].focus({ preventScroll: true })
          }
        return el('button', {
          type: 'button',
          role: 'tab',
          textContent: s.name(),
          ariaSelected: String(chosen),
          tabIndex: chosen ? 0 : -1,
          onclick: pick,
        })
      }),
    )
    this.body.replaceChildren(...(p.sheets ? [p.sheets[p.sheet].make()] : p.rows()))
    this.main.scrollTop = 0
    this.body.scrollTop = 0
    this.main.setAttribute('aria-label', p.name)
    if (turn)
      for (const [k, r] of [...this.body.children].entries()) {
        r.style.animationDelay = `${60 + k * 35}ms`
        r.classList.add('enter')
      }
    this.tabs[i].scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }
  changed(k) {
    store()
    if (['fov', 'glow', 'fine'].includes(k)) this.onPicture()
  }

  // Controls.
  range(k, name, say) {
    const [start, min, max] = RANGES[k],
      log = max / Math.max(min, 1e-6) >= 8 && min > 0,
      to = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)),
      from = (t) => (log ? min * (max / min) ** t : min + (max - min) * t)
    const out = el('output'),
      input = el('input', { type: 'range', min: 0, max: 1, step: 0.005, ariaLabel: name })
    const paint = () => {
      input.style.setProperty('--p', to(prefs[k]))
      out.textContent = say(prefs[k])
      input.setAttribute('aria-valuetext', out.textContent)
    }
    input.value = to(prefs[k])
    input.style.setProperty('--first', to(start))
    paint()
    input.oninput = () => {
      const t = +input.value
      prefs[k] = Math.abs(t - to(start)) < 0.012 ? start : from(t)
      paint()
      this.changed(k)
    } // The slider snaps to the default value.
    input.onpointerup = () => input.blur() // Return focus so that the flight keys work again.
    return el('label', { className: 'range' }, el('span', { textContent: name }), out, input)
  }
  toggle(name, get, flip) {
    const b = el(
      'button',
      { type: 'button', role: 'switch', className: 'flip' },
      el('span', { textContent: name }),
      el('i'),
    )
    const paint = () => b.setAttribute('aria-checked', !!get())
    paint()
    b.onclick = () => {
      flip()
      paint()
    }
    return b
  }
  flag(k, name) {
    return this.toggle(
      name,
      () => prefs[k],
      () => {
        prefs[k] = !prefs[k]
        this.changed(k)
      },
    )
  }
  choice(name, options, get, set) {
    const row = el(
      'div',
      { className: 'pick', role: 'group', ariaLabel: name },
      ...Object.entries(options).map(([value, textContent]) =>
        el('button', {
          type: 'button',
          value,
          textContent,
          onclick: () => {
            set(value)
            paint()
          },
        }),
      ),
    )
    const paint = () => {
      for (const b of row.children) b.setAttribute('aria-pressed', b.value === get())
    }
    paint()
    return el('div', { className: 'choose' }, el('span', { textContent: name }), row)
  }

  // Keys.
  keyboard() {
    this.actions = el(
      'div',
      { className: 'actions' },
      ...Object.entries(ACTIONS).map(([k, [name]]) => {
        const row = el(
          'div',
          {
            className: 'action',
            onpointerenter: () => this.glow(k),
            onpointerleave: () => this.glow(null),
          },
          el('button', {
            type: 'button',
            className: 'name',
            textContent: name,
            onclick: () => this.listen(k, 0),
          }),
        )
        for (const slot of [0, 1]) {
          const c = prefs.keys[k][slot]
          row.append(
            el('button', {
              type: 'button',
              className: 'slot',
              textContent: c ? print(c) : '+',
              title: c ? trText('settings.reassign') : trText('settings.secondKey'),
              ariaLabel: trText('settings.key', {
                v0: name,
                v1: slot ? trText('settings.second') : trText('settings.first'),
                v2: c ? print(c) : trText('settings.unassigned'),
              }),
              onclick: () => this.listen(k, slot),
            }),
          )
        }
        row.dataset.action = k
        return row
      }),
    )
    this.board = el(
      'div',
      { className: 'board', ariaHidden: true },
      ...BOARD.flatMap((row, y) => {
        let x = 1
        return row.map(([code, w = 4]) => {
          const action = actionOf(code),
            no = refused(code),
            b = el(
              'button',
              {
                type: 'button',
                tabIndex: -1,
                className: 'cap' + (action ? ' bound' : '') + (no ? ' no' : ''),
                title: action ? ACTIONS[action][0] : (no ?? ''),
              },
              el('b', {
                textContent: print(code).replace(trText('prefs.rightShift'), trText('prefs.shift')),
              }),
              action ? el('small', { textContent: ACTIONS[action][1] }) : null,
            )
          b.style.gridArea = `${y + 1} / ${x} / span ${code === 'Enter' ? 2 : 1} / span ${w}`
          x += w
          b.dataset.code = code
          b.onclick = () => {
            if (this.listening) this.take(code)
            else if (action) this.listen(action, Math.max(0, prefs.keys[action].indexOf(code)))
            else this.say(no ?? trText('settings.chooseAnActionAboveFirst'))
          }
          b.onpointerenter = () => action && this.glow(action)
          b.onpointerleave = () => this.glow(null)
          return b
        })
      }),
    )
    return [this.actions, this.board]
  }
  glow(action) {
    for (const e of this.box.querySelectorAll('.lit')) e.classList.remove('lit')
    if (!action) return
    this.actions.querySelector(`[data-action=${action}]`)?.classList.add('lit')
    for (const c of keysFor(action))
      this.board.querySelector(`[data-code="${c}"]`)?.classList.add('lit')
  }
  listen(action, slot) {
    this.flight.keys.clear()
    this.listening = { action, slot }
    for (const r of this.actions.children)
      r.classList.toggle('listening', r.dataset.action === action)
    this.box.classList.add('waiting')
    this.actions.querySelectorAll('.slot').forEach((s) => s.classList.remove('open'))
    const s = this.actions.querySelector(`[data-action=${action}]`).children[1 + slot]
    s.classList.add('open')
    s.textContent = '…'
    this.lead.textContent = trText('settings.pressOrClickANew', { v0: ACTIONS[action][0] })
  }
  take(code) {
    const { action, slot } = this.listening,
      keys = prefs.keys,
      done = () => {
        this.listening = null
        this.box.classList.remove('waiting')
        this.show(this.page)
      }
    if (code === 'Escape') return done()
    if (code === 'Backspace' || code === 'Delete') {
      keys[action].splice(slot, 1)
      store()
      return done()
    }
    if (action === 'holo' && reservedHolo(code)) return this.say(trText('holo.reserved'))
    const no = refused(code)
    if (no) return this.say(no)
    const old = actionOf(code)
    if (old) {
      keys[old] = keys[old].filter((c) => c !== code)
      if (old !== action)
        this.say(trText('settings.wasAssignedToAndWill', { v0: print(code), v1: ACTIONS[old][0] }))
    }
    keys[action][Math.min(slot, keys[action].length)] = code
    store()
    done()
    this.board.querySelector(`[data-code="${code}"]`)?.classList.add('new')
  }

  // Live gauges.
  draw() {
    if (this.board?.isConnected)
      for (const b of this.board.children)
        b.classList.toggle('down', this.flight.keys.has(b.dataset.code))
    const kind = this.pages[this.page].gauge
    if (!kind) return
    const css = getComputedStyle(document.documentElement),
      ink = (a = 1) => `rgb(${css.getPropertyValue('--i')} / ${a})`,
      warm = css.getPropertyValue('--warm').trim(),
      c = this.gauge.getContext('2d'),
      S = 264,
      f = this.flight,
      line = (w, color, path) => {
        c.beginPath()
        path()
        c.lineWidth = w
        c.strokeStyle = color
        c.stroke()
      }
    c.clearRect(0, 0, S, S)
    c.save()
    c.translate(S / 2, S / 2)
    c.lineCap = 'round'
    if (kind === 'attitude') {
      // Attitude and speed.
      const e = new THREE.Euler().setFromQuaternion(f.quat, 'YXZ'),
        R = 104
      line(2, ink(0.19), () => c.arc(0, 0, R, 0, 7))
      for (let i = -6; i <= 6; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 12
        line(2, i ? ink(0.33) : ink(), () => {
          c.moveTo(Math.cos(a) * (R - (i % 3 ? 6 : 12)), Math.sin(a) * (R - (i % 3 ? 6 : 12)))
          c.lineTo(Math.cos(a) * R, Math.sin(a) * R)
        })
      }
      c.save()
      c.beginPath()
      c.arc(0, 0, R - 20, 0, 7)
      c.clip()
      c.rotate(e.z)
      const y = (e.x / (Math.PI / 2)) * (R + 30),
        g = c.createLinearGradient(0, y, 0, y + 110)
      g.addColorStop(0, warm + '3c')
      g.addColorStop(1, warm + '00')
      c.fillStyle = g
      c.fillRect(-R, y, R * 2, 300)
      line(3, warm, () => {
        c.moveTo(-R, y)
        c.lineTo(R, y)
      })
      c.restore()
      c.save()
      c.rotate(e.z)
      line(4, warm, () => {
        c.moveTo(0, -R - 14)
        c.lineTo(0, -R - 5)
      })
      c.restore()
      line(3.5, ink(), () => {
        c.moveTo(-34, 0)
        c.lineTo(-12, 0)
        c.moveTo(12, 0)
        c.lineTo(34, 0)
      })
      c.beginPath()
      c.arc(0, 0, 3.5, 0, 7)
      c.fillStyle = ink()
      c.fill()
      const v = Math.min(1, Math.log10(1 + f.speed) / 5)
      line(5, '#ff6a1f', () =>
        c.arc(0, 0, R + 18, Math.PI * 0.85, Math.PI * (0.85 - 0.7 * Math.max(v, 0.001)), true),
      )
    } else {
      const pads = this.flight.pads(),
        p = pads[0],
        a = (i) => p?.axes[i] ?? 0
      const names = pads.map((q) => q.id.replace(/\s*\(.*$/, '').slice(0, 60)).join(' · '),
        text = names || trText('settings.noDeviceYetConnectOne')
      if (this.devices && this.devices.textContent !== text) this.devices.textContent = text
      for (const [x, i] of [
        [-62, 0],
        [62, 2],
      ]) {
        const R = 50,
          px = x + a(i) * (R - 8),
          py = a(i + 1) * (R - 8)
        line(2, p ? ink(0.33) : ink(0.13), () => c.arc(x, 0, R, 0, 7))
        line(1.5, ink(0.2), () => c.arc(x, 0, (R * prefs.dead) / 100, 0, 7))
        if (p)
          line(2, warm + '66', () => {
            c.moveTo(x, 0)
            c.lineTo(px, py)
          })
        c.beginPath()
        c.arc(px, py, 7, 0, 7)
        c.fillStyle = p ? warm : ink(0.25)
        c.fill()
      }
    }
    c.restore()
  }
}
