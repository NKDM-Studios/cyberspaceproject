// Standard menu: the bar becomes an arc at the edge, in the style of the settings. Only positions
// the existing buttons. main.js handles their actions, ring.css their appearance.
const wide = matchMedia('(min-width: 861px) and (min-height: 440px) and (pointer: fine)')
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

export function ringMenu(bar = document.querySelector('#bar')) {
  const group = bar.querySelector('#orders')
  for (const className of ['path', 'dial'])
    bar.prepend(Object.assign(document.createElement('i'), { className }))
  function place() {
    document.body.classList.toggle('ring', wide.matches)
    if (!wide.matches) return
    const shown = (e) => getComputedStyle(e).display !== 'none'
    const list = [...bar.querySelectorAll('button')].filter(
      (b) => shown(b) && shown(b.parentElement),
    )
    const step = clamp(innerHeight * 0.056, 37, 50),
      radius = clamp(innerHeight * 0.75, 400, 800)
    let at = 0
    const spots = list.map((b, i) => {
      // The group is set slightly apart.
      if (i) at += (b.parentElement === group) === (list[i - 1].parentElement === group) ? 1 : 1.45
      return at
    })
    bar.style.setProperty('--R', radius + 'px')
    list.forEach((b, i) =>
      b.style.setProperty(
        '--a',
        `${(((((spots[i] - at / 2) * step) / radius) * 180) / Math.PI).toFixed(2)}deg`,
      ),
    )
  }
  wide.addEventListener('change', place)
  addEventListener('resize', place)
  const watch = { attributes: true, attributeFilter: ['hidden', 'class'] }
  const seen = new MutationObserver(place)
  for (const b of bar.children) seen.observe(b, watch)
  // Other buttons are shown inside a room and during design.
  let rooms = ''
  new MutationObserver(() => {
    const now = ['inside', 'designing'].filter((c) => document.body.classList.contains(c)).join()
    if (now !== rooms) {
      rooms = now
      place()
    }
  }).observe(document.body, watch)
  place()
}
