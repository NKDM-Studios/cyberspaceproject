// The emblem in the middle of a node: one of the shapes from emblems.js instead of a plain form.
// It picks the level of detail by its size on the screen, changes softly from one level to the
// next and turns its warm light on only while somebody is there. main.js reports size and presence.
import * as THREE from 'three'
import { PX } from './base.js'
import { SHAPES, levelFor } from './emblems.js'

const FADE = 0.25, // Seconds from one level to the next.
  DAWN = 1.4 // Seconds until the light is fully on or off.

export const isEmblem = (form) => Object.hasOwn(SHAPES, form)
// best: finest level allowed here, 0 or 1 on a phone. level: the one to begin with.
export function emblem(form, color, color2, best = 0, level = best) {
  const g = new THREE.Group()
  let home = 0,
    clock = 0,
    now = null,
    old = null,
    fade = 1,
    compiled = true
  const make = (n) => {
    const s = SHAPES[form]({ color, color2, px: PX, level: n })
    s.userData.level = n
    s.userData.home(home)
    s.userData.animate(clock)
    g.userData.dress?.(s) // Computer off: away.js darkens every new level too.
    g.add(s)
    return s
  }
  now = make(Math.max(best, level))
  const light = (k) => {
    home = k
    for (const s of g.children) s.userData.home(k)
  }
  g.userData = {
    light,
    animate(t) {
      clock = t
      for (const s of g.children) s.userData.animate(t)
    },
    // pixels: diameter on the screen. here: is somebody there? calm: no soft changes.
    // prepare: compiles a new level, the old one stays until then.
    see(pixels, here, dt, calm, free, prepare) {
      const goal = here ? 1 : 0
      if (home !== goal)
        light(calm ? goal : THREE.MathUtils.clamp(home + (here ? dt : -dt) / DAWN, 0, 1))
      if (old) {
        if (!compiled && !calm) return
        fade = calm ? 1 : Math.min(1, fade + dt / FADE)
        old.userData.cover(fade, 1)
        now.userData.cover(0, fade)
        if (fade < 1) return
        old.removeFromParent()
        free(old)
        old = null
        return
      }
      const next = Math.max(best, levelFor(pixels, now.userData.level))
      if (next === now.userData.level) return
      old = now
      now = make(next)
      now.userData.cover(0, 0)
      fade = 0
      compiled = !prepare
      const fresh = now
      prepare?.(fresh).then(() => {
        if (now === fresh) compiled = true
      })
    },
  }
  return g
}
