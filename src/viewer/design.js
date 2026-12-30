// Design panel of the user's own node: appearance, content and description text. Changes are
// visible at once, but only to the owner until the node is made visible. All tabs edit one draft,
// stored by the program on the owner's computer; changes by an AI or another window arrive live.
// main.js creates the panel.
import { locale, t as trText } from './words.js'
import { question } from './program.js'
import { beforeExternal } from './operator.js'
import * as THREE from 'three'
import { PX } from './base.js'
import { buildNode, dispose } from './body.js'
import { Assist, el } from './assist.js'
import { galleryPicker } from './gallery.js'
import {
  parse,
  write,
  visible,
  starter,
  order,
  answer,
  STARTERS,
  ELEMENTS,
  PARTS,
  FORMS,
  EMBLEMS,
  MATERIALS,
} from './lang.mjs'

const $ = (s) => document.querySelector(s)

async function firstConnection(say) {
  if (window.viewer?.real.size !== 1) return
  let message = 'home.nobodyYet'
  try {
    const read = async (path) =>
      (await fetch(path, { cache: 'no-store', redirect: 'error' })).json()
    const [config, live] = await Promise.all([read('/points'), read('/far')])
    if (config.points?.length && live.points?.length === 0)
      message = 'program.savedNoConnectionIsYour'
  } catch {
    /* The local view remains available. */
  }
  if (window.viewer?.real.size === 1) say(trText(message))
}
const FORM = {
    get sphere() {
      return trText('design.sphere')
    },
    get cube() {
      return trText('design.cube')
    },
    get crystal() {
      return trText('design.crystal')
    },
    get pillar() {
      return trText('design.pillar')
    },
    get ring() {
      return trText('design.ring')
    },
    get wave() {
      return trText('design.wave')
    },
    get lighthouse() {
      return trText('emblem.lighthouse')
    },
    get house() {
      return trText('emblem.house')
    },
    get tree() {
      return trText('emblem.tree')
    },
    get jellyfish() {
      return trText('emblem.jellyfish')
    },
    get whale() {
      return trText('emblem.whale')
    },
    get boat() {
      return trText('emblem.boat')
    },
    get planet() {
      return trText('emblem.planet')
    },
    get balloon() {
      return trText('emblem.balloon')
    },
    get book() {
      return trText('emblem.book')
    },
    get harp() {
      return trText('emblem.harp')
    },
    get bridge() {
      return trText('emblem.bridge')
    },
    get moth() {
      return trText('emblem.moth')
    },
    get shell() {
      return trText('emblem.shell')
    },
    get hourglass() {
      return trText('emblem.hourglass')
    },
  },
  MATERIAL = {
    get glass() {
      return trText('design.glass')
    },
    get metal() {
      return trText('design.metal')
    },
    get matte() {
      return trText('design.matte')
    },
    get light() {
      return trText('design.light')
    },
  }
export const formName = (form) => FORM[form]
const TAG = {
  get service() {
    return trText('design.service')
  },
  get link() {
    return trText('design.connection')
  },
  get place() {
    return trText('design.room')
  },
  get define() {
    return trText('design.template')
  },
  get use() {
    return trText('design.templateInstance')
  },
  get group() {
    return trText('design.group')
  },
  get repeat() {
    return trText('design.array')
  },
  get ball() {
    return trText('design.sphere')
  },
  get box() {
    return trText('design.box')
  },
  get tube() {
    return trText('design.pillar')
  },
  get ring() {
    return trText('design.ring')
  },
  get line() {
    return trText('design.line')
  },
  get shape() {
    return trText('design.surface')
  },
  get swarm() {
    return trText('design.swarm')
  },
  get text() {
    return trText('design.lettering')
  },
  get image() {
    return trText('design.image')
  },
  get model() {
    return trText('design.model')
  },
  get on() {
    return trText('design.behaviour')
  },
}
Object.defineProperty(TAG, 'video', { get: () => trText('design.video') })
const ATTR = {
  get name() {
    return trText('design.name')
  },
  get to() {
    return trText('design.destination')
  },
  get color() {
    return trText('design.colour')
  },
  get color2() {
    return trText('design.light')
  },
  get material() {
    return trText('design.material')
  },
  get at() {
    return trText('design.positionXYZ')
  },
  get turn() {
    return trText('design.tiltXYZ')
  },
  get spin() {
    return trText('design.rotation')
  },
  get r() {
    return trText('design.radius')
  },
  get top() {
    return trText('design.topRadius')
  },
  get width() {
    return trText('design.widthThickness')
  },
  get arc() {
    return trText('design.arcInDegrees')
  },
  get count() {
    return trText('design.count')
  },
  get on() {
    return trText('design.layout')
  },
  get step() {
    return trText('design.stepXYZ')
  },
  get size() {
    return trText('design.size')
  },
  get scale() {
    return trText('design.scale')
  },
  get end() {
    return trText('design.endXYZ')
  },
  get bend() {
    return trText('design.bend')
  },
  get depth() {
    return trText('design.depth')
  },
  get value() {
    return trText('design.text')
  },
  get height() {
    return trText('design.height')
  },
}
const ID = Math.random().toString(36).slice(2),
  JSONS = {
    'Content-Type': 'application/json',
    get 'X-View-Language'() {
      return locale
    },
  }
const SHOWN = {
  get all() {
    return trText('design.everyone')
  },
  get hint() {
    return trText('design.hint')
  },
  get me() {
    return trText('design.justMe')
  },
}
const TONES = [
  '#ffb765',
  '#ff8a4a',
  '#d9694a',
  '#e9dcc3',
  '#7fb8c9',
  '#6f9fd0',
  '#8fc7a8',
  '#b79bd6',
]
const NEW = {
  service: () => ({ attrs: { name: trText('design.newService') } }),
  link: () => ({ attrs: { name: trText('design.newConnection') } }),
  ring: () => ({ attrs: { r: 3.4, width: 0.06, turn: [20, 0, 15] } }),
  repeat: () => ({
    attrs: { count: 16, on: 'ring', r: 3.8, spin: 0.1 },
    children: [{ tag: 'ball', attrs: { r: 0.12 }, children: [] }],
  }),
  ball: () => ({ attrs: { r: 0.4, at: [3.4, 0, 0] } }),
  box: () => ({ attrs: { size: [0.7, 0.7, 0.7], at: [-3.4, 0, 0] } }),
  line: () => ({ attrs: { end: [0, 4, 0] } }),
  swarm: () => ({ attrs: { count: 300, r: 5, size: 0.25 } }),
  text: () => ({ attrs: { value: trText('design.hello'), at: [0, 2.6, 0], height: 0.6 } }),
}

// Starter description, saved as invisible on the first start before the owner has edited anything.
const silent = () => write(starter(trText('design.myNode'), 0))

export class Design {
  constructor(on) {
    Object.assign(this, {
      on,
      me: on.me,
      active: false,
      tab: 'look',
      others: false,
      openRow: null,
      dirty: false,
    })
    if (!this.me) return
    let text = this.me.draft ?? this.me.text
    this.dirty = this.me.draft !== null
    // Earlier versions kept drafts in the browser.
    try {
      const d = localStorage.getItem('draft')
      localStorage.removeItem('draft')
      if (d && text && !this.dirty && d !== text) {
        parse(d)
        text = d
        this.push(d)
      }
    } catch {}
    try {
      this.doc = text ? parse(text, { strict: false }) : starter('', 0)
    } catch {
      this.doc = starter('', 0)
    }
    this.box = $('#studio')
    this.box.querySelector('.x').onclick = () => this.close()
    for (const b of this.box.querySelectorAll('.tabs button'))
      b.onclick = () => {
        this.tab = b.value
        this.draw()
      }
    for (const b of this.box.querySelectorAll('.distance button'))
      b.onclick = () => {
        on.onDistance(+b.value)
        this.far(b.value)
      }
    $('#others').onclick = () => {
      this.others = !this.others
      $('#others').setAttribute('aria-checked', this.others)
      on.onOthers(this.others)
    }
    this.assist = new Assist(this)
    $('#publish').onclick = () => this.save(true)
    $('#vanish').onclick = () => (this.me.online ? this.save(false) : this.save(false, true))
    this.state()
  }
  // Open, close and first start.
  room() {
    return innerWidth < 760 ? { x: 0, y: innerHeight * 0.27 } : { x: 178, y: 0 }
  }
  open(tab) {
    if (['ai', 'look', 'show', 'text'].includes(tab)) this.tab = tab
    $('#first').hidden = true
    this.far('1')
    this.active = true
    this.box.hidden = false
    $('#design').setAttribute('aria-pressed', true)
    this.draw()
    this.on.onOpen(this.room())
  }
  far(v) {
    for (const b of this.box.querySelectorAll('.distance button'))
      b.setAttribute('aria-pressed', b.value === v)
  }
  close() {
    if (!this.active) return
    if (!$('#first').hidden && this.me.text) {
      // Closed without an answer: restore the previous state.
      this.doc = parse(this.me.text, { strict: false })
      this.on.onDraft(this.doc)
    }
    this.active = this.others = false
    this.box.hidden = $('#first').hidden = true
    $('#others').setAttribute('aria-checked', false)
    $('#design').setAttribute('aria-pressed', false)
    document.body.classList.remove('starting')
    this.on.onClose()
    this.assist.pill()
  }
  get untouched() {
    return (
      !!this.me &&
      !this.me.online &&
      this.me.draft === null &&
      (this.me.text === null || this.me.text === silent())
    )
  }
  silent() {
    if (this.me.text !== null) return
    this.doc = parse(silent())
    this.on.onDraft(this.doc)
    return this.save(false, true)
  }
  first() {
    // First start: a very simple node and a name are enough to enter.
    if (this.untouched) this.doc.attrs.name = ''
    const box = $('#first'),
      name = $('#myname'),
      pick = (i) => {
        const n = this.doc.attrs.name
        this.doc = starter(n, i)
        this.on.onDraft(this.doc)
        ;[...box.querySelectorAll('.forms button')].forEach((b, j) =>
          b.setAttribute('aria-pressed', i === j),
        )
      }
    this.active = true
    box.hidden = false
    document.body.classList.add('starting')
    box.querySelector('.forms').replaceChildren(
      ...STARTERS.map((s, i) =>
        el(
          'button',
          {
            type: 'button',
            value: s.form,
            title: FORM[s.form],
            ariaLabel: FORM[s.form],
            onclick: () => pick(i),
          },
          this.thumb(s),
        ),
      ),
    )
    pick(0)
    name.oninput = () => {
      this.doc.attrs.name = name.value.slice(0, 60)
      this.on.onDraft(this.doc)
    }
    const enter = async (online) => {
      if (this.entering) return
      if (!name.value.trim() && !online) {
        this.doc.attrs.name = trText('design.myNode')
        this.on.onDraft(this.doc)
      } else if (!name.value.trim()) {
        this.on.say(trText('design.pleaseEnterAName'))
        name.focus()
        box.classList.remove('miss')
        void box.offsetWidth
        box.classList.add('miss')
        return
      }
      this.entering = true
      const done = await this.save(online, true).finally(() => {
        this.entering = false
      })
      if (done) {
        this.close()
        this.on.onSettled()
        document.querySelector('#places').focus({ preventScroll: true })
        this.on.say(online ? trText('design.youReInOthersCan') : trText('design.youReInOnlyYou'))
        if (online) setTimeout(() => firstConnection((message) => this.on.say(message)), 15000)
      }
    }
    box.onsubmit = (e) => {
      e.preventDefault()
      enter(true)
    }
    $('#quiet').onclick = () => enter(false)
    $('#wall').hidden = !!this.me.network.home || !/Windows/.test(navigator.userAgent)
    this.on.onOpen(innerWidth < 760 ? { x: 0, y: innerHeight * 0.24 } : { x: 210, y: 0 })
    if (matchMedia('(pointer: fine)').matches) name.focus()
  }
  // Drafts and publishing.
  change(redraw) {
    this.dirty = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.push(write(this.doc)), 250)
    this.on.onDraft(this.doc)
    this.state()
    if (redraw) this.draw()
  }
  push(text) {
    this.timer = 0
    return fetch('draft', {
      method: 'POST',
      headers: JSONS,
      body: JSON.stringify({ text, from: ID }),
    })
      .then((r) => r.ok && r.json())
      .then((r) => {
        if (r && !this.timer) {
          this.dirty = r.dirty
          this.state()
        }
      })
      .catch(() => {})
  }
  receive({ text, dirty, from }) {
    // Another window, or the owner's AI, changed the draft.
    if (from === ID || !text || this.timer) return
    try {
      this.doc = parse(text, { strict: false })
    } catch {
      return
    }
    this.dirty = dirty
    this.on.onDraft(this.doc)
    this.state()
    if (this.active && !this.box.hidden && this.tab !== 'ai') this.draw()
  }
  // A node must not become visible on a home connection by accident. The first start asks for
  // consent, otherwise this question does.
  async allowed() {
    if (this.me.network.home) return true
    if (
      !this.entering &&
      !(await question(
        trText('home.question'),
        trText('home.others') +
          (/Windows/.test(navigator.userAgent) ? ' ' + trText('home.firewall') : ''),
        trText('home.yes'),
      ))
    )
      return false
    const r = await fetch('network', {
      method: 'POST',
      headers: JSONS,
      body: '{"home":true}',
    }).catch(() => null)
    return !!r?.ok
  }
  async preview() {
    if (document.getElementById('public-preview')) return false
    const node = visible(this.doc),
      raw = write(this.doc),
      a = node.attrs
    const item = (tag, text, props = {}) =>
      Object.assign(document.createElement(tag), { textContent: text }, props)
    const box = item('dialog', '', { id: 'public-preview', className: 'panel' })
    box.setAttribute('aria-labelledby', 'preview-name')
    const name = item('h2', a.name || trText('presence.yours'), { id: 'preview-name', dir: 'auto' })
    box.append(item('small', trText('talk.preview')), name)
    if (a.line) box.append(item('p', a.line, { dir: 'auto' }))
    if (a.region) box.append(item('p', trText('design.region') + ' · ' + a.region.join(', ')))
    const details = item('details', '')
    details.append(item('summary', trText('main.source')), item('pre', write(node), { dir: 'ltr' }))
    box.append(item('p', trText('home.others')))
    if (this.me.reach) box.append(item('p', trText('program.aMeetingPointSeesYour')))
    box.append(details)
    const ok = item('button', trText('assist.goVisible'), { type: 'button', className: 'main' })
    const back = item('button', trText('program.back'), { type: 'button', className: 'line' })
    box.append(ok, back)
    document.body.append(box)
    this.on.onOthers(true)
    try {
      const confirmed = await new Promise((resolve) => {
        box.oncancel = (e) => {
          e.preventDefault()
          resolve(false)
        }
        ok.onclick = () => resolve(true)
        back.onclick = () => resolve(false)
        box.showModal()
        back.focus({ preventScroll: true })
      })
      return confirmed && raw === write(this.doc)
    } finally {
      box.close()
      box.remove()
      this.on.onOthers(this.others)
    }
  }
  async save(online, quiet) {
    if (online && !this.me.online) {
      try {
        if (!(await beforeExternal('publish'))) return false
      } catch {
        this.on.say(trText('home.failed'))
        return false
      }
    }
    const shown = write(this.doc)
    if (online && !this.me.online && !(await this.preview())) return false
    if (online && !(await this.allowed())) {
      this.on.say(trText('home.staysHidden'))
      return false
    }
    if (online && shown !== write(this.doc)) return false
    clearTimeout(this.timer)
    this.timer = 0
    const r = await fetch('me', {
      method: 'POST',
      headers: JSONS,
      body: JSON.stringify({ text: write(this.doc), online, from: ID }),
    }).then(
      async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }),
      () => ({ ok: false, error: trText('design.yourNodeIsnTResponding') }),
    )
    if (!r.ok) {
      this.on.say(r.error ?? trText('assist.thatDidnTWork'))
      return false
    }
    this.me = r
    this.dirty = false
    this.on.onSaved(r)
    this.state()
    if (!quiet)
      this.on.say(
        online ? trText('design.thisIsWhatOthersSee') : trText('design.youReNowInvisible'),
      )
    else if (!online && this.active && $('#first').hidden)
      this.on.say(trText('design.savedPrivately'))
    return true
  }
  state() {
    const on = this.me.online
    $('#status').textContent = on
      ? this.dirty
        ? trText('design.visibleOnlyYouCanSee')
        : trText('design.visibleToOthers')
      : this.dirty
        ? trText('design.invisibleUnsaved')
        : trText('design.invisibleOnlyYouCanSee')
    $('#status').classList.toggle('on', on)
    $('#publish').textContent = on ? trText('assist.showChanges') : trText('assist.goVisible')
    $('#publish').disabled = on && !this.dirty
    $('#vanish').textContent = on ? trText('design.goInvisible') : trText('design.savePrivately')
    $('#vanish').disabled = !on && !this.dirty
    $('#design').classList.toggle('dirty', this.dirty)
  }
  // Thumbnails of forms and materials, rendered with the same code as the scene.
  thumb(attrs) {
    const size = 112,
      c = el('canvas', { width: size, height: size }),
      r = this.on.renderer,
      t = (this.target ??= new THREE.WebGLRenderTarget(size, size, {
        samples: 4,
        type: THREE.FloatType,
      }))
    const s = (this.set ??= Object.assign(new THREE.Scene(), {
        environment: this.on.environment,
        background: null,
      })),
      cam = (this.cam ??= new THREE.PerspectiveCamera(28, 1, 1, 400))
    const b = buildNode(
      { tag: 'node', attrs: { detail: 0.5, ...attrs, size: 1 }, children: [] },
      'thumb',
      false,
    )
    for (const x of b.children) x.visible = x === b.userData.middle
    b.userData.emblem?.light(1) // The owner is here.
    s.add(b)
    cam.position.set(12, 14, 50)
    cam.lookAt(0, 0, 0)
    const old = r.getRenderTarget(),
      wide = PX.value,
      px = new Float32Array(size * size * 4)
    PX.value = size / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) // Small dots of light.
    r.setRenderTarget(t)
    r.setClearColor(0, 0)
    r.clear()
    r.render(s, cam)
    r.readRenderTargetPixels(t, 0, 0, size, size, px)
    r.setRenderTarget(old)
    PX.value = wide
    const img = new ImageData(size, size),
      tone = (v) => 255 * (1 - Math.exp(-1.35 * Math.max(0, v))) ** (1 / 2.2)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4,
          j = ((size - 1 - y) * size + x) * 4
        let m = 0
        for (let k = 0; k < 3; k++) {
          img.data[i + k] = tone(px[j + k])
          m = Math.max(m, img.data[i + k])
        }
        img.data[i + 3] = Math.min(255, Math.max(px[j + 3] * 255, m * 1.4))
      }
    c.getContext('2d').putImageData(img, 0, 0)
    s.remove(b)
    dispose(b)
    return c
  }
  // Tabs.
  draw() {
    for (const b of this.box.querySelectorAll('.tabs button'))
      b.setAttribute('aria-pressed', b.value === this.tab)
    const body = this.box.querySelector('.body'),
      top = body.scrollTop
    body.className = 'body ' + this.tab
    body.replaceChildren(...this[this.tab]())
    body.scrollTop = top
    this.assist.pill()
  }
  field(name, input, extra) {
    return el(
      'label',
      { className: 'field' },
      el('span', { textContent: name }),
      input,
      ...(extra ? [extra] : []),
    )
  }
  input(attrs, key, { tag = 'node', type = 'text', redraw = false, ...props } = {}) {
    // An input bound to one attribute, validated by its parser.
    const v = attrs[key],
      i = el('input', {
        type,
        value: Array.isArray(v) ? v.join(' ') : (v ?? ''),
        spellcheck: false,
        autocomplete: 'off',
        ...props,
      })
    i.oninput = () => {
      try {
        const t = i.value
        if (t.trim() === '') delete attrs[key]
        else attrs[key] = ELEMENTS[tag].attrs[key](t)
        i.removeAttribute('aria-invalid')
        i.title = ''
        this.change(redraw)
      } catch (e) {
        i.setAttribute('aria-invalid', true)
        i.title = String(e)
      }
    }
    return i
  }
  slide(attrs, key, min, max, step, fallback) {
    const input = el('input', { type: 'range', min, max, step, value: attrs[key] ?? fallback })
    // --at: filled share of the slider, used by ring.css.
    const fill = () => input.style.setProperty('--at', (input.value - min) / (max - min))
    input.oninput = () => {
      attrs[key] = +input.value
      fill()
      this.change()
    }
    fill()
    return input
  }
  colors(attrs, key) {
    const set = (v) => {
        attrs[key] = v
        this.change()
        draw()
        if (key === 'color') this.thumbs?.()
      },
      row = el('div', { className: 'colors' }),
      draw = () =>
        row.replaceChildren(
          ...TONES.map((c) =>
            el('button', {
              type: 'button',
              style: `--c:${c}`,
              title: c,
              ariaLabel: trText('design.colour338') + c,
              ariaPressed: String(attrs[key] === c),
              onclick: () => set(c),
            }),
          ),
          el('input', {
            type: 'color',
            value: attrs[key] ?? '#ffb765',
            title: trText('design.customColour'),
            ariaLabel: trText('design.customColour'),
            oninput: (e) => {
              attrs[key] = e.target.value
              this.change()
            },
          }),
        )
    draw()
    return row
  }
  look() {
    const a = this.doc.attrs,
      forms = el('div', { className: 'forms' }),
      emblems = el('div', { className: 'forms four' }),
      mats = el('div', { className: 'forms four' }),
      engraving = this.field(trText('design.engraving'), this.slide(a, 'detail', 0, 1, 0.05, 0.5)),
      set = (k, v) => {
        a[k] = v
        this.change()
        this.thumbs()
      }
    this.thumbs = () => {
      // Material and engraving belong to the plain forms only.
      mats.hidden = engraving.hidden = EMBLEMS.includes(a.form)
      const choice = (list) =>
        list.map((f) =>
          el(
            'button',
            {
              type: 'button',
              ariaPressed: String((a.form ?? 'sphere') === f),
              onclick: () => set('form', f),
            },
            this.thumb({ ...a, form: f }),
            el('span', { textContent: FORM[f] }),
          ),
        )
      forms.replaceChildren(...choice(FORMS.filter((f) => !EMBLEMS.includes(f))))
      emblems.replaceChildren(...choice(EMBLEMS))
      mats.replaceChildren(
        ...MATERIALS.map((m) =>
          el(
            'button',
            {
              type: 'button',
              ariaPressed: String((a.material ?? 'glass') === m),
              onclick: () => set('material', m),
            },
            this.thumb({ ...a, material: m }),
            el('span', { textContent: MATERIAL[m] }),
          ),
        ),
      )
    }
    this.thumbs()
    return [
      this.field(trText('design.name'), this.input(a, 'name', { maxLength: 60 })),
      this.field(
        trText('design.tagline'),
        this.input(a, 'line', { maxLength: 140, placeholder: trText('design.whoYouAreOrWhat') }),
      ),
      el('span', { className: 'part', textContent: trText('emblem.forms') }),
      forms,
      mats,
      el('span', { className: 'part', textContent: trText('emblem.title') }),
      emblems,
      el(
        'div',
        { className: 'field' },
        el('span', { textContent: trText('design.colour') }),
        this.colors(a, 'color'),
      ),
      el(
        'div',
        { className: 'field' },
        el('span', { textContent: trText('design.light') }),
        this.colors(a, 'color2'),
      ),
      this.field(trText('design.size'), this.slide(a, 'size', 0.5, 2, 0.05, 1)),
      engraving,
      this.field(trText('design.rotation'), this.slide(a, 'spin', -1.5, 1.5, 0.05, 0.3)),
    ]
  }
  choice(c, k, label, rows) {
    const select = el(
      'select',
      {},
      ...rows.map(([value, key]) =>
        el('option', {
          value,
          textContent: trText(key),
          selected: (c.attrs[k] ?? '') === value,
        }),
      ),
    )
    select.onchange = () => {
      if (select.value) c.attrs[k] = select.value
      else delete c.attrs[k]
      this.change()
    }
    return this.field(trText(label), select)
  }
  show() {
    const list = this.doc.children,
      who = (c) => {
        const s = el(
          'select',
          { title: trText('design.whoCanSeeThis'), ariaLabel: trText('design.whoCanSeeThis') },
          ...Object.entries(SHOWN).map(([value, textContent]) =>
            el('option', { value, textContent, selected: (c.attrs.show ?? 'all') === value }),
          ),
        )
        s.onchange = () => {
          if (s.value === 'all') delete c.attrs.show
          else c.attrs.show = s.value
          this.change()
        }
        return s
      }
    const HIDE = ['show', 'id', 'visible', 'of', 'file', 'points'],
      row = (c, siblings) => {
        const open = this.openRow === c,
          name = c.attrs.name ?? c.attrs.value ?? c.attrs.file ?? c.attrs.of ?? c.attrs.id ?? '',
          li = el(
            'li',
            { className: open ? 'open' : '' },
            el(
              'div',
              { className: 'head' },
              el(
                'button',
                {
                  type: 'button',
                  className: 'title',
                  ariaExpanded: String(open),
                  onclick: () => {
                    this.openRow = open ? null : c
                    this.draw()
                  },
                },
                el('b', { textContent: TAG[c.tag] }),
                el('span', { textContent: name }),
              ),
              ...(ELEMENTS[c.tag].attrs.show ? [who(c)] : []),
            ),
          )
        if (open) {
          const keys = Object.keys(ELEMENTS[c.tag].attrs).filter(
            (k) => !HIDE.includes(k) && (['sky', 'face'].includes(k) || ATTR[k]),
          )
          const box = el(
            'div',
            { className: 'fields' },
            ...keys.map((k) => {
              if (k === 'face')
                return this.choice(c, k, 'design.face', [
                  ['', 'design.matchNode'],
                  ['display', 'design.display'],
                  ['book', 'design.book'],
                  ['mono', 'design.mono'],
                ])
              if (k === 'sky')
                return this.choice(c, k, 'design.sky', [
                  ['', 'design.matchNode'],
                  ['space', 'design.orbit'],
                  ['cavern', 'design.cavern'],
                  ['horizon', 'design.horizon'],
                  ['sea', 'design.sea'],
                  ['stars', 'design.stars'],
                  ['planet', 'design.planet'],
                ])
              if (k === 'material' || k === 'on') {
                const s = el(
                  'select',
                  {},
                  ...['', ...(k === 'on' ? ['ring', 'ball', 'spiral', 'line'] : MATERIALS)].map(
                    (v) =>
                      el('option', {
                        value: v,
                        textContent:
                          v === ''
                            ? trText('design.matchNode')
                            : k === 'on'
                              ? {
                                  ring: trText('design.ring'),
                                  ball: trText('design.sphere'),
                                  spiral: trText('design.spiral'),
                                  line: trText('design.row'),
                                }[v]
                              : MATERIAL[v],
                        selected: (c.attrs[k] ?? '') === v,
                      }),
                  ),
                )
                s.onchange = () => {
                  if (s.value) c.attrs[k] = s.value
                  else delete c.attrs[k]
                  this.change()
                }
                return this.field(ATTR[k], s)
              }
              if (k === 'color')
                return this.field(
                  ATTR[k],
                  this.input(c.attrs, k, {
                    tag: c.tag,
                    type: 'color',
                    value: c.attrs[k] ?? this.doc.attrs.color ?? '#ffb765',
                  }),
                )
              return this.field(
                ATTR[k],
                this.input(c.attrs, k, {
                  tag: c.tag,
                  placeholder: k === 'to' ? trText('design.httpsOrCyber') : '',
                }),
              )
            }),
          )
          const inner = c.children.filter(
            (d) => PARTS.includes(d.tag) || ['service', 'link', 'place'].includes(d.tag),
          )
          if (inner.length)
            box.append(el('ul', { className: 'parts' }, ...inner.map((d) => row(d, c.children))))
          box.append(
            el('button', {
              type: 'button',
              className: 'line',
              textContent: trText('assist.remove'),
              onclick: () => {
                siblings.splice(siblings.indexOf(c), 1)
                this.openRow = null
                this.change(true)
              },
            }),
          )
          li.append(box)
        }
        return li
      }
    const add = (keys) =>
      el(
        'div',
        { className: 'add' },
        ...keys.map((t) =>
          el('button', {
            type: 'button',
            textContent: '+ ' + TAG[t],
            onclick: () => {
              const c = { tag: t, children: [], ...NEW[t]() }
              list.push(c)
              this.openRow = c
              this.change(true)
            },
          }),
        ),
      )
    const part = (title, tags, keys) => [
      el('h3', { textContent: title }),
      el('ul', { className: 'parts' }, ...list.filter((c) => tags(c.tag)).map((c) => row(c, list))),
      add(keys),
    ]
    const offer = (t) => ['service', 'link', 'place'].includes(t),
      a = this.doc.attrs
    return [
      galleryPicker(this, ID),
      ...part(trText('design.whatIShow'), offer, ['service', 'link']),
      ...part(trText('design.myElements'), (t) => !offer(t), [
        'ring',
        'repeat',
        'ball',
        'box',
        'line',
        'swarm',
        'text',
      ]),
      el('h3', { textContent: trText('design.whereMyNodeAppears') }),
      this.field(
        trText('design.domain'),
        this.input(a, 'domain', { placeholder: trText('design.none') }),
      ),
      ...this.spot(a),
    ]
  }
  // Where the node stands: over its region, in an orbit, near the moon or free. The language keeps
  // region, height and near; the choice sets what belongs together.
  spot(a) {
    const orbit = a.height >= 1 && !a.region
    let now = a.near === 'moon' ? 'moon' : orbit ? 'orbit' : a.region ? 'earth' : 'free'
    if (now === 'free' && this.askRegion) now = 'earth'
    const select = el(
      'select',
      {},
      ...[
        ['earth', trText('design.spotEarth')],
        ['orbit', trText('design.spotOrbit')],
        ['moon', trText('design.spotMoon')],
        ['free', trText('design.spotFree')],
      ].map(([value, textContent]) =>
        el('option', { value, textContent, selected: value === now }),
      ),
    )
    select.onchange = () => {
      if (a.region) this.lastRegion = a.region
      delete a.near
      delete a.region
      if (a.height >= 1) delete a.height
      if (select.value === 'moon') a.near = 'moon'
      if (select.value === 'orbit') a.height = 550
      if (select.value === 'earth' && this.lastRegion) a.region = this.lastRegion
      this.askRegion = select.value === 'earth'
      this.change(true)
    }
    const rows = [this.field(trText('design.spot'), select)]
    if (now === 'earth')
      rows.push(
        this.field(
          trText('design.region'),
          this.input(a, 'region', { placeholder: trText('design.latitudeAndLongitudeEG') }),
        ),
      )
    if (now === 'orbit')
      rows.push(this.field(trText('design.orbitKm'), this.input(a, 'height', { type: 'number' })))
    return rows
  }
  ai() {
    return this.assist.view()
  }
  text() {
    const note = el('p', { className: 'note' }),
      t = el('textarea', {
        value: write(this.doc),
        spellcheck: false,
        ariaLabel: trText('design.nodeDescription'),
      })
    t.oninput = () => {
      try {
        if (!/^\s*(<!--|<node)/.test(t.value) && answer(t.value)) t.value = answer(t.value)
        const d = parse(t.value)
        this.doc = d
        note.textContent = ''
        this.change()
      } catch (e) {
        note.textContent = e.message
      }
    }
    t.onkeydown = (e) => {
      if (e.key === 'Tab') {
        e.preventDefault()
        t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end')
        t.oninput()
      }
    }
    const help = el(
      'details',
      {},
      el('summary', { textContent: trText('design.allElements') }),
      el(
        'dl',
        {},
        ...Object.entries(ELEMENTS).flatMap(([tag, s]) => [
          el('dt', { textContent: `<${tag}>` }),
          el('dd', {
            textContent:
              Object.keys(s.attrs).join(' ') +
              (s.inside ? trText('design.canContainOtherElements') : ''),
          }),
        ]),
      ),
    )
    const wish = el('input', {
      placeholder: trText('design.aChangeYouDLike'),
      ariaLabel: trText('design.yourRequest'),
    })
    const other = el(
      'details',
      {},
      el('summary', { textContent: trText('design.useAnAIWithoutA') }),
      el('p', { className: 'note', textContent: trText('design.copyTheRequestSendIt') }),
      wish,
      el('button', {
        type: 'button',
        className: 'line',
        textContent: trText('design.copyRequest'),
        onclick: () =>
          this.on.copy(
            order(
              wish.value,
              write(this.doc),
              (this.me.files ?? []).map((f) => f.name),
            ),
            trText('design.requestCopied'),
          ),
      }),
    )
    return [t, note, other, help]
  }
}
export { visible }
