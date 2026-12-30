// Small preview of the user's own light figure in the settings.
// It renders only while visible and releases its GPU memory afterwards.
import * as T from './vendor/three/three.module.js'
import { Travellers } from './avatar.js'

const WIDTH = 220,
  HEIGHT = 230
export function figurePreview() {
  const canvas = Object.assign(document.createElement('canvas'), { id: 'avatar-preview' })
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    width: WIDTH + 'px',
    height: HEIGHT + 'px',
    display: 'block',
    margin: '0 auto',
    maxWidth: '100%',
  })
  let color = '',
    renderer,
    frame = 0,
    since = 0
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  function start() {
    if (frame || !canvas.isConnected) return
    try {
      renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
    } catch {
      canvas.hidden = true
      return
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(WIDTH, HEIGHT, false)
    renderer.toneMapping = T.ACESFilmicToneMapping
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(33, WIDTH / HEIGHT, 0.1, 50),
      body = new T.Object3D()
    camera.position.set(0, 0.1, 7.4)
    const figure = new Travellers(scene, 1)
    since = performance.now()
    let last = 0
    const draw = (now) => {
      if (!canvas.isConnected) {
        frame = 0
        figure.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        return
      }
      frame = requestAnimationFrame(draw)
      if (document.hidden || now - last < 32 || !canvas.getClientRects().length) return
      last = now
      const time = still.matches ? 1 : (now - since) / 1000
      body.rotation.y = Math.PI + 0.5 * Math.sin(time * 0.5)
      figure.begin()
      figure.put(body, '', time + 9, time % 9 < 2 ? 1 : 0, color)
      figure.end()
      renderer.render(scene, camera)
    }
    frame = requestAnimationFrame(draw)
  }
  return {
    canvas,
    show(value) {
      color = value || ''
      start()
    },
  }
}
