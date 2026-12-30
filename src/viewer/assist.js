// Guide the owner through connecting a personal AI and sharing references.
// The design and gallery panels open this view. The owner retains the publication decision.
import { locale, t as trText, date } from './words.js'
// The "build with AI" panel: connects the owner's AI with the node. It builds through the workshop
// (src/node/mcp.mjs); the owner adds reference images, keeps notes and decides what others see.
export const el = (tag, props = {}, ...children) => {
  const { data, ...rest } = props,
    e = Object.assign(document.createElement(tag), rest)
  if (data) Object.assign(e.dataset, data)
  e.append(...children)
  return e
}
const $ = (s) => document.querySelector(s),
  ID = Math.random().toString(36).slice(2),
  JSONS = {
    'Content-Type': 'application/json',
    get 'X-View-Language'() {
      return locale
    },
  },
  MOST = 2048,
  // What the node notes about the owner's own versions, stored in German since the first one.
  KEPT = new Map([
    ['gezeigt', 'design.visibleToOthers'],
    ['gesichert', 'design.savedPrivately'],
  ])
const button = (className, textContent, onclick) =>
  el('button', { type: 'button', className, textContent, onclick })
const since = (t) => {
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1
    ? trText('assist.justNow')
    : m < 60
      ? trText('assist.minAgo', { v0: m })
      : date(t, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}
const entry = (c) =>
  // The form that most MCP clients understand.
  JSON.stringify({ mcpServers: { cyberspace: { command: c.node, args: [c.file] } } }, null, 2)
const quoted = JSON.stringify // A JSON string is also a valid TOML string.
const codex = (c) =>
  [
    '[mcp_servers.cyberspace]',
    `command = ${quoted(c.node)}`,
    `args = [${quoted(c.file)}]`, // For ~/.codex/config.toml.
    'tool_timeout_sec = 180',
    '',
  ].join('\n')

export class Assist {
  constructor(design) {
    Object.assign(this, { design, on: design.on, state: null, by: null, building: false })
    const files = (e) => {
      if ([...(e.dataTransfer?.types ?? [])].includes('Files')) {
        e.preventDefault()
        return true
      }
      return false
    } // A file dropped anywhere is taken as reference for the AI, never opened as a page.
    addEventListener('dragover', (e) => {
      if (files(e)) {
        e.dataTransfer.dropEffect = 'copy'
        document.body.classList.add('dropping')
      }
    })
    addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) document.body.classList.remove('dropping')
    })
    addEventListener('drop', (e) => {
      document.body.classList.remove('dropping')
      if (!files(e) || !$('#first').hidden) return
      if (!design.active || design.tab !== 'ai') design.open('ai')
      this.take([...e.dataTransfer.files])
    })
    addEventListener('paste', (e) => {
      const f = [...(e.clipboardData?.files ?? [])]
      if (f.length && design.active && design.tab === 'ai') {
        e.preventDefault()
        this.take(f)
      }
    })
    $('#work').onclick = () => design.open('ai')
    this.load()
  }
  async load() {
    const s = await fetch('ai')
      .then((r) => r.ok && r.json())
      .catch(() => null)
    if (!s) return
    this.state = s
    this.pill()
    this.fill()
  }
  async post(value) {
    const s = await fetch('ai', {
      method: 'POST',
      headers: JSONS,
      body: JSON.stringify({ ...value, from: ID }),
    })
      .then((r) => r.json())
      .catch(() => null)
    if (s?.error) return this.on.say(s.error)
    if (s) {
      this.state = { ...this.state, ...s }
      this.pill()
      this.fill()
    }
  }
  // Events from the program.
  changed({ from }) {
    if (from !== ID) this.load()
  }
  work({ busy, by }) {
    // Single steps are short: the state stays "building" until 25 s pass without one.
    this.by = busy?.by ?? by
    this.building = true
    clearTimeout(this.quiet)
    this.quiet = setTimeout(() => {
      this.building = false
      this.pill()
      this.head()
    }, 25_000)
    if (this.state) {
      this.state.clients = [
        ...this.state.clients.filter((c) => c.name !== this.by),
        { name: this.by, seen: Date.now() },
      ]
    }
    this.pill()
    this.head()
  }
  pill() {
    const p = $('#work'),
      news = this.state?.proposal
    p.hidden =
      !(this.building || news) ||
      (this.design.active && this.design.tab === 'ai') ||
      !$('#first').hidden
    p.textContent = news
      ? trText('assist.hasAProposalForYou', { v0: news.by })
      : trText('assist.isBuilding', { v0: this.by ?? trText('assist.ai') })
    p.classList.toggle('busy', !news)
  }
  // Reference images for the AI. Large ones are scaled down here before they are stored.
  async take(files) {
    for (const f of files) {
      if (/\.glb$/i.test(f.name)) {
        await this.send('file', f.name, f)
        continue
      }
      let b
      try {
        b = await createImageBitmap(f)
      } catch {
        this.on.say(trText('assist.couldnTOpenChooseA', { v0: f.name }))
        continue
      }
      const k = Math.min(1, MOST / Math.max(b.width, b.height))
      let out = f
      if (k < 1 || f.size > 1.3e6 || !['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
        const c = el('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) })
        c.getContext('2d').drawImage(b, 0, 0, c.width, c.height)
        for (const q of [0.9, 0.8, 0.65]) {
          out = await new Promise((done) => c.toBlob(done, 'image/webp', q))
          if (out.size < 1.4e6) break
        }
      }
      await this.send('reference', f.name || 'vorlage.png', out)
    }
  }
  async send(to, name, data) {
    const r = await fetch(`${to}?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-View-Language': locale },
      body: data,
    })
      .then((r) => r.json())
      .catch(() => ({ error: trText('assist.thatDidnTWork') }))
    this.on.say(
      r.error ??
        (to === 'file'
          ? trText('assist.isNowInYourFiles', { v0: r.name })
          : trText('assist.isReadyAsAReference', { v0: r.name })),
    )
  }

  // The tab consists of sections that are refilled separately, so that text being typed is kept.
  view() {
    this.parts = Object.fromEntries(
      ['head', 'news', 'tray', 'diary', 'past', 'link'].map((k) => [
        k,
        el('section', { className: 'ai-' + k }),
      ]),
    )
    const t = (this.wishes = el('textarea', {
      spellcheck: false,
      rows: 5,
      ariaLabel: trText('assist.buildLog'),
      placeholder: trText('assist.forExampleWarmQuietColours'),
    }))
    t.oninput = () => {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => {
        this.timer = 0
        this.post({ wishes: t.value })
      }, 600)
    }
    this.parts.diary.append(el('h3', { textContent: trText('assist.buildLog') }), t)
    this.fill()
    return Object.values(this.parts)
  }
  fill() {
    if (!this.parts) return
    this.head()
    this.news()
    this.tray()
    this.past()
    this.link()
    if (this.state && !this.timer && document.activeElement !== this.wishes)
      this.wishes.value = this.state.wishes
  }
  head() {
    if (!this.parts) return
    const last = this.state?.clients.at(-1)
    this.parts.head.replaceChildren(
      el('h2', { textContent: trText('assist.buildWithAI') }),
      el('p', {
        className: 'facts',
        textContent: this.building
          ? trText('assist.isBuilding', { v0: this.by })
          : last
            ? trText('assist.visitedTellItWhatYou', { v0: last.name, v1: since(last.seen) })
            : trText('assist.describeYourNodeToYour'),
      }),
    )
    this.parts.head.classList.toggle('busy', !!this.building)
  }
  news() {
    const n = this.state?.proposal
    this.parts.news.hidden = !n
    if (!n) return this.parts.news.replaceChildren()
    const pictures = n.pairs.map((p) => {
      const img = el('img', { alt: '' }),
        side = (was) => {
          img.src = 'data:image/jpeg;base64,' + (was ? p.before : p.after)
          img.alt = was ? trText('assist.before') : trText('assist.after')
          for (const b of pick.children) b.setAttribute('aria-pressed', (b.value === '1') === was)
        }
      const pick = el(
        'div',
        { className: 'choice', hidden: !p.before },
        el('button', {
          type: 'button',
          value: '1',
          textContent: trText('assist.before'),
          onclick: () => side(true),
        }),
        el('button', {
          type: 'button',
          value: '',
          textContent: trText('assist.after'),
          onclick: () => side(false),
        }),
      )
      side(false)
      return el(
        'figure',
        {},
        img,
        el(
          'figcaption',
          {},
          el('span', {
            textContent: p.place
              ? trText('assist.room', { v0: p.name || p.place })
              : trText('assist.outside'),
          }),
          pick,
        ),
      )
    })
    this.parts.news.replaceChildren(
      el('h3', { textContent: trText('assist.proposalFrom', { v0: n.by }) }),
      el('p', { textContent: n.summary }),
      ...pictures,
      ...(n.old
        ? [el('p', { className: 'facts', textContent: trText('assist.thereHaveBeenMoreEdits') })]
        : []),
      el('p', {
        className: 'facts',
        textContent: trText('assist.othersWillSeeItWhen', {
          v0: this.design.me.online ? trText('assist.showChanges') : trText('assist.goVisible'),
        }),
      }),
      button('line', trText('assist.keepWorkingOnIt'), () => this.post({ dismiss: true })),
    )
  }
  tray() {
    const list = this.design.me.references ?? [],
      pick = el('input', {
        type: 'file',
        accept: 'image/*,.glb',
        multiple: true,
        hidden: true,
        onchange: () => {
          this.take([...pick.files])
          pick.value = ''
        },
      })
    const remove = (f) =>
      fetch('remove', {
        method: 'POST',
        headers: JSONS,
        body: JSON.stringify({ reference: true, name: f.name }),
      }).catch(() => {})
    const row = list.map((f) =>
      el(
        'figure',
        { title: f.name },
        el('img', { src: `reference/${encodeURIComponent(f.name)}?${f.stamp}`, alt: f.name }),
        el('button', {
          type: 'button',
          className: 'x',
          title: trText('assist.remove'),
          ariaLabel: trText('assist.remove96', { v0: f.name }),
          onclick: () => remove(f),
        }),
      ),
    )
    this.parts.tray.replaceChildren(
      el('h3', { textContent: trText('assist.referenceImages') }),
      ...(row.length ? [el('div', { className: 'tray' }, ...row)] : []),
      button('drop', trText('assist.dropAnImageHereOr'), () => pick.click()),
      pick,
      el('p', { className: 'facts', textContent: trText('assist.onlyYourAICanAccess') }),
    )
  }
  past() {
    const s = this.state,
      list = (s?.versions ?? []).slice(-8).reverse()
    this.parts.past.hidden = !list.length
    this.parts.past.replaceChildren(
      el('h3', { textContent: trText('assist.versions') }),
      el(
        'ul',
        { className: 'parts' },
        ...list.map((v) =>
          el(
            'li',
            { className: v.n === s.head ? 'now' : '' },
            el(
              'button',
              {
                type: 'button',
                disabled: v.n === s.head,
                title:
                  v.n === s.head
                    ? trText('assist.currentVersion')
                    : trText('assist.restoreThisVersion'),
                onclick: () => this.post({ back: v.n }),
              },
              el('b', {
                textContent:
                  (KEPT.has(v.note) ? trText(KEPT.get(v.note)) : v.note) ||
                  (v.by === 'owner' ? trText('assist.yourEdit') : trText('assist.edit')),
              }),
              el('span', {
                textContent: `${v.by === 'owner' ? trText('assist.you') : v.by}, ${since(v.at)}`,
              }),
            ),
          ),
        ),
      ),
    )
  }
  link() {
    const c = this.state?.connect
    if (!c) return
    const known = this.state.clients.length > 0,
      old = this.parts.link.querySelector('details'),
      text = entry(c)
    this.parts.link.style.order = known ? '' : -1
    this.parts.head.style.order = -2
    const done = trText('assist.settingsCopied'),
      title = trText(known ? 'assist.connectAnotherAI' : 'assist.connectAI')
    this.parts.link.replaceChildren(
      el(
        'details',
        { open: old ? old.open : !known },
        el('summary', { textContent: title }),
        el('p', { className: 'facts', textContent: trText('assist.addThisOnceInYour') }),
        el('pre', { textContent: text }),
        button('line', trText('assist.copySettings'), () => this.on.copy(text, done)),
        button('line', trText('assist.copyFor', { v0: 'Codex' }), () =>
          this.on.copy(codex(c), done),
        ),
      ),
    )
  }
}
