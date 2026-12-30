// Floor controls are meshes in immersive mode, with the same destinations as the flat controls.
// Attach to the visitor rig rather than to head rotation, so a held gaze can reach both targets.
import * as T from 'three'
import { routes } from './ways.js'
import { locale } from './words.js'

function label(item) {
  const c = document.createElement('canvas')
  c.width = 640
  c.height = 280
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(6,23,36,.87)'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#b8f3ff'
  g.save()
  g.translate(240, 0)
  g.fill(new Path2D(item.path))
  g.restore()
  g.font = '600 54px system-ui'
  g.textAlign = 'center'
  g.fillStyle = '#edfaff'
  g.fillText(item.label, 320, 181, 596)
  g.font = '36px system-ui'
  g.fillText(item.line, 320, 241, 590)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  const m = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(0.92, 0.41), m)
  mesh.renderOrder = 965
  mesh.userData.route = item.kind
  return mesh
}
export function xrWays(viewer) {
  const root = new T.Group(),
    ray = new T.Raycaster()
  let room, language
  function end() {
    room = null
    root.removeFromParent()
    for (const o of root.children) {
      o.geometry.dispose()
      o.material.map.dispose()
      o.material.dispose()
    }
    root.clear()
  }
  function frame() {
    const next = viewer.inside?.room
    if (!next) {
      if (room) end()
      return
    }
    if (room !== next || language !== locale) {
      end()
      room = next
      language = locale
      const rows = routes(next.place)
      for (const [i, row] of rows.entries()) {
        const mesh = label(row)
        mesh.position.set(i - (rows.length - 1) / 2, -0.75, -1.85)
        mesh.rotation.x = -0.48
        root.add(mesh)
      }
      room.scene.add(root)
    }
    root.position.copy(viewer.flight.pos)
    root.quaternion.copy(viewer.flight.quat)
    root.updateMatrixWorld(true)
  }
  function pick(input) {
    if (!room || room !== viewer.inside?.room) return false
    ray.ray.copy(input)
    const [hit] = ray.intersectObjects(root.children)
    if (!hit) return false
    const action = document.querySelector('#ways .' + hit.object.userData.route)
    if (!action) return false
    action.click()
    return true
  }
  return { frame, pick, end }
}
