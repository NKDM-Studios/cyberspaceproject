// The ring gates of Cyber Central: a film of light in each ring and a sign naming the destination.
// Flying through leads inwards to the square or outwards to the view of the whole net. The glass
// between the rings is solid.
import * as THREE from 'three'
import { V } from './base.js'
import { HULL } from './plan.js'
import { t, face } from './words.js'

// The rings as built in city.js, and the height of their centers.
const RINGS = [
    { r: 340, far: HULL * 0.965, sign: 1, wide: 330 },
    { r: 168, far: 2098, sign: -1, wide: 210 },
  ],
  LEVEL = 95
const flow = {
  vertexShader: `varying vec2 vU; varying float vFar;
    void main() {
      vU = uv * 2.0 - 1.0;
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      vFar = length(p.xyz);
      gl_Position = projectionMatrix * p;
    }`,
  // Waves run from the ring to the center with a slight bend. They are clearer at close range; the
  // center stays clear.
  fragmentShader: `
    uniform float time;
    varying vec2 vU;
    varying float vFar;
    void main() {
      float r = length(vU), a = atan(vU.y, vU.x), near = smoothstep(2600.0, 250.0, vFar);
      if (r > 1.0) discard;
      float bend = 0.05 * sin(a * 3.0 + time * 0.5) + 0.03 * sin(a * 7.0 - time * 0.8);
      float wave = pow(0.5 + 0.5 * sin((r + bend) * 34.0 + time * 1.5), 9.0);
      float fine = pow(0.5 + 0.5 * sin(a * 48.0 + r * 9.0 - time * 0.6), 14.0);
      float edge = pow(r, 9.0),
        skin = 0.10 * edge + (0.05 + 0.10 * near) * wave * r * r
        + (0.04 + 0.16 * near) * fine * edge;
      gl_FragColor = vec4(mix(vec3(0.10, 0.42, 0.75), vec3(0.65, 0.93, 1.0), wave * r) * skin, 1.0);
    }
  `,
}

function write(sheet, name, note) {
  const g = sheet.getContext('2d'),
    { width: w, height: h } = sheet
  g.clearRect(0, 0, w, h)
  g.fillStyle = 'rgba(4, 16, 28, 0.86)'
  g.fillRect(0, 0, w, h)
  g.strokeStyle = '#9fe6ff'
  g.lineWidth = 6
  g.strokeRect(5, 5, w - 10, h - 10)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const line = (text, y, high, color) => {
    for (let size = high; size > 20; size -= 4) {
      g.font = `300 ${size}px "Bahnschrift", ${face(text)}`
      if (g.measureText(text).width < w - 70) break
    }
    g.fillStyle = color
    g.fillText(text, w / 2, y)
  }
  line(name, h * 0.4, 118, '#f2fcff')
  line(note, h * 0.77, 54, '#9fe6ff')
}

export class Portals {
  constructor(axes, group) {
    this.time = { value: 0 }
    this.signs = []
    this.gates = axes.flatMap((axis) =>
      RINGS.map((ring) => ({
        ...ring,
        axis,
        at: axis.clone().multiplyScalar(ring.far).setY(LEVEL),
      })),
    )
    const skin = (this.skin = new THREE.ShaderMaterial({
      ...flow,
      uniforms: { time: this.time },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }))
    for (const sign of [1, -1]) {
      const sheet = Object.assign(document.createElement('canvas'), { width: 1024, height: 288 }),
        map = new THREE.CanvasTexture(sheet)
      map.colorSpace = THREE.SRGBColorSpace
      map.anisotropy = 4
      this.signs.push({
        sign,
        sheet,
        map,
        look: new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }),
      })
    }
    for (const g of this.gates) {
      const disc = new THREE.Mesh(new THREE.PlaneGeometry(g.r * 1.96, g.r * 1.96), skin),
        high = (g.wide * 288) / 1024
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(g.wide, high),
        this.signs.find((s) => s.sign === g.sign).look,
      )
      disc.position.copy(g.at)
      board.position.copy(g.at).add(V(0, g.r + high / 2 + g.r * 0.05, 0))
      for (const m of [disc, board]) {
        m.lookAt(m.position.clone().addScaledVector(g.axis, g.sign))
        m.renderOrder = 3
        group.add(m)
      }
    }
    this.name()
    addEventListener('wordschange', () => this.name())
    document.fonts?.ready.then(() => this.name())
  }
  name() {
    for (const { sign, sheet, map } of this.signs) {
      write(
        sheet,
        ...(sign > 0
          ? ['Cyber Central', t('guest.enter')]
          : [t('central.net'), t('prefs.overview')]),
      )
      map.needsUpdate = true
    }
  }
  update(dt, quiet) {
    if (!quiet) this.time.value += Math.min(dt, 0.1)
  }
  // The ring passed between two points, both seen from the middle of the city.
  crossed(from, to) {
    for (const g of this.gates) {
      const a = from.clone().sub(g.at).dot(g.axis),
        b = to.clone().sub(g.at).dot(g.axis)
      if (
        a * b < 0 &&
        from
          .clone()
          .lerp(to, a / (a - b))
          .distanceTo(g.at) <
          g.r - 4
      )
        return { what: b < a ? 'square' : 'net' }
    }
    return null
  }
}
