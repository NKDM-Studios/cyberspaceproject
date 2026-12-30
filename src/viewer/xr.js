// One animation loop shared by the screen and WebXR. Three handles the
// stereo views and the framebuffer. The user's flight is the parent of the
// tracked camera, so the first frame starts at the current place in the net.
import { Group } from './vendor/three/three.module.js'

const mode = 'immersive-vr'
export function setupXR(stage, { flight, draw, input, button, update, label, onError = () => {} }) {
  const { renderer, camera } = stage,
    manager = renderer.xr,
    system = globalThis.navigator?.xr
  const rig = new Group()
  let canEnter = false,
    run = null,
    disposed = false,
    check = 0
  function report(error) {
    try {
      onError(error)
    } catch {}
  }
  function refresh() {
    if (!button) return
    const active = !!run?.running
    button.hidden = disposed || (!canEnter && !active)
    button.disabled = !!run && (!active || !!run.stopping)
    button.setAttribute('aria-pressed', String(active))
    if (label) button.textContent = label(active)
  }
  async function detect() {
    const serial = ++check
    let supported = false
    if (globalThis.isSecureContext !== false && system?.requestSession && manager?.setSession) {
      try {
        supported = await system.isSessionSupported(mode)
      } catch {} // denied or unavailable
    }
    if (serial !== check || disposed) return false
    canEnter = supported === true
    if (!canEnter && run) await end()
    refresh()
    return canEnter
  }
  function finish(state) {
    if (run !== state) return
    run = null
    state.session?.removeEventListener('end', state.ended)
    // The input adapter saves the final tracked head pose into flight.
    for (const fn of [state.input && input, state.draw && draw]) {
      if (fn)
        try {
          fn.end()
        } catch (error) {
          report(error)
        }
    }
    if (state.saved) {
      const { near, far, enabled, parent } = state.saved
      camera.removeFromParent()
      parent?.add(camera)
      camera.position.copy(flight.pos)
      camera.quaternion.copy(flight.quat)
      camera.near = near
      camera.far = far
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld(true)
      manager.enabled = enabled
    }
    refresh()
  }
  async function end() {
    const state = run
    if (!state) return
    if (state.stopping) return state.stopping
    if (!state.session) {
      finish(state)
      return
    }
    state.stopping = Promise.resolve()
      .then(() => state.session.end())
      .catch(report)
      .finally(() => finish(state))
    refresh()
    return state.stopping
  }
  async function start() {
    if (disposed || run || !canEnter) return false
    const state = (run = { running: false })
    refresh()
    try {
      // This call is made synchronously in the click, before the first await.
      const session = await system.requestSession(mode, { optionalFeatures: ['hand-tracking'] })
      if (disposed || run !== state) {
        await session.end()
        return false
      }
      state.session = session
      state.ended = () => queueMicrotask(() => finish(state)) // let Three restore its render target first
      session.addEventListener('end', state.ended)
      state.saved = {
        near: camera.near,
        far: camera.far,
        enabled: manager.enabled,
        parent: camera.parent,
      }
      manager.setReferenceSpaceType('local')
      manager.enabled = true
      await manager.setSession(session)
      if (run !== state || state.stopping) return false
      rig.add(camera)
      state.draw = true
      draw.start(session)
      state.input = true
      input.start(session)
      state.running = true
      refresh()
      return true
    } catch (error) {
      if (run === state) {
        await end()
        report(error)
      }
      return false
    }
  }
  function loop(now, frame) {
    if (disposed) return
    const state = run
    if (!frame) {
      if (!state?.session) update(now)
      return
    }
    if (
      !state?.running ||
      state.stopping ||
      state.session !== frame.session ||
      state.session.visibilityState === 'hidden'
    )
      return
    try {
      const space = manager.getReferenceSpace()
      if (!space || !frame.getViewerPose(space)) return
      // The existing world step uses global coordinates. Apply the tracked
      // offset only during XR rendering, avoiding a second world transform.
      rig.position.set(0, 0, 0)
      rig.quaternion.identity()
      rig.updateMatrixWorld(true)
      input.frame(now, frame)
      update(now, frame)
      rig.position.copy(flight.pos)
      rig.quaternion.copy(flight.quat)
      camera.position.set(0, 0, 0)
      camera.quaternion.identity()
      camera.near = 0.05
      camera.updateProjectionMatrix()
      rig.updateMatrixWorld(true)
      draw.frame(now, frame)
    } catch (error) {
      report(error)
      void end()
    }
  }
  const toggle = () => {
    void (run ? end() : start())
  }
  const leave = () => {
    void end()
  }
  async function dispose() {
    if (disposed) return
    disposed = true
    button?.removeEventListener('click', toggle)
    system?.removeEventListener?.('devicechange', detect)
    renderer.domElement?.removeEventListener('webglcontextlost', leave)
    globalThis.removeEventListener?.('pagehide', leave)
    await end()
    renderer.setAnimationLoop(null)
    refresh()
  }
  refresh()
  button?.addEventListener('click', toggle)
  system?.addEventListener?.('devicechange', detect)
  renderer.domElement?.addEventListener('webglcontextlost', leave)
  globalThis.addEventListener?.('pagehide', leave)
  renderer.setAnimationLoop(loop)
  return {
    ready: detect(),
    refresh,
    start,
    end,
    dispose,
    get active() {
      return !!run?.running
    },
    get available() {
      return canEnter && !disposed
    },
    allowRide(type) {
      return !!run?.running && input.allowRide(type)
    },
    get activeRide() {
      return run?.running ? input.activeRide : null
    },
  }
}
