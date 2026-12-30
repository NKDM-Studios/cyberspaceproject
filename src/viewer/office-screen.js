// The tenant's mark and text on two displays. The strokes use the same local coordinates
// for every node form. Nothing on either canvas depends on a network image or activity.
// The canvases are uploaded to WebGL as pixel sources. Keep them CPU-backed
// to avoid a GPU canvas readback in the middle of a flight.
const font = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif'
const circle = 'M0 -64 A64 64 0 1 1 0 64 A64 64 0 1 1 0 -64Z'
const marks = {
  sphere:
    circle +
    ' M-63 -10 Q0 32 63 -10 M-43 -45 Q0 -15 43 -45 M0 -64 C-46 -45 -46 45 0 64 C46 45 46 -45 0 -64',
  cube: 'M0 -70 L60 -35 V35 L0 70 -60 35 V-35 Z M-60 -35 L0 0 60 -35 M0 0 V70',
  crystal:
    'M0 -78 L53 -20 36 42 0 75 -36 42 -53 -20 Z M0 -78 L-18 -14 0 75 18 -14 Z M-53 -20 Q0 0 53 -20',
  pillar:
    'M-28 -60 Q0 -80 28 -60 V60 Q0 80 -28 60 Z M-28 -60 Q0 -40 28 -60 M-16 -55 V65 M15 -55 V65',
  ring: circle + ' M0 -37 A37 37 0 1 1 0 37 A37 37 0 1 1 0 -37Z',
  wave: 'M-78 0 Q-50 -86 0 0 T78 0 M-78 18 Q-50 -68 0 18 T78 18 M-78 -18 Q-50 -104 0 -18 T78 -18',
  lighthouse:
    'M-25 62 L-14 -30 H14 L25 62 Z M-21 -30 V-53 L0 -69 21 -53 V-30 Z M-18 2 L18 -11 ' +
    'M-72 60 H72 M33 -46 L76 -58 M-33 -46 L-76 -58',
  house: 'M-69 -8 L0 -64 69 -8 M-49 -22 V55 H49 V-22 M-14 55 V5 H14 V55 M-38 -5 H-23 V10 H-38 Z',
  tree: 'M0 64 V-28 M0 5 L-28 -15 M0 22 L33 -9 M-20 64 H20 M-16 30 C-79 32 -60 -40 0 -70 C60 -40 79 32 16 30',
  jellyfish:
    'M-57 -6 C-57 -87 57 -87 57 -6 Q0 12 -57 -6 Z M-36 0 Q-8 14 -33 57 M-9 4 Q10 31 -6 70 M22 4 Q48 30 24 61 M42 0 L54 27',
  whale:
    'M-78 -22 Q-28 -50 31 0 Q58 18 61 -30 L78 -56 72 -14 88 -8 67 -4 C51 61 -61 59 -78 -22Z M-51 -6 h3 M-15 17 L14 52',
  boat: 'M-71 25 H71 L42 53 H-40 Z M-4 12 V-70 L-53 12 Z M9 -53 L54 12 H9Z M-54 66 H56',
  planet:
    circle +
    ' M-60 1 C-145 66 -21 38 59 0 C133 -42 71 -36 46 -32 M-47 -40 Q-12 -50 27 -40 M-30 37 Q0 45 49 24',
  balloon:
    'M-16 35 C-134 -104 134 -104 16 35Z M-8 35 Q-46 -67 0 -64 Q46 -67 8 35 M-13 47 H13 V64 H-13Z',
  book: 'M0 -36 Q-31 -63 -72 -45 V46 Q-33 29 0 58 Q33 29 72 46 V-45 Q31 -63 0 -36 V58 M12 -18 Q32 -36 58 -27 M-12 -18 Q-32 -36 -58 -27',
  harp: 'M-50 -61 Q0 -24 55 -55 L39 63 Q-28 33 -50 -61 Z M-23 -45 V-6 M-4 -41 V21 M15 -43 V45 M32 -49 V55',
  bridge:
    'M-78 27 H78 M-46 60 V-52 M46 60 V-52 M-78 10 L-46 -43 Q0 44 46 -43 L78 10 M-27 -16 V27 M27 -16 V27 M0 0 V27',
  moth: 'M0 -10 Q-97 -100 -66 -9 L-37 9 Q-52 60 -22 52 L0 9 22 52 Q52 60 37 9 L66 -9 Q97 -100 0 -10 V24 M-15 -34 L0 -10 15 -34',
  shell:
    'M0 60 C-130 1 -40 -85 14 -65 C99 -33 51 35 5 17 C-33 5 -11 -34 11 -22 Q30 -15 11 0 M0 60 Q30 28 63 20',
  hourglass:
    'M-46 -66 H46 C46 2 -46 -2 -46 66 H46 C46 -2 -46 2 -46 -66 Z M-37 -39 H37 M-35 60 L0 34 35 60',
}

function write(g, text, x, y, width, size, weight, paint) {
  g.fillStyle = paint
  g.font = `${weight} ${size}px ${font}`
  const measured = g.measureText(text).width
  if (measured > width) g.font = `${weight} ${Math.max(18, (size * width) / measured)}px ${font}`
  g.fillText(text, x, y, width)
}

function mark(g, x, y, scale, form, color) {
  g.save()
  g.translate(x, y)
  g.scale(scale, scale)
  g.lineJoin = g.lineCap = 'round'
  const light = g.createRadialGradient(0, 0, 4, 0, 0, 170)
  light.addColorStop(0, color)
  light.addColorStop(1, 'transparent')
  g.globalAlpha = 0.39
  g.fillStyle = light
  g.fillRect(-175, -175, 350, 350)
  g.lineWidth = 0.9
  g.strokeStyle = color
  for (const r of [95, 102, 124]) {
    g.beginPath()
    g.arc(0, 0, r, r, r + 5.2)
    g.stroke()
  }
  g.globalAlpha = 1
  const p = new Path2D(Object.hasOwn(marks, form) ? marks[form] : marks.sphere)
  const edge = g.createLinearGradient(-55, -66, 27, 75)
  edge.addColorStop(0, '#f4fdff')
  edge.addColorStop(0.7, '#c1e9fa')
  edge.addColorStop(1, color)
  g.strokeStyle = edge
  g.lineWidth = 3.2
  g.stroke(p)
  g.restore()
}

export const formOf = (t) => t.node?.doc?.attrs?.form ?? 'sphere'
export function screenOf(t, canvas) {
  const g = canvas.getContext('2d', { willReadFrequently: true }),
    color = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#65cce4',
    offers = (t.offers ?? []).filter(Boolean).slice(0, 5),
    list = offers.length > 0,
    fade = g.createLinearGradient(0, 25, 980, 580)
  fade.addColorStop(0, '#122832')
  fade.addColorStop(0.58, '#081923')
  fade.addColorStop(1, '#173342')
  g.fillStyle = fade
  g.fillRect(0, 0, 1024, 580)
  // Contours in the owner's colour, quieter under text.
  g.strokeStyle = color
  g.lineWidth = 2
  for (let i = 0; i < 16; i++) {
    g.globalAlpha = (list ? 0.06 : 0.15) + i * 0.004
    g.beginPath()
    g.moveTo(0, 600 - i * 7)
    g.bezierCurveTo(355, 310 + i * 13, 566, 715 - i * 12, 1040, 261 + i * 14)
    g.stroke()
  }
  g.globalAlpha = 1
  mark(g, list ? 884 : 763, list ? 113 : 269, list ? 0.79 : 1.77, formOf(t), color)
  const top = list ? 104 : t.line ? 248 : 288
  g.fillStyle = color
  g.fillRect(64, top - (list ? 82 : 106), list ? 60 : 88, 5)
  write(g, t.name, 60, top, list ? 700 : 482, list ? 66 : 78, 550, '#ccdfec')
  if (t.line) write(g, t.line, 63, top + 53, list ? 718 : 510, 34, 400, '#acd0e0')
  offers.forEach((text, i) => {
    const y = 235 + 55 * i
    g.fillStyle = color
    g.fillRect(64, y - 14, 14, 3)
    write(g, text, 101, y, 851, 35, 430, '#d6e8ed')
  })
  if (t.web || t.note) write(g, t.web ? t.web + '  ›' : t.note, 64, 538, 899, 29, 500, '#c2dfe9')
}

// A narrow translucent strip behind the letters keeps a ceiling lamp from erasing them.
export function nameOf(name, canvas) {
  const g = canvas.getContext('2d', { willReadFrequently: true }),
    w = canvas.width,
    h = canvas.height
  g.clearRect(0, 0, w, h)
  g.font = `500 178px ${font}`
  const span = Math.min(w * 0.94, g.measureText(name).width + 198),
    x = (w - span) / 2
  g.fillStyle = 'rgba(5,18,30,0.965)'
  g.beginPath()
  g.roundRect(x, 36, span, h - 72, 32)
  g.fill()
  g.strokeStyle = 'rgba(150,221,255,0.55)'
  g.lineWidth = 2
  g.stroke()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  write(g, name, w / 2, h * 0.485, span - 145, 178, 500, '#d8cebb')
}
