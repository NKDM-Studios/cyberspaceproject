// Before consent, a screen shows only the local image of its owner. The same texture is used for
// the destination label and play mark. No connection and no external thumbnail.
import * as T from 'three'
import { playerOf } from './video.mjs'

export function poster(texture, part, clip) {
  let to = clip
  for (let p = part; p && !to; p = p.up)
    if (p.touchable) {
      to = p.to
      break
    }
  if (!/^https:\/\//.test(to ?? '') || typeof document === 'undefined') return
  const image = texture.image
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d')
  const k = clip ? Math.min(image.width, (image.height * 16) / 9) : image.width
  const w = (canvas.width = Math.max(1, Math.floor(k))),
    h = (canvas.height = clip ? Math.max(1, Math.round((k * 9) / 16)) : image.height)
  const scale = Math.min(w / image.width, h / image.height)
  g.fillStyle = '#061322'
  g.fillRect(0, 0, w, h)
  const sw = image.width * scale,
    sh = image.height * scale
  g.drawImage(image, (w - sw) / 2, (h - sh) / 2, sw, sh)
  image.close?.()
  // Only the text is flipped; the browser has already inverted the image for WebGL.
  g.translate(0, h)
  g.scale(1, -1)
  const size = Math.max(1, Math.min(w / 23, h / 12))
  g.fillStyle = '#061322db'
  g.fillRect(0, h - size * 1.65, w, size * 1.65)
  g.fillStyle = '#f0f7ff'
  g.textAlign = 'center'
  g.font = '600 ' + size + 'px system-ui'
  g.fillText(new URL(to).host, w / 2, h - size * 0.52, w * 0.95)
  if (clip) {
    const r = h * 0.125
    g.translate(w / 2, h * 0.46)
    g.lineWidth = r * 0.04
    g.fillStyle = '#071a2ad9'
    g.strokeStyle = '#e7faff'
    g.beginPath()
    g.arc(0, 0, r, 0, Math.PI * 2)
    g.fill()
    g.stroke()
    g.beginPath()
    g.moveTo(-0.25 * r, -0.5 * r)
    g.lineTo(0.55 * r, 0)
    g.lineTo(-0.25 * r, 0.5 * r)
    g.fillStyle = '#f4ead6'
    g.fill()
  }
  texture.image = canvas
  texture.needsUpdate = true
}

function rectangle(holder, camera) {
  const mesh = holder.children[0]
  if (!mesh?.isMesh || !mesh.visible || !holder.parent) return null
  for (let o = holder; o; o = o.parent) if (!o.visible) return null
  const { width: w, height: h } = mesh.geometry.parameters
  const m = new T.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(mesh.matrixWorld)
  const pt = (x, y) => new T.Vector4((x * w) / 2, (y * h) / 2, 0, 1).applyMatrix4(m)
  const a = pt(-1, 1),
    b = pt(1, 1),
    c = pt(-1, -1),
    d = pt(1, -1)
  if ([a, b, c, d].some((p) => Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) >= p.w))
    return null
  const W = innerWidth / 2,
    H = innerHeight / 2,
    x = (p) => W * (1 + p.x / p.w),
    y = (p) => H * (1 - p.y / p.w)
  const width = Math.round(x(b) - x(a)),
    height = Math.round((width * 9) / 16)
  if (
    innerWidth <= 600 ||
    width < 460 ||
    Math.min(y(a), y(b)) < 63 ||
    Math.abs(height - y(c) + y(a)) > height * 0.1
  )
    return null
  const skew = Math.max(
    Math.abs(y(a) - y(b)),
    Math.abs(y(c) - y(d)),
    Math.abs(x(a) - x(c)),
    Math.abs(x(b) - x(d)),
  )
  if (skew > height * 0.12 || Math.max(a.w, b.w, c.w, d.w) > 1.16 * Math.min(a.w, b.w, c.w, d.w))
    return null
  // Projects CSS pixels from the top left of the player, keeping the perspective division for a
  // tilted screen.
  function column(p, span) {
    const scale = p.w / a.w / span
    return [(x(p) - x(a)) * scale, (y(p) - y(a)) * scale, 0, (p.w / a.w - 1) / span]
  }
  const matrix = [...column(b, width), ...column(c, height), 0, 0, 1, 0, 0, 0, 0, 1]
  return {
    left: x(a) - 1,
    top: y(a) - 47,
    width: width + 2,
    height: height + 48,
    transform: 'matrix3d(' + matrix.join(',') + ')',
  }
}

export function projection(room, to, box) {
  const frame = box?.querySelector('iframe')
  if (!frame || frame.src !== playerOf(to, true)) return
  const panels = room.built.assets.filter((row) => row.el.movie === to)
  let previous = ''
  function tick(camera) {
    if (!box.isConnected || !box.open) {
      room.film = null
      return
    }
    const rect = panels.map((row) => rectangle(row.holder, camera)).find(Boolean)
    const signature = JSON.stringify(rect ?? null)
    if (signature === previous) return
    previous = signature
    box.classList.toggle('projected', !!rect)
    box.style.transform = rect?.transform ?? ''
    for (const name of ['top', 'left', 'width', 'height'])
      box.style[name] = rect ? rect[name] + 'px' : ''
  }
  room.film = {
    tick,
    close() {
      if (box.open) box.close()
      box.remove()
    },
  }
}
