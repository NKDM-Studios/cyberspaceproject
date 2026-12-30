// Glitter of the city: a soft glow in front of the picture walls and thousands of small lights on
// windows, edges, trees and water that flash as the viewer passes. The flash depends on the view
// angle, so a still image does not flicker. Two draw calls in total.
import * as THREE from 'three'
import { V, TAU, seeded } from './base.js'
import { MOODS } from './dawn.js'
import { HUES } from './surface.js'
import { HEART } from './plan.js'

const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending },
  UP = V(0, 1, 0),
  vec = (c) => `vec3(${c.map((x) => x.toFixed(4)).join(', ')})`
export function glow(walls) {
  // A colored veil just in front of every wall, strongest at its rim.
  const p = [],
    at = [],
    half = [],
    hue = [],
    index = [],
    M = 70
  let n = 0
  for (const w of walls) {
    if (w.around || w.blade) continue
    const a = w.path[0],
      b = w.path.at(-1),
      parts = w.path.front ? [w.path.slice(w.path.front[0], w.path.front[1] + 1)] : [w.path]
    if (!a || !b) continue
    for (const path of parts) {
      const last = path.length - 1,
        len = [0]
      for (let i = 1; i <= last; i++) len.push(len[i - 1] + path[i].distanceTo(path[i - 1]))
      const all = len[last],
        h = (w.y1 - w.y0) / 2,
        mid = (w.y0 + w.y1) / 2
      const put = (q, t, x) => {
          const k = t.clone().cross(UP)
          for (const s of [-1, 1]) {
            p.push(q.x + k.x * 12 + t.x * x, mid + s * (h + M), q.z + k.z * 12 + t.z * x)
          }
        },
        line = path.map((q, i) => [
          q,
          V()
            .subVectors(path[Math.min(last, i + 1)], path[Math.max(0, i - 1)])
            .setY(0)
            .normalize(),
          0,
          len[i] - all / 2,
        ])
      line.unshift([path[0], line[0][1], -M, -all / 2 - M])
      line.push([path[last], line.at(-1)[1], M, all / 2 + M])
      line.forEach(([q, t, x, s], i) => {
        put(q, t, x)
        at.push(s, -h - M, s, h + M)
        half.push(all / 2, h, all / 2, h)
        const u = w.lit && !w.hue ? 0 : (w.hue ?? 0)
        hue.push(u, u)
        if (i)
          index.push(
            n + i * 2 - 2,
            n + i * 2,
            n + i * 2 + 1,
            n + i * 2 - 2,
            n + i * 2 + 1,
            n + i * 2 - 1,
          )
      })
      n += line.length * 2
    }
  }
  const g = new THREE.BufferGeometry(),
    f = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k)
  g.setAttribute('position', f(p, 3))
    .setAttribute('at', f(at, 2))
    .setAttribute('half_', f(half, 2))
    .setAttribute('hue', f(hue, 1))
    .setIndex(index)
  const o = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      ...add,
      side: THREE.FrontSide,
      vertexShader: `
        attribute vec2 at;
        attribute vec2 half_;
        attribute float hue;
        varying vec2 vA;
        varying vec2 vH;
        varying float vZ;
        flat varying float vK;
        void main() {
          vA = at;
          vH = half_;
          vK = hue;
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          vZ = -v.z;
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
        varying vec2 vA;
        varying vec2 vH;
        varying float vZ;
        flat varying float vK;
        const vec3 HUE[4] = vec3[4](${HUES.map(vec).join(', ')});
        void main() {
          vec2 d = abs(vA) - vH;
          float o = length(max(d, 0.0)), i = min(max(d.x, d.y), 0.0), k = vK > 0.5 ? 0.17 : 0.055,
            a = (exp(-o / 20.0) * smoothstep(${M}.0, 20.0, o)) * mix(0.05, 1.0, exp(i / 9.0));
          gl_FragColor =
            vec4(HUE[int(vK + 0.5)] * a * k * smoothstep(40.0, 260.0, vZ)
            * smoothstep(4200.0, 1800.0, vZ), 1.0);
        }
      `,
    }),
  )
  o.frustumCulled = false
  o.renderOrder = 4
  return o
}
export function sparks(geometry, spots, u, PX, DPR, count) {
  // Small lights spread over the glass of the houses, their edges, the trees and the water.
  const r = seeded('glitter'),
    P = geometry.attributes.position,
    I = geometry.attributes.info,
    X = geometry.index,
    a = V(),
    b = V(),
    c = V(),
    sets = [[], []],
    sums = [0, 0],
    p = [],
    info = [],
    N = X ? X.count : P.count,
    at = (i) => (X ? X.getX(i) : i)
  for (let i = 0; i < N; i += 3) {
    const k = Math.round(I.getX(at(i))),
      s = k === 3 || k === 14 ? 0 : k === 2 ? 1 : -1
    if (s < 0) continue
    a.fromBufferAttribute(P, at(i))
    b.fromBufferAttribute(P, at(i + 1)).sub(a)
    c.fromBufferAttribute(P, at(i + 2)).sub(a)
    if (a.y < -320) continue
    const size = b.cross(c).length()
    if (!(size > 0)) continue
    sums[s] += s ? Math.sqrt(size) : size
    sets[s].push([i, sums[s]])
  }
  const put = (q, size, tint) => {
      p.push(q.x, q.y, q.z)
      info.push(size, tint, r(), r())
    },
    n = V()
  sets.forEach((list, s) => {
    if (!list.length) return
    for (let j = 0, all = Math.round(count * (s ? 0.22 : 0.62)); j < all; j++) {
      const want = r() * sums[s]
      let lo = 0,
        hi = list.length - 1
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (list[m][1] < want) lo = m + 1
        else hi = m
      }
      const i = list[lo][0]
      a.fromBufferAttribute(P, at(i))
      b.fromBufferAttribute(P, at(i + 1)).sub(a)
      c.fromBufferAttribute(P, at(i + 2)).sub(a)
      let x = r(),
        y = r()
      if (x + y > 1) {
        x = 1 - x
        y = 1 - y
      }
      n.fromBufferAttribute(geometry.attributes.normal, at(i))
      a.addScaledVector(b, x).addScaledVector(c, y).addScaledVector(n, 1.6)
      put(a, s ? 1.5 : 1.9 + 1.6 * r() ** 3, r() < 0.06 ? 1 : r() < 0.45 ? 0 : 3)
    }
  })
  for (let j = 0; j < count * 0.08 && spots.length; j++) {
    const [q, s] = spots[Math.floor(r() * spots.length)],
      h = TAU * r(),
      w = 20 * s * Math.sqrt(r())
    put(a.set(q.x + Math.cos(h) * w, q.y + (24 + 34 * r()) * s, q.z + Math.sin(h) * w), 1.3, 2)
  }
  for (let j = 0; j < count * 0.08; j++) {
    const h = TAU * r(),
      w = HEART.plaza + 16 + 330 * r()
    put(a.set(Math.sin(h) * w, -11.5, Math.cos(h) * w), 0.8, 4)
  }
  const g = new THREE.BufferGeometry(),
    f = (x, k) => new THREE.BufferAttribute(new Float32Array(x), k)
  g.setAttribute('position', f(p, 3)).setAttribute('info', f(info, 4))
  const o = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      ...add,
      uniforms: { ...u, px: PX, dpr: DPR },
      vertexShader: `
        attribute vec4 info;
        uniform float px;
        uniform float dpr;
        varying vec3 vC;
        ${MOODS}
        void main() {
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          float z = max(1.0, -v.z), s = info.x * px / z;
          vec3 e = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz),
            way = normalize(vec3(sin(info.z * 91.0), cos(info.w * 57.0) * 0.6, cos(info.z * 91.0)));
          bool water = info.y > 3.5;
          float flash =
            pow(0.5 + 0.5 * sin(dot(e, way) * (water ? 60.0 : 34.0) + info.w * 6.2831853),
            water ? 26.0 : 18.0);
          vec3 c = info.y < 0.5 ? vec3(0.72, 0.93, 1.0) : info.y < 1.5 ? vec3(1.0, 0.32, 0.62)
            : info.y < 2.5 ? vec3(0.35, 1.0, 0.86) : info.y < 3.5 ? vec3(0.24, 0.72, 1.0)
            : vec3(0.75, 0.94, 1.0);
          gl_PointSize = clamp(s * (2.0 + 2.6 * flash), 1.6 * dpr, 22.0 * dpr);
          vC = LIGHTS * c * ((water ? 0.03 : 0.34) + 2.6 * flash) * min(1.0, 0.30 + s * 0.30 / dpr)
            * smoothstep(20.0, 140.0, z) * smoothstep(5200.0, 2600.0, z);
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
          varying vec3 vC;
          void main() {
            float r = length(gl_PointCoord * 2.0 - 1.0);
            if (r > 1.0) discard;
            gl_FragColor = vec4(vC * (exp(-r * r * 9.0) + 0.06 * (1.0 - r)), 1.0);
          }
        `,
    }),
  )
  o.frustumCulled = false
  o.renderOrder = 3
  return o
}
