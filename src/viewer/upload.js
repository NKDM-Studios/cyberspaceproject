// Show the owner's upload controls and transfer state.
// The program panel attaches this view. Keep queue limits under the server's control.
import { number, t } from './words.js'

// Owner-only setting shared by all presences in this copy of the program.
export function uploadPanel() {
  const box = document.createElement('div')
  const label = document.createElement('label'),
    select = document.createElement('select')
  const hint = document.createElement('p'),
    status = document.createElement('p')
  label.textContent = t('upload.title')
  hint.textContent = t('upload.note')
  status.setAttribute('role', 'status')
  select.id = 'upload-rate'
  select.disabled = true
  label.htmlFor = select.id
  box.append(label, select, hint, status)
  let current
  async function load(value) {
    const saving = value !== undefined
    select.disabled = true
    status.textContent = ''
    try {
      const response = await fetch(
        '/upload',
        saving
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mbps: value }),
              redirect: 'error',
            }
          : { cache: 'no-store', redirect: 'error' },
      )
      if (!response.ok) throw Error()
      const { mbps, rates, broken } = await response.json()
      if (!Array.isArray(rates) || !rates.includes(mbps)) throw Error()
      current = String(mbps)
      select.replaceChildren(
        ...rates.map((rate) => new Option(t('upload.unit', { v0: number(rate) }), String(rate))),
      )
      select.value = current
      if (broken) throw Error()
      select.disabled = false
      if (saving) status.textContent = t('upload.saved')
    } catch {
      if (current) select.value = current
      select.disabled = !saving
      status.textContent = t('upload.error')
    }
  }
  select.onchange = () => void load(Number(select.value))
  void load()
  return box
}
