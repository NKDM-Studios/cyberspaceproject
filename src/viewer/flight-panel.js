// Present the controls for joining and piloting a shared flight.
// The program and seat modules attach this panel. A visitor cannot grant pilot consent.
import { t } from './words.js'

const el = (tag, textContent, props) =>
  Object.assign(document.createElement(tag), { textContent }, props)
const button = (id, label, onclick, kind = 'line') =>
  el('button', label, { id, type: 'button', onclick, className: kind })
async function request(action, keepalive = false) {
  const res = await fetch('/flight', {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(2400),
    keepalive,
    body: JSON.stringify(action),
  })
  if (!res.ok) throw Error('Flight unavailable')
  return res.json()
}

// Called from the owner settings only. A visitor tab does not poll.
export function flightPanel() {
  const section = el('section', '', { className: 'flight-option' })
  const note = el('p', t('flight.off'), { role: 'status' })
  const invite = button('flight-invite', t('flight.title'), async () => {
    invite.disabled = true
    if (!(await window.viewer.sharedFlight.invite())) note.textContent = t('flight.off')
    invite.disabled = false
  })
  section.append(invite, note)
  invite.disabled = true
  let pending = false
  async function check() {
    if (!section.isConnected) {
      clearInterval(timer)
      return
    }
    if (!section.getClientRects().length || pending) return
    pending = true
    let available = false
    try {
      available = (await request({ op: 'status' })).available
    } catch {}
    invite.disabled = !available || !!document.getElementById('flight-pair')
    note.textContent = t(available ? 'flight.offer' : 'flight.off')
    pending = false
  }
  const timer = setInterval(check, 2000)
  requestAnimationFrame(check)
  return section
}

export function flightBar(stop) {
  const panel = el('section', '', {
    id: 'flight-pair',
    className: 'panel',
    ariaLabel: t('flight.title'),
  })
  const heading = el('strong', t('flight.title'))
  const end = button('flight-end', t('flight.leave'), () => stop())
  const head = el('header', '')
  head.append(heading, end)
  const detail = el('div', ''),
    line = el('p', '', { role: 'status', dir: 'auto', hidden: true })
  const input = el('input', '', {
    id: 'flight-text',
    type: 'text',
    placeholder: t('talk.message'),
    ariaLabel: t('talk.message'),
    autocomplete: 'off',
    spellcheck: false,
    maxLength: 220,
    dir: 'auto',
  })
  let queued = '',
    last = -Infinity
  const send = button(
    'flight-send',
    t('talk.send'),
    () => {
      const clean = input.value.normalize('NFC').trim()
      if (!clean || queued || performance.now() - last < 850 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(clean))
        return
      queued = clean
      last = performance.now()
      input.value = ''
      send.disabled = true
    },
    'main',
  )
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      send.click()
    }
    if (e.key !== 'Escape') e.stopPropagation()
  }
  const controls = el('div', '', { className: 'flight-line', hidden: true })
  controls.append(input, send)
  panel.append(head, detail, line, controls)
  document.body.append(panel)
  function requestGuest(begin) {
    end.textContent = t('talk.cancel')
    detail.replaceChildren(
      el('p', t('flight.accept')),
      button(
        'flight-accept',
        t('flight.join'),
        () => {
          detail.textContent = t('guest.waiting')
          begin()
        },
        'main',
      ),
    )
  }
  function link(value) {
    const text = el('input', '', {
      id: 'flight-link',
      type: 'text',
      readOnly: true,
      spellcheck: false,
      dir: 'ltr',
      value,
      ariaLabel: t('flight.title'),
      autocomplete: 'off',
    })
    const copy = button(
      'flight-copy',
      t('main.copy'),
      async () => {
        try {
          await navigator.clipboard.writeText(text.value)
          copy.textContent = t('main.addressCopied')
        } catch {
          text.focus()
          text.select()
        }
      },
      'main',
    )
    const row = el('div', '', { className: 'flight-line' })
    row.append(text, copy)
    detail.replaceChildren(el('p', t('flight.offer')), row)
    copy.focus({ preventScroll: true })
  }
  function clearLink() {
    const field = detail.querySelector('input')
    if (field) field.value = ''
    detail.replaceChildren()
  }
  function joined() {
    if (!controls.hidden) return
    clearLink()
    controls.hidden = false
    end.textContent = t('flight.leave')
    heading.textContent = t('flight.together')
  }
  function incoming(text) {
    line.hidden = false
    line.textContent = text
  }
  function remove() {
    queued = input.value = line.textContent = ''
    clearLink()
    panel.remove()
  }
  function sent() {
    queued = ''
    send.disabled = false
  }
  return { requestGuest, link, joined, incoming, remove, sent, read: () => queued }
}

export function pilot(v, capture, say) {
  let active = null,
    opening = false
  async function invite() {
    if (active || opening) return false
    opening = true
    const lease = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    try {
      const { available, address } = await request({ op: 'status' })
      if (!available) return false
      const view = capture(address)
      if (!view) return false
      const answer = await request({ op: 'invite', lease, view })
      if (answer.state !== 'invited' || answer.address !== address || !answer.link) return false
      v.settings.close()
      const ui = flightBar(() => stop())
      ui.link(answer.link)
      answer.link = ''
      let busy = false
      const tick = async () => {
        if (busy || active !== stop) return
        busy = true
        try {
          const view = capture(address)
          if (!view) return stop()
          const value = await request({ op: 'step', lease, view, text: ui.read() })
          if (active !== stop) return
          if (value.state === 'off') return stop()
          if (value.state === 'flying') ui.joined()
          if (value.text) ui.incoming(value.text)
          if (value.accepted) ui.sent()
        } catch {
          stop()
        } finally {
          busy = false
        }
      }
      const timer = setInterval(tick, 160)
      function stop() {
        if (active !== stop) return
        active = null
        clearInterval(timer)
        ui.remove()
        request({ op: 'stop', lease }, true).catch(() => {})
        say(t('flight.ended'))
      }
      active = stop
      return true
    } catch {
      return false
    } finally {
      opening = false
    }
  }
  addEventListener('pagehide', () => active?.())
  addEventListener('presencechange', () => active?.())
  document.querySelector('#view').addEventListener('webglcontextlost', () => active?.())
  return invite
}
