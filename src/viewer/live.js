// Display nearby people and track changes in their live state.
// The main view and proximity code use Live. Never infer occupancy from a remembered place.
import { t as trText, number } from './words.js'
import { local } from './host.js'
// Positions are relative to the current node or city because each viewer arranges its own space.
import * as THREE from 'three'
import { Travellers } from './avatar.js'
import { Models } from './models.js'
import { WristLights } from './xr-people.js'

const AHEAD = new THREE.Vector3(0, 0, -1),
  UP = new THREE.Vector3(0, 1, 0)
const me = 'v' + crypto.getRandomValues(new Uint32Array(3)).reduce((s, n) => s + n.toString(36), '')
const vector = (values) =>
  Array.isArray(values) &&
  values.length === 3 &&
  values.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)
export const NEAR = 1500 // Distance in units around a node within which travellers see each other.

function queueNotice(es) {
  const places = new Map(),
    progress = new Map()
  let label = null
  const reset = () => {
    places.clear()
    progress.clear()
    label?.remove()
  }
  es.addEventListener('error', reset)
  es.addEventListener('turn', (e) => {
    const { id, place, percent } = JSON.parse(e.data)
    if (!Number.isSafeInteger(id)) return reset()
    if (Number.isInteger(place) && place > 0 && place <= 512 && places.size < 32)
      places.set(id, place)
    else places.delete(id)
    if (Number.isInteger(percent) && percent >= 0 && percent < 100 && progress.size < 32)
      progress.set(id, percent)
    else progress.delete(id)
    const details = []
    if (places.size)
      details.push(trText('live.waitingPlace', { v0: number(Math.min(...places.values())) }))
    for (const n of progress.values())
      details.push(trText('live.receiving', { v0: number(n / 100, { style: 'percent' }) }))
    if (!details.length) return reset()
    const text = details.join(' · ')
    label ??= Object.assign(document.createElement('div'), { id: 'waiting-place', role: 'status' })
    if (label.textContent !== text) label.textContent = text
    if (!label.isConnected) document.body.append(label)
  })
  return reset
}

// A click on the symbol beside the clock looks for this window by its title.
let plainTitle, unmark
function marked(mark) {
  plainTitle ??= document.title
  document.title = mark
  clearTimeout(unmark)
  unmark = setTimeout(() => {
    document.title = plainTitle
    plainTitle = undefined
  }, 3200)
}

export class Live {
  constructor(scene, { onNodes, onLost, ...owner }) {
    this.id = me
    this.lights = new Travellers(scene, 500)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3000), 3))
    this.dots = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color: 0xbce7ff, size: 3, sizeAttenuation: false }),
    )
    this.dots.visible = false
    this.dots.frustumCulled = false
    scene.add(this.dots)
    this.models = new Models(scene, { limit: 0 })
    this.xrTracks = new Map()
    this.wrists = new WristLights(scene)
    this.guest = false
    this.allowGuests = false
    Object.assign(this, {
      scene,
      others: new Map(),
      sent: 0,
      last: new THREE.Vector3(1e9),
      at: () => null,
    })
    if (!local) {
      this.receive = onNodes
      this.send = this.close = () => {}
      return
    }
    const es = new EventSource('live'),
      reset = queueNotice(es)
    this.close = () => {
      reset()
      es.close()
      this.wrists.dispose()
      this.xrTracks.clear()
    }
    es.addEventListener('avatarOffer', async (e) =>
      (await import('./avatar-studio.js')).previewOffer(JSON.parse(e.data)),
    )
    es.addEventListener('avatarView', (e) => {
      this.avatarView?.(JSON.parse(e.data))
      this.reloadSelf?.()
    })
    es.addEventListener('front', (e) => marked(JSON.parse(e.data)))
    es.addEventListener('nodes', (e) => onNodes(JSON.parse(e.data)))
    for (const [name, use] of Object.entries(owner))
      // draft, files, work: sent to the owner only.
      es.addEventListener(name, (e) => use(JSON.parse(e.data)))
    es.addEventListener('pose', (e) => {
      const p = JSON.parse(e.data)
      if (!this.authenticated || (this.allowGuests && /^g-[a-z0-9]{3,48}$/.test(p.id))) {
        this.pose({ ...p, guest: true })
        const o = this.others.get(p.id)
        if (o && p.greet === true) o.wave = performance.now()
      }
    })
    es.addEventListener('error', () => onLost?.(true))
    es.addEventListener('open', () => onLost?.(false))
  }
  into(scene) {
    this.scene = scene
    this.lights.into(scene)
    scene.add(this.dots)
    this.dots.visible = false
    this.models.into(scene)
    this.wrists.into(scene)
    this.xrTracks.clear()
    for (const o of this.others.values()) o.first = true
  }
  publicLights(node, door, rows) {
    const g = this.dots.geometry
    let n = 0
    for (const row of rows)
      if (row.length === 4) g.attributes.position.setXYZ(n++, row[1], row[2], row[3])
    g.attributes.position.needsUpdate = true
    g.setDrawRange(0, n)
    this.publicVisit = n ? { node, door, until: performance.now() + 5000 } : null
  }
  pose({ node, id, position, direction, place, guest = false, address = '' }) {
    if (
      typeof node !== 'string' ||
      typeof id !== 'string' ||
      id === me ||
      id === 'g-' + me ||
      !vector(position) ||
      !vector(direction) ||
      Math.hypot(...direction) < 1e-8
    )
      return
    let o = this.others.get(id)
    if (!o) {
      if (this.others.size >= 500) return
      const tag = Object.assign(document.createElement('div'), {
          className: 'tag guest',
          textContent: trText('live.guest'),
        }),
        b = new THREE.Object3D()
      b.visible = false
      document.querySelector('#tags').append(tag)
      this.others.set(id, (o = { body: b, tag, first: true, guest, address }))
    }
    const door = typeof place === 'string' ? place : null
    if (o.node !== node || o.place !== door) o.first = true
    Object.assign(o, {
      node,
      place: door,
      position: new THREE.Vector3(...position),
      direction: new THREE.Vector3(...direction).normalize(),
      seen: performance.now(),
    })
  }
  // node: nearest reachable real node. at: its position in this view.
  send(node, at, pos, quat, place) {
    // The owner exchanges positions only with admitted peers, over encrypted presence.
    if (this.authenticated && !this.guest) return
    const now = performance.now(),
      far = pos.distanceTo(this.last)
    if (
      !node ||
      this.posePending ||
      now < this.poseAfter ||
      at.distanceTo(pos) > NEAR ||
      now - this.sent < (far > 0.05 ? 125 : 1500)
    )
      return
    this.sent = now
    this.last.copy(pos)
    const round = (v) => v.toArray().map((n) => +n.toFixed(2))
    // A delayed request can otherwise overtake another on the 10 Hz route.
    this.posePending = true
    fetch('pose', {
      method: 'POST',
      signal: AbortSignal.timeout(2400),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        node,
        id: 'g-' + me,
        position: round(pos.clone().sub(at)),
        direction: round(AHEAD.clone().applyQuaternion(quat)),
        place,
      }),
    })
      .then(
        (reply) => {
          this.poseAfter = performance.now() + (reply?.status === 429 ? 1500 : 105)
        },
        () => {
          this.poseAfter = performance.now() + 1500
        },
      )
      .finally(() => {
        this.posePending = false
      })
  }
  apart(pos, quat, dt) {
    // Personal space: avatars cannot occupy the same spot.
    for (const [id, o] of this.others) {
      if (!o.body.visible) continue
      const v = pos.clone().sub(o.body.position),
        d = v.length()
      if (d > 16) continue
      if (d < 0.6) v.set(me < id ? 1 : -1, 0, 0).applyQuaternion(quat)
      pos.addScaledVector(v.normalize(), (16 - d) * Math.min(1, dt * 2.5))
    }
  }
  update(dt, eye, tag) {
    const now = performance.now()
    const visit = this.publicVisit
    const base = visit && now < visit.until && this.at(visit.node, visit.door)
    this.dots.visible = !!base
    if (base) this.dots.position.copy(base)
    this.lights.begin()
    this.wrists.begin()
    for (const [k, p] of this.xrTracks) if (now - p.at >= 600 || this.guest) this.xrTracks.delete(k)
    for (const [id, o] of this.others) {
      const home = this.at(o.node, o.place)
      if (now - o.seen > 5000 || (o.guest && this.authenticated && !this.allowGuests)) {
        o.tag.remove()
        this.others.delete(id)
        continue
      }
      o.body.visible = false
      if (!home) {
        o.tag.style.visibility = 'hidden'
        delete o.body.userData.xrHands
        continue
      }
      const at = o.position.clone().add(home)
      const tracked = !o.guest && this.xrTracks.get(o.key)
      if (tracked) at.add(new THREE.Vector3().fromArray(tracked.head.position))
      else if (o.body.userData.xrHands) delete o.body.userData.xrHands
      o.body.position.lerp(
        at,
        o.first || at.distanceTo(o.body.position) > 600 ? 1 : 1 - Math.exp(-dt * 7),
      )
      o.first = false
      const rotation = tracked
        ? new THREE.Quaternion().fromArray(tracked.head.orientation)
        : new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().lookAt(new THREE.Vector3(), o.direction, UP),
          )
      o.body.quaternion.slerp(rotation, 1 - Math.exp(-dt * (tracked ? 17 : 7)))
      const distance = o.body.position.distanceTo(eye)
      if (distance < 3) {
        o.tag.style.visibility = 'hidden'
        continue
      }
      o.body.visible = true
      o.body.scale.setScalar(Math.max(1, Math.min(distance / 185, 3.8)))
      if (tracked && distance < 185) {
        o.body.scale.setScalar(0.36)
        this.wrists.draw(o.body, tracked, dt)
      }
      tag(o.body.position.clone().add(new THREE.Vector3(0, 2.2, 0)), o.tag, -14, 700)
    }
    this.models.update(dt, eye, this.others.values())
    for (const o of this.others.values())
      if (o.body.visible) {
        const body = this.models.placeholder(o)
        if (body)
          this.lights.put(
            body,
            o.address,
            now / 1000,
            Math.max(0, 1 - (now - (o.wave ?? -10000)) / 2600),
            o.color,
          )
      }
    this.lights.end()
    this.wrists.end()
  }
}
