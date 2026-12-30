// Optional flight suggestions. Every leg uses the normal flight controls, so the user can leave the
// route at any time. No timer, no completion flags and no travel log.
import { t } from './words.js'
import { description, stations } from './project-places.js'
import { placeNow, putPlace } from './place.js'

export function wordsOf(n) {
  if (!n?.here) return ''
  return !n.own ? t('main.someoneIn') : n.here > 1 ? t('voyage.together') : t('voyage.here')
}
export function company(mine, lit, others) {
  if (!mine?.own || !mine.here) return ''
  if (mine.here > 1) return 'voyage.together'
  if (lit.some((n) => n !== mine && n.real && n.here > 0)) return 'voyage.shared'
  return others ? '' : 'voyage.alone'
}

const $ = (s) => document.querySelector(s)
const element = (tag, attrs = {}) => Object.assign(document.createElement(tag), attrs)

// The existing programme page owns the draft and the send button. Do not
// change any field in an existing draft or send anything from this shortcut.
async function wishes(v, say) {
  v.settings.open('program', 'feedback')
  for (let i = 0; i < 30; ++i) {
    if (!v.settings.active || v.settings.pages[v.settings.page].id !== 'program') return
    const button = $('#feedback')
    if (button) {
      if (button.getAttribute('aria-expanded') !== 'true') button.click()
      const text = $('.feedback [name="text"]'),
        topic = $('.feedback [name="topic"]')
      if (topic.value === 'bug' && !text.value && !$('.feedback [name="email"]').value) {
        topic.value = 'request'
        topic.dispatchEvent(new Event('input', { bubbles: true }))
      }
      text.focus({ preventScroll: true })
      // Other sections of the programme page finish loading later. Their
      // height changes can reset the desktop scroll area to its beginning.
      // Keep the focused field in view only while the page settles, and
      // stop immediately when the user takes over.
      const owner = text.closest('.program'),
        stop = new AbortController()
      const center = () => text.scrollIntoView({ block: 'center', behavior: 'instant' })
      const observer = new ResizeObserver(() => {
        if (document.activeElement !== text) return done()
        const r = text.getBoundingClientRect()
        if (r.bottom > innerHeight || r.top < 0) center()
      })
      function done() {
        observer.disconnect()
        stop.abort()
        clearTimeout(timer)
      }
      const timer = setTimeout(done, 2400)
      text.addEventListener('blur', done, { signal: stop.signal })
      for (const event of ['wheel', 'pointerdown', 'keydown'])
        window.addEventListener(event, done, { signal: stop.signal, capture: true, passive: true })
      observer.observe(owner)
      center()
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 70))
  }
  say(t('voyage.off'))
}

export function mountVoyage(v, { start, travel, reveal, flyProject, card, say }) {
  document.head.append(
    element('link', { rel: 'stylesheet', href: new URL('./voyage.css', import.meta.url).href }),
  )
  const strip = element('nav', { id: 'voyage', hidden: true })
  const status = element('p', { id: 'voyage-status' })
  status.setAttribute('role', 'status')
  const go = element('button', { id: 'voyage-go', type: 'button' })
  const control = (label, action) =>
    element('button', { type: 'button', textContent: label, onclick: action })
  const toggle = control('', () => {
    $('#menu').hidden = true
    $('#more').setAttribute('aria-expanded', 'false')
    show(!enabled)
    if (enabled) go.focus()
  })
  toggle.className = 'line'
  toggle.id = 'voyage-toggle'
  $('#menu').append(toggle)
  const back = control('‹', () => move(-1))
  const next = control('›', () => move(1))
  const close = control('×', () => show(false))
  const row = element('div')
  row.append(back, go, next, close)
  strip.append(status, row)
  document.body.append(strip)
  let enabled = false,
    at = 0,
    busy = false,
    previous = ''
  try {
    enabled = localStorage.getItem('cyber-show-route') === '1'
  } catch {}
  function show(value) {
    enabled = value
    try {
      if (value) localStorage.setItem('cyber-show-route', '1')
      else localStorage.removeItem('cyber-show-route')
    } catch {}
    if (!value && v.state.place?.project) v.choose(null)
    update()
  }

  function stars() {
    v.choose(null)
    if (v.space.order !== 'address') v.arrange('address', false)
    const here = v.mine.goal
    const other = v.presence.places.find((n) => n.real && !n.own && n.here > 0)
    const target = other ? here.clone().lerp(other.goal, 0.5) : here
    // Look across the line between occupied nodes, not along it. Presence
    // already draws and fades the real gold stars; never add a second one.
    const side = here.clone().set(0.2, 0.37, 1)
    if (other) side.crossVectors(here.clone().sub(target), side.set(0, 1, 0))
    if (side.lengthSq() < 0.001) side.set(0, 0.35, 1)
    const d = Math.max(1750, (here.distanceTo(target) * 2.6) / Math.min(1, v.stage.camera.aspect))
    travel(target.clone().addScaledVector(side.normalize(), d), target)
  }
  function fill(n, id) {
    const doc = description(id)
    Object.assign(n, { doc, name: doc.attrs.name, color: doc.attrs.color, stale: true })
  }
  function open(id, index) {
    v.town.arrived()
    const n = { key: 'project/' + id, goal: v.town.at.clone() }
    n.goal.x += (index - 1.5) * 630
    n.goal.y += 670
    n.goal.z += 3650
    fill(n, id)
    const place = {
      kind: 'project',
      project: n,
      station: id,
      get name() {
        return n.name
      },
      facts: () => [n.doc.attrs.line, t('town.aVirtualPlaceBuiltInto')],
      rows: () =>
        stations.flatMap((other, i) =>
          other === id
            ? []
            : [
                {
                  name: description(other).attrs.name,
                  note: t('main.flyThere'),
                  go: () => open(other, i),
                },
              ],
        ),
      actions: () => [
        { name: t('main.source'), go: () => reveal(n) },
        ...(id === 'build'
          ? [{ name: t('assist.buildWithAI'), go: () => v.design.open('ai') }]
          : []),
        ...(id === 'wishes' ? [{ name: t('talk.feedback'), go: () => wishes(v, say) }] : []),
      ],
    }
    v.choose(place)
    flyProject(n)
  }
  function earth() {
    v.arrange('earth', false)
    v.choose({
      kind: 'globe',
      name: t('space.earth'),
      rows: () => [
        { name: t('main.toCapital') + ' · Berlin', go: () => v.openPlace('city', 'de', false) },
        { name: 'Cyber Central', go: () => v.town.visit(false) },
      ],
    })
  }
  const route = [
    ['star', () => t('voyage.star'), stars],
    ['tour', () => t('town.tour') + ' · ' + t('town.oneMinute'), () => start('tour')],
    ['observatory', () => t('town.observatory'), () => v.town.open(v.town.city.program[2], false)],
    ['origin', () => description('origin').attrs.name, () => open('origin', 0)],
    ['earth', () => t('town.earthRightNow'), earth],
  ]
  function move(delta) {
    at = (at + route.length + delta) % route.length
    const [id, title] = route[at]
    go.dataset.destination = id
    go.textContent = title()
    go.title = t('main.flyThere') + ' · ' + go.textContent
    go.setAttribute('aria-label', go.title)
  }
  function update() {
    strip.hidden = !enabled
    toggle.setAttribute('aria-pressed', String(enabled))
    const blocked =
      busy || !v.mine || !!v.flight.trip || !!v.flight.ride || !!v.races || v.space.T < 1
    for (const button of [go, back, next])
      if (button.disabled !== blocked) button.disabled = blocked
    if (!enabled) return
    const key = company(v.mine, v.presence.places, v.live.others.size)
    if (key !== previous) {
      previous = key
      status.textContent = key ? t(key) : ''
      status.hidden = !key
    }
    strip.classList.toggle('samples', !!v.state.example)
  }
  function translate() {
    toggle.textContent = strip.ariaLabel = t('voyage.route')
    close.title = close.ariaLabel = t('main.close')
    back.title = back.ariaLabel = t('program.back')
    next.title = next.ariaLabel = t('program.next')
    const p = v.state.place
    if (p?.project) {
      fill(p.project, p.station)
      card()
    }
    previous = null
    move(0)
    update()
  }
  async function fly(index) {
    if (busy || !v.mine) return
    busy = true
    update()
    try {
      if (placeNow()) putPlace('', true)
      await route[index][2]()
      at = index
      move(1)
    } finally {
      busy = false
      update()
    }
  }
  go.onclick = () => {
    if (!go.disabled) fly(at)
  }
  translate()
  addEventListener('wordschange', translate)
  setInterval(update, 300)
  // The quick search lists the same destinations, so the strip starts hidden.
  const list = () =>
    route.map(([id, title], i) => ({ id: 'trip-' + id, title: title(), go: () => fly(i) }))
  return { show, list }
}
