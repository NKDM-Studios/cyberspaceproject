// Nodes whose computer is off keep their place, form and colour, but nothing on them glows.
// main.js applies this to each body it builds and to the card text. It never indicates presence.
import { t, date } from './words.js'

const DARK = 0.16,
  done = new WeakSet()
export function darken(body) {
  body.traverse((o) => {
    for (const m of [o.material].flat())
      if (m && !done.has(m)) {
        done.add(m)
        const c = m.color ?? m.uniforms?.c?.value
        if (c?.isColor) c.multiplyScalar(DARK)
        for (const u of [m.uniforms?.w, m.uniforms?.strength])
          // Emblems, see emblem-kit.js.
          if (u?.value.isColor) u.value.multiplyScalar(DARK)
          else if (typeof u?.value === 'number') u.value *= DARK
        m.emissive?.multiplyScalar(0.06)
        m.userData.ink?.multiplyScalar(0.12) // Engraved lines, see body.js.
        m.sheenColor?.multiplyScalar(DARK)
        if (m.envMapIntensity !== undefined) m.envMapIntensity *= 0.18 // Only faint sky reflection.
        if (o.isSprite && m.blending === 2) m.opacity = 0 // Glow around the kernel.
      }
  })
}
export const lastSeen = (n) =>
  t('away.last', { v0: date(n.away, { dateStyle: 'medium', timeStyle: 'short' }) })
