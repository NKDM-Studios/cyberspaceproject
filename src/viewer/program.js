// Builds the program menu and dialogs for the current visitor or owner, used by the start and
// design views. A visible control is never treated as authorization.
import { followButton } from './follow.js'
import { avatarPanel } from './wardrobe.js'
import { namePanel } from './directory.js'
import { rosterPanel } from './roster.js'
import { uploadPanel } from './upload.js'
import { flightPanel } from './flight-panel.js'
import { beforeExternal, operatorPanel } from './operator.js'
import { bookmarks, flush, remember } from './memory.js'
import { mountFeedback } from './feedback.js'
import { personalPanel, websiteLinks } from './personal.js'
import { picker, number, t as trText } from './words.js'
// Local controls and text navigation. Node names are inserted as plain text.
const make = (tag, textContent, props) =>
  Object.assign(document.createElement(tag), { textContent }, props)
const button = (text, onclick) =>
  make('button', text, { type: 'button', className: 'line', onclick })
const post = (url, data) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
const read = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw Error(url)
  return r.json()
}
const note = (text) => make('p', text, { role: 'status' })
// One question with one or more options and a "no". Escape also means no. An option with `when`
// waits for that result; if it is false, the option is removed and `otherwise` states the reason.
// Resolves to the value of the chosen option or null.
export function choose(title, text, ways) {
  return new Promise((done) => {
    const box = make('dialog', '', { className: 'panel program question' }),
      say = (value) => {
        box.close()
        box.remove()
        done(value)
      }
    const why = note(''),
      rows = ways.map((way, i) => {
        const b = button(way.text, () => say(way.value))
        if (!i) b.className = 'main'
        if (way.when) {
          b.disabled = true
          way.when.then((ok) => {
            b.disabled = !ok
            b.hidden = !ok
            if (!ok) why.textContent = way.otherwise
          })
        }
        return b
      })
    box.append(
      make('h2', title),
      make('p', text),
      ...rows,
      why,
      button(trText('home.no'), () => say(null)),
    )
    box.oncancel = (e) => {
      e.preventDefault()
      say(null)
    }
    document.body.append(box)
    box.showModal()
  })
}
// A question with two answers. Escape means no.
export function question(title, text, yes, no = trText('home.no')) {
  return new Promise((done) => {
    const box = make('dialog', '', { className: 'panel program question' }),
      say = (value) => {
        box.close()
        box.remove()
        done(value)
      }
    const ok = button(yes, () => say(true))
    ok.className = 'main'
    box.append(
      make('h2', title),
      make('p', text),
      ok,
      button(no, () => say(false)),
    )
    box.oncancel = (e) => {
      e.preventDefault()
      say(false)
    }
    document.body.append(box)
    box.showModal()
  })
}
// Home network: whether this program joins it and whether phones and tablets may view it. Shown
// only if the program asked for it, not if it was started with a fixed answer.
function homeNet() {
  const box = make('div', ''),
    says = note(''),
    links = make('div', '')
  const flip = (text, key) => {
    const b = button(text, () => set({ [key]: b.getAttribute('aria-checked') !== 'true' }))
    b.className = 'switch'
    b.setAttribute('role', 'switch')
    return b
  }
  const home = flip(trText('home.join'), 'home'),
    guests = flip(trText('home.guests'), 'guests')
  function show({ me: { network, online, route }, nodes }) {
    const others = nodes.filter((n) => !n.own && !n.away).length
    home.hidden = guests.hidden = !network.asks
    home.setAttribute('aria-checked', String(!!network.home))
    guests.setAttribute('aria-checked', String(!!network.guests))
    guests.disabled = !network.home
    says.textContent = !network.home
      ? trText('home.off')
      : trText(online ? 'home.onVisible' : 'home.onHidden') +
        ' ' +
        (others ? trText('home.here', { v0: others }) : trText('home.nobody'))
    links.replaceChildren(
      ...(network.guests
        ? route.map((ip) => make('bdi', 'http://' + ip + ':' + location.port + '/'))
        : []),
    )
  }
  async function set(value) {
    home.disabled = guests.disabled = true
    says.textContent = '…'
    try {
      const r = await post('/network', value)
      if (!r.ok) throw 0
      await look()
      setTimeout(() => box.isConnected && look().catch(() => {}), 6000)
    } catch {
      says.textContent = trText('home.failed')
    }
    home.disabled = false
  }
  const look = () => read('/world.json').then(show)
  box.append(make('h2', trText('home.network')), home, guests, says, links)
  look().catch(() => {
    says.textContent = trText('design.yourNodeIsnTResponding')
  })
  return box
}
// Updates. The node reports null while no source is set; nothing is shown then.
function updates() {
  const box = make('div', '', { className: 'updates' }),
    says = note(''),
    news = make('p', ''),
    hint = make('p', '', { className: 'facts' }),
    rows = make('div', '')
  let run, last, timer
  says.textContent = trText('update.notNow')
  const mode = make('select', ''),
    label = make('label', trText('update.new'))
  mode.id = 'update-mode'
  // Off as delivered. Before new versions come by themselves, the owner reads what that means.
  mode.onchange = async () => {
    if (mode.value === 'auto') {
      const yes = await question(
        trText('update.autoQuestion'),
        trText('update.risk'),
        trText('update.autoYes'),
      )
      if (!yes) {
        mode.value = JSON.parse(last ?? '{}').mode ?? 'ask'
        return
      }
    }
    mode.disabled = true
    try {
      const r = await post('/updates', { action: mode.value })
      last = null
      show(await r.json())
    } finally {
      mode.disabled = false
    }
    look()
  }
  label.append(mode)
  const act = (text, action, ask) =>
    button(text, async () => {
      if (ask && !confirm(ask)) return
      for (const b of rows.children) b.disabled = true
      if (action === 'check') says.textContent = trText('update.checking')
      try {
        const r = await post('/updates', { action })
        last = null
        show(await r.json())
        if (!r.ok) says.textContent = trText('update.notNow')
      } catch {
        // The program is being replaced.
      }
      look()
    })
  const link = (key, url) => button(trText(key), () => open(url, '_blank', 'noopener,noreferrer'))
  function show(s) {
    if (!s) return
    // A different program instance answers, so load its pages.
    if (run && s.run !== run && !s.busy) return location.reload()
    run = s.run
    if (JSON.stringify(s) === last) return
    last = JSON.stringify(s)
    const offer = s.mode === 'off' ? null : s.offer,
      ways = [
        ['ask', trText('update.ask')],
        ...(s.swap ? [['auto', trText('update.auto')]] : []),
        ['off', trText('update.never')],
      ]
    if (mode.length !== ways.length)
      mode.replaceChildren(...ways.map(([value, text]) => make('option', text, { value })))
    mode.value = s.mode
    const state = !offer
      ? s.mode !== 'off' && s.seen && !s.warning && trText('update.current')
      : s.pending
        ? trText('update.waiting', { v0: offer.name })
        : trText('update.here', { v0: offer.name })
    says.textContent = s.busy
      ? trText('update.replacing')
      : s.loading !== null
        ? trText('update.loading', { v0: s.loading })
        : s.checking
          ? trText('update.checking')
          : [
              trText('update.version', { v0: s.name }),
              state,
              offer?.unfit === 'system' && trText('update.system'),
              offer?.unfit === 'program' && trText('update.byHand'),
              {
                failed: trText('update.failed', { v0: s.held }),
                back: trText('update.returned'),
                locked: trText('update.locked'),
              }[s.recovery],
              {
                old: trText('update.old'),
                space: trText('update.space'),
                doubt: trText('update.doubt'),
                unprepared: trText('update.unprepared'),
              }[s.warning],
            ]
              .filter(Boolean)
              .join(' · ')
    news.textContent = s.notes ? trText('update.news', { v0: s.notes }) : ''
    label.hidden = hint.hidden = s.busy
    hint.textContent = trText(s.mode === 'auto' ? 'update.risk' : 'update.hint')
    const loadable = offer && !s.pending && !offer.unfit && s.loading === null
    rows.replaceChildren(
      ...(s.busy
        ? []
        : [
            ...(offer && s.pending ? [act(trText('update.restart'), 'apply')] : []),
            ...(loadable && s.swap
              ? [act(trText('update.load', { v0: Math.ceil(offer.bytes / 1e6) }), 'load')]
              : []),
            ...(s.mode !== 'off' && s.loading === null
              ? [act(trText('update.check'), 'check')]
              : []),
            // Always there: fetch the newest version by hand, or first read what has changed.
            link('update.website', s.page),
            link('update.changes', s.changes),
            ...(s.back ? [act(trText('update.back'), 'back', trText('update.backQuestion'))] : []),
          ]),
    )
  }
  function look() {
    clearTimeout(timer)
    read('/updates')
      .then(
        (s) => {
          show(s)
          return !!s
        },
        () => true,
      )
      .then((on) => {
        if (on) timer = setTimeout(() => box.isConnected && look(), 2000)
      })
  }
  box.append(make('h2', trText('update.title')), says, news, rows, label, hint)
  look()
  return box
}
// Tells the owner once per version that a newer one exists.
export function tellNewer(say) {
  const look = () =>
    read('/updates')
      .then((s) => {
        const name = s?.mode !== 'off' && !s?.pending && s?.offer?.name
        if (!name || localStorage.getItem('update-told') === name) return
        localStorage.setItem('update-told', name)
        say(trText('update.notice', { v0: name }))
      })
      .catch(() => {})
  setTimeout(look, 15000)
  setInterval(look, 1800000)
}
const sheet = () => make('div', '', { className: 'program' })
// Running, language and text size.
function general(owner) {
  const panel = sheet()
  if (owner) {
    const stop = button(trText('program.stopNode'), async () => {
      if (!confirm(trText('program.stopTheNodeOnThis'))) return
      try {
        await flush()
        if (!(await post('/stop', {})).ok) throw Error()
        window.viewer?.live.close()
        const done = make('dialog', '', { className: 'panel program' })
        done.append(
          make('h2', trText('program.nodeStopped')),
          make('p', trText('program.youCanCloseThisWindow')),
        )
        done.oncancel = (e) => e.preventDefault()
        document.body.append(done)
        done.showModal()
      } catch {
        panel.append(note(trText('program.couldnTStopTheNode')))
      }
    })
    stop.id = 'shutdown'
    const symbol = button(trText('tray.show'), async () => {
      symbol.disabled = true
      try {
        const reply = await post('/tray', { shown: symbol.getAttribute('aria-checked') !== 'true' })
        if (!reply.ok) throw 0
        symbol.setAttribute('aria-checked', String((await reply.json()).shown))
      } catch {
        panel.append(note(trText('home.failed')))
      }
      symbol.disabled = false
    })
    symbol.className = 'switch'
    symbol.setAttribute('role', 'switch')
    symbol.hidden = true
    read('/tray')
      .then((s) => {
        symbol.setAttribute('aria-checked', String(s.shown))
        symbol.hidden = !s.supported
      })
      .catch(() => {})
    panel.append(note(trText('home.runsOn')), symbol, stop)
  }
  const large = button(trText('program.largerText'), () => {
    const on = document.documentElement.classList.toggle('large')
    large.setAttribute('aria-pressed', String(on))
    document
      .querySelector('#settings [aria-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'center' })
    remember({ larger: on })
  })
  large.setAttribute('aria-pressed', String(document.documentElement.classList.contains('large')))
  const language = make('label', trText('page.language'))
  language.append(picker())
  panel.append(language, large)
  return panel
}
// Meeting points outside the home network, entered by hand.
function clearVisits() {
  const box = make('div'),
    result = note('')
  const clear = button(trText('live.empty'), async () => {
    clear.disabled = true
    try {
      const answer = await post('/visit-cache', { clear: true })
      result.textContent = trText(answer.ok ? 'live.emptied' : 'home.failed')
    } catch {
      result.textContent = trText('home.failed')
    } finally {
      clear.disabled = false
    }
  })
  box.append(clear, result)
  return box
}
function meetingPoints() {
  const panel = sheet()
  const status = note('…'),
    rows = make('div', ''),
    entry = make('input', '', {
      id: 'point',
      type: 'text',
      maxLength: 512,
      placeholder: 'https://…#ed25519:…',
      autocomplete: 'off',
      spellcheck: false,
    })
  const add = button(trText('program.add'), () => change('add', entry.value.trim()))
  const label = make('label', trText('program.addressWithPublicKey'))
  label.append(entry)
  const update = button(trText('program.refresh'), refresh)
  const error = note('')
  let serial = 0
  async function refresh() {
    const current = ++serial
    try {
      const [config, far] = await Promise.all([read('/points'), read('/far')])
      if (serial !== current) return
      status.textContent = !config.points.length
        ? trText('program.offLocalNetworkOnly')
        : far.points.length
          ? trText('program.connectedToMeetingPoints')
          : trText('program.savedNoConnectionIsYour')
      rows.replaceChildren(
        ...config.points.map(({ url, key }) => {
          const row = make('div', '', { className: 'point' }),
            value = url + '#' + key
          const del = button(trText('assist.remove'), () => change('remove', value))
          del.setAttribute('aria-label', trText('program.remove') + url)
          row.append(
            make(
              'strong',
              far.points.includes(key)
                ? trText('program.connected')
                : trText('program.disconnected'),
            ),
            make('bdi', value),
            del,
          )
          return row
        }),
      )
    } catch {
      status.textContent = trText('program.canTReadTheList')
    }
  }
  async function change(action, value) {
    add.disabled = true
    error.textContent = ''
    try {
      if (action === 'add' && value && !(await beforeExternal())) return
      const r = await post('/points', { action, value })
      if (!r.ok) {
        error.textContent =
          r.status === 422
            ? trText('program.checkTheAddressAndKey')
            : trText('program.pleaseCheckTheListAgain')
        return
      }
      if (action === 'add') entry.value = ''
      await refresh()
      setTimeout(() => panel.isConnected && refresh(), 1800)
    } catch {
      error.textContent = trText('launch.yourNodeIsnTResponding')
    } finally {
      add.disabled = false
    }
  }
  entry.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      add.click()
    }
  }
  panel.append(
    status,
    rows,
    label,
    add,
    update,
    error,
    make('p', trText('program.aMeetingPointSeesYour')),
  )
  refresh()
  return panel
}
function about(owner) {
  const panel = sheet(),
    info = make('details', '')
  info.append(
    make('summary', trText('program.legalNoticeVersionAndLicences')),
    make('p', trText('program.publisher')),
  )
  if (owner) websiteLinks(info)
  info.ontoggle = async () => {
    if (!info.open || info.dataset.ready) return
    try {
      const a = await read('/about')
      if (/^https:\/\/github\.com\/[\w.\/-]+$/.test(a.source))
        info.append(
          make('a', trText('main.source') + ' · AGPL-3.0', {
            href: a.source,
            rel: 'noopener noreferrer',
            target: '_blank',
            referrerPolicy: 'no-referrer',
          }),
        )
      info.append(
        make(
          'p',
          a.version +
            ' · ' +
            trText('program.viewer') +
            a.build +
            trText('program.nodeJs') +
            a.runtime,
        ),
        make('pre', a.three),
        make('pre', a.node || trText('program.nodeJsLicenceTextMissing')),
      )
      info.dataset.ready = '1'
    } catch {
      info.append(note(trText('program.versionInformationUnavailable')))
    }
  }
  info.open = true
  panel.append(info)
  return panel
}
// The figure that others see when visiting, and the view from behind.
function figure() {
  const panel = sheet()
  panel.classList.add('figure')
  const problem = make('p', '', { role: 'status', id: 'guest-problem' })
  const guest = button(trText('avatar.guest'), async () => {
    guest.disabled = true
    problem.textContent = ''
    try {
      const value = guest.getAttribute('aria-pressed') !== 'true'
      if (!(await post('/talk', { action: 'guest', value })).ok) throw Error()
      guest.setAttribute('aria-pressed', String(value))
      if (window.viewer) window.viewer.live.guest = value
    } catch {
      problem.textContent = trText('memory.unsaved')
    } finally {
      guest.disabled = false
    }
  })
  guest.id = 'as-guest'
  guest.disabled = true
  read('/talk')
    .then((o) => {
      guest.setAttribute('aria-pressed', String(!!(o.resting ?? o.settings).guest))
      guest.disabled = false
    })
    .catch(() => {})
  avatarPanel(panel)
  followButton(panel)
  panel.append(guest, problem, make('p', trText('avatar.guestInfo')))
  return panel
}
const within =
  (...fill) =>
  () => {
    const panel = sheet()
    for (const f of fill) {
      const e = f(panel)
      if (e) panel.append(e)
    }
    return panel
  }
const opened = (make) => () => {
  const e = make()
  e.open = true
  return e
}
// Settings content beside the flight view: pages with tabs, short enough to need no scrolling.
export const parts = (owner) => ({
  me: [
    { id: 'avatar', name: () => trText('avatar.mine'), make: figure },
    { id: 'name', name: () => trText('names.label'), make: within(namePanel, operatorPanel) },
    { id: 'presences', name: () => trText('roster.title'), make: within(opened(rosterPanel)) },
    { id: 'bookmarks', name: () => trText('memory.bookmarks'), make: within(bookmarks) },
  ],
  net: [
    { id: 'home', name: () => trText('home.network'), make: within(homeNet) },
    { id: 'points', name: () => trText('program.meetingPoints'), make: meetingPoints },
    {
      id: 'sending',
      name: () => trText('settings.sending'),
      make: within(uploadPanel, flightPanel, clearVisits),
    },
  ],
  program: [
    { id: 'general', name: () => trText('settings.general'), make: () => general(owner) },
    ...(owner
      ? [
          { id: 'updates', name: () => trText('update.title'), make: within(updates) },
          { id: 'files', name: () => trText('settings.files'), make: within(personalPanel) },
          {
            id: 'feedback',
            name: () => trText('talk.feedback'),
            make: within((panel) => {
              const box = make('div', '')
              panel.append(box)
              // Selecting the tab is enough; the form needs no second click.
              mountFeedback(box).then(() => {
                const open = box.querySelector('#feedback[aria-expanded=false]')
                if (box.closest('#settings')) open?.click()
              })
            }),
          },
        ]
      : []),
    { id: 'about', name: () => trText('settings.about'), make: () => about(owner) },
  ],
})

// Without the 3D view: all sections one below the other, with headings.
export function program(owner) {
  const panel = make('div', ''),
    all = parts(owner)
  for (const sheet of owner ? [...all.net, ...all.me, ...all.program] : all.program)
    panel.append(make('h2', sheet.name()), sheet.make())
  return panel
}

const addressPattern = /^[0-9a-hjkmnp-tv-z]{4}(?:-[0-9a-hjkmnp-tv-z]{4}){3}$/
let latest = 0
export async function remote(q, owner, real, say, go) {
  const seq = ++latest
  if (!addressPattern.test(q) || !owner) return false
  try {
    if (!(await read('/far')).entered) {
      say(trText('program.unknownAddressMeetingPointsAre'), true)
      return true
    }
    if (!owner.online) {
      say(trText('program.goVisibleBeforeVisitingVia'), true)
      return true
    }
    say(trText('program.searchingYourMeetingPoints'))
    if ((await post('/find', { q })).ok) {
      for (let i = 0; i < 40 && seq === latest; i++) {
        const n = real.get(q)
        if (n?.id && n.doc) {
          go(n)
          return true
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    if (seq === latest) say(trText('program.addressCurrentlyUnreachable'), true)
  } catch {
    say(trText('program.searchInterrupted'), true)
  }
  return true
}

export function directory({ real, town, visit, openPlace, space, state }) {
  document.querySelector('#directory')?.remove()
  const dialog = make('dialog', '', {
    id: 'directory',
    className: 'panel',
    ariaLabel: trText('program.placesAndNodes'),
  })
  const done = button(trText('main.close'), () => dialog.close()),
    search = make('input', '', {
      type: 'search',
      placeholder: trText('program.nameOrAddress'),
      ariaLabel: trText('program.filterList'),
    })
  const group = make('select', '', { ariaLabel: trText('program.section') })
  for (const [value, name] of Object.entries({
    actual: trText('program.nodesAndPlaces'),
    office: trText('program.offices'),
    country: trText('program.countries'),
    example: trText('program.sampleNetwork'),
  }))
    group.add(new Option(name, value))
  const list = make('ul', ''),
    count = note('')
  let page = 0
  const back = button(trText('program.back'), () => draw(page - 1)),
    more = button(trText('program.next'), () => draw(page + 1))
  const top = make('header', '')
  top.append(make('h2', trText('program.placesAndNodes')), done)
  dialog.append(top, group, search, count, list, back, more)
  document.body.append(dialog)
  const node = (n) => [
    n.name +
      ' · ' +
      (n.example
        ? trText('main.example')
        : n.own
          ? trText('main.yourNode')
          : n.via
            ? trText('program.meetingPoint')
            : trText('program.localNetwork')) +
      ' · ' +
      n.key,
    () => visit(n),
  ]
  function draw(index = 0) {
    const q = search.value.trim().toLowerCase()
    const rows = (
      group.value === 'office'
        ? [...town.byId.values()].map((r) => [
            town.card(r).name + ' · ' + r.id,
            () => openPlace('central', r.id),
          ])
        : group.value === 'country'
          ? [...(space.states?.values() ?? [])].map((c) => [c.name, () => openPlace('land', c.id)])
          : group.value === 'example'
            ? state.example
              ? space.examples.map(node)
              : []
            : [
                [trText('launch.cyberCentral'), () => openPlace('central')],
                ...[...real.values()].map(node),
              ]
    ).filter(([text]) => text.toLowerCase().includes(q))
    page = Math.min(index, Math.max(0, Math.ceil(rows.length / 30) - 1))
    count.textContent =
      group.value === 'country' && !space.states
        ? trText('program.selectEarthFirst')
        : group.value === 'example' && !state.example
          ? trText('program.sampleNetworkOff')
          : number(rows.length) +
            ' · ' +
            number(page + 1) +
            ' / ' +
            number(Math.max(1, Math.ceil(rows.length / 30)))
    list.replaceChildren(
      ...rows.slice(page * 30, page * 30 + 30).map(([text, act]) => {
        const li = make('li', '')
        li.append(
          button(text, () => {
            dialog.close()
            act()
          }),
        )
        return li
      }),
    )
    list.scrollTop = 0
    back.disabled = !page
    more.disabled = (page + 1) * 30 >= rows.length
  }
  search.oninput = group.onchange = () => draw()
  document.querySelector('#places').onclick = () => {
    draw()
    dialog.showModal()
    search.focus()
  }
}
