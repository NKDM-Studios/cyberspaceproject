// Offer local avatar choices and load the selected appearance for display.
// The studio and nearby view request these controls. Do not accept unchecked model data.
import { t, number } from './words.js'
import { AVATAR_GLB_BYTES } from './avatar-glb.mjs'
import { AVATAR_BYTES } from './avatar-text.mjs'
import { figurePreview } from './figure-preview.js'

const COLORS = [
  '#ffffff',
  '#3f8cff',
  '#1fd6d0',
  '#4be07c',
  '#d9ec4a',
  '#ffb32e',
  '#ff7033',
  '#ff4757',
  '#ff62bd',
  '#a57bff',
]

let live,
  view = { limit: 0, blocked: [] },
  revision = 0
function apply(next) {
  view = next
  revision++
  live?.models.configure(next)
  for (const button of document.querySelectorAll('button[data-action="avatar"]')) label(button)
  const list = document.getElementById('avatar-limit')
  if (list) offer(list)
}
// The steps for other people's figures, and a value which an earlier version stored.
const steps = [0, 3, 6, 12]
function offer(list) {
  const values = [...new Set([...steps, view.limit])].sort((a, b) => a - b)
  list.replaceChildren(
    ...values.map(
      (n) => new Option(n ? t('avatar.upTo', { count: number(n) }) : t('avatar.lights'), String(n)),
    ),
  )
  list.value = String(view.limit)
}
export async function wardrobe(payload) {
  const before = revision
  const r = await fetch('/avatars', {
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(payload
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      : {}),
  })
  if (!r.ok) throw Error()
  const data = await r.json()
  if (data.view && (payload || before === revision)) apply(data.view)
  if (live && Object.hasOwn(data, 'color')) live.color = data.color || ''
  return data
}
export function loadAvatars(owner) {
  live = owner
  // The colour may also have been changed in another window.
  live.avatarView = (next) => {
    apply(next)
    wardrobe().catch(() => {})
  }
  wardrobe().catch(() => apply({ limit: 0, blocked: [] }))
}
function label(b) {
  const off = view.blocked.includes(b.peer)
  b.textContent = off ? t('avatar.show') : t('avatar.hide')
  b.setAttribute('aria-pressed', String(off))
}
export function avatarButton(p) {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.action = 'avatar'
  b.peer = p.key
  label(b)
  b.onclick = async () => {
    b.disabled = true
    try {
      await wardrobe({ action: 'block', key: b.peer, value: !view.blocked.includes(b.peer) })
      label(b)
    } catch {
      b.textContent = t('memory.unsaved')
    } finally {
      b.disabled = false
    }
  }
  return b
}
export function avatarPanel(panel) {
  const el = (tag, textContent, props) =>
    Object.assign(document.createElement(tag), { textContent }, props)
  const limit = el('select', '', { id: 'avatar-limit' }),
    own = el('select', '', { id: 'avatar-own' })
  const file = el('input', '', { id: 'avatar-file', type: 'file', accept: '.xml,.avatar,.glb' })
  const status = el('p', '', { role: 'status' })
  const all = [limit, own, file]
  const colors = el('div', '', { className: 'colors', id: 'avatar-colors' }),
    preview = figurePreview()
  colors.setAttribute('role', 'group')
  colors.setAttribute('aria-label', t('design.colour'))
  const custom = el('input', '', {
    type: 'color',
    id: 'avatar-color',
    title: t('design.customColour'),
  })
  custom.setAttribute('aria-label', t('design.customColour'))
  function paint(value) {
    colors.replaceChildren(
      ...['', ...COLORS].map((c) => {
        const b = el('button', c ? '' : 'A', {
          type: 'button',
          title: c || t('settings.auto'),
          onclick: () => change({ action: 'color', color: c || null }),
        })
        b.style.setProperty('--c', c || 'linear-gradient(135deg,#0c61ff,#05dbc9)')
        b.setAttribute('aria-label', c ? t('design.colour') + ' ' + c : t('settings.auto'))
        b.setAttribute('aria-pressed', String(c === value))
        return b
      }),
      custom,
    )
    custom.value = value || '#3f8cff'
    preview.show(value)
  }
  custom.oninput = () => preview.show(custom.value)
  custom.onchange = () => change({ action: 'color', color: custom.value })
  const row = (text, control) => {
    const label = el('label', text)
    label.append(control)
    panel.append(label)
  }
  panel.append(el('h2', t('avatar.heading')))
  panel.append(preview.canvas, colors)
  row(t('avatar.limit'), limit)
  row(t('avatar.own'), own)
  row(t('avatar.add'), file)
  panel.append(el('p', t('avatar.notice')), status)
  offer(limit)
  let active = ''
  async function change(payload) {
    for (const c of all) c.disabled = true
    status.textContent = ''
    try {
      const data = await wardrobe(payload)
      active = data.active || ''
      own.replaceChildren(new Option(t('avatar.light'), ''))
      for (const row of data.items)
        own.add(
          new Option(
            row.format === 'glb' ? row.name : row.name + ' · ' + row.hash.slice(0, 6),
            row.id,
          ),
        )
      paint(data.color || '')
      if (data.saved) status.textContent = data.saved.name + ' · ' + t('avatar.saved')
    } catch {
      status.textContent = t(
        ['save', 'saveGlb'].includes(payload?.action) ? 'avatar.failed' : 'memory.unsaved',
      )
    } finally {
      offer(limit)
      own.value = active
      for (const c of all) c.disabled = false
    }
  }
  limit.onchange = () => change({ action: 'limit', limit: Number(limit.value) })
  own.onchange = () => change({ action: 'activate', id: own.value || null })
  file.onchange = async () => {
    const f = file.files[0]
    if (!f) return
    file.value = ''
    try {
      if (/\.glb$/i.test(f.name)) {
        if (f.size > AVATAR_GLB_BYTES) throw Error()
        const bytes = new Uint8Array(await f.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 16384)
          binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
        return await change({ action: 'saveGlb', glb: btoa(binary) })
      }
      if (f.size > AVATAR_BYTES) throw Error()
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      await change({ action: 'save', text })
    } catch {
      status.textContent = t('avatar.failed')
    }
  }
  change()
}
