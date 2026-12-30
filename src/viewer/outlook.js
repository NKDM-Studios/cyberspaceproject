// The first view: the threads of the whole net, with the city small at the lower right (near the
// middle on a narrow screen). First-time visitors start with this view and fly towards it.
import * as THREE from 'three'

// Distance of the camera from the city.
const degrees = Math.PI / 180,
  SIDE = 23 * degrees,
  HEIGHT = 2 * degrees,
  FAR = 27000

// Camera position and rotation that put the city at a fixed point of the screen for any aspect
// ratio.
function outlook(at, camera) {
  const wide = camera.aspect >= 1,
    [x, y, far] = wide ? [0.43, -0.46, FAR] : [0.2, -0.24, FAR * 1.35]
  const out = new THREE.Vector3(
    Math.sin(SIDE) * Math.cos(HEIGHT),
    Math.sin(HEIGHT),
    Math.cos(SIDE) * Math.cos(HEIGHT),
  )
  const eye = at.clone().addScaledVector(out, far),
    to = out.clone().negate(),
    high = Math.tan((camera.fov * degrees) / 2)
  // Direction to the city in camera space.
  const seen = new THREE.Vector3(x * high * camera.aspect, y * high, -1).normalize()
  const pitch = Math.asin(to.y / Math.hypot(seen.y, seen.z)) - Math.atan2(seen.y, -seen.z)
  const yaw =
    Math.atan2(to.x, to.z) - Math.atan2(seen.x, seen.y * Math.sin(pitch) + seen.z * Math.cos(pitch))
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))
  const target = eye.clone().add(new THREE.Vector3(0, 0, -far).applyQuaternion(turn))
  return { eye, target, turn, out }
}

// Fly to the same view from the current position.
export function toNet({ camera, at, travel }) {
  const { eye, target } = outlook(at, camera)
  travel(eye, target, 4)
}

// True on the first call in this browser. Example nodes are switched on automatically only once;
// later the user's choice applies.
export function firstTime() {
  try {
    if (localStorage.getItem('cyberspace-net')) return false
    localStorage.setItem('cyberspace-net', '1')
    // Without storage every call returns true.
  } catch {}
  return true
}

// Intro flight: starts a little farther out and to the side, already facing almost the final
// direction. seconds: duration of the flight.
export function arrive({ flight, camera, at, travel, seconds = 22 }) {
  const { eye, target, turn, out } = outlook(at, camera),
    far = eye.distanceTo(at)
  const side = new THREE.Vector3(0, 1, 0).cross(out).normalize()
  flight.pos
    .copy(eye)
    .addScaledVector(out, far * 0.4)
    .addScaledVector(side, far * 0.12)
  flight.quat.copy(turn)
  camera.position.copy(flight.pos)
  camera.quaternion.copy(turn)
  travel(eye, target, seconds)
  flight.trip.k = 0.5
  // Keep looking at the net instead of the flight direction.
  flight.trip.d = 0
  // The flight is already moving in the first frame.
  flight.trip.t = Math.max(flight.trip.t, 0.3)
}
