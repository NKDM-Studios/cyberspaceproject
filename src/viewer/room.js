// Interior of a place inside a node: a room with a hull in the node colours and the node signature
// on the horizon. The owner defines the rest. Leaving the hull exits the room. Scene resources are
// released. Used by the main view and the studio. Visitor actions never change the owner's
// document.
import { t as trText } from './words.js'
import * as THREE from 'three'
import { UNIT, V } from './base.js'
import { Built, gates, wipe } from './build.js'
import { crown } from './body.js'
import { makeDust } from './light.js'
import { address, landing } from './room-floor.js'
import { backdrop } from './backdrop.js'
import { Wide, WIDE } from './wide.js'
import { survey } from './lang.mjs'

const HULL = {
  v: `
    varying vec3 d;
    void main() {
      d = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  f: `
    varying vec3 d;
    uniform vec3 a;
    uniform vec3 b;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 n = normalize(d);
      float y = n.y, band = exp(-y * y * 26.0), low = exp(-(y + 0.16) * (y + 0.16) * 5.0),
        side = 0.6 + 0.4 * dot(normalize(n.xz + 1e-5), normalize(vec2(0.6, -0.8)));
      vec3 c = vec3(0.0035, 0.0045, 0.0058) + a * (band * 0.032 * side + low * 0.012)
        + b * (0.0045 * max(0.0, y) + band * 0.006);
      gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - 0.5) * 0.0018, 1.0);
    }
  `,
}

export class Room {
  // doc: full description. id: the place in it. environment: studio lighting.
  constructor(doc, id, key, environment, few = false) {
    const place = survey(doc).places.get(id)
    if (!place) throw new Error(trText('room.noSuchRoom'))
    const a = place.attrs,
      color = a.color ?? doc.attrs.color ?? '#ffb765',
      color2 = a.color2 ?? doc.attrs.color2 ?? '#ffe9c8',
      size = a.size ?? 24,
      r = (this.r = size * UNIT)
    this.reach = r * 1.05 // Further out a visitor leaves the room.
    Object.assign(this, { id, place, few, name: a.name ?? '', color, size })
    const s = (this.scene = new THREE.Scene())
    s.environment = environment
    s.environmentIntensity = 0.95
    const sun = new THREE.DirectionalLight('#fff1de', 1.5)
    sun.position.set(0.5, 0.9, 0.6)
    s.add(sun)
    if (a.sky) {
      this.backdrop = backdrop(s, a.sky, few)
      if (WIDE.includes(a.sky)) {
        this.wide = new Wide(s, a.sky, r, this.backdrop.uniforms, few)
        this.reach = this.wide.reach
        this.light = this.wide.light
      } else this.light = landing(s, r)
    } else {
      const hull = new THREE.Mesh(
        new THREE.SphereGeometry(r * 1.3, 64, 40),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          uniforms: { a: { value: new THREE.Color(color) }, b: { value: new THREE.Color(color2) } },
          vertexShader: HULL.v,
          fragmentShader: HULL.f,
        }),
      )
      hull.renderOrder = -10
      s.add(hull)
      const horizon = (this.horizon = crown(key, color2, 1))
      horizon.material.color.multiplyScalar(0.55)
      horizon.material.transparent = true
      horizon.material.opacity = 0.8
      horizon.material.depthWrite = false
      horizon.scale.set(r * 1.12, r * 1.12, r * 0.6)
      horizon.rotation.x = Math.PI / 2
      horizon.renderOrder = -9
      s.add(horizon)
    }
    if (!a.sky) {
      this.dust = makeDust(few ? 120 : 260)
      s.add(this.dust)
    }
    const children = [
      ...place.children,
      ...gates(place, size * 0.55, color2, true),
      ...address(place, size),
    ]
    this.built = new Built(
      doc,
      { ...place, children },
      { color, material: doc.attrs.material ?? 'metal', key: key + '/' + id },
    )
    if (!this.light && this.built.assets.some((row) => row.el.movie)) this.light = landing(s, r)
    this.world = new THREE.Group()
    this.world.scale.setScalar(UNIT)
    this.world.add(this.built.group)
    s.add(this.world)
    s.updateMatrixWorld(true)
  }
  get arrival() {
    return V(0, this.r * 0.04, this.r * (this.few && this.backdrop ? 0.86 : 0.6))
  }
  update(dt, camera, speed) {
    if (this.horizon) this.horizon.rotation.z += dt * 0.006
    this.built.move(dt)
    this.wide?.update(dt)
    this.dust?.userData.update(camera, speed, dt)
    this.film?.tick(camera)
    if (this.light) this.light.value = this.film ? 1 : 0
  }
  dispose() {
    if (this.question?.open) this.question.dispatchEvent(new Event('cancel', { cancelable: true }))
    this.film?.close()
    this.backdrop?.dispose()
    this.built.dispose()
    wipe(this.scene)
  }
}
