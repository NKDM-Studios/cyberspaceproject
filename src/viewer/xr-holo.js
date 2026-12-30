// Draw navigation choices on the shared immersive board.
// xr-boards.js supplies the surface. Keep route actions in the shared navigation model.
import { paintProjection } from './holo-light.js'

// The text and actions are provided by the same model as the desktop.
// Only the layout changes. All coordinates below live on one 1024 × 664 map.
export function paintHolo({ model: m, ctx, box: rect, label, over, zones, rtl }) {
  const ink = '#f6ffff',
    pale = '#defaff',
    blue = '#a3faff',
    line = '#7edce88e'
  const mirror = (x, w) => (rtl ? 1024 - x - w : x)
  // The same frame as on screen, with its corners at the edges of the map.
  paintProjection(ctx, -60, 5, 1143, 654)
  const box = rect
  function write(text, x, y, w, size = 26, color = ink, weight = 500) {
    label(text, mirror(x, w) + w / 2, y, w, size, color, Math.max(weight, 550), 'center')
  }
  function hit(a, x, y, w, h, size = 26, frame = false) {
    if (!a) return
    const hot = over === a.id && a.go
    if (hot || frame) box(mirror(x, w), y, w, h, 7, hot ? '#19475b' : '#00254121', hot ? ink : line)
    write(
      a.label,
      x + 6,
      y + h / 2,
      w - 12,
      size,
      a.go ? (hot ? ink : blue) : pale,
      hot ? 650 : 500,
    )
    if (a.go) zones.push({ ...a, x: mirror(x, w), y, w, h })
  }
  if (m.kind === 'find') {
    hit(m.back, 24, 20, 180, 66, 23, true)
    write(m.query, 216, 54, 600, 29)
    hit(m.go, 826, 20, 174, 66, 23, true)
    const n = Math.max(1, m.hits.length)
    m.hits.forEach((a, i) => hit(a, 26 + (i * 972) / n, 103, 972 / n - 8, 66, 24, true))
    if (!m.hits.length) write(m.strap, 50, 136, 922, 23, pale)
    const gap = 8,
      h = 442 / m.keys.length
    m.keys.forEach((row, j) => {
      const w = 972 / row.length
      row.forEach((a, i) => hit(a, 26 + w * i, 190 + h * j, w - gap, h - gap, 32, true))
    })
    return
  }
  write(m.title, 22, 57, 155, 37)
  hit(m.search, 188, 23, 605, 69, 26, true)
  hit(m.close, 810, 23, 192, 69, 25)
  box(25, 112, 974, 2, 1, line)
  const columns = [
    [22, 276],
    [317, 349],
    [684, 319],
  ]
  m.labels.forEach((s, i) => write(s, columns[i][0], 150, columns[i][1], 24, pale))
  for (const x of [307, 675]) box(mirror(x, 1), 138, 1, 401, 1, line)
  m.routes.forEach((a, i) => hit(a, 25, 176 + 61 * i, 275, 60, 24))
  hit(m.save, 321, 177, 342, 58, 24, true)
  m.list.forEach((a, i) => hit(a, 321, 238 + 60 * i, 342, 59, 25))
  if (m.empty) write(m.empty, 324, 315, 330, 22, pale)
  if (m.pages) {
    hit(m.prev, 323, 483, 87, 56, 28, true)
    write(m.pages, 411, 512, 164, 22)
    hit(m.next, 576, 483, 87, 56, 28, true)
  }
  write(m.here.name, 690, 208, 302, 31)
  write(m.here.address, 690, 257, 302, 20, blue)
  const parts = Array.from(m.here.description || '')
  for (let i = 0; i < 3 && parts.length; i++) {
    let end = parts.length
    if (i < 2 && end > 20) {
      const boundary = parts.slice(0, 21).lastIndexOf(' ')
      end = boundary > 8 ? boundary + 1 : 20
    }
    write(parts.splice(0, end).join('').trim(), 690, 312 + i * 34, 302, 22, pale)
  }
  write(m.here.count, 690, 439, 304, 21)
  hit(m.fly, 690, 479, 306, 60, 25, true)
  box(25, 558, 974, 2, 1, line)
  write(m.who, 25, 608, 395, 24, pale)
  hit(m.leave, 427, 575, 292, 66, 23)
  hit(m.settings, 737, 575, 260, 66, 24, true)
}
