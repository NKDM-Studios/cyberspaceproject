// Threads and strands of light. A thread is drawn only for a real relation and ends at doors.
// Ribbons: many curves in one mesh, at least minPx wide on screen, with travelling pulses.
import * as THREE from 'three'
import { DAY, INK, LIT } from './base.js'

const VERT = `
  attribute vec3 along;
  attribute float side;
  attribute vec4 info;
  attribute vec3 tint;
  attribute float bright;
  uniform float pxScale;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vBright;
  varying float vRate;
  varying float vFade;
  void main() {
    vec4 v = modelViewMatrix * vec4(position, 1.0);
    vec3 t = normalize((modelViewMatrix * vec4(along, 0.0)).xyz);
    vec3 across = cross(t, normalize(v.xyz + vec3(1e-5)));
    float l = length(across);
    across = l > 1e-4 ? across / l : vec3(0.0, 1.0, 0.0);
    float dist = max(-v.z, 0.1), want = info.x, least = info.y * dist * pxScale;
    float w = max(want, least);
    vFade = mix(1.0, clamp(want / least, 0.35, 1.0), step(want, least))
      * smoothstep(2.0, 26.0, dist);
    v.xyz += across * side * w * 2.2;
    vUv = vec2(info.z, side);
    vRate = info.w;
    vTint = tint;
    vBright = bright;
    gl_Position = projectionMatrix * v;
  }
`
const FRAG =
  LIT +
  `
    uniform float time;
    varying vec2 vUv;
    varying vec3 vTint;
    varying float vBright;
    varying float vRate;
    varying float vFade;
    void main() {
      float s = abs(vUv.y), core = exp(-s * s * 9.0), halo = exp(-s * 3.2) * 0.14 * (1.0 - s);
      float p = fract(vUv.x - time * abs(vRate)),
        pulse = vRate == 0.0 ? 0.0 : exp(-pow((p - 0.5) * 34.0, 2.0));
      vec3 c = vTint * (core + halo) * vBright
        + vec3(0.32, 0.62, 0.74) * pulse * (core * 2.6 + halo * 2.0) * step(0.2, vBright);
      gl_FragColor = lit(c * vFade);
    }
  `

export class Ribbons {
  constructor() {
    this.items = []
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { time: { value: 0 }, pxScale: { value: 0.001 }, day: DAY },
      ...INK,
      side: THREE.DoubleSide,
    })
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
  }
  clear() {
    this.items.length = 0
  }
  // points: sampled curve. id: the relation this ribbon represents. rate: pulses per second, 0 =
  // none.
  add(
    points,
    { id = '', color = '#ffdcae', width = 0.04, px = 1.1, rate = 0, repeat = 1, bright = 1 } = {},
  ) {
    this.items.push({ points, id, color: new THREE.Color(color), width, px, rate, repeat, bright })
  }
  build() {
    const n = this.items.reduce((s, i) => s + i.points.length * 2, 0)
    const pos = new Float32Array(n * 3),
      along = new Float32Array(n * 3),
      side = new Float32Array(n),
      info = new Float32Array(n * 4),
      tint = new Float32Array(n * 3),
      bright = new Float32Array(n),
      index = []
    let v = 0
    for (const it of this.items) {
      const p = it.points,
        m = p.length
      it.from = v
      let len = 0
      for (let i = 0; i < m; i++) {
        const a = p[Math.max(0, i - 1)],
          b = p[Math.min(m - 1, i + 1)]
        if (i) len += p[i].distanceTo(p[i - 1])
        for (const s of [-1, 1]) {
          pos.set([p[i].x, p[i].y, p[i].z], v * 3)
          along.set([b.x - a.x, b.y - a.y, b.z - a.z], v * 3)
          side[v] = s
          info.set([it.width, it.px, (i / (m - 1)) * it.repeat, it.rate], v * 4)
          tint.set([it.color.r, it.color.g, it.color.b], v * 3)
          bright[v] = it.bright
          if (i < m - 1) index.push(...(s < 0 ? [v, v + 2, v + 1] : [v, v + 1, v + 2]))
          v++
        }
      }
      it.to = v
      it.length = len
    }
    const g = this.mesh.geometry
    for (const [k, a, s] of [
      ['position', pos, 3],
      ['along', along, 3],
      ['side', side, 1],
      ['info', info, 4],
      ['tint', tint, 3],
      ['bright', bright, 1],
    ])
      g.setAttribute(k, new THREE.BufferAttribute(a, s))
    g.setIndex(index)
  }
  // fn(id) returns the brightness of a relation.
  light(fn) {
    const a = this.mesh.geometry.attributes.bright
    if (!a) return
    for (const it of this.items) a.array.fill(fn(it.id, it) * it.bright, it.from, it.to)
    a.needsUpdate = true
  }
  update(time, camera, height) {
    this.material.uniforms.time.value = time
    this.material.uniforms.pxScale.value =
      (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height
  }
}

// Curved path between two doors. It leaves a place away from its center and does not cut through
// it.
export function thread(a, aCentre, b, bCentre, bend = 0.3, n = 64) {
  const d = a.distanceTo(b),
    out = (p, c) => {
      const v = p.clone().sub(c)
      return v.lengthSq() < 0.01 ? new THREE.Vector3() : v.normalize().multiplyScalar(d * bend)
    }
  const side = new THREE.Vector3()
    .subVectors(b, a)
    .cross(new THREE.Vector3(0.31, 0.83, 0.46))
    .normalize()
    .multiplyScalar(d * bend * 0.8)
  const curve = new THREE.CubicBezierCurve3(
      a,
      a.clone().add(out(a, aCentre)).add(side),
      b.clone().add(out(b, bCentre)).addScaledVector(side, -0.6),
      b,
    ),
    at = (s) => s * s * s * (s * (s * 6 - 15) + 10)
  // More points at both ends, where the viewer is.
  return Array.from({ length: n + 1 }, (_, i) => curve.getPoint(at(i / n)))
}

// Over a central globe: along the great circle, higher for longer distances.
export function arch(a, b, n = 64) {
  const u = a.clone().normalize(),
    w = b.clone().normalize(),
    angle = u.angleTo(w),
    axis = u.clone().cross(w)
  if (axis.lengthSq() < 1e-9) axis.set(0, 1, 0).cross(u)
  axis.normalize()
  const la = a.length(),
    lb = b.length(),
    up = Math.min(la, lb) * 0.16 * Math.min(1, angle * 0.9)
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      s = t * t * (3 - 2 * t)
    return i === n
      ? b.clone()
      : u
          .clone()
          .applyAxisAngle(axis, angle * s)
          .multiplyScalar(la + (lb - la) * s + up * Math.sin(Math.PI * s))
  })
}

// Strand: several wires running together like the cores of a cable, fanned out at both ends.
export function strand(a, b, count, { spread = 60, core = 5, bend = 0.22, n = 90, seed = 1 } = {}) {
  let s = seed * 7919 + 11
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647,
    dir = new THREE.Vector3().subVectors(b, a),
    len = dir.length()
  const side = dir
      .clone()
      .cross(new THREE.Vector3(rnd() - 0.5, 1, rnd() - 0.5))
      .normalize(),
    other = dir.clone().cross(side).normalize()
  const mid1 = a
      .clone()
      .lerp(b, 0.33)
      .addScaledVector(side, len * bend * (rnd() - 0.3)),
    mid2 = a
      .clone()
      .lerp(b, 0.67)
      .addScaledVector(side, -len * bend * (rnd() - 0.3))
      .addScaledVector(other, len * bend * (rnd() - 0.5))
  const axis = new THREE.CatmullRomCurve3([a, mid1, mid2, b]).getSpacedPoints(n),
    wires = []
  for (let i = 0; i < count; i++) {
    const phase = rnd() * 6.283,
      turns = 1.5 + rnd() * 2.5,
      r = 0.35 + rnd() * 0.65,
      e1 = rnd() * 6.283,
      e2 = rnd() * 6.283,
      q1 = Math.sqrt(rnd()) * spread,
      q2 = Math.sqrt(rnd()) * spread
    wires.push(
      axis.map((p, j) => {
        const t = j / n,
          f1 = Math.pow(1 - Math.min(1, t / 0.24), 2),
          f2 = Math.pow(1 - Math.min(1, (1 - t) / 0.24), 2),
          w = phase + t * turns * 6.283
        const x = Math.cos(w) * core * r + Math.cos(e1) * q1 * f1 + Math.cos(e2) * q2 * f2,
          y = Math.sin(w) * core * r + Math.sin(e1) * q1 * f1 + Math.sin(e2) * q2 * f2
        return p.clone().addScaledVector(side, x).addScaledVector(other, y)
      }),
    )
  }
  return { axis, wires }
}
