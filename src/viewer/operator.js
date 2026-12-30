// Display operator information and prompt before a node opens to visitors.
// The design and main views use this panel. Keep private edits out of the public card.
import { t } from './words.js'
import { parse } from './lang.mjs'
import { operatorOf, operatorLimits, operatorValues, completeOperator } from './operator-model.mjs'

const el = (tag, textContent, props) =>
  Object.assign(document.createElement(tag), { textContent }, props)
const button = (text, onclick) => el('button', text, { type: 'button', className: 'line', onclick })
const current = new WeakMap()
function details(attrs, anchor) {
  const box = el('dialog', '', {
    id: 'operator-dialog',
    className: 'panel program operator-dialog',
  })
  const h = el('h2', t('operator.title'), { id: 'operator-title' })
  box.setAttribute('aria-labelledby', h.id)
  box.append(h)
  const rows = [
    [t('operator.name'), attrs.name],
    [t('operator.address'), attrs.address],
    [t('operator.contact'), attrs.contact],
    [t('operator.text'), attrs.text],
  ]
  for (const [label, value] of rows)
    if (value) box.append(el('h3', label), el('p', value, { dir: 'auto' }))
  if (attrs.href) {
    box.append(
      el('h3', t('operator.href')),
      el('a', attrs.href, {
        href: attrs.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        referrerPolicy: 'no-referrer',
        dir: 'ltr',
      }),
    )
  }
  box.append(button(t('main.close'), () => box.close()))
  document.body.append(box)
  // Hide a withdrawn disclosure and forget the contents even if the
  // visitor leaves the dialog open when the host goes offline.
  const owner = current.get(anchor),
    id = anchor.id
  const watch = setInterval(() => {
    const active = document.getElementById(id),
      next = current.get(active)
    if (
      !next ||
      owner.key !== next.key ||
      owner.value !== next.value ||
      active.closest('[hidden]') ||
      document.getElementById('lost')?.hidden === false
    )
      box.close()
  }, 300)
  box.onclose = () => {
    clearInterval(watch)
    box.replaceChildren()
    box.remove()
  }
  box.showModal()
}
export function operatorCard(foot, n, doc, guest = false) {
  const id = guest ? 'guest-operator' : 'operator-card'
  if (guest) foot.querySelector('#' + id)?.remove()
  else document.getElementById('operator-room')?.remove()
  let attrs
  try {
    attrs = operatorOf(n.own ? n.publishedText && parse(n.publishedText, { strict: false }) : doc)
  } catch {
    return
  }
  if (!attrs) return
  const build = (id) => {
    const b = button(t('operator.title'), () => details(attrs, b))
    b.id = id
    current.set(b, { key: n.id ?? n.key, value: JSON.stringify(attrs) })
    return b
  }
  foot.append(build(id))
  if (!guest && document.body.classList.contains('inside')) {
    const b = build('operator-room')
    b.classList.add('panel')
    document.getElementById('card')?.after(b)
  }
}

// Use a dedicated owner-only endpoint. These settings never pass through
// the workshop, browser storage, the node's name, or the meeting point list.
async function profile(input) {
  const res = await fetch('/operator', {
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    ...(input && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
  })
  const value = await res.json()
  if (!res.ok) throw Error(value.error === 'required' ? 'operator.required' : 'operator.invalid')
  return value
}
let activeEditor
function edit(config) {
  return new Promise((resolve) => {
    const box = el('dialog', '', {
      id: 'operator-editor',
      className: 'panel program operator-dialog operator-fields',
    })
    const heading = el('h2', t('operator.title'), { id: 'operator-heading' })
    box.setAttribute('aria-labelledby', heading.id)
    const group = el('fieldset', ''),
      fields = el('div', ''),
      controls = {}
    const message = el('p', config.failed ? t('operator.invalid') : '', { role: 'status' })
    const save = button(t('operator.save'), submit),
      cancel = button(t('talk.cancel'), () => box.close())
    save.id = 'operator-save'
    let scope = config.scope ?? (config.source ? 'source' : null),
      busy = false,
      saved = false
    group.append(el('legend', t('operator.question')))
    function choose(key, label) {
      const radio = el('input', '', {
        type: 'radio',
        name: 'operator-scope',
        id: 'operator-' + key,
        checked: scope === key,
        value: key,
        disabled: key === 'private' && config.required,
      })
      const row = el('label', '')
      row.append(radio, el('span', label))
      group.append(row)
      radio.onchange = () => {
        scope = key
        message.textContent = ''
        draw()
      }
    }
    choose('private', t('operator.private'))
    choose('project', t('operator.project'))
    if (config.source) choose('source', t('operator.source'))
    for (const [key, label] of [
      ['name', t('operator.name')],
      ['address', t('operator.address')],
      ['contact', t('operator.contact')],
      ['text', t('operator.text')],
      ['href', t('operator.href')],
    ]) {
      const rows = { address: 3, contact: 2, text: 5 }[key]
      const field = el(rows ? 'textarea' : 'input', '', {
        id: 'operator-' + key,
        value: config.details[key] ?? '',
        maxLength: operatorLimits[key],
        dir: key === 'href' ? 'ltr' : 'auto',
        autocomplete: 'off',
        spellcheck: false,
        ...(rows ? { rows } : { type: key === 'href' ? 'url' : 'text' }),
      })
      const row = el('label', label)
      row.append(field)
      fields.append(row)
      controls[key] = field
    }
    function draw() {
      fields.hidden = scope !== 'project'
      group.disabled = busy
      cancel.disabled = busy
      save.disabled = busy || !scope
      for (const field of Object.values(controls)) field.disabled = busy
    }
    async function submit() {
      if (busy || !scope) return
      busy = true
      draw()
      try {
        const details =
          scope === 'project'
            ? operatorValues(
                Object.fromEntries(
                  Object.entries(controls).map(([field, input]) => [field, input.value]),
                ),
              )
            : {}
        if (config.required && scope !== 'source' && !completeOperator(details))
          throw Error('operator.required')
        await profile({ scope, details })
        saved = true
        box.close()
      } catch (error) {
        message.textContent =
          error.message === 'operator.required'
            ? t('operator.required')
            : error.message === 'operator.invalid'
              ? t('operator.invalid')
              : t('home.failed')
        busy = false
        draw()
      }
    }
    box.append(heading, group, el('p', t('operator.notice')), fields, message, save, cancel)
    box.oncancel = (e) => {
      if (busy) e.preventDefault()
    }
    box.onclose = () => {
      for (const field of Object.values(controls)) field.value = ''
      box.replaceChildren()
      box.remove()
      resolve(saved)
    }
    document.body.append(box)
    draw()
    box.showModal()
  })
}
async function prompt(mode) {
  const config = await profile()
  if (mode === 'publish' && !config.external) return true
  if (mode !== 'settings' && config.scope && !config.failed) return true
  if (!activeEditor)
    activeEditor = edit(config).finally(() => {
      activeEditor = null
    })
  return activeEditor
}
export const beforeExternal = (mode = 'add') => prompt(mode)
export function operatorPanel(parent) {
  const note = el('p', '', { role: 'status' })
  const open = button(t('operator.title'), async () => {
    note.textContent = ''
    open.disabled = true
    try {
      if (await prompt('settings')) note.textContent = t('operator.saved')
    } catch {
      note.textContent = t('home.failed')
    } finally {
      open.disabled = false
    }
  })
  open.id = 'operator-settings'
  parent.append(open, note)
}
