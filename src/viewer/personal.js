// Panel visible only to the local owner. No path, backup password or node information is sent to
// the website. A legal page opens only on an explicit user action.
import { t, locale, number } from './words.js'
import { flush } from './memory.js'

const make = (tag, text = '', props = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, props)
const button = (text, onclick, id = '') =>
  make('button', text, { type: 'button', onclick, id, className: 'line' })
const path = (value) => make('bdi', value, { dir: 'ltr' })
const title = 'Cyberspace Project'
async function request(data = null, size = false) {
  const r = await fetch('/personal', {
    method: data ? 'POST' : 'GET',
    cache: 'no-store',
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      'X-View-Language': locale,
      ...(size ? { 'X-Personal-Size': '1' } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  })
  if (!r.ok) throw Error('personal')
  return r.json()
}
export async function websiteLinks(info) {
  try {
    const { site } = await request()
    if (!site || !site.startsWith('https://') || new URL(site).origin !== site) return
    for (const [text, where] of [
      [t('personal.legal'), locale === 'de' ? '/de/impressum/' : '/legal/'],
      [t('personal.privacy'), locale === 'de' ? '/de/datenschutz/' : '/privacy/'],
    ])
      info.append(
        make('a', text, {
          href: site + where,
          rel: 'noopener noreferrer',
          target: '_blank',
          referrerPolicy: 'no-referrer',
        }),
      )
  } catch {}
}
function dialog(name) {
  const box = make('dialog', '', { className: 'panel program question personal-dialog' })
  box.append(make('h2', name))
  document.body.append(box)
  box.addEventListener('close', () => box.remove(), { once: true })
  return box
}
function choice(box, name, checked) {
  const field = make('input', '', { type: 'checkbox', checked })
  const label = make('label', '', { className: 'personal-choice' })
  label.append(field, make('span', name))
  box.append(label)
  return field
}
function input(box, labelText, password = false) {
  const field = make('input', '', {
    type: password ? 'password' : 'text',
    autocomplete: password ? 'new-password' : 'off',
    maxLength: 200,
    spellcheck: false,
    dir: 'auto',
  })
  const label = make('label', labelText)
  label.append(field)
  box.append(label)
  return field
}
function controls(box, text, submit, cancel = () => box.close(), cancelLabel = t('talk.cancel')) {
  const error = make('p', '', { role: 'alert' })
  const run = (fn) => async () => {
    if (box.inert) return
    error.textContent = ''
    box.inert = true
    try {
      await fn()
    } catch {
      error.textContent = t('personal.failed')
    } finally {
      box.inert = false
    }
  }
  const action = button(text, run(submit)),
    back = button(cancelLabel, run(cancel))
  action.className = 'main'
  box.append(error, action, back)
  box.oncancel = (e) => {
    e.preventDefault()
    back.click()
  }
  box.showModal()
  back.focus()
  return action
}
function setup(s, update, first = false) {
  const box = dialog(s.installed ? t('personal.options') : t('personal.question'))
  if (!s.installed) box.append(make('p', t('personal.explain')), path(s.dir))
  const desktop = choice(box, t('personal.desktop'), s.installed && s.desktop)
  const startup = choice(box, t('personal.startup'), s.installed && s.startup)
  controls(
    box,
    s.installed ? t('personal.apply') : t('personal.install'),
    async () => {
      await flush()
      const result = await request({
        action: s.installed ? 'options' : 'install',
        token: s.token,
        desktop: desktop.checked,
        startup: startup.checked,
        confirm: true,
      })
      box.close()
      update(result)
    },
    async () => {
      if (first) await request({ action: 'keep', token: s.token })
      box.close()
    },
    first ? t('personal.keep') : t('talk.cancel'),
  )
}
async function end(s, options) {
  await flush()
  const result = await request({ ...options, token: s.token, confirm: true })
  if (!result.closing) throw Error('personal')
  window.viewer?.live.close()
  for (const other of document.querySelectorAll('dialog[open]')) other.close()
  const done = dialog(t('personal.closing'))
  done.append(make('p', t('program.youCanCloseThisWindow')))
  done.oncancel = (e) => e.preventDefault()
  done.showModal()
}
async function choose(s, kind) {
  const answer = await request({ action: 'choose', kind, token: s.token })
  if (answer.cancel) return
  const backup = kind === 'backup',
    label = backup ? t('personal.backup') : t('personal.move')
  const box = dialog(label)
  box.append(make('p', t('personal.closing')), path(answer.target))
  let a, b
  if (backup) {
    a = input(box, t('personal.password'), true)
    b = input(box, t('personal.repeat'), true)
  } else box.append(make('p', t('personal.switch')))
  const ok = controls(box, label, async () => {
    const passphrase = a?.value
    if (a) a.value = b.value = ''
    if (backup) ok.disabled = true
    await end(s, { action: kind, ticket: answer.ticket, passphrase })
  })
  if (backup) {
    ok.disabled = true
    a.oninput = b.oninput = () => {
      ok.disabled = [...a.value].length < 12 || a.value !== b.value
    }
    a.focus()
  }
}
function remove(s) {
  const box = dialog(t('personal.remove'))
  box.append(
    make('p', t('personal.loss')),
    path(s.dir),
    button(t('personal.backup'), async () => {
      try {
        await choose(s, 'backup')
      } catch {
        box.append(make('p', t('personal.failed'), { role: 'alert' }))
      }
    }),
  )
  // Feedback from other users is stored here too; the backup does not include it.
  if (s.feedback) {
    const where = make('div', t('talk.feedback') + ' ', { className: 'location' })
    where.append(path(s.feedback.path))
    if (s.feedback.bytes !== null)
      where.append(make('span', number(s.feedback.bytes, { style: 'unit', unit: 'byte' })))
    box.append(where)
  }
  box.append(make('p', t('personal.erase')))
  const typed = input(box, t('personal.confirm', { v0: title }))
  const ok = controls(box, t('personal.remove'), () =>
    end(s, { action: 'remove', typed: typed.value, feedback: !!s.feedback }),
  )
  ok.disabled = true
  typed.oninput = () => {
    ok.disabled = typed.value !== title
  }
}
export function personalPanel() {
  const area = make('section', '', { id: 'personal' }),
    status = make('p', '', { role: 'status' })
  const execute = (name, id, fn) =>
    button(
      name,
      async (e) => {
        const b = e.currentTarget
        b.disabled = true
        try {
          status.textContent = ''
          await fn()
        } catch {
          status.textContent = t('personal.failed')
        } finally {
          b.disabled = false
        }
      },
      id,
    )
  function show(s) {
    area.replaceChildren(make('h2', t('personal.title')))
    const where = make('div', t('home.folder', { v0: '' }), { className: 'location' })
    where.append(path(s.dir))
    if (s.bytes !== null)
      where.append(make('span', number(s.bytes, { style: 'unit', unit: 'byte' })))
    area.append(where, make('p', t('personal.loss')))
    if (s.available) {
      area.append(
        execute(t('personal.open'), 'personal-open', () =>
          request({ action: 'open', token: s.token }),
        ),
        execute(t('personal.backup'), 'personal-backup', () => choose(s, 'backup')),
        execute(t('personal.move'), 'personal-move', () => choose(s, 'move')),
        execute(
          s.installed ? t('personal.options') : t('personal.install'),
          'personal-install',
          () =>
            setup(s, (data) => {
              show({ ...data, bytes: s.bytes })
              status.textContent = t('personal.done')
            }),
        ),
      )
      if (!s.installed || s.here)
        area.append(
          execute(t('personal.remove'), 'personal-remove', async () =>
            remove(await request(null, true)),
          ),
        )
      else area.append(make('p', t('personal.menu')))
    } else area.append(make('p', t('personal.fixed')))
    area.append(status)
  }
  area.append(status)
  request(null, true)
    .then(show)
    .catch(() => {
      status.textContent = t('personal.failed')
    })
  return area
}

// Closing the tab does not stop the node. A notice says so once, before the first close. A second
// launch opens the existing viewer. There is no persistent tray process.
function notice(v) {
  const key = 'cyber-running-notice'
  try {
    if (localStorage.getItem(key) === 'seen') return
  } catch {}
  v.say(t('home.runsOn') + ' ' + t('personal.again'))
  try {
    localStorage.setItem(key, 'seen')
  } catch {}
}

async function start(v) {
  if (!v?.design?.me) return
  let s
  try {
    s = await request()
  } catch {
    return
  }
  if (!s.packed) return
  notice(v)
  if (!s.available || s.asked || s.installed) return
  // Waits for a choice the owner saved. The first automatic draft, autoload and a cancelled editor
  // session do not count as confirmation.
  let seen = v.design.me.text,
    active = false
  const changed = async () => {
    if (v.design.active) {
      active = true
      return
    }
    const doc = v.design.me
    if (
      !doc?.text ||
      v.design.untouched ||
      v.design.dirty ||
      (!active && doc.text === seen) ||
      v.settings.active ||
      document.querySelector('dialog[open]')
    )
      return
    observer.disconnect()
    try {
      s = await request()
      if (s.available && !s.asked && !s.installed) setup(s, () => {}, true)
    } catch {}
  }
  const observer = new MutationObserver(changed)
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
}
if (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-node-ui')) {
  const ready = new MutationObserver(() => {
    if (!document.body.classList.contains('ready')) return
    ready.disconnect()
    start(window.viewer)
  })
  if (document.body.classList.contains('ready')) start(window.viewer)
  else ready.observe(document.body, { attributes: true, attributeFilter: ['class'] })
}
