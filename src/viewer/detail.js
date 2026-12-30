// Selects the detail level for this computer: full, without glow, or direct rendering at low
// resolution. Based on the median frame interval, so that single stalls while loading do not count.
const LOWER = 38,
  HIGHER = 19,
  // LOWER, HIGHER: frame times in ms for stepping down or up. WINDOW: measuring period in ms.
  WINDOW = 620,
  // From this distance to the middle of the city a chair in an office is smaller than a pixel.
  FAR = 5000
export function detail(stage, resize, maximum) {
  const { renderer } = stage
  renderer.info.autoReset = false
  let level = 0,
    begun,
    before,
    spans = [],
    fast = 0,
    need = 4,
    climbed = false
  function select(index) {
    level = index
    stage.glow.enabled = level === 0
    stage.ratio = Math.min(maximum(), [Infinity, 0.8, 0.5][level])
    resize()
    spans = []
    fast = 0
    before = undefined
    begun = performance.now()
  }
  function draw(scene, stats, auto, city) {
    renderer.info.reset()
    // At reduced levels, and from far away at every level, the furniture of offices out of reach
    // is left out of the draw range; every office, pane and sign stays.
    const far = city ? stage.camera.position.distanceTo(city.group.position) : 0,
      g = !scene && city?.near?.visible && city.rooms_?.geometry,
      count = g?.drawRange?.count,
      idle = g && city.offices?.idle
    if (g && (level || far > FAR)) {
      const end = g.userData.limits[level === 2 && far >= 6500 ? 1 : 0]
      if (end > 0) g.drawRange.count = Math.min(count, end)
      if (idle) {
        if (level === 2 && far >= 6500) idle.visible = false
        else idle.geometry.drawRange.count = idle.userData.far
      }
    }
    try {
      if (level === 2) renderer.render(scene ?? stage.scene, stage.camera)
      else stage.render(scene)
    } finally {
      if (g) g.drawRange.count = count
      if (idle) {
        idle.visible = true
        idle.geometry.drawRange.count = Infinity
      }
    }
    Object.assign(stats, {
      level,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    })
    const now = performance.now()
    if (document.hidden) {
      spans = []
      before = undefined
      return
    }
    if (before === undefined) {
      before = begun = now
      return
    }
    spans.push(now - before)
    before = now
    if (now - begun < WINDOW || spans.length < 3) return
    const ms = (stats.ms = spans.sort((a, b) => a - b)[spans.length >> 1])
    spans = []
    begun = now
    if (!auto) return
    if (ms > LOWER && level < 2) {
      if (climbed) need = Math.min(100, need * 4)
      climbed = false
      select(ms > 95 ? 2 : level + 1)
    } // After a failed step up, wait much longer before the next one, to avoid oscillation.
    else if (level > 0 && ms < HIGHER && ++fast >= need) {
      climbed = true
      select(level - 1)
    } else if (ms >= HIGHER) fast = 0
  }
  return { draw, select }
}
