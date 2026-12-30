// Exits of a room: two arrows on the floor in front of the visitor, back out and on to the website.
// Every room has them automatically. The website is the first one that the room names.
import { playerOf } from './video.mjs'
import { t } from './words.js'

const ARROWS = {
  out: 'M20 62 60 20 60 44 C108 44 128 62 128 104 L100 104 C100 82 90 74 60 74 L60 98Z',
  web: 'M80 12 140 66 110 66 110 108 50 108 50 66 20 66Z',
}
export function websiteOf(place) {
  let to = null
  function visit(el) {
    if (
      (el !== place && el.tag === 'place') ||
      el.attrs.show === 'hint' ||
      el.attrs.visible === 'no'
    )
      return
    const href = el.attrs.to
    if (!to && /^https:\/\//.test(href ?? '') && !playerOf(href)) to = href
    if (!to) el.children.forEach(visit)
  }
  visit(place)
  return to
}
export function routes(place) {
  const to = websiteOf(place)
  const rows = [{ kind: 'out', label: t('ways.out'), line: '', path: ARROWS.out }]
  if (to)
    rows.push({ kind: 'web', label: t('ways.web'), line: new URL(to).host, path: ARROWS.web, to })
  return rows
}
export function ways(on) {
  const box = document.querySelector('#ways')
  let running
  function arrow({ kind, label, line, to, path }) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'way ' + kind
    button.onclick = to ? () => on.web(to) : on.out
    button.innerHTML =
      '<svg viewBox="0 0 160 120" aria-hidden="true"><path d="' + path + '"/></svg>'
    button.append(Object.assign(document.createElement('b'), { textContent: label }))
    if (line) {
      button.title = to
      button.append(
        Object.assign(document.createElement('small'), { textContent: line, dir: 'ltr' }),
      )
    }
    return button
  }
  function show(place) {
    running = place
    box.hidden = !place
    box.replaceChildren(...(place ? routes(place).map(arrow) : []))
  }
  addEventListener('wordschange', () => {
    if (running) show(running)
  })
  return show
}
