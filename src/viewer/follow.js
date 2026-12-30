// Attach optional following controls and update the local camera.
// The program and main view use these helpers. Do not move the other traveller.
import * as T from 'three'
import { Travellers } from './avatar.js'
import * as figures from './models.js'
import { t } from './words.js'

let viewer,
  light,
  model,
  scene,
  hash,
  enabled = false,
  salt = 0
const body = new T.Object3D(),
  offset = new T.Vector3(),
  up = new T.Vector3()
function reset() {
  model?.removeFromParent()
  if (model) figures.disposeAvatar(model)
  model = null
  hash = null
}
function hide() {
  if (model) model.visible = false
  if (light) light.mesh.visible = false
}
async function refresh() {
  const check = ++salt
  if (!enabled) return
  try {
    const r = await fetch('/avatars', { cache: 'no-store', mode: 'same-origin', redirect: 'error' })
    if (!r.ok) throw Error()
    const { active, items } = await r.json()
    if (check !== salt) return
    const item = items.find((a) => a.id === active)
    if (!item) {
      reset()
      return
    }
    if (hash === item.hash) return
    reset()
    const glb = item.format === 'glb'
    const raw = await fetch('/avatars', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      mode: 'same-origin',
      redirect: 'error',
      body: JSON.stringify({ action: glb ? 'readGlb' : 'read', id: item.id }),
    })
    if (!raw.ok) throw Error()
    const data = await raw.json()
    const mesh = glb
      ? await figures.buildGlbAvatar(Uint8Array.from(atob(data.glb), (c) => c.charCodeAt(0)))
      : figures.buildAvatar(data.text)
    if (check !== salt) {
      figures.disposeAvatar(mesh)
      return
    }
    model = mesh
    hash = item.hash
    scene?.add(model)
  } catch {
    if (check === salt) reset()
  }
}
export function attachFollow(v) {
  viewer = v
  v.live.reloadSelf = refresh
}
export function followButton(panel) {
  const button = Object.assign(document.createElement('button'), {
    id: 'avatar-follow',
    className: 'line',
    type: 'button',
    textContent: t('avatar.follow'),
  })
  const mark = () => button.setAttribute('aria-pressed', String(enabled))
  button.onclick = () => {
    enabled = !enabled
    mark()
    if (!enabled) {
      salt++
      hide()
      reset()
    } else refresh()
  }
  mark()
  panel.append(button)
}
// Only offset the drawing camera. Network, collision tests and steering keep
// the pilot's original position and orientation, including inside small rooms.
export function followCamera(camera, world, xr) {
  if (!enabled || !viewer || xr || viewer.xr?.active || viewer.design.active) {
    hide()
    return
  }
  if (scene !== world) {
    scene = world
    if (light) light.into(scene)
    else light = new Travellers(scene, 1)
    if (model) scene.add(model)
  }
  const { flight, live, mine } = viewer
  const guest = !!live.guest
  body.position.copy(flight.pos)
  body.quaternion.copy(flight.quat)
  light.begin()
  if (!model || guest)
    light.put(
      body,
      guest ? '' : mine?.key || '',
      performance.now() / 1000,
      0,
      guest ? '' : live.color,
    )
  light.end()
  if (model) {
    model.visible = !guest
    model.position.copy(body.position)
    model.quaternion.copy(body.quaternion)
  }
  camera.position.add(offset.set(0, 1.3, 7).applyQuaternion(body.quaternion))
  up.set(0, 1, 0).applyQuaternion(body.quaternion)
  camera.up.copy(up)
  camera.lookAt(body.position.clone().addScaledVector(up, 0.8))
  camera.up.set(0, 1, 0)
  camera.near = 0.1
  camera.updateProjectionMatrix()
}
