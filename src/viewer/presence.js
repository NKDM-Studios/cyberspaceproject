// Two signs per place. Form shows ownership: a small dim dot is web-only or invented, a dot in a
// ring is a running node (space.js). Gold shows presence: a glow at a place without an owner, a
// star at a real node. It counts only travellers heard of within seconds (live.js) and owners who
// are there. It pulses slowly (static with reduced motion) and fades out near a body.
import { placed } from './space.js'
import * as THREE from 'three'
import { UNIT, PX, DPR, DAY, INK, V } from './base.js'
import { t as trText } from './words.js'

export const state = (place) => ({ owned: !!place?.real, here: place?.here ?? 0 })
export function wordsOf(n) {
  const { here } = state(n),
    guests = here - (n?.own ? 1 : 0)
  if (!here) return ''
  return n.own
    ? guests > 0
      ? trText(guests === 1 ? 'presence.youAndOne' : 'presence.youAndMany', { v0: guests })
      : trText('presence.youHere')
    : guests === 1
      ? trText('presence.oneHere')
      : trText('presence.manyHere', { v0: guests })
}

const MOST = 400,
  SPAN = 62,
  // MOST: number of lights drawn at once. SPAN: reach of the rays in pixels.
  clamp = THREE.MathUtils.clamp
// More people give slightly more light, capped at 1.5.
const wide = (here) => Math.min(1.5, 1 + 0.1 * Math.log2(Math.max(1, here)))
const VERT = `
  attribute vec4 star;
  uniform float px;
  uniform float dpr;
  varying float k;
  varying float own;
  varying float more;
  varying float phase;
  void main() {
    phase = fract(dot(position, vec3(0.0137, 0.0071, 0.0193)));
    vec4 v = modelViewMatrix * vec4(position, 1.0);
    float z = max(-v.z, 1.0), body = star.y * ${(UNIT * 4.9).toFixed(1)} * px / z / dpr;
    // Drawn slightly nearer than its position, so that the curvature of the globe does not cut the
    // rays.
    gl_Position = projectionMatrix * vec4(v.xyz * 0.97, 1.0);
    own = star.z;
    more = star.w;
    vec2 e = abs(gl_Position.xy) / max(gl_Position.w, 1e-4);
    k = clamp(star.x, 0.0, 1.0) * (1.0 - smoothstep(22.0, 70.0, body))
      * (1.0 - smoothstep(0.96, 1.0, max(e.x, e.y)));
    gl_PointSize = k > 0.002 ? ${(SPAN * 2).toFixed(1)} * dpr : 0.0;
  }
`
const FRAG = `
  uniform float day;
  uniform float clock;
  varying float k;
  varying float own;
  varying float more;
  varying float phase;
  float beat(float t) { return exp(-t * 3.2) * smoothstep(0.0, 0.07, t); }
  void main() {
    vec2 q = abs(gl_PointCoord * 2.0 - 1.0) * ${SPAN.toFixed(1)};
    float r = length(q), m = max(more, 1.0);
    // Glow: presence at a place without an owner.
    float glow = exp(-r * r / (34.0 * m * m)) * 0.2 + exp(-r / (7.0 * m)) * 0.12;
    // Star: a white core of about eight pixels in a golden halo.
    float core = exp(-r * r / 15.0) * 1.9, shine = exp(-r / (6.5 * m)) * 0.36;
    vec2 f = clamp(1.0 - q / vec2(${(SPAN * 0.74).toFixed(1)}, ${SPAN.toFixed(1)}), 0.0, 1.0),
      w = 0.45 + 0.85 * f;
    float rays = exp(-q.y * q.y / (w.x * w.x)) * f.x * f.x * f.x
      + exp(-q.x * q.x / (w.y * w.y)) * f.y * f.y * f.y;
    vec3 c = mix(vec3(1.0, 0.76, 0.40) * glow,
      vec3(1.0, 0.97, 0.92) * core + vec3(1.0, 0.78, 0.44) * (shine + rays * 0.95),
      clamp(own, 0.0, 1.0));
    // Pulse: a short brightening and a ring that expands and fades.
    if (clock > 0.0) {
      float t = fract(clock / 2.6 + phase), far = mix(7.0, 46.0, 1.0 - (1.0 - t) * (1.0 - t)),
        w = 1.3 + 2.2 * t;
      float ring = exp(-(r - far) * (r - far) / (w * w)) * (1.0 - t) * (1.0 - t) * 0.8;
      c = c * (0.72 + 0.75 * beat(t)) + vec3(1.0, 0.78, 0.42) * ring;
      glow += ring * 0.3;
      shine += ring * 0.35;
    }
    float seen = clamp(1.0 - r / ${SPAN.toFixed(1)}, 0.0, 1.0) * clamp(k, 0.0, 1.0),
      kernel = clamp(own, 0.0, 1.0) * clamp(core, 0.0, 1.0),
      full = clamp(mix(glow * 3.0, core * 1.4 + shine * 2.6 + rays * 2.2, clamp(own, 0.0, 1.0)),
      0.0, 1.0) * seen;
    gl_FragColor =
      mix(vec4(c * seen, 0.0),
      vec4(mix(vec3(0.86, 0.40, 0.02), vec3(1.0, 0.88, 0.60), kernel) * full, full), day);
  }
` // Day: gold that covers the bright sky, instead of additive light.

export class Presence {
  // on: { real(): running nodes, find(key): any other place, live(): travellers here,
  // changed(n): presence changed }
  constructor(scene, space, on) {
    Object.assign(this, { space, on, tick: 0, at: V(), lit: new Set() })
    // lit: places with somebody present or with a light that still fades.
    const g = (this.geometry = new THREE.BufferGeometry())
    for (const [name, size] of [
      ['position', 3],
      ['star', 4],
    ])
      g.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(MOST * size), size).setUsage(
          THREE.DynamicDrawUsage,
        ),
      )
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { px: PX, dpr: DPR, day: DAY },
        ...INK,
      }),
    )
    this.points.material.uniforms.clock = { value: 0 }
    this.points.frustumCulled = false
    this.points.renderOrder = 6
    scene.add(this.points)
    g.setDrawRange(0, 0)
  }
  count() {
    // Travellers per place. The owner counts at the own node while this window is open.
    const by = new Map(),
      add = (n) => n && by.set(n, (by.get(n) ?? 0) + 1),
      ids = new Map()
    for (const n of this.on.real()) {
      if (n.id) ids.set(n.id, n)
      if (n.own) add(n)
    }
    for (const o of this.on.live().values()) add(ids.get(o.node) ?? this.on.find(o.node))
    // The owner has the space open: shown from any distance.
    for (const n of this.on.real()) if (n.there && !by.has(n)) by.set(n, 1)
    for (const n of new Set([...this.lit, ...by.keys()])) {
      const here = by.get(n) ?? 0,
        was = n.here ?? 0
      if (here) this.lit.add(n)
      n.here = here
      if (here !== was) this.on.changed(n)
    }
  }
  get places() {
    return [...this.lit].filter((n) => n.here > 0)
  }
  update(dt, still = false) {
    const { clock } = this.points.material.uniforms
    // Wraps after a whole number of 2.6 s pulses.
    clock.value = still ? 0 : (clock.value + dt) % 2600
    if (this.tick++ % 12 === 0) this.count()
    const { position: p, star } = this.geometry.attributes
    let i = 0
    for (const n of this.lit) {
      const { owned, here } = state(n),
        want = here ? 1 : 0,
        was = n.glow ?? 0
      n.glow = still ? want : clamp(was + (want ? dt / 1.1 : -dt / 1.8), 0, 1)
      if (owned && n.glow !== was) this.space.hide(n)
      if (here) n.most = here
      if (!n.glow) {
        this.lit.delete(n)
        continue
      }
      if (i >= MOST) continue
      if (this.space.order === 'earth' && n.real && !n.own && !placed(n)) continue
      const at = this.space.at(n, this.at),
        k = n.glow * n.glow * (3 - 2 * n.glow)
      p.setXYZ(i, at.x, at.y, at.z)
      star.setXYZW(i++, k, n.size ?? 1, owned ? 1 : 0, wide(n.most))
    }
    this.geometry.setDrawRange(0, i)
    this.points.visible = i > 0
    if (i) p.needsUpdate = star.needsUpdate = true
  }
}
