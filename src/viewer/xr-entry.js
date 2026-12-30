// Start an immersive session and coordinate input, rendering and teardown.
// The main view requests entry. Never start immersive presentation without a user action.
import * as T from 'three'
import { xrWays } from './xr-ways.js'
import { setupXR } from './xr.js'
import { createXRInput } from './xr-input.js'
import { createXRDraw } from './xr-draw.js'
import { createXRBoards } from './xr-boards.js'
import { withXRHands } from './xr-hands.js'
import { MOOD } from './dawn.js'
import { t } from './words.js'

export function enterXR(viewer, { select, choose, say, step, radius }) {
  const { stage, flight, town, space } = viewer
  const scene = () => viewer.inside?.room.scene ?? stage.scene
  const button = Object.assign(document.createElement('button'), {
    id: 'xr',
    type: 'button',
    hidden: true,
    className: 'panel',
  })
  Object.assign(button.style, {
    position: 'fixed',
    bottom: 'max(5.5rem,calc(env(safe-area-inset-bottom) + 5.5rem))',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '6',
    padding: '.8em 1.3em',
  })
  document.body.append(button)
  const ways = xrWays(viewer)
  const draw = createXRDraw(stage, { scene })
  const boards = (viewer.xrBoards = createXRBoards(viewer, {
    scene,
    theme: () => MOOD,
    select,
    choose,
  }))
  // Selection in world space is independent of the desktop pointer. A hit on a location selects its
  // card and does not move the camera.
  const sphere = new T.Sphere(),
    point = new T.Vector3(),
    cast = new T.Raycaster()
  function pick(ray, source) {
    if (viewer.settings.active || viewer.design.active) return
    if (boards.pick(ray, source) || ways.pick(ray)) return
    cast.ray.copy(ray)
    if (viewer.inside) {
      const h = viewer.inside.room.built.hit(cast)
      if (h) {
        boards.open(null)
        viewer.inside.act.touch(h.part)
      } else boards.open(viewer.holo ? 'holo' : 'menu')
      return
    }
    const hit = town.pick(ray)
    let best = hit?.distance ?? Infinity,
      node
    for (const n of space.nodes) {
      sphere.center.copy(space.at(n))
      const distance = ray.origin.distanceTo(sphere.center)
      sphere.radius = Math.max(radius(n) * 0.55, distance * 0.006)
      if (distance < sphere.radius || !ray.intersectSphere(sphere, point)) continue
      const d = point.distanceTo(ray.origin)
      if (d < best) {
        node = n
        best = d
      }
    }
    if (node) {
      select(node)
      boards.open('card')
    } else if (hit) {
      choose(hit.place, true)
      boards.open(hit.place.room ? 'office' : 'places')
    } else {
      select(null)
      boards.open(viewer.holo ? 'holo' : 'menu')
    }
  }
  const input = withXRHands(
    viewer,
    button,
    createXRInput(stage, flight, { scene, pick, comfort: (a) => draw.setComfort(a) }),
  )
  const visual = {
    start(session) {
      draw.start(session)
      boards.start(session)
    },
    frame(now, frame) {
      ways.frame()
      boards.frame(now, frame)
      draw.frame(now, frame)
    },
    end() {
      try {
        ways.end()
        boards.end()
      } finally {
        draw.end()
      }
    },
  }
  const xr = setupXR(stage, {
    flight,
    draw: visual,
    input,
    button,
    update: step,
    label: (active) => (active ? t('xr.end') : t('xr.start')),
    onError: () => say(t('xr.failed')),
  })
  addEventListener('wordschange', xr.refresh)
  return xr
}
