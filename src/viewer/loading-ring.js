// Progress rings for loading nodes and visitor models. Shape and colour derive from the key. Never
// insert an address, title or remote markup into the overlay.
const palette = ['#85bcd3', '#b7c8e9', '#76b9bf', '#b1c7d6', '#93afda', '#badace']
function seed(key) {
  let n = 2166136261
  for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619)
  return n >>> 0
}
export const tint = (key) => palette[seed(key) % palette.length]
function make(key) {
  const shape = document.createElement('span'),
    ink = document.createElement('span')
  shape.className = 'transfer-ring'
  shape.setAttribute('aria-hidden', 'true')
  shape.style.cssText =
    'position:fixed;left:0;top:0;width:38px;height:38px;display:grid;place-items:center;' +
    'pointer-events:none;z-index:2;filter:drop-shadow(0 1px 3px #102e4c)'
  const mark = document.createElement('span')
  const k = seed(key)
  mark.style.cssText =
    'width:11px;height:11px;transform:rotate(' +
    (k % 180) +
    'deg);border-radius:' +
    (k % 4) * 11 +
    '% 48%;background:' +
    tint(key) +
    ';box-shadow:0 0 6px ' +
    tint(key)
  ink.style.cssText =
    'position:absolute;inset:0;border-radius:50%;mask:radial-gradient(closest-side,' +
    'transparent 89%,black 91%);background:conic-gradient(#e4faff var(--part),#c0deff40 0)'
  shape.append(mark, ink)
  document.body.append(shape)
  return shape
}
export function loadingRings() {
  const elements = new Map()
  return function paint({ camera, space, real, models, inside }) {
    const visible = new Set()
    function add(item, key, pos, progress, offset) {
      const p = pos.clone().project(camera)
      if (!(p.z >= -1 && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1)) return
      const x = Math.round(((p.x + 1) * innerWidth) / 2) - 19,
        y = Math.round(((1 - p.y) * innerHeight) / 2) - 19 - offset
      if (y < 0 || y + 38 > innerHeight) return
      let el = elements.get(item)
      if (!el) elements.set(item, (el = make(key)))
      visible.add(item)
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
      el.style.setProperty('--part', Math.round(Math.min(1, Math.max(0, progress)) * 360) + 'deg')
    }
    if (!inside)
      for (const n of real.values())
        if (n.loading && !n.loading.signal?.aborted) {
          const pos = space.at(n)
          if (!space.behind(pos, camera.position)) add(n, n.id ?? n.key, pos, n.loading.progress, 0)
        }
    for (const slot of models.order)
      if (slot.controller && !slot.mesh && slot.visitor?.body.visible)
        add(slot, slot.key, slot.visitor.body.position, slot.progress ?? 0, 42)
    for (const [item, el] of elements)
      if (!visible.has(item)) {
        el.remove()
        elements.delete(item)
      }
  }
}
