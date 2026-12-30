// Marks the rentable places (plan.js selects them ring by ring): instanced signs with "For rent"
// and the address, and a thin line along the fronts that ties them into a ring. Other free rooms
// are dark glass without a sign. The shader composes the address from digits. Halls stay closed
// until all their rooms can be rented.
import * as THREE from 'three'
import { V, PX, DPR } from './base.js'
import { faces, PLINTH, ROOM, dir } from './plan.js'
import { TINTS, SIGN } from './dawn.js'
import { t as trText } from './words.js'

export const WORDS = {
  get closed() {
    return trText('rent.closed')
  },
  get hallNote() {
    return trText('rent.hallNote')
  },
  part: (n) => trText('rent.part', { v0: n }),
  ring: (n, m) => trText('rent.ring', { v0: n, v1: m }),
}
const FONT = '"Bahnschrift", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  DIGITS = '0123456789-',
  MANY = 1024,
  WIDE = 5
// Plate colour of signs and gates, linear RGB.
export const PLATE = [0.01, 0.056, 0.104]

// Halls: offices side by side and one above the other without walls between them.
export function halls(rooms) {
  // Deterministic, so that every client gets the same halls. A hall ends as soon as one of its
  // offices is rented.
  const out = [],
    per = new Map()
  faces.forEach((f, i) => {
    const n = per.get(f.level) ?? 0
    if (f.count < WIDE + 2 || (i * 5 + f.level.no) % 7 !== 2 || n >= 3) return
    per.set(f.level, n + 1)
    const c0 = Math.floor((f.count - WIDE) / 2),
      list = []
    for (let s = 0; s < f.storeys; s++)
      for (let c = 0; c < WIDE; c++) {
        const r = rooms[f.first + s * f.count + c0 + c],
          a = c > 0 ? 1 : 0,
          b = c < WIDE - 1 ? 1 : 0
        list.push({
          r,
          walls:
            (f.side > 0 ? a + 2 * b : 2 * a + b) + (s > 0 ? 4 : 0) + (s < f.storeys - 1 ? 8 : 0),
        })
      }
    out.push({
      rooms: list.map((x) => x.r),
      walls: list.map((x) => x.walls),
      middle: list[Math.floor(WIDE / 2)].r,
      storeys: f.storeys,
    })
  })
  return out
}

// Sign texture: red is the letters, green is a glow around them.
function letters() {
  const c = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 }),
    g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1024, 512)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.globalCompositeOperation = 'lighter'
  const put = (text, x, y, w, h, size) => {
    g.font = `300 ${size}px ${FONT}`
    const wide = g.measureText(text).width
    if (wide > w * 0.94) g.font = `300 ${(size * w * 0.94) / wide}px ${FONT}`
    for (const [f, s] of [
      ['blur(12px)', 'rgba(0,255,0,.9)'],
      ['none', '#ff0000'],
    ]) {
      g.filter = f
      g.fillStyle = s
      g.fillText(text, x + w / 2, y + h * 0.54)
    }
  }
  put(trText('rent.office'), 0, 0, 1024, 192, 168)
  put(trText('rent.hall'), 0, 192, 1024, 160, 132)
  ;[...DIGITS].forEach((d, i) => put(d, i * 92, 368, 92, 144, 124))
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}
const VERT = `
  attribute vec4 digits;
  attribute vec4 shape;
  attribute vec3 hue;
  varying vec2 vU;
  varying vec2 vS;
  varying vec3 vC;
  flat varying vec4 vD;
  flat varying float vHall;
  varying float vA;
  void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    float d = distance(cameraPosition, w.xyz);
    vS = shape.xy;
    vHall = shape.z;
    vD = digits;
    vC = hue;
    vU = uv;
    vA = smoothstep(16.0, 46.0, d) * smoothstep(shape.w, shape.w * 0.62, d);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
const FRAG = `
  uniform sampler2D map;
  varying vec2 vU;
  varying vec2 vS;
  varying vec3 vC;
  flat varying vec4 vD;
  flat varying float vHall;
  varying float vA;
  float box(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    // A thin line of light at the lower edge.
    if (vA < 0.004) discard;
    vec2 u = vec2(gl_FrontFacing ? vU.x : 1.0 - vU.x, vU.y), p = (u - 0.5) * vS;
    float size = vS.y / 33.0, d = box(p, vS * 0.5, 0.7 * size), aa = max(fwidth(d), 1e-3),
      plate = smoothstep(0.0, -1.6 * aa, d), y = abs(p.y + 0.5 * vS.y - 1.1 * size),
      line = smoothstep(0.16 * size + aa, 0.16 * size - aa * 0.2, y)
      * min(1.0, 0.4 * size / aa + 0.3);
    // Words above, address below.
    vec2 dx = dFdx(u), dy = dFdy(u), t = vec2(0.0);
    vec2 a = vec2((u.x - 0.13) / 0.74, (u.y - 0.43) / 0.47);
    if (a.x > 0.0 && a.x < 1.0 && a.y > 0.0 && a.y < 1.0) {
      vec2 k = vHall > 0.5 ? vec2(1.0, 160.0 / 512.0) : vec2(1.0, 192.0 / 512.0),
        o = vHall > 0.5 ? vec2(0.0, 160.0 / 512.0) : vec2(0.0, 320.0 / 512.0),
        m = k / vec2(0.74, 0.47);
      t = textureGrad(map, o + a * k, dx * m, dy * m).rg;
    }
    float high = 0.27 * vS.y, wide = high * 0.50;
    vec2 b = vec2(p.x / wide + 2.5, (u.y - 0.14) / 0.27);
    if (b.x > 0.0 && b.x < 5.0 && b.y > 0.0 && b.y < 1.0) {
      float i = floor(b.x),
        n = i < 0.5 ? vD.x : i < 1.5 ? 10.0 : i < 2.5 ? vD.y : i < 3.5 ? vD.z : vD.w;
      vec2 k = vec2(92.0 / 1024.0, 144.0 / 512.0), m = k * vec2(0.76 * vS.x / wide, 1.0 / 0.27);
      t = max(t, textureGrad(map,
        vec2((floor(n + 0.5) + 0.12 + 0.76 * fract(b.x)) * k.x, b.y * k.y), dx * m, dy * m).rg
        * vec2(0.62, 0.40));
    }
    float rim = smoothstep(-3.2 * aa - 0.10 * size, -1.4 * aa, d);
    vec3 c = vec3(${PLATE.join(', ')}) + vC * rim * 0.16
      + mix(vC, vec3(${SIGN.letter.join(', ')}), ${SIGN.white.toFixed(2)}) * t.r
      * ${SIGN.letters.toFixed(2)}
      + vC * (t.g * ${SIGN.glow.toFixed(2)} + line * ${SIGN.line.toFixed(2)});
    gl_FragColor = vec4(c, plate * vA * clamp(${SIGN.cover.toFixed(2)} + 0.12 + t.r, 0.0, 1.0));
  }
`

export class Rent {
  constructor(rooms, parent, tints = TINTS) {
    this.rooms = rooms
    this.tints = tints
    this.list = []
    const at = (n, size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size),
      g = new THREE.PlaneGeometry(1, 1)
    this.data = { digits: at(MANY, 4), shape: at(MANY, 4), hue: at(MANY, 3) }
    for (const [k, a] of Object.entries(this.data)) g.setAttribute(k, a)
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { map: { value: letters() } },
        vertexShader: VERT,
        fragmentShader: FRAG,
      }),
      MANY,
    )
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
    parent.add(this.mesh)
    // Ring line: never thinner than a pixel, so that it stays steady from afar.
    this.line = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { px: PX, dpr: DPR },
        vertexShader: `
            attribute vec2 k;
            uniform float px;
            uniform float dpr;
            varying float vK;
            varying float vA;
            void main() {
              vec4 w = modelMatrix * vec4(position, 1.0);
              float d = distance(cameraPosition, w.xyz), one = 0.62 * dpr * d / px,
                half_ = max(0.45, one);
              w.y += k.x * half_;
              vK = k.x;
              vA = k.y * min(1.0, 0.45 / one + 0.45) * smoothstep(5200.0, 2600.0, d);
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
        fragmentShader: `
          varying float vK;
          varying float vA;
          void main() {
            gl_FragColor =
              vec4(vec3(${SIGN.letter.join(', ')}) * vA * (1.0 - vK * vK)
              * ${(SIGN.line * 1.5).toFixed(2)}, 1.0);
          }
        `,
      }),
    )
    this.line.frustumCulled = false
    this.line.renderOrder = 4
    parent.add(this.line)
  }
  // A faint strip of light along every front with an open place, brighter over the places.
  ring() {
    const p = [],
      k = [],
      strip = (f, a, b, y, r, light) => {
        const n = Math.max(1, Math.ceil(((b - a) * r) / 24))
        for (let i = 0; i < n; i++) {
          const u = dir(a + ((b - a) * i) / n, r, y),
            v = dir(a + ((b - a) * (i + 1)) / n, r, y)
          for (const [q, s] of [
            [u, -1],
            [v, -1],
            [v, 1],
            [u, -1],
            [v, 1],
            [u, 1],
          ]) {
            p.push(q.x, q.y, q.z)
            k.push(s, light)
          }
        }
      }
    for (const f of faces)
      for (let s = 0; s < f.storeys; s++) {
        const row = this.rooms.slice(f.first + s * f.count, f.first + (s + 1) * f.count)
        if (!row.some((r) => r.offer)) continue
        const y = f.level.y + PLINTH + (s + 1) * ROOM.h - 3,
          at = f.r + f.side * 13
        strip(f, f.from, f.to, y, at, 0.42)
        row.forEach((r, c) => {
          if (r.offer)
            strip(f, f.from + c * f.step, f.from + (c + 1) * f.step, y, at + f.side * 0.4, 1.0)
        })
      }
    const g = this.line.geometry
    this.line.geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
      .setAttribute('k', new THREE.BufferAttribute(new Float32Array(k), 2))
    g.dispose()
    this.line.visible = p.length > 0
  }
  choose() {
    return this.rooms.filter((r) => r.offer && !r.tenant && (!r.hall || r.hall.middle === r))
  }
  fill() {
    const m = new THREE.Matrix4(),
      { digits, shape, hue } = this.data
    let i = 0
    this.list = []
    const put = (r, at, q, w, h, hall, far) => {
      if (i >= MANY) return
      const [a, b] = r.id.split('/').at(-1).split('-')
      this.mesh.setMatrixAt(i, m.compose(at, q, V(w, h, 1)))
      digits.setXYZW(i, +a, +b[0], +b[1], +b[2])
      shape.setXYZW(i, w, h, hall ? 1 : 0, far)
      hue.setXYZ(i, ...(this.tints[r.level.no] ?? this.tints[0]))
      this.list.push({
        r,
        at,
        n: V(0, 0, 1).applyQuaternion(q),
        x: V(1, 0, 0).applyQuaternion(q),
        w,
        h,
      })
      i++
    }
    for (const r of (this.signed = this.choose())) {
      const h = r.hall,
        up = h ? r.h * h.storeys * 0.5 - 2 : r.h * 0.5
      put(
        r,
        r.front
          .clone()
          .addScaledVector(r.normal, h?.storeys > 1 ? 13 : 5)
          .add(V(0, up, 0)),
        r.q,
        h ? 176 : 72,
        h ? 62 : 33,
        h,
        h ? 1100 : 1000,
      )
    }
    this.ring()
    this.mesh.count = i
    this.mesh.instanceMatrix.needsUpdate =
      digits.needsUpdate =
      shape.needsUpdate =
      hue.needsUpdate =
        true
  }
  pick(o, d) {
    // The sign hit by a ray, in city coordinates.
    let best = null,
      far = 700
    const v = V()
    for (const s of this.list) {
      const k = d.dot(s.n)
      if (Math.abs(k) < 0.02) continue
      const t = v.copy(s.at).sub(o).dot(s.n) / k
      if (t < 0 || t > far) continue
      v.copy(o).addScaledVector(d, t).sub(s.at)
      if (Math.abs(v.y) > s.h / 2 || Math.abs(v.dot(s.x)) > s.w / 2) continue
      far = t
      best = s.r
    }
    return best && { room: best, at: far }
  }
}
