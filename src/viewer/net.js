// The grid of lines shared by the globe, floors, ceilings, houses and towers: 24 meridians and
// their halves, quarters and eighths, crossed by even radial or vertical steps. Lines are about one
// pixel wide at every distance; where they get too dense, every second one fades to avoid flicker.
import * as THREE from 'three'
import { V, TAU } from './base.js'
import { GLOW } from './dawn.js'
import { dir } from './plan.js'

export const MERIDIANS = 192 // The finest subdivision; 24 of these are the lines of the globe.
export const NET = `
  float thread(float x, float w) {
    return 1.0 - smoothstep(0.35, 1.15, abs(fract(x + 0.5) - 0.5) / max(w, 1e-6));
  }
  float threads(float x, float w) {
    float l = clamp(log2(w * 13.0), 0.0, 9.0), i = floor(l), s = exp2(i);
    return mix(thread(x / s, w / s), thread(x / s * 0.5, w / s * 0.5), l - i);
  }
  // Change of the angle around the axis within one pixel, without the jump at the wrap-around.
  float turns(vec2 p) { return min(fwidth(atan(p.x, p.y)), fwidth(atan(-p.x, -p.y))); }
  // All lines, and the main lines among them.
  vec2 weave(vec2 g, vec2 w) {
    return vec2(max(threads(g.x, w.x), threads(g.y, w.y)),
      max(threads(g.x / 8.0, w.x / 8.0), threads(g.y / 4.0, w.y / 4.0)));
  }
`

// Towers: a core of dark glass inside a cage of light lines, closed at the top by a dome.
const cap = (from) => (t) =>
    t < from ? 1 : Math.sqrt(Math.max(0, 1 - ((t - from) / (1 - from)) ** 2)),
  even = (v) => 1 - Math.pow(1 - v, 1.7)
export const FORMS = {
  // of: outline over the height. core: width and height of the core. Further keys: whether the grid
  // crosses and what closes the tower at the top.
  gate: { of: cap(0.93), core: [0.74, 0.96] },
  store: { of: cap(0.84), core: [0.86, 0.9] },
  garden: { of: (t) => Math.sqrt(Math.max(0, 1 - t * t)) },
  exchange: {
    of: (t) => Math.sqrt(0.3 + 0.7 * ((t - 0.64) / 0.64) ** 2),
    core: [0.62, 0.94],
    cross: true,
    lid: true,
  },
}
const AROUND = 32 // Number of lines around a tower.
function shell(of, rows = 26, cols = 48) {
  // Width and height are 1. uv: once around, then the height.
  const p = [],
    n = [],
    uv = [],
    index = []
  for (let j = 0; j <= rows; j++) {
    const t = even(j / rows),
      r = of(t),
      d = (of(Math.min(1, t + 0.004)) - of(Math.max(0, t - 0.004))) / 0.008
    for (let i = 0; i <= cols; i++) {
      const a = (TAU * i) / cols
      p.push(Math.sin(a) * r, t, Math.cos(a) * r)
      n.push(Math.sin(a), Math.min(8, -d), Math.cos(a))
      uv.push(i / cols, t)
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * (cols + 1) + i
      index.push(k, k + 1, k + cols + 2, k, k + cols + 2, k + cols + 1)
    }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
    .setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3))
    .setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2))
    .setIndex(index)
}
export function cages(plan, u) {
  const group = new THREE.Group(),
    look = new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
          attribute vec4 own;
          varying vec2 vU;
          varying vec3 vC;
          varying vec3 vNc;
          varying vec3 vEye;
          flat varying vec4 vO;
          void main() {
            vec4 w = instanceMatrix * vec4(position, 1.0);
            vC = w.xyz;
            vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz),
              length(instanceMatrix[2].xyz));
            vNc = mat3(instanceMatrix) * (normal / s / s);
            vU = uv;
            vO = own;
            vEye = cameraPosition - modelMatrix[3].xyz;
            gl_Position = projectionMatrix * modelViewMatrix * w;
          }
        `,
      fragmentShader: `
        varying vec2 vU;
        varying vec3 vC;
        varying vec3 vNc;
        varying vec3 vEye;
        flat varying vec4 vO;
        ${GLOW}
        ${NET}
        void main() {
          vec3 e = vEye - vC;
          float l = length(e);
          e /= l;
          float g = graze(normalize(vNc), e), t = vU.y;
          vec2 q = vec2(vU.x * vO.x, t * abs(vO.y)),
            m = vO.y > 0.0 ? weave(q, fwidth(q))
            : weave(vec2(q.x + q.y, q.x - q.y) * vec2(1.0, 0.5),
            fwidth(vec2(q.x + q.y, q.x - q.y) * vec2(1.0, 0.5)));
          float high = smoothstep(0.35, 1.0, t),
            k = (m.x * 0.055 + m.y * 0.075) * (0.55 + 1.5 * high) * vO.w,
            rim = g * g * g * (0.030 + 0.060 * high);
          vec3 c = mix(tint(vO.z), vec3(0.42, 0.86, 1.0), 0.55) * (k + rim) * EDGE
            + SHAFT * POWER / (length(vC.xz) + 260.0) * 0.030 * (m.x + m.y)
            * max(0.0, dot(normalize(vNc.xz + 1e-4), -normalize(vC.xz + 1e-4)));
          gl_FragColor = vec4(safe(c) * smoothstep(12.0, 70.0, l), 1.0);
        }
      `,
    })
  for (const [name, { of, cross }] of Object.entries(FORMS)) {
    const list = plan.filter((t) => t.form === name)
    if (!list.length) continue
    const g = shell(of),
      n = list.length,
      m = new THREE.Matrix4(),
      o = new THREE.InstancedMesh(g, look, n),
      own = []
    list.forEach((t, i) => {
      const H = Math.abs(t.h),
        cell = (TAU * t.wide) / AROUND,
        level = t.y > 700 && t.h > 0 ? 5 : t.y > 400 ? 4 : t.h < 0 ? 2 : 3
      o.setMatrixAt(
        i,
        m.compose(
          t.c.clone().setY(t.y),
          new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), t.a),
          V(t.wide, t.h, t.wide),
        ),
      )
      own.push(
        AROUND,
        t.garden
          ? 12
          : cross
            ? -Math.round(H / cell / 8) * 4
            : Math.max(4, Math.round(H / cell / 4) * 4),
        level,
        t.h < 0 ? 0.7 : 1,
      )
    })
    g.setAttribute('own', new THREE.InstancedBufferAttribute(new Float32Array(own), 4))
    o.frustumCulled = false
    o.renderOrder = 3
    group.add(o)
  }
  return group
}
// Adds the core to the single city mesh. PANEL, SKIN, LIGHT: surface kinds of skyline-dawn.js.
export function core(B, t, out, { PANEL, SKIN, LIGHT }) {
  const f = FORMS[t.form],
    c = t.c,
    H = Math.abs(t.h),
    up = Math.sign(t.h),
    ring = (r, y, thick, k) =>
      B.add(new THREE.TorusGeometry(r, thick, 6, 72).rotateX(Math.PI / 2).translate(c.x, y, c.z), k)
  B.add(
    new THREE.CylinderGeometry(t.wide * 1.06, t.wide * 1.1, 3, 48).translate(
      c.x,
      t.y + up * 1.5,
      c.z,
    ),
    [PANEL, t.seed, 0.9, 0],
  )
  if (!f.core) return
  const R = t.wide * f.core[0],
    h = H * f.core[1],
    cell = (TAU * t.wide) / AROUND,
    at = (u, v) => {
      const s = even(v),
        r = R * f.of(s)
      return V(
        c.x + Math.sin(u * TAU + t.a) * r,
        t.y + up * h * s,
        c.z + Math.cos(u * TAU + t.a) * r,
      )
    }
  B.grid(40, 22, (u, v) => at(u, v), [SKIN, t.seed, 3, 1], {
    uv: (u, v) => [u * AROUND, (even(v) * h) / cell],
    out: (p) => V(p.x - c.x, 0.2 * up, p.z - c.z),
  })
  if (f.lid) {
    const r = R * f.of(1)
    B.add(
      new THREE.CircleGeometry(r, 48)
        .rotateX((-up * Math.PI) / 2)
        .translate(c.x, t.y + up * h, c.z),
      [PANEL, t.seed, 0.9, 0],
    )
    ring(t.wide * f.of(1), t.y + t.h, 1.6, [PANEL, t.seed, 1, 0])
    ring(t.wide * f.of(1), t.y + t.h + up * 2, 0.7, [LIGHT, 5, 1.2, 1])
  }
  if (t.form === 'store')
    for (const k of [0.28, 0.56, 0.84]) ring(t.wide * 1.005, t.y + t.h * k, 0.8, [LIGHT, 5, 0.8, 1])
  if (t.beam) {
    const a = (Math.round(t.a / (TAU / 4) + 0.01) * TAU) / 4,
      side = V(Math.cos(a), 0, -Math.sin(a)),
      mid = dir(a, t.r),
      w = Math.abs(V().subVectors(c, mid).dot(side)),
      y = t.y + t.h * 0.86
    for (const [dy, thick, k] of [
      [0, 18, [PANEL, t.seed, 1, 0]],
      [-9.6, 1.2, [LIGHT, 5, 1.2, 1]],
      [9.6, 1.2, [LIGHT, 5, 0.9, 1]],
    ])
      B.add(
        new THREE.BoxGeometry(2 * w, thick, thick > 2 ? 22 : 23)
          .rotateY(a)
          .translate(mid.x, y + dy, mid.z),
        k,
      )
  }
  out.lamps.push([V(c.x, t.y + t.h, c.z), up > 0 ? 9 : 6, 6, 0])
}
