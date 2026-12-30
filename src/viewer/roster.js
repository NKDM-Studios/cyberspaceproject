// Manage the owner's private list of local presences.
// The program panel opens it. Viewing the list must not open a presence to the network.
import { t } from './words.js'
import { starter, write } from './lang.mjs'
import { presenceCard, topics } from './presence-card.mjs'
import { topicKeys, spaceKeys } from './spaces.mjs'
import { flush } from './memory.js'

const el = (tag, text = '', props = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, props)
const btn = (label, onclick) => el('button', label, { className: 'line', type: 'button', onclick })
const label = (name, field) => {
  const a = el('label', name)
  a.append(field)
  return a
}
const scopeName = (s) =>
  s === 'home' ? t('home.network') : s === 'public' ? t('roster.world') : t('roster.closed')
const title = (id) =>
  window.viewer?.spaces?.title(id) ?? (Object.hasOwn(spaceKeys, id) ? t(spaceKeys[id]) : id)
const subject = (id) => t(topicKeys[id] ?? topicKeys.other)
function select(items, name, current) {
  const box = el('select')
  for (const id of items) box.append(new Option(name(id), id, false, id === current))
  return box
}
const travelId = (row) => (row.primary ? null : row.id)

export function rosterPanel() {
  const box = el('details', '', { id: 'roster' }),
    status = el('p', '', { role: 'status' }),
    body = el('div')
  box.append(el('summary', t('roster.title')), status, body)
  let busy = false
  async function send(data) {
    if (busy) return
    busy = true
    status.textContent = ''
    body.inert = true
    try {
      if (data) await flush()
      const r = await fetch('/presences', {
        cache: 'no-store',
        mode: 'same-origin',
        redirect: 'error',
        ...(data && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }),
      })
      const result = await r.json()
      if (!r.ok) {
        status.textContent = result.error === 'offline' ? t('roster.offline') : t('home.failed')
        return
      }
      if (
        data?.action === 'travel' ||
        (data?.action === 'set' && data.id === result.entries.find((x) => x.primary)?.id)
      ) {
        location.reload()
        return
      }
      draw(result)
    } catch {
      status.textContent = t('home.failed')
    } finally {
      body.inert = false
      busy = false
    }
  }
  box.ontoggle = () => {
    if (box.open) send()
  }
  function draw({ travelling, entries, created }) {
    const who = entries.find((x) => travelId(x) === travelling)
    body.replaceChildren(
      el('strong', t('roster.as', { v0: who?.title || t('roster.anon') }), { dir: 'auto' }),
    )
    for (const entry of entries) {
      const row = el('details', '', { open: created === entry.id })
      const caption = el('summary')
      caption.append(
        el('bdi', entry.title || t('roster.anon')),
        el('small', scopeName(entry.enabled ? entry.scope : 'closed')),
      )
      row.append(caption)
      if (!entry.address) {
        body.append(row)
        continue
      }
      const choose = btn(t('roster.go', { v0: entry.title }), () => {
        if (confirm(t('roster.change'))) send({ action: 'travel', id: travelId(entry) })
      })
      choose.disabled = entry === who || !entry.running
      row.append(el('bdi', 'cyber://' + entry.address, { dir: 'ltr' }), choose)
      const scope = select(
        ['closed', 'home', 'public'],
        scopeName,
        entry.enabled ? entry.scope : 'closed',
      )
      scope.name = 'scope'
      row.append(label(t('roster.visible'), scope))
      const card = structuredClone(entry.card)
      const known = new Set([...Object.keys(topics), card.home, ...card.shows.map((s) => s.space)])
      for (const id of window.viewer?.spaces?.catalog().keys() ?? []) {
        if (presenceCard({ v: 1, home: id, topic: 'other', shows: [] })) known.add(id)
      }
      const fields = el('div')
      function edit() {
        fields.replaceChildren()
        function pairs(item, main, i) {
          const group = el('fieldset')
          const ids = [...known].filter(
            (id) =>
              (main || id !== card.home) && !card.shows.some((s) => s.space === id && s !== item),
          )
          const destination = select(ids, title, item.space)
          const topic = select(topics[item.space] ?? ['other'], subject, item.topic)
          destination.name = main ? 'home' : 'space'
          topic.name = 'topic'
          destination.onchange = () => {
            if (main) {
              card.home = destination.value
              card.topic = 'other'
              if (card.home === 'play') card.shows = []
            } else {
              item.space = destination.value
              item.topic = 'other'
            }
            edit()
          }
          topic.onchange = () => {
            if (main) card.topic = topic.value
            else item.topic = topic.value
          }
          group.append(
            label(main ? t('roster.home') : t('roster.show', { v0: i + 1 }), destination),
            label(t('talk.topic'), topic),
          )
          if (!main) {
            const room = el('input', '', {
              value: item.room ?? '',
              maxLength: 48,
              dir: 'ltr',
              pattern: '[a-zA-Z0-9_\\-]{1,48}',
            })
            room.oninput = () => {
              if (room.value) item.room = room.value
              else delete item.room
            }
            group.append(
              label(t('design.room'), room),
              btn(t('assist.remove'), () => {
                card.shows.splice(i, 1)
                edit()
              }),
            )
          }
          fields.append(group)
        }
        pairs({ space: card.home, topic: card.topic }, true)
        card.shows.forEach((s, i) => pairs(s, false, i))
        const next = [...known].find(
          (id) => id !== card.home && !card.shows.some((s) => s.space === id),
        )
        if (card.home !== 'play' && card.shows.length < 3 && next)
          fields.append(
            btn('+ ' + t('roster.show', { v0: card.shows.length + 1 }), () => {
              card.shows.push({ space: next, topic: 'other' })
              edit()
            }),
          )
      }
      edit()
      const preview = el('section')
      const apply = btn(t('personal.apply'), () => {
        if (!presenceCard(card, { strict: true })) {
          for (const input of fields.querySelectorAll('input')) if (!input.reportValidity()) return
          status.textContent = t('home.failed')
          return
        }
        const data = {
          action: 'set',
          id: entry.id,
          scope: scope.value,
          enabled: scope.value !== 'closed',
          card,
        }
        const save = () => {
          if (entry.primary && !confirm(t('roster.change'))) return
          send(data)
        }
        if (!data.enabled) return save()
        preview.replaceChildren(
          el('strong', t('roster.preview')),
          el('bdi', entry.title),
          el('bdi', 'cyber://' + entry.address, { dir: 'ltr' }),
          el('p', scopeName(data.scope)),
          el('p', title(card.home) + ' · ' + subject(card.topic)),
          ...card.shows.map((s) =>
            el('p', title(s.space) + ' · ' + subject(s.topic) + (s.room ? ' · ' + s.room : '')),
          ),
          btn(t('home.yes'), save),
          btn(t('talk.cancel'), () => preview.replaceChildren()),
        )
        preview.querySelector('button').focus()
      })
      row.addEventListener('input', () => preview.replaceChildren())
      fields.addEventListener('click', (e) => {
        if (e.target.closest('button')) preview.replaceChildren()
      })
      row.append(fields, el('small', t('roster.limit')), apply, preview)
      body.append(row)
    }
    if (entries.length < 8 && entries.some((e) => e.address)) {
      const name = el('input', '', {
        maxLength: 40,
        dir: 'auto',
        autocomplete: 'off',
        name: 'new-title',
      })
      const add = btn(t('roster.new'), () => {
        if (name.value.trim()) send({ action: 'create', text: write(starter(name.value.trim())) })
      })
      body.append(label(t('design.name'), name), add)
    }
  }
  return box
}
