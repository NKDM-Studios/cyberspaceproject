// Full screen: a button in the corner, a switch in the view menu and F11. The keyboard lock lets
// Ctrl+W reach the page in full screen; in a window the browser takes it. Escape still closes rooms
// and panels; holding it leaves full screen. Without browser support the controls are removed.
export function fullScreen(menu = document.querySelector('#menu')) {
  const root = document.documentElement
  const row = menu.querySelector('#full'),
    corner = document.querySelector('#full-button')
  const enter = root.requestFullscreen ?? root.webkitRequestFullscreen
  const leave = document.exitFullscreen ?? document.webkitExitFullscreen
  const active = () => !!(document.fullscreenElement ?? document.webkitFullscreenElement)
  if (!enter || !(document.fullscreenEnabled ?? document.webkitFullscreenEnabled)) {
    row.remove()
    corner?.remove()
    return
  }

  async function toggle() {
    try {
      if (active()) {
        navigator.keyboard?.unlock?.()
        await leave.call(document)
        return
      }
      await enter.call(root, { navigationUI: 'hide' })
      await navigator.keyboard?.lock?.(['Escape', 'KeyW'])
    } catch {
      /* The browser refused; nothing changes. */
    }
  }
  const mark = () => {
    row.setAttribute('aria-checked', active())
    corner?.setAttribute('aria-pressed', active())
  }
  row.onclick = toggle
  if (corner) corner.onclick = toggle
  addEventListener('keydown', (e) => {
    if (e.code !== 'F11' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    if (!e.repeat) toggle()
  })
  for (const name of ['fullscreenchange', 'webkitfullscreenchange'])
    document.addEventListener(name, mark)
  mark()
}
