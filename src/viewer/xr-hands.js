// Consent applies to one immersive session. Without it no pose is read for sharing, no tracking
// request is made and no peer movement is kept.
import * as T from './vendor/three/three.module.js'
import { packPose, unpackPose } from './xr-pose.mjs'
import { t } from './words.js'

function transform(value, yaw, base) {
  const at = new T.Vector3().copy(value.position)
  if (base) at.sub(base)
  const angle = new T.Quaternion().copy(value.orientation)
  if (Math.abs(angle.length() - 1) > 0.02) throw Error('Tracking lost')
  return {
    position: at.applyQuaternion(yaw).toArray(),
    orientation: angle.premultiply(yaw).normalize().toArray(),
  }
}
export function trackedPose(frame, space, yaw) {
  const head = frame.getViewerPose(space)?.transform
  if (!head) return null
  const pose = { head: transform(head, yaw) }
  for (const source of frame.session.inputSources ?? []) {
    const side = source.handedness
    if (!['left', 'right'].includes(side) || pose[side]) continue
    const wrist = source.hand?.get('wrist')
    const value = wrist
      ? frame.getJointPose(wrist, space)
      : source.gripSpace
        ? frame.getPose(source.gripSpace, space)
        : null
    if (value?.transform) pose[side] = transform(value.transform, yaw, head.position)
  }
  return packPose(pose)
}

function request(body, stop = false) {
  return fetch('/talk', {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: stop,
    signal: AbortSignal.timeout(750),
  })
}

export function withXRHands(viewer, button, input) {
  const { live, stage, flight } = viewer
  const box = Object.assign(document.createElement('input'), {
    type: 'checkbox',
    id: 'xr-share',
    checked: false,
    autocomplete: 'off',
  })
  const label = Object.assign(document.createElement('label'), {
    className: 'panel',
    hidden: true,
    htmlFor: box.id,
  })
  const text = document.createTextNode('')
  label.append(box, text)
  button.after(label)
  Object.assign(label.style, {
    position: 'fixed',
    bottom: 'max(2.2rem,calc(env(safe-area-inset-bottom) + 2.2rem))',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '6',
    padding: '.5em .8em',
    fontSize: '.8rem',
    width: 'max-content',
    maxWidth: 'calc(100vw - 2rem)',
    textAlign: 'center',
  })
  let session,
    enabled = false,
    sent = false,
    serial = 0,
    busy = false,
    next = 0
  const valid = () => live.authenticated && !live.guest
  function refresh() {
    text.data = ' ' + t('xr.share')
    label.hidden = button.hidden || !!session || !valid()
    box.disabled = button.disabled || label.hidden
    if (!valid()) box.checked = false
  }
  const observer = new MutationObserver(refresh)
  observer.observe(button, {
    attributes: true,
    attributeFilter: ['hidden', 'disabled', 'aria-pressed'],
  })
  addEventListener('wordschange', refresh)
  live.xrControls = refresh
  refresh()
  function revoke() {
    enabled = false
    serial++
    live.xrTracks.clear()
    if (sent) void request({ action: 'hands', avatar: live.id, value: false }, true).catch(() => {})
    sent = false
    box.checked = false
  }
  function visible() {
    if (session?.visibilityState && session.visibilityState !== 'visible') revoke()
  }
  addEventListener('pagehide', revoke)
  function start(value) {
    input.start(value)
    session = value
    enabled = valid() && box.checked
    next = 0
    session.addEventListener('visibilitychange', visible)
    refresh()
  }
  function end() {
    session?.removeEventListener('visibilitychange', visible)
    session = null
    revoke()
    refresh()
    input.end()
  }
  async function share(pose, place, stamp) {
    const id = serial
    busy = sent = true
    try {
      const response = await request({
        action: 'hands',
        value: true,
        avatar: live.id,
        place,
        data: pose,
      })
      if (!response.ok) return
      const result = await response.json()
      if (
        id !== serial ||
        !enabled ||
        !valid() ||
        live.xrPlace?.().place !== place ||
        !result.ok ||
        !Array.isArray(result.frames)
      )
        return
      live.xrTracks.clear()
      for (const row of result.frames.slice(0, 8)) {
        if (
          typeof row.key !== 'string' ||
          !Number.isFinite(row.age) ||
          row.age < 0 ||
          row.age >= 600
        )
          continue
        live.xrTracks.set(row.key, { ...unpackPose(row.data), at: stamp - row.age })
      }
    } catch {
      // Keep the normal avatar if tracking or the peer is lost.
    } finally {
      busy = false
    }
  }
  function frame(now, current) {
    input.frame(now, current)
    if (!enabled) return
    if (
      !valid() ||
      session !== current.session ||
      (session.visibilityState && session.visibilityState !== 'visible')
    )
      return revoke()
    if (busy || now < next) return
    next = now + 200
    try {
      const here = live.xrPlace?.()
      if (!here?.place || here.avatar !== live.id) {
        live.xrTracks.clear()
        return
      }
      const sample = trackedPose(current, stage.renderer.xr.getReferenceSpace(), flight.quat)
      if (sample) void share(sample, here.place, performance.now())
    } catch {
      live.xrTracks.clear()
    }
  }
  return {
    start,
    frame,
    end,
    allowRide: (type) => input.allowRide(type),
    get activeRide() {
      return input.activeRide
    },
    get speed() {
      return input.speed
    },
    get pointing() {
      return input.pointing
    },
  }
}
