// Browser part of the visual test for the light figures of visitors (tools/light.html).
// Served by tools/light.mjs. It measures frames and shows triangles and draw calls.
import * as T from '../src/viewer/vendor/three/three.module.js'
import { Travellers } from '../src/viewer/avatar.js'

const $ = (id) => document.getElementById(id)
const canvas = document.querySelector('canvas'),
  meter = $('meter')
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(42, 1, 0.1, 220000)
const renderer = new T.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  powerPreference: 'high-performance',
})
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.12
const bodies = new Travellers(scene)
const people = Array.from({ length: 500 }, (_, i) => ({
  object: new T.Object3D(),
  address: 'local-example-' + i,
}))
let mode,
  stamps = [],
  shown,
  name
const size = () => {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  camera.aspect = w / h
  renderer.setSize(w, h, false)
  camera.updateProjectionMatrix()
  stamps = []
}
size()
addEventListener('resize', size)
function choose(next) {
  mode = next
  shown = mode === 'many' ? 500 : mode === 'off' ? 0 : 1
  name = shown === 1 ? 'Atelier · Beispiel' : ''
  $('name').textContent = name
  $('name').hidden = !name
  for (const id of ['near', 'back', 'many', 'off']) $(id).setAttribute('aria-pressed', mode === id)
  stamps = []
  meter.textContent = ''
  delete meter.dataset.report
}
for (const button of document.querySelectorAll('button')) button.onclick = () => choose(button.id)
choose('near')
canvas.oncontextmenu = (e) => e.preventDefault()
renderer.setAnimationLoop((ms) => {
  const seconds = ms / 1000
  camera.position.z =
    shown === 500 ? Math.max(121, 205 / camera.aspect) : Math.max(7.7, 10 / camera.aspect)
  bodies.begin()
  for (let i = 0; i < shown; i++) {
    const { object, address } = people[i],
      t = seconds * 0.58 + i * 2.39
    if (shown === 500) {
      object.position.set(
        ((i % 25) - 12) * 6.15 - 0.65,
        (Math.floor(i / 25) - 9.5) * 4.06 + 0.14 * Math.sin(t),
        0.4 * Math.cos(t),
      )
      object.rotation.set(0.15 * Math.cos(t), 1 + 0.9 * Math.sin(t), 0.35 * Math.cos(t))
    } else {
      object.position.set(mode === 'near' ? -1.35 : 0, 0, 0)
      object.rotation.set(
        0.16 * Math.sin(t),
        mode === 'near' ? 2.01 + 0.28 * Math.sin(t) : 0.12,
        0.18 * Math.cos(t),
      )
      $('name').style.left = mode === 'near' ? '40%' : '50%'
    }
    bodies.put(object, address, seconds)
  }
  bodies.end()
  renderer.render(scene, camera)
  const { calls, triangles } = renderer.info.render
  if (document.hidden || !shown) {
    stamps = []
    return
  }
  stamps.push(ms)
  if (stamps.length === 1)
    meter.textContent = triangles.toLocaleString('de') + ' Dreiecke · ' + calls + ' Zeichenaufruf'
  if (stamps.length === 181) {
    const duration = ms - stamps[0],
      fps = 180000 / duration
    meter.dataset.report = JSON.stringify({
      shown,
      calls,
      triangles,
      frames: 180,
      ms: duration,
      fps,
      width: canvas.width,
      height: canvas.height,
    })
    meter.textContent =
      triangles.toLocaleString('de') +
      ' Dreiecke · ' +
      calls +
      ' Zeichenaufruf · ' +
      fps.toLocaleString('de', { maximumFractionDigits: 1 }) +
      ' Bilder/s'
    stamps = [ms]
  }
})
