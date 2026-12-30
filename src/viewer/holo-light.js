// Static head-up frame: open corners, two thin rails and ticks. No light source and no fill, so the
// scene stays visible. Painted once per canvas.
export function paintProjection(ctx, x, y, width, height) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(width / 1100, height / 528)
  ctx.translate(-50, -40)
  const line = (points, rgb, width = 1) => {
    ctx.strokeStyle = rgb
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for (const pt of points.slice(1)) ctx.lineTo(...pt)
    ctx.stroke()
  }
  const rail = (y, wide) => {
    const g = ctx.createLinearGradient(600 - wide, 0, 600 + wide, 0)
    ;['#54c1ff00', '#72e9ffbb', '#ecffff', '#72e9ffbb', '#54c1ff00'].forEach((col, i) =>
      g.addColorStop(i / 4, col),
    )
    line(
      [
        [600 - wide, y],
        [600 + wide, y],
      ],
      g,
      1.3,
    )
  }
  rail(564, 550)
  rail(44, 520)
  for (let i = -1; i < 2; i += 2) {
    const x = 600 + i * 485
    line(
      [
        [x, 138],
        [x, 69],
        [x - i * 29, 44],
        [x - i * 95, 44],
      ],
      '#9aeaffdb',
      1.5,
    )
    for (let j = 0; j < 57; j++) {
      const y = 161 + 6 * j
      line(
        [
          [x, y],
          [x - i * (j % 7 ? 3 : 12), y],
        ],
        j % 7 ? '#90f3ff70' : '#b9fdffb8',
      )
    }
    line(
      [
        [x, 505],
        [x, 539],
        [x - i * 28, 564],
        [x - i * 91, 564],
      ],
      '#c5fbffe6',
      1.35,
    )
  }
  ctx.restore()
}
