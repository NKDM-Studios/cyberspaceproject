// Cyber Central, a place of the program: a glass sphere with ring gates and a city on five levels.
// plan.js defines positions, skyline.js draws levels, towers and streets. An office shows its
// tenant and links to that node. Rooms, panes and signs are instanced to limit the draw calls.
import * as THREE from 'three'
import { glass } from './glass.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { seeded, PX, DPR } from './base.js'
import { HULL, HEART, ROOM, offices, towers, ramps, officeAt, free, block } from './plan.js'
import * as classic from './skyline.js'
import * as dawn from './skyline-dawn.js'
import {
  Dawn,
  sky,
  halo,
  clouds,
  shaft,
  lanes,
  traffic,
  lamps,
  GLOW as DAWN,
  MOOD,
  MOODS,
  mood,
  onTheme,
} from './dawn.js'

import {
  Offices,
  roomLight,
  shellCount,
  displayMap,
  vacant,
  settleIn,
  furnished,
} from './office.js'
import { Rent, halls } from './rent.js'
import { cages } from './net.js'
import { Square } from './square.js'
import { Portals } from './portals.js'
import { PROBE, RICH, GLITTER, surfaces } from './surface.js'
import { sparks } from './glitter.js'
import { t as trText } from './words.js'
import { patch } from './shader-text.js'

export { HULL }
const VIEW = new THREE.Frustum(),
  SEEN = new THREE.Matrix4(),
  // The halo is a separate draw. The inner group ends at the hull plus a margin for the beams.
  BALL = new THREE.Sphere(undefined, HULL * 1.12)
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  TAU = Math.PI * 2,
  clamp = THREE.MathUtils.clamp,
  HIGH = ROOM.h,
  DEEP = 120,
  BACK = ROOM.d

// One room, width and height 1, front at z = 0. The part attribute is read by the shader.
const W = 1 / 128,
  H = 1 / HIGH,
  D = 1 / DEEP
function room() {
  const parts = [],
    add = (g, part) => {
      g.deleteAttribute('uv')
      g.setAttribute(
        'part',
        new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1),
      )
      parts.push(g)
    }
  const box = (w, h, d, x, y, z, part) =>
      add(
        new THREE.BoxGeometry(w * W, h * H, d * D).translate(x * W, (y + h / 2) * H, z * D),
        part,
      ),
    quad = (w, h, m, part) => add(new THREE.PlaneGeometry(w, h).applyMatrix4(m), part),
    M = (x, y, z, rx = 0, ry = 0) =>
      new THREE.Matrix4().compose(
        V(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)),
        V(1, 1, 1),
      )
  quad(1, 1, M(0, 0.5, -0.99), 1)
  quad(1, 1, M(-0.494, 0.5, -0.5, 0, Math.PI / 2), 2)
  quad(1, 1, M(0.494, 0.5, -0.5, 0, -Math.PI / 2), 2)
  quad(1, 1, M(0, 0.02, -0.5, -Math.PI / 2), 3)
  quad(1, 1, M(0, 0.982, -0.5, Math.PI / 2), 4)
  box(128, 3.4, 12, 0, -1.6, 5, 5)
  for (const x of [-64, 64]) box(3.2, HIGH, 5, x, 0, 1, 5)
  box(128, 1.1, 1.1, 0, -2.6, 10.6, 10) // Floor edge with a line of light, posts.
  box(74, 1.4, 5, 0, HIGH - 6, -38, 6)
  box(74, 1.4, 5, 0, HIGH - 6, -84, 6) // Lamps.
  box(80, 47, 2.4, 0, 34, -116, 12)
  quad(76 * W, 43 * H, M(0, 57.5 * H, -114.4 * D), 9) // Screen on the wall.
  box(52, 2.2, 21, -18, 17, -62, 7)
  box(2, 17, 18, -42, 0, -62, 7)
  box(2, 17, 18, 6, 0, -62, 7)
  box(22, 12, 1.2, -18, 21, -66, 12)
  box(20, 10, 0.4, -18, 22, -64.9, 8) // Desk with its own screen.
  box(13, 3, 13, -18, 10, -84, 11)
  box(13, 15, 2.5, -18, 13, -90, 11)
  box(3, 10, 3, -18, 0, -84, 12) // Chair.
  for (const z of [-36, -66]) {
    box(17, 9, 17, 44, 0, z, 11)
    box(3.5, 10, 17, 51, 9, z, 11)
  }
  box(15, 1.6, 15, 24, 8, -51, 7)
  box(2, 8, 2, 24, 0, -51, 12) // Two seats and a small table for guests.
  box(1.6, 40, 62, -62, 34, -56, 12)
  quad(58 * D, 36 * H, M(-61 * W, 54 * H, -56 * D, 0, Math.PI / 2), 15) // A picture.
  add(
    new THREE.TorusGeometry(13, 1.1, 8, 48)
      .rotateY(Math.PI / 2)
      .translate(62, 58, -58)
      .scale(W, H, D),
    14,
  )
  add(
    new THREE.TorusGeometry(8.5, 0.6, 8, 40)
      .rotateY(Math.PI / 2)
      .translate(61.6, 58, -58)
      .scale(W, H, D),
    14,
  ) // The sign of the tenant in its colour.
  add(new THREE.CylinderGeometry(7, 5, 13, 20).translate(50, 6.5, -98).scale(W, H, D), 12)
  const r = seeded('plant') // A plant.
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4,
      l = 20 + r() * 22,
      g = new THREE.PlaneGeometry(4.6, l, 1, 5),
      p = g.attributes.position
    for (let j = 0; j < p.count; j++) {
      const t = p.getY(j) / l + 0.5
      p.setXYZ(
        j,
        p.getX(j) * Math.sin(Math.min(1, t * 1.1 + 0.12) * 3.0),
        t * l * (1 - 0.35 * t),
        t * t * (9 + r() * 0.3 + (i % 3) * 5),
      )
    }
    g.computeVertexNormals()
    add(
      g
        .rotateY(a)
        .translate(50 + Math.sin(a) * 2, 12, -98 + Math.cos(a) * 2)
        .scale(W, H, D),
      13,
    )
  }
  const g = mergeGeometries(parts)
  // Keep the original triangle order. The pass can stop before the small fittings.
  const end = (part) => g.index.array.findIndex((i) => g.attributes.part.getX(i) === part)
  g.userData.limits = [end(14), end(7)]
  return g
}
const ROOM_VERT = `
  attribute float part;
  attribute vec4 look;
  attribute float seed;
  attribute float taper;
  attribute float walls;
  varying float vSlope;
  varying vec4 vOpen;
  varying vec3 vP;
  varying vec3 vN;
  varying vec3 vD;
  varying vec3 vE;
  varying vec3 vLook;
  varying float vState;
  varying float vPart;
  varying float vSeed;
  void main() {
    vec3 p = position;
    float used = step(1.5, look.w);
    // No tenant: no furniture.
    if ((used < 0.5 || look.w >= 3.) && part > 6.5 && part != 10.0) p = vec3(0.0, 0.0, -0.5);
    // A hall is open to the left, the right, downwards or upwards.
    float b = floor(walls + 0.5);
    vOpen = vec4(mod(b, 2.0), mod(floor(b / 2.0), 2.0), mod(floor(b / 4.0), 2.0),
      mod(floor(b / 8.0), 2.0));
    if ((part == 2.0 && (position.x < 0.0 ? vOpen.x : vOpen.y) > 0.5)
      || (part == 3.0 && vOpen.z > 0.5) || ((part == 4.0 || part == 6.0) && vOpen.w > 0.5))
      p = vec3(0.0, 0.0, -0.5);
    vD = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz),
      length(instanceMatrix[2].xyz));
    vP = p * vD;
    vSlope = taper;
    vN = normal;
    vLook = look.rgb;
    vState = look.w;
    vPart = part;
    vSeed = seed;
    p.x *= 1.0 + taper * p.z;
    if (part == 3.0) vP.x = p.x * vD.x;
    vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vE = (inverse(mat3(instanceMatrix)) * inverse(mat3(modelMatrix)) * (cameraPosition - w.xyz))
      * vD;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
const ROOM_FRAG = `
  uniform float time;
  varying vec4 vOpen;
  varying vec3 vP;
  varying vec3 vN;
  varying vec3 vD;
  varying vec3 vE;
  varying vec3 vLook;
  varying float vState;
  varying float vPart;
  varying float vSeed;
  ${roomLight}
  float bar(float x, float a, float b, float soft) {
    return smoothstep(a - soft, a + soft, x) * smoothstep(b + soft, b - soft, x);
  }
  float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float part = floor(vPart + 0.5), seed = floor(vSeed * 4096.0 + 0.5) / 4096.0;
    #ifdef FITTINGS
      if (vState > 2. && coverage() < vState - 2.) discard;
    #endif
    vec3 n = normalize(vN), e = normalize(vE),
      warm = mix(vec3(1.0, 0.70, 0.40), vec3(0.72, 0.90, 1.0), step(0.88, seed));
    if (dot(n, e) < 0.0) n = -n;
    float on = vState > 1.5 ? 1.0 : vState > 0.5 ? 0.80 : 0.58, lit = 0.0;
    for (int i = 0; i < 2; i++) {
      vec3 l = vec3(clamp(vP.x, -37.0 - 999.0 * vOpen.x, 37.0 + 999.0 * vOpen.y),
        vD.y * (1.0 + 0.55 * vOpen.w) - 8.0, i == 0 ? -38.0 : -84.0) - vP;
      float d = length(l);
      lit += (max(0.0, dot(n, l / d)) * 0.86 + 0.14) / (1.0 + d * d / 1500.0);
    }
    vec3 q = vec3(min(vD.x * 0.5 + vP.x + 999.0 * vOpen.x, vD.x * 0.5 - vP.x + 999.0 * vOpen.y),
      min(vP.y + 999.0 * vOpen.z, vD.y - vP.y + 999.0 * vOpen.w), vP.z + vD.z);
    float corner = 0.50
      + 0.50 * smoothstep(0.0, 30.0,
      part == 1.0 ? min(q.x, q.y) : part == 2.0 ? min(q.y, q.z) : min(q.x, q.z));
    vec3 wall = mix(vec3(0.74, 0.68, 0.60), vLook, 0.14), c = vec3(0.0);
    float far = smoothstep(2600.0, 700.0, length(vE));
    // Wood behind the screen, plaster beside it.
    if (part < 1.5) {
      float x = vP.x / 3.2, s = abs(fract(x) - 0.5),
        slat = mix(0.62, 0.35 + 0.65 * smoothstep(0.46, 0.34, s), far),
        wood = bar(vP.x, -52.0, 52.0, 0.3);
      vec3 grain = vec3(0.36, 0.215, 0.115) * (0.82 + 0.3 * h(vec2(floor(x), 3.0)))
        * (0.93 + 0.07 * sin(vP.y * 0.8 + h(vec2(floor(x), 7.0)) * 40.0));
      c = mix(wall, grain * slat * 1.5, wood) * lit * corner;
      c += vLook * 0.10
        * exp(-length(max(abs(vec2(vP.x, vP.y - 57.5)) - vec2(38.0, 21.5), 0.0)) / 9.0);
    } else if (part < 2.5) {
      vec2 g = abs(fract(vec2(vP.z / 30.0, vP.y / 53.0)) - 0.5);
      c = wall * 0.82 * lit * corner
        * mix(1.0, 1.0 - 0.45 * smoothstep(0.488, 0.494, max(g.x, g.y * 1.0)), far);
    } else if (part < 3.5) {
      vec2 t = vP.xz / 16.0;
      vec2 g = abs(fract(t) - 0.5);
      vec2 fw = max(fwidth(t),vec2(.001));
      float joint = smoothstep(.0, .018 + max(fw.x,fw.y), .5 - max(g.x, g.y));
      c = vec3(0.150, 0.118, 0.090) * (0.90 + 0.16 * h(floor(t)))
        * mix(1.0, 0.78 + 0.22 * joint, far) * lit * corner;
      vec3 r = reflect(-e, vec3(0.0, 1.0, 0.0));
      float up = (vD.y - 6.0 - vP.y) / max(r.y, 0.02);
      vec2 a = vP.xz + r.xz * up;
      float f = 0.05 + 0.6 * pow(max(0.0, 1.0 - abs(e.y)), 4.0),
        lamp = bar(a.x, -37.0, 37.0, 3.0)
        * (bar(a.y, -42.0, -34.0, 2.6) + bar(a.y, -88.0, -80.0, 2.6));
      float back = (-114.0 - vP.z) / min(r.z, -0.02);
      vec2 b = vec2(vP.x + r.x * back, vP.y + r.y * back - 57.5);
      c += (vec3(1.0, 0.9, 0.74) * lamp * 0.75
        + step(1.5, vState) * vLook * 0.16 * bar(b.x, -38.0, 38.0, 4.0) * bar(b.y, -21.0, 21.0, 4.0)) * f;
    } else if (part < 4.5) {
      vec2 g = abs(fract(vP.xz / 32.0) - 0.5);
      c = wall * (0.10 + 0.16 * lit)
        * mix(1.0, 0.75 + 0.25 * smoothstep(0.495, 0.48, max(g.x, g.y)), far);
    } else if (part < 5.5) {
      float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 3.0);
      c = vec3(0.60, 0.52, 0.42)
        * (0.42 + 0.3 * max(0.0, n.y) + 0.30 * max(0.0, dot(n, normalize(vec3(0.5, 0.4, 0.75)))))
        + vec3(0.30, 0.24, 0.18) * f;
      gl_FragColor = vec4(c, 1.0);
      return;
    } else if (part < 6.5) {
      gl_FragColor =
        vec4(mix(vec3(1.0, 0.86, 0.66), vec3(0.9, 0.96, 1.0), step(0.88, seed))
        * (vState > 1.5 ? 2.1 : vState > 0.5 ? 1.7 : 1.35), 1.0);
      return;
    } else if (part < 7.5) c = vec3(0.30, 0.17, 0.085) * lit * 1.1;
    // At a distance show a quiet mark, never dummy text or offers.
    else if (part < 9.5) {
      vec2 u = part < 8.5 ? vec2((vP.x + 18.)/10., (vP.y - 27.)/10.) :
        vec2(vP.x/43., (vP.y - 57.5)/43.);
      float d = length(u-vec2(.34,0.));
      float w = max(fwidth(d), .01);
      float ring = 1. - smoothstep(.0,.017+w,abs(d-.21));
      gl_FragColor = vec4(vec3(.006,.021,.036) + step(1.5,vState) * mix(vLook,vec3(.41,.69,.76),.44)
        * (.17*ring+.15*(1.-smoothstep(.0,.56,d))),1.);
      return;
    } else if (part < 10.5) {
      gl_FragColor =
        vec4(mix(vec3(1.0, 0.63, 0.30), vLook, vState > 1.5 ? 0.55 : 0.0)
        * (vState > 1.5 ? 0.95 : 0.16), 1.0);
      return;
    } else if (part < 11.5) c = mix(vec3(0.16, 0.15, 0.145), vLook, 0.35) * 0.8 * lit * 1.2;
    else if (part < 12.5) c = vec3(0.045) * (0.4 + lit);
    else if (part < 13.5)
      c = vec3(0.075, 0.135, 0.055) * (0.4 + lit * 1.1) * (0.8 + 0.4 * abs(n.y));
    else if (part < 14.5) {
      gl_FragColor = vec4(vLook * 1.15, 1.0);
      return;
    } else {
      vec2 u = vec2((vP.z + 56.0) / 29.0, (vP.y - 54.0) / 29.0),
        m = vec2(sin(seed * 40.0) * 0.6, -0.3 + 0.5 * seed);
      float d = length(u - m), s = floor(d * 7.0);
      c = mix(vec3(0.10, 0.12, 0.13),
        mix(vLook, vec3(0.9, 0.85, 0.76), step(0.6, h(vec2(s, seed)))) * 0.7,
        smoothstep(.0,.6,.5+.5*cos(d*22.)) * (1. - smoothstep(.05,.20,fwidth(d)))) * (0.35 + lit);
    }
    c *= warm * on * 1.45;
    c += vec3(0.0035, 0.0055, 0.0068) * (0.5 + 0.5 * n.y);
    c = settle(c,e,part,on,corner);
    gl_FragColor = vec4(c, 1.0);
  }
`
const PANE_FRAG = (GLOW) => `
  uniform float time;
  varying vec2 vU;
  varying vec3 vE;
  varying vec3 vNw;
  varying float vState;
  varying float vNear;
  ${GLOW}
  void main() {
    vec3 e = normalize(vE), n = normalize(vNw), r = reflect(-e, n);
    float f = 0.05 + 0.95 * pow(max(0.0, 1.0 - abs(dot(n, e))), 4.0);
    vec2 g = vec2(vU.x * 4.0, vU.y * 3.0), w = fwidth(g), a = abs(fract(g + 0.5) - 0.5);
    float bar = max(1.0 - smoothstep(0.018, 0.018 + w.x * 1.2, a.x),
      1.0 - smoothstep(0.018, 0.018 + w.y * 1.2, a.y)) * clamp(0.30 / max(w.x, w.y), 0.25, 1.0);
    vec3 s = sky(r);
    vec3 c = mix(s * (0.10 + f), vec3(0.30, 0.215, 0.125), bar);
    float k = mix(f * 0.75 + (vState < 1.5 ? 0.20 : 0.02), 0.92, bar);
    gl_FragColor = vec4(c, k * vNear);
  }
`
const SIGN_FRAG = `
  uniform sampler2D map;
  uniform float time;
  varying vec2 vU;
  varying vec4 vCell;
  varying vec3 vLook;
  varying float vSeed;
  varying float vFade;
  void main() {
    vec2 u = vCell.xy + vec2(gl_FrontFacing ? vU.x : 1.0 - vU.x, vU.y) * vCell.zw;
    vec4 t = texture2D(map, u);
    float s = vSeed > 0.95
      ? 0.80 + 0.20 * step(0.10, fract(sin(floor(time * 7.0) + vSeed * 90.0) * 437.5)) : 1.0;
    gl_FragColor = vec4((FINE) * s * vFade, 1.0);
  }
`

// Text drawing: the red channel holds the tube, the green channel its glow.
const FONT = '"Bahnschrift", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif'
function neon(g, text, x, y, w, h, fine = false) {
  // Fine: thin letters with almost no glow.
  let size = h * (fine ? 0.54 : 0.62)
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `${fine ? 300 : 500} ${size}px ${FONT}`
  const wide = g.measureText(text).width
  if (wide > w * 0.88) {
    size *= (w * 0.88) / wide
    g.font = `${fine ? 300 : 500} ${size}px ${FONT}`
  }
  g.globalCompositeOperation = 'lighter'
  const at = [x + w / 2, y + h * 0.53]
  for (const [blur, power] of fine
    ? [[h * 0.07, 0.6]]
    : [
        [h * 0.16, 0.85],
        [h * 0.06, 0.7],
      ]) {
    g.filter = `blur(${blur.toFixed(1)}px)`
    g.fillStyle = `rgba(0,255,0,${power})`
    g.fillText(text, ...at)
  }
  g.filter = 'none'
  g.fillStyle = '#ff0000'
  g.fillText(text, ...at)
  g.restore()
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
const picture = (c, linear = false) => {
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  if (!linear) t.colorSpace = THREE.SRGBColorSpace
  return t
}
const RIM = `
    varying vec3 vN;
    varying vec3 vE;
    varying vec3 vO;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vO = normalize(position);
      vN = normalize(mat3(modelMatrix) * normal);
      vE = cameraPosition - w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `
// Offices in the dawn look: a light shaft, cool lamps, empty rooms stay dark.
const ROOM_VERT_DAWN = patch(ROOM_VERT, [
  ['vPart = part; vSeed = seed;', 'vPart = part; vSeed = walls > 0.5 ? 0.2 : seed;'],
  ['varying float vSeed;', 'varying float vSeed; varying vec3 vC; varying vec3 vNc;'],
  [
    'p.x *= 1.0 + taper * p.z;',
    `p.x *= 1.0 + taper * p.z;
    vC = (instanceMatrix * vec4(p, 1.0)).xyz;
    vNc = normalize(mat3(instanceMatrix) * (normal / vD / vD));`,
  ],
])
const ROOM_FRAG_DAWN = patch(ROOM_FRAG, [
  ['vec3 grain = vec3(0.36, 0.215, 0.115)', 'vec3 grain = vec3(0.075, 0.125, 0.155)'],
  ['c = vec3(0.150, 0.118, 0.090)', 'c = ROOM_FLOOR'],
  ['vec3(1.0, 0.9, 0.74) * lamp', 'vec3(0.70, 0.93, 1.0) * lamp'],
  [
    'mix(vec3(1.0, 0.86, 0.66), vec3(0.9, 0.96, 1.0), step(0.88, seed))',
    'mix(vec3(0.62, 0.90, 1.0), vec3(0.82, 0.94, 1.0), step(1.5, vState))',
  ],
  ['c = vec3(0.30, 0.17, 0.085) * lit', 'c = vec3(0.090, 0.140, 0.170) * lit'],
  ['vec3(0.16, 0.15, 0.145)', 'vec3(0.07, 0.10, 0.12)'],
  ['c = vec3(0.075, 0.135, 0.055)', 'c = vec3(0.035, 0.130, 0.140)'],
  ['c += vLook * 0.10 * exp(', 'c += step(1.5, vState) * vLook * 0.10 * exp('],
  [
    'varying float vSeed;',
    `
      varying float vSeed;
      varying vec3 vC;
      varying vec3 vNc;
      ${DAWN}
      vec3 day(vec3 p, vec3 n) { return lit(p, n); }
      vec3 calm(vec3 p, vec3 n) {
        vec3 a = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-4, 0.0, 0.0)) * 7.0,
          s = (shaftOn(p, n) + shaftOn(p + a + vec3(0.0, 5.0, 0.0), n)
          + shaftOn(p - a - vec3(0.0, 3.0, 0.0), n)) / 3.0;
        vec2 side = mod(floor(gl_FragCoord.xy), 2.0) - 0.5;
        s -= dFdx(s) * side.x;
        s -= dFdy(s) * side.y;
        return s;
      }
    `,
  ],
  [
    'warm = mix(vec3(1.0, 0.70, 0.40), vec3(0.72, 0.90, 1.0), step(0.88, seed));',
    `
      nc = normalize(vNc),
        warm = mix(mix(vec3(0.34, 0.78, 1.0), vec3(0.50, 0.88, 1.0), seed), vec3(1.0, 0.82, 0.62),
        0.15 * step(1.5, vState)) * (vState > 1.5 ? 0.80 : 1.0);
      if (dot(nc, vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) < 0.0) nc = -nc;
    `,
  ],
  [
    'vState > 1.5 ? 1.0 : vState > 0.5 ? 0.80 : 0.58, lit = 0.0;',
    'vState > 1.5 ? ROOM_ON.x : vState > 0.5 ? ROOM_ON.y : ROOM_ON.z * 0.14, lit = ROOM_LIT;',
  ],
  [
    'vec3 wall = mix(vec3(0.74, 0.68, 0.60), vLook, 0.14)',
    'vec3 wall = mix(mix(WALL, WALL_TAKEN, step(1.5, vState)), vLook, 0.06)',
  ],
  [
    'wood = bar(vP.x, -52.0, 52.0, 0.3);',
    'wood = bar(vP.x, -52.0, 52.0, 0.3) * step(1.5, vState);',
  ],
  [
    `
      c = vec3(0.60, 0.52, 0.42)
        * (0.42 + 0.3 * max(0.0, n.y) + 0.30 * max(0.0, dot(n, normalize(vec3(0.5, 0.4, 0.75)))))
        + vec3(0.30, 0.24, 0.18) * f;
    `,
    'c = GLASS * day(vC, nc) + vec3(0.004, 0.012, 0.018) * f;',
  ],
  [
    '(vState > 1.5 ? 2.1 : vState > 0.5 ? 1.7 : 1.35)',
    '(vState > 1.5 ? ROOM_LAMP.x : vState > 0.5 ? ROOM_LAMP.y : ROOM_LAMP.z * 0.06)',
  ],
  [
    `
      mix(vec3(1.0, 0.63, 0.30), vLook, vState > 1.5 ? 0.55 : 0.0) * (vState > 1.5 ? 0.95 : 0.16)
    `,
    '(vState > 1.5 ? GOLD * 0.80 : tint(3.0) * 0.045 + GLASS * 0.30)',
  ],
  [
    'c *= warm * on * 1.45; c += vec3(0.0035, 0.0055, 0.0068) * (0.5 + 0.5 * n.y);',
    `
      c *= warm * on * 1.45 + calm(vC, nc) * (vState > 1.5 ? 1.6 : vState > 0.5 ? 2.2 : 0.62)
        + ROOM_SKY * (0.60 + 0.50 * smoothstep(-100.0, 0.0, vP.z)) * (vState > 0.5 ? 1.0 : 0.42);
    `,
  ],
  [
    'mix(vLook, vec3(0.9, 0.85, 0.76), step(0.6, h(vec2(s, seed)))) * 0.7',
    `
      mix(mix(vLook, vec3(0.10, 0.34, 0.46), 0.86), vec3(0.42, 0.74, 0.86),
        step(0.6, h(vec2(s, seed)))) * 0.6
    `,
  ],
  ['  gl_FragColor = vec4(c, 1.0);\n}', '  gl_FragColor = vec4(safe(c), 1.0);\n}'],
])
// Rooms without a tenant are furnished too, some dark, some lit.
const trial = (text, list) => (PROBE ? patch(text, list) : text),
  ROOM_VERT_ = trial(ROOM_VERT_DAWN, [
    [
      '(used < 0.5 || look.w >= 3.) && part > 6.5 && part != 10.0',
      `
        (look.w >= 3. || used < 0.5
          && (look.w > 0.5 || part == 14.0 || part == 15.0 || fract(seed * 17.3) < 0.25))
          && part > 6.5 && part != 10.0
      `,
    ],
  ]),
  IDLE = 'fract(seed * 31.7)'
const ROOM_FRAG_ = trial(ROOM_FRAG_DAWN, [
  ['ROOM_ON.z * 0.14', `ROOM_ON.z * (${IDLE} < 0.50 ? 0.06 : ${IDLE} < 0.80 ? 0.60 : 1.60)`],
  ['ROOM_LAMP.z * 0.06', `ROOM_LAMP.z * (${IDLE} < 0.50 ? 0.02 : ${IDLE} < 0.80 ? 0.40 : 1.10)`],
  [
    '- vec2(38.0, 21.5), 0.0)) / 9.0); }',
    `
      - vec2(38.0, 21.5), 0.0)) / 9.0);
      // The back wall of an empty office: cupboards, a shelf, slats, a dark board,
      // and often nothing.
      if (vState < 0.5) {
        float kind = fract(seed * 5.13), px = max(fwidth(vP.x), 0.05);
        if (kind < 0.17) {
          vec2 v = vP.xy / vec2(32.0, 46.0) + 0.5, F = abs(fract(v) - 0.5);
          c = vec3(0.13, 0.165, 0.185) * (0.88 + 0.24 * h(floor(v) + seed))
            * (1.0 - 0.6
            * max(smoothstep(0.475 - px / 32.0, 0.49, F.x),
            smoothstep(0.48 - px / 46.0, 0.492, F.y))) * lit * corner;
        } else if (kind < 0.36) {
          vec2 v = vP.xy / vec2(32.0, 21.0), J = floor(v), F = fract(v);
          float thin = floor(vP.x / 2.3),
            tall = 0.40 + 0.35 * h(vec2(floor(vP.x / 7.0), J.y) + seed),
            full = step(0.30, h(vec2(floor(vP.x / 14.0), J.y + 7.0) + seed));
          vec3 book = vec3(0.10, 0.128, 0.142)
            * mix(0.55 + 0.75 * h(vec2(thin, J.y)), 0.92, smoothstep(0.5, 1.6, px));
          c = mix(vec3(0.045, 0.060, 0.070), book, step(0.07, F.y) * step(F.y, tall) * full);
          c = mix(c, vec3(0.13, 0.16, 0.175), max(step(F.y, 0.06), step(abs(F.x - 0.5), 0.02)))
            * lit * corner * 1.15;
        } else if (kind < 0.50)
          c *= mix(0.42 + 0.50 * smoothstep(0.25, 0.40, fract(vP.x / 6.4)), 0.78,
          smoothstep(1.2, 3.2, px));
        else if (kind < 0.62) {
          vec2 q = abs(vP.xy - vec2(-6.0, 55.0)) - vec2(40.0, 23.0);
          float in_ = step(max(q.x, q.y), 0.0), rim = step(abs(max(q.x, q.y)), 0.7);
          c = mix(c * 0.8, vec3(0.012, 0.022, 0.030) + 0.02 * lit, in_);
          c = mix(c, vec3(0.20, 0.25, 0.27) * lit, rim);
        } else c *= 0.72 + 0.28 * fract(seed * 11.7);
      }
    }
    `,
  ],
])
const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
const FLAT = `
    attribute vec4 look;
    attribute float seed;
    attribute vec4 cell;
    varying vec2 vU;
    varying vec4 vCell;
    varying vec3 vE;
    varying vec3 vNw;
    varying float vState;
    varying float vNear;
    varying vec3 vLook;
    varying float vSeed;
    varying float vFade;
    varying vec3 vC;
    void main() {
      vec4 w = modelMatrix * instanceMatrix * vec4(PLACE, 1.0);
      vC = (instanceMatrix * vec4(PLACE, 1.0)).xyz;
      vE = cameraPosition - w.xyz;
      vNw = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));
      vState = look.w;
      vLook = look.rgb;
      vSeed = seed;
      float d = length(vE);
      vNear = smoothstep(60.0, 260.0, d);
      vFade = smoothstep(14.0, 60.0, d);
      if (length(instanceMatrix[0].xyz) > 80.) vFade *= 1. - max(look.w - 2.,0.);
      vU = uv;
      vCell = CELL;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `
// Empty offices of a capital, rooms and panes as in Cyber Central. shared is the room geometry.
export function emptyOffices(rooms, u, shared) {
  const n = rooms.length,
    m = new THREE.Matrix4(),
    one = (size, of) =>
      new THREE.InstancedBufferAttribute(new Float32Array(rooms.flatMap(of)), size),
    look = one(4, () => [0.11, 0.48, 0.67, 0]),
    seed = one(1, (r) => [r.seed])
  const g = new THREE.BufferGeometry()
  for (const k of ['position', 'normal', 'part']) g.setAttribute(k, shared.attributes[k])
  g.setIndex(shared.index)
  g.setDrawRange(0, shellCount(g))
  g.setAttribute('look', look)
    .setAttribute('seed', seed)
    .setAttribute(
      'taper',
      one(1, (r) => [r.taper]),
    )
    .setAttribute(
      'walls',
      one(1, () => [0]),
    )
  const inst = (g, material, order, at) => {
    const o = new THREE.InstancedMesh(g, material, n)
    rooms.forEach((r, i) => o.setMatrixAt(i, at(r)))
    o.frustumCulled = false
    o.renderOrder = order
    return o
  }
  const inside = inst(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: ROOM_VERT_,
      fragmentShader: ROOM_FRAG_,
      side: THREE.DoubleSide,
    }),
    0,
    (r) => m.compose(r.front, r.q, V(r.w, r.h, r.d)),
  )
  inside.userData.shared = ['position', 'normal', 'part']
  const idle = vacant(shared, inside.material, n)
  settleIn(
    idle,
    inside,
    rooms.flatMap((r, i) => (furnished(r) ? [i] : [])),
  )
  inside.add(idle)
  const panes = inst(
    new THREE.PlaneGeometry(1, 1)
      .translate(0, 0.5, 0)
      .setAttribute('look', look)
      .setAttribute('seed', seed),
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      vertexShader: FLAT.replaceAll('PLACE', 'position').replace('CELL', 'vec4(0.0)'),
      fragmentShader: dawn.PANE,
      side: THREE.DoubleSide,
    }),
    2,
    (r) => m.compose(r.front.clone().addScaledVector(r.normal, 1.5), r.q, V(r.w, r.h, 1)),
  )
  return { inside, panes }
}
// The text band that rotates above a city.
export function banner(text, fine = true) {
  const c = canvas(4096, 128),
    g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, 4096, 128)
  for (let i = 0; i < 2; i++) neon(g, text, i * 2048, 0, 2048, 128, fine)
  const t = picture(c, true)
  t.wrapS = THREE.RepeatWrapping
  t.repeat.x = 2
  return t
}

// Common base of Cyber Central and the capitals: office picking and solid walls.
// Requires group, rooms and towers.
export class Place {
  atHome(f) {
    const p = this.group.position,
      was = p.clone()
    p.set(0, 0, 0)
    this.group.updateMatrixWorld(true)
    f()
    p.copy(was)
    this.group.updateMatrixWorld(true)
  } // The light maps are rendered around the origin.
  mesh(g, m, order = 0, parent = this.group) {
    const o = new THREE.Mesh(g, m)
    o.renderOrder = order
    parent.add(o)
    return o
  }
  // The first office hit by a ray, given in city coordinates.
  pick(ray) {
    const o = ray.origin.clone().sub(this.group.position),
      d = ray.direction
    let best = null,
      far = 1e9
    const v = V()
    for (const r of this.rooms) {
      const s = d.dot(r.normal)
      if (s > -0.02) continue
      const t = r.front.clone().sub(o).dot(r.normal) / s
      if (t < 0 || t > far) continue
      v.copy(o).addScaledVector(d, t).sub(r.front)
      if (v.y < 0 || v.y > r.h || Math.abs(v.x * r.normal.z - v.z * r.normal.x) > r.w / 2) continue
      far = t
      best = r
    }
    const sign = this.rent?.pick(o, d)
    if (sign && sign.at < far) return sign
    return best && { room: best, at: far }
  }
  middle(r, out = V()) {
    return out
      .copy(r.front)
      .addScaledVector(r.normal, -r.d / 2)
      .add(this.group.position)
      .add(V(0, r.h * 0.5, 0))
  }
  before(r, d) {
    return this.middle(r).addScaledVector(r.normal, d + r.d / 2)
  }
  roomAt(q) {
    return officeAt(q, this.rooms)
  } // Local position to office, 'core' or null.
  block(was, p) {
    block(was, p, this.towers)
  }
  free(p) {
    return free(p, this.towers)
  }
  // The glass around a city is solid and opens only inside the ring gates (doors: { at, n, r }).
  // Coordinates are relative to the city. A step across the glass slides along it.
  shell(w, q) {
    if (!this.doors) return
    const R = HULL * 0.99,
      out = w.length() > R,
      edge = R + (out ? 14 : -14)
    if (out ? q.length() >= edge : q.length() <= edge) return
    // The point where the step meets the glass; a step within the skin counts where it ends.
    const step = q.clone().sub(w),
      a = step.lengthSq(),
      b = w.dot(step),
      root = Math.sqrt(Math.max(0, b * b - a * (w.lengthSq() - R * R))),
      t = a ? (out ? -b - root : -b + root) / a : 1,
      at = w.clone().addScaledVector(step, clamp(t, 0, 1)),
      v = V()
    for (const d of this.doors) {
      v.subVectors(at, d.at)
      const deep = v.dot(d.n)
      if (deep > -200 && v.addScaledVector(d.n, -deep).length() < d.r - 14) return
    }
    const n = at.clone().normalize(),
      rest = q.clone().sub(at)
    q.copy(at)
      .add(rest.addScaledVector(n, -rest.dot(n)))
      .setLength(edge)
  }
  hold(was, p) {
    this.shell(was.clone().sub(this.group.position), p.sub(this.group.position))
    p.add(this.group.position)
    // A room is entered and left through its window, not through walls.
    const m = this.group.position,
      w = V().subVectors(was, m),
      a = this.roomAt(w),
      q = V().subVectors(p, m),
      b = this.roomAt(q),
      deep = (r, v) => v.clone().sub(r.front).dot(r.normal)
    if (a && a !== 'core') {
      const h = a.hall && b && b !== 'core' && b.hall === a.hall ? b : a,
        no = (i) => ((h.open >> i) & 1 ? 1e6 : 0),
        v = q.clone().sub(h.front),
        z = v.dot(h.normal),
        half = (h.w / 2) * (1 + h.taper * clamp(z / h.d, -1, 0)) - 5
      if (z < 0)
        p.copy(h.front)
          .addScaledVector(h.side, clamp(v.dot(h.side), -half - no(0), half + no(1)))
          .addScaledVector(h.normal, Math.max(z, -h.d + 9))
          .add(m)
          .setY(m.y + h.front.y + clamp(v.y, 6 - no(2), h.h - 9 + no(3)))
      return
    }
    if (b === 'core' || (b && deep(b, w) < -2)) return void p.copy(was)
    if (q.length() < HULL) {
      this.block(w, q)
      p.copy(q).add(m)
    }
  }
  reach(at) {
    // Free space around a point. It sets the flight speed.
    const p = at.clone().sub(this.group.position),
      far = p.length()
    if (far > HULL + 200) return Math.max(200, far - HULL)
    if (this.roomAt(p)) return 42
    return clamp(this.free(p) * 1.3, 120, 900)
  }
}

export class City extends Place {
  // look: 'dawn' or 'classic' (the previous look). stage: renderer and the haze pass.
  constructor(scene, points, stage = null, look = 'dawn') {
    super()
    this.look_ = stage ? look : 'classic'
    this.stage = stage
    this.group = new THREE.Group()
    scene.add(this.group)
    this.rooms = offices()
    this.towers = towers()
    const door = this.rooms.filter((r) => r.level.no === 3 && r.storey === 0 && r.street < 1200)
    this.program = [door[0], door.at(-1), door[1]].map((r, i) => {
      r.seed = (1638 + i) / 4096
      return r.id
    }) // Offices of the program, left and right of the main avenue.
    this.tenants = new Map()
    this.u = { time: { value: 0 }, k: { value: 1 } }
    this.build()
    if (points) this.model(points)
    if (this.dawn) this.square = new Square(this, scene)
    if (this.dawn) this.dawn.ready(this.group, scene)
    this.fill([])
    this.light()
  }
  build() {
    const n = this.rooms.length,
      u = this.u,
      m = new THREE.Matrix4(),
      near = (this.near = new THREE.Group()),
      UP = V(0, 1, 0)
    this.group.add(near)
    const first = this.look_ === 'dawn',
      { skyline, material, trees } = first ? dawn : classic,
      GLOW = (this.glow = first ? DAWN : classic.GLOW)
    if (first) this.dawn = new Dawn(this.stage.renderer, this.towers, u)
    if (first && PROBE) {
      const t = performance.now()
      Object.assign(u, surfaces(this.stage.renderer, Math.min(innerWidth, innerHeight) < 600), {
        signMap: { value: null },
      })
      this.surfaceMs = performance.now() - t
    }
    const line = skyline(this.towers, ramps())
    this.skyline = this.mesh(line.geometry, material(u), 0, near)
    near.add((this.trees = trees(line.spots, u)))
    if (first) {
      // The towers and decks are opaque. Write their depth with the very same
      // vertex positions before shading walls, trees and offices hidden by them.
      this.depth = this.mesh(
        line.geometry,
        new THREE.ShaderMaterial({
          colorWrite: false,
          side: THREE.DoubleSide,
          vertexShader: this.skyline.material.vertexShader,
          fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
        }),
        -5,
        near,
      )
      this.depth.frustumCulled = this.skyline.frustumCulled = false
      this.depth.visible = false
      near.add((this.sea = clouds(u)))
      near.add(shaft(u, PX, DPR))
      near.add(traffic(u, lanes(ramps(), this.towers), PX))
      near.add(lamps(u, line.lamps, PX, DPR))
      near.add(cages(this.towers, u))
      if (GLITTER)
        near.add(
          (this.sparks_ = sparks(
            line.geometry,
            line.spots,
            u,
            PX,
            DPR,
            Math.min(innerWidth, innerHeight) < 600 ? 5000 : 14000,
          )),
        )
    }
    // Rooms, panes, signs above the window, small signs across the street.
    const inst = (g, material, order, at) => {
        const o = new THREE.InstancedMesh(g, material, n)
        this.rooms.forEach((r, i) => o.setMatrixAt(i, at(r)))
        o.frustumCulled = false
        o.renderOrder = order
        near.add(o)
        return o
      },
      one = (size, of) =>
        new THREE.InstancedBufferAttribute(new Float32Array(this.rooms.flatMap(of)), size)
    for (const r of this.rooms) {
      r.q = new THREE.Quaternion().setFromAxisAngle(UP, r.turn)
      r.side = V(1, 0, 0).applyQuaternion(r.q)
    }
    this.halls = halls(this.rooms)
    for (const h of this.halls) for (const r of h.rooms) r.big = h
    this.walls = one(1, () => [0])
    this.look = one(4, () => [0, 0, 0, 0])
    const seed = one(1, (r) => r.seed),
      taper = one(1, (r) => r.taper),
      share = (g) => g.setAttribute('look', this.look).setAttribute('seed', seed)
    this.rooms_ = inst(
      share(room()).setAttribute('taper', taper).setAttribute('walls', this.walls),
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: first ? ROOM_VERT_ : ROOM_VERT,
        fragmentShader: first ? ROOM_FRAG_ : ROOM_FRAG,
        side: THREE.DoubleSide,
      }),
      0,
      (r) => m.clone().compose(r.front, r.q, V(r.w, r.h, r.d)),
    )
    const flat = FLAT
    this.panes = inst(
      share(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)),
      new THREE.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader: flat.replaceAll('PLACE', 'position').replace('CELL', 'vec4(0.0)'),
        fragmentShader: first ? dawn.PANE : PANE_FRAG(GLOW),
        side: THREE.DoubleSide,
      }),
      2,
      (r) => m.clone().compose(r.front.clone().addScaledVector(r.normal, 1.5), r.q, V(r.w, r.h, 1)),
    )
    this.atlas = canvas(2048, 2048)
    this.atlasMap = picture(this.atlas, true)
    this.cell = one(4, () => [0, 0, 0, 0])
    const neonLook = new THREE.ShaderMaterial({
      ...add,
      uniforms: { ...u, map: { value: this.atlasMap } },
      vertexShader: flat
        .replaceAll('PLACE', 'position * step(0.001, cell.z)')
        .replace('CELL', 'cell'),
      fragmentShader: SIGN_FRAG.replace(
        'FINE',
        first
          ? 'mix(vLook, vec3(1.0, 0.80, 0.52), 0.80) * t.r * 0.85 + vec3(0.05, 0.03, 0.012) * t.g'
          : 'mix(vLook, vec3(1.0, 0.95, 0.88), 0.62) * t.r * 1.7 + vLook * t.g * 1.05',
      ),
      side: THREE.DoubleSide,
    })
    this.signs = inst(
      share(new THREE.PlaneGeometry(1, 1)).setAttribute('cell', this.cell),
      neonLook,
      3,
      (r) =>
        m.clone().compose(
          r.front
            .clone()
            .addScaledVector(r.normal, 13)
            .add(V(0, r.h - 12, 0)),
          r.q,
          V(r.w * 0.94, (r.w * 0.94 * 44) / 256, 1),
        ),
    )
    this.flags = inst(
      share(new THREE.PlaneGeometry(1, 1)).setAttribute('cell', this.cell),
      neonLook,
      3,
      (r) =>
        m.clone().compose(
          r.front
            .clone()
            .addScaledVector(r.side, -r.w / 2)
            .addScaledVector(r.normal, 37)
            .add(V(0, r.h * 0.58, 0)),
          r.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2)),
          V(52, (52 * 44) / 256, 1),
        ),
    )
    this.rent = new Rent(this.rooms, near)
    // Ring gates: four in the hull, four at the edge of the main level.
    const gates = [],
      glowing = [],
      ring = (r, t, at, axis) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), axis),
          put = (g, list) => list.push(g.applyQuaternion(q).translate(at.x, at.y, at.z))
        put(new THREE.TorusGeometry(r, t, 20, 160), gates)
        put(
          first
            ? new THREE.TorusGeometry(r - t * 1.07, t * 0.36, 6, 200)
            : new THREE.CylinderGeometry(r - t * 1.07, r - t * 1.07, t * 0.7, 160, 1, true).rotateX(
                Math.PI / 2,
              ),
          glowing,
        )
        for (let i = 0; i < 4; i++)
          put(
            (first
              ? new THREE.CapsuleGeometry(t * 1.25, t * 14, 6, 20)
              : new THREE.BoxGeometry(t * 3.4, t * 5, t * 2.9)
            )
              .translate(r, 0, 0)
              .rotateZ((i * Math.PI) / 2 + Math.PI / 4),
            gates,
          )
      }
    this.gates = [V(0, 0, 1), V(1, 0, 0), V(0, 0, -1), V(-1, 0, 0)]
    this.portals = new Portals(this.gates, this.group)
    this.doors = this.portals.gates
      .filter((g) => g.sign > 0)
      .map((g) => ({ at: g.at, n: g.axis, r: g.r }))
    for (const a of this.gates) {
      ring(168, first ? 2.2 : 9, a.clone().multiplyScalar(2098).setY(95), a)
      ring(
        340,
        first ? 4.5 : 17,
        a
          .clone()
          .multiplyScalar(HULL * (first ? 0.965 : 0.99))
          .setY(95),
        a,
      )
    }
    const arch = this.mesh(
      mergeGeometries(gates.map((g) => g.toNonIndexed())),
      new THREE.MeshStandardMaterial(
        first
          ? { color: MOOD.gate, metalness: 0.95, roughness: 0.32 }
          : { color: '#c08a4e', metalness: 0.95, roughness: 0.27 },
      ),
    )
    this.mesh(
      mergeGeometries(glowing),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(first ? '#a5ecff' : '#ffc98a').multiplyScalar(first ? 1.1 : 1.7),
        side: THREE.DoubleSide,
      }),
    )
    if (first) {
      this.group.add((this.dome = sky(u, this.gates)), (this.halo = halo()))
      onTheme({
        after: () => {
          arch.material.color.set(MOOD.gate)
          this.dawn.paint()
          ;(this.dawn.host ?? this).atHome(() => this.dawn.mirror(...this.dawn.seen))
          this.dawn.host?.theme?.()
        },
      })
    }
    // Hull: glass facets that glitter in turn when the camera moves, framed by thin golden lines.
    const ico = new THREE.IcosahedronGeometry(HULL, 8),
      p = ico.attributes.position,
      fn = new Float32Array(p.count * 3),
      rnd = seeded('hull'),
      lines = new Map(),
      kn = (i) => [0, 1, 2].map((k) => Math.round(p.getComponent(i, k))).join(',')
    const hole = (v) => this.gates.some((a) => a.angleTo(v) < 0.155)
    const keep = []
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => V().fromBufferAttribute(p, i + j)),
        mid = a.clone().add(b).add(c).normalize()
      if (hole(mid)) continue
      const t = mid.add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.22)).normalize()
      for (let j = 0; j < 3; j++) {
        fn.set(t.toArray(), (i + j) * 3)
        keep.push(i + j)
      }
      for (const [s, e] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ])
        lines.set([kn(i + s), kn(i + e)].sort().join('|'), [[a, b, c][s], [a, b, c][e]])
    }
    ico.setAttribute('normal', new THREE.BufferAttribute(fn, 3))
    // The new material cuts the actual gate, including the rotated one of a capital.
    if (!first) ico.setIndex(keep)
    this.glass = this.mesh(
      ico,
      new THREE.ShaderMaterial({
        ...add,
        side: THREE.DoubleSide,
        uniforms: u,
        vertexShader: RIM,
        fragmentShader: `
          uniform float k;
          varying vec3 vN;
          varying vec3 vE;
          varying vec3 vO;
          void main() {
            vec3 e = normalize(vE), n = normalize(vN);
            float f = pow(max(0.0, 1.0 - abs(dot(vO, e))), ${first ? '5.0' : '3.2'});
            vec3 r = reflect(-e, dot(n, e) < 0.0 ? -n : n);
            float g = pow(max(0.0, dot(r, normalize(vec3(0.5, 0.75, 0.55)))), 170.0) * 1.2
              + pow(max(0.0, dot(r, normalize(vec3(-0.8, 0.25, 0.3)))), 110.0) * 0.6
              + pow(max(0.0, dot(r, normalize(vec3(0.2, -0.6, 0.8)))), 110.0) * 0.4;
            gl_FragColor =
              vec4((mix(vec3(0.10, 0.24, 0.29),
              ${first ? 'vec3(0.05, 0.19, 0.30)' : 'vec3(0.42, 0.29, 0.16)'},
              smoothstep(-0.7, 0.8, -vO.y)) * f
              * ${first ? '0.20 * smoothstep(0.06, 0.20, abs(dot(vO, e)))' : '0.42'}
              + ${first ? 'vec3(0.62, 0.92, 1.0)' : 'vec3(1.0, 0.83, 0.62)'} * g
              * ${first ? 0.012 : 0.13} + vec3(0.0010, 0.0022, 0.0028)) * k, 1.0);
          }
        `,
      }),
      6,
    )
    if (first) this.coat = glass(this, this.glass)
    const lp = [...lines.values()].flatMap(([a, b]) => [...a.toArray(), ...b.toArray()])
    this.lattice = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(lp), 3),
      ),
      new THREE.ShaderMaterial({
        ...add,
        uniforms: u,
        vertexShader: `
            varying float a;
            void main() {
              vec4 v = modelViewMatrix * vec4(position, 1.0);
              float d = -v.z;
              a = 0.014 + 0.040 * smoothstep(12000.0, 3400.0, d)
                + 0.070 * smoothstep(3000.0, 400.0, d);
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader: `
          uniform float k;
          varying float a;
          void main() {
            gl_FragColor =
              vec4(${first ? 'vec3(0.30, 0.66, 0.80) * 0.40' : 'vec3(1.0, 0.74, 0.44)'} * a * k,
              1.0);
          }
        `,
      }),
    )
    this.lattice.renderOrder = 6
    this.group.add(this.lattice)
    const joints = [
      ...new Map(
        [...lines.values()].flat().map((v) => [v.toArray().map(Math.round).join(), v]),
      ).values(),
    ]
    this.sparks = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(joints),
      new THREE.ShaderMaterial({
        ...add,
        uniforms: { ...u, dpr: DPR, px: PX },
        vertexShader: `
          uniform float time;
          uniform float px;
          uniform float dpr;
          varying float a;
          void main() {
            vec3 n = normalize(position);
            vec4 w = modelMatrix * vec4(position, 1.0), v = viewMatrix * w;
            float s = fract(sin(dot(n, vec3(127.1, 311.7, 74.7))) * 43758.5), d = length(v.xyz),
              look = dot(n, normalize(cameraPosition - w.xyz));
            float glint =
              pow(0.5 + 0.5 * sin(look * 60.0 + s * 40.0 + time * (0.3 + s * 0.7)), 26.0);
            a = (0.09 + 1.7 * glint) * smoothstep(30.0, 200.0, d);
            gl_PointSize = min(max(px * (5.0 + 26.0 * glint) / d, dpr * (1.1 + 2.4 * glint)), 34.0);
            gl_Position = projectionMatrix * v;
          }
        `,
        fragmentShader: `
          uniform float k;
          varying float a;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float r = length(p),
              star = exp(-r * r * 9.0) + 0.5 * exp(-abs(p.x) * 22.0) * (1.0 - abs(p.y))
              + 0.5 * exp(-abs(p.y) * 22.0) * (1.0 - abs(p.x));
            gl_FragColor =
              vec4(${first ? 'vec3(0.60, 0.92, 1.0) * 0.55' : 'vec3(1.0, 0.86, 0.66)'} * star * a
              * k * step(r, 1.0), 1.0);
          }
        `,
      }),
    )
    this.sparks.renderOrder = 6
    this.group.add(this.sparks)
    // The axis: a thin beam of light, visible from far away.
    this.axis = this.mesh(
      new THREE.CylinderGeometry(9, 9, HULL * 3.1, 24, 1, true),
      new THREE.ShaderMaterial({
        ...add,
        side: THREE.DoubleSide,
        vertexShader: `
            varying float y;
            varying float c;
            void main() {
              y = position.y;
              vec4 w = modelMatrix * vec4(position, 1.0);
              vec2 e = normalize(cameraPosition.xz - w.xz);
              c = dot(normalize(position.xz), e);
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
        fragmentShader: `
          varying float y;
          varying float c;
          void main() {
            float q = clamp(c, 0.0, 1.0);
            gl_FragColor =
              vec4((${first ? 'vec3(0.40, 0.90, 1.0) * 0.10' : 'vec3(1.0, 0.74, 0.46) * 0.16'} * q
              * q + ${first ? 'vec3(0.62, 0.95, 1.0) * 0.30' : 'vec3(1.0, 0.86, 0.68) * 0.55'}
              * pow(q, 40.0)) * pow(max(0.0, 1.0 - abs(y) / ${(HULL * 1.55).toFixed(1)}), 1.6),
              1.0);
          }
        `,
      }),
      4,
    )
    // Four light lifts between the levels.
    const lift = []
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) * Math.PI) / 2
      lift.push(
        new THREE.CylinderGeometry(first ? 7 : 15, first ? 7 : 15, 2010, 24, 1, true).translate(
          Math.sin(a) * 985,
          0,
          Math.cos(a) * 985,
        ),
      )
    }
    this.mesh(
      mergeGeometries(lift),
      new THREE.ShaderMaterial({
        ...add,
        uniforms: u,
        side: THREE.DoubleSide,
        vertexShader: `
          varying float y;
          varying float c;
          void main() {
            y = position.y;
            vec4 w = modelMatrix * vec4(position, 1.0);
            c = abs(dot(normalize(normalMatrix * normal), normalize(-(viewMatrix * w).xyz)));
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
        fragmentShader: `
          uniform float time;
          varying float y;
          varying float c;
          void main() {
            float a = fract(y / 700.0 - time * 0.09), b = fract(-y / 900.0 - time * 0.07);
            gl_FragColor =
              vec4(${first ? 'vec3(0.34, 0.80, 0.95) * 0.7' : 'vec3(1.0, 0.80, 0.55)'}
              * (0.045 + 0.05 * pow(1.0 - clamp(c, 0.0, 1.0), 2.0) + 0.55 * exp(-a * 60.0)
              + 0.45 * exp(-b * 70.0)), 1.0);
          }
        `,
      }),
      4,
      near,
    )
    // The text band with the name of the place.
    const t = banner(trText('central.band'), first)
    addEventListener('wordschange', () => {
      const next = banner(trText('central.band'), first),
        old = this.band.material.uniforms.map.value
      this.band.material.uniforms.map.value = next
      old.dispose()
    })
    this.band = this.mesh(
      new THREE.CylinderGeometry(1640, 1640, 118, 200, 1, true),
      new THREE.ShaderMaterial({
        ...add,
        ...(first
          ? {
              blending: THREE.CustomBlending,
              blendSrc: THREE.OneFactor,
              blendDst: THREE.OneMinusSrcAlphaFactor,
            }
          : {}),
        side: THREE.DoubleSide,
        uniforms: { map: { value: t }, mood },
        vertexShader: `
            varying vec2 vU;
            varying float vB;
            void main() {
              vU = vec2(uv.x * 2.0, uv.y);
              vec3 n = normalize(normalMatrix * normal);
              vec4 v = modelViewMatrix * vec4(position, 1.0);
              vB = dot(n, normalize(-v.xyz));
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader:
          MOODS +
          `
            uniform sampler2D map;
            varying vec2 vU;
            varying float vB;
            void main() {
              vec4 t = texture2D(map, vU);
              ${
                first
                  ? `vec3 color = WRITING * t.r + WRITING * vec3(0.14, 0.44, 0.55) * t.g * 0.20;
                    float alpha = vB > 0.0 ? min(1.0, 0.30 * t.g + COVER * t.r) : 0.0;
                    gl_FragColor = vec4(color * (vB > 0.0 ? 0.42 : 0.03), alpha);`
                  : `vec3 color = vec3(1.0, 0.90, 0.74) * t.r + vec3(1.0, 0.55, 0.22) * t.g * 0.6;
                    gl_FragColor = vec4(color * (vB > 0.0 ? 0.95 : 0.10), 1.0);`
              }
            }
          `,
      }),
      5,
    )
    this.band.position.y = 1610
    // The four nearest offices get real screens.
    const c = canvas(1024, 580)
    this.screens = Array.from({ length: 4 }, () => {
      const t = displayMap(c),
        o = new THREE.Mesh(new THREE.PlaneGeometry(76, 43), new THREE.MeshBasicMaterial({ map: t }))
      o.visible = false
      near.add(o)
      return { c, t, o, room: null }
    })
    this.offices = new Offices(this)
  }
  // A glass globe where the avenues meet, holding a live model of the space with the same points.
  model(points) {
    const u = { ...this.u, px: PX, dpr: DPR, T: { value: 1 } },
      GLOW = this.glow
    this.space = u
    const globe = this.mesh(
      new THREE.SphereGeometry(HEART.r, 96, 64),
      new THREE.ShaderMaterial({
        ...add,
        side: THREE.DoubleSide,
        uniforms: u,
        vertexShader: RIM,
        fragmentShader: `
          varying vec3 vN;
          varying vec3 vE;
          varying vec3 vO;
          ${GLOW}
          void main() {
            vec3 e = normalize(vE), n = normalize(vN);
            if (dot(n, e) < 0.0) n = -n;
            float f = pow(max(0.0, 1.0 - abs(dot(n, e))), 2.6);
            vec2 g = vec2(atan(vO.x, vO.z) * 3.81972, asin(clamp(vO.y, -1.0, 1.0)) * 3.81972),
              w = fwidth(g), a = abs(fract(g + 0.5) - 0.5);
            float net = max(1.0 - smoothstep(0.004, 0.004 + w.x * 1.3, a.x),
              1.0 - smoothstep(0.004, 0.004 + w.y * 1.3, a.y));
            gl_FragColor =
              vec4(${this.dawn ? 'vec3(0.30, 0.78, 0.92) * (f * 0.055 + net * 0.045)' : 'vec3(1.0, 0.70, 0.42) * (f * 0.55 + net * 0.10)'}
              + sky(reflect(-e, n)) * (0.02 + 0.30 * f), 1.0);
          }
        `,
      }),
      5,
      this.near,
    )
    globe.position.y = HEART.y
    this.globe = globe
    this.tiny = new THREE.Points(
      points,
      new THREE.ShaderMaterial({
        ...add,
        uniforms: u,
        vertexShader: `
          attribute vec3 goal;
          attribute vec3 tint;
          attribute vec3 info;
          uniform float px;
          uniform float dpr;
          uniform float T;
          uniform float time;
          varying vec3 vT;
          void main() {
            vec3 p = mix(position, goal, smoothstep(0.0, 1.0, T));
            vec4 v = modelViewMatrix * vec4(p, 1.0);
            float z = max(1.0, -v.z), s = ${this.dawn ? '1.1' : '2.2'} * (0.6 + info.y) * px / z,
              own = step(info.z, -0.00001);
            gl_PointSize = clamp(max(s, 1.3 * dpr) * (1.0 + 2.6 * own), 1.0, 26.0);
            vT = mix(mix(tint,
              ${this.dawn ? 'vec3(0.45, 0.88, 1.0), 0.85) * 0.13' : 'vec3(1.0, 0.8, 0.58), 0.5) * 0.55'}
              * min(1.0, 0.35 + s * 0.4) * step(0.0001, abs(info.z)),
              vec3(1.0, 0.45, 0.16) * (1.5 + 0.7 * sin(time * 3.0)), own)
              * smoothstep(12.0, 70.0, z);
            gl_Position = projectionMatrix * v;
          }
        `,
        fragmentShader: `
            varying vec3 vT;
            void main() {
              float r = length(gl_PointCoord * 2.0 - 1.0);
              if (r > 1.0) discard;
              gl_FragColor = vec4(vT * exp(-r * r * 3.0), 1.0);
            }
          `,
      }),
    )
    this.tiny.frustumCulled = false
    this.tiny.renderOrder = 4
    this.tiny.position.y = HEART.y
    this.tiny.scale.setScalar(262 / 40000)
    this.near.add(this.tiny)
  }
  // list: { id (office), name, color, line, offers, web, note, ... }. Other offices stay empty.
  light() {
    if (!this.dawn) return
    this.dawn.host = this
    this.atHome(() =>
      this.dawn.bake(
        [this.skyline, this.square.frame, this.trees, this.rooms_],
        [
          this.dome,
          this.sea,
          this.skyline,
          this.square.frame,
          this.square.mesh,
          this.trees,
          this.rooms_,
          this.panes,
        ],
      ),
    )
    this.stage.haze.use(this.u, this.group)
  }
  // open: tells which addresses can be rented now. The others are still being built.
  fill(list, open = () => false) {
    const by = new Map(list.map((t) => [t.id, t])),
      g = this.atlas.getContext('2d'),
      color = new THREE.Color()
    let used = 0
    g.fillStyle = '#000'
    g.fillRect(0, 0, 2048, 2048)
    this.tenants = new Map()
    this.rooms.forEach((r, i) => {
      r.hall = null
      r.open = 0
      this.walls.setX(i, 0)
    })
    for (const r of this.rooms) r.offer = !by.has(r.id) && open(r.id)
    for (const h of this.halls)
      if (h.rooms.every((r) => r.offer))
        h.rooms.forEach((r, k) => {
          r.hall = h
          r.open = h.walls[k]
          this.walls.setX(r.index, r.open)
        })
    for (const r of this.rooms) r.tenant = by.get(r.id) ?? null
    this.rent.fill()
    this.rooms.forEach((r, i) => {
      const t = by.get(r.id)
      r.tenant = t ?? null
      if (t) this.tenants.set(r.id, r)
      color.set(t?.color ?? (this.dawn ? '#5fb9d6' : '#ffb765'))
      this.look.setXYZW(
        i,
        color.r,
        color.g,
        color.b,
        t ? 2 : r.hall || (this.dawn ? r.offer : r.seed < 0.16) ? 1 : 0,
      ) // A lit office is available to rent.
      if (t && used < 368) {
        const x = used % 8,
          y = (used / 8) | 0
        used++
        neon(g, t.name, x * 256, y * 44, 256, 44, !!this.dawn)
        this.cell.setXYZW(i, x / 8, 1 - ((y + 1) * 44) / 2048, 1 / 8, 44 / 2048)
      } else this.cell.setXYZW(i, 0, 0, 0, 0)
    })
    this.walls.needsUpdate =
      this.look.needsUpdate =
      this.cell.needsUpdate =
      this.atlasMap.needsUpdate =
        true
    this.offices.fill()
  }
  block(was, p) {
    super.block(was, p)
    this.square?.block(was, p)
  }
  free(p) {
    return Math.min(super.free(p), this.square?.free(p) ?? 1e9)
  }
  // Whether any part of the city can be in the picture. Both eyes of a headset see more than one
  // camera tells, so nothing is left out there.
  seen(camera) {
    if (this.stage.renderer.xr.isPresenting) return true
    camera.updateMatrixWorld()
    VIEW.setFromProjectionMatrix(
      SEEN.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    BALL.center.copy(this.group.position)
    if (!VIEW.intersectsSphere(BALL)) return false
    // A fully opaque globe hides a sphere only when the entire sphere lies
    // within the tangent cone and beyond the plane through the earth's centre.
    if (this.earth?.k > 0.9999) {
      const eye = camera.position,
        d = eye.length(),
        radius = 11300, // Inside the earth's innermost shell.
        along = eye.dot(BALL.center) / d
      if (d > radius && along < -BALL.radius) {
        const across = Math.sqrt(Math.max(0, BALL.center.lengthSq() - along * along))
        if (across * Math.sqrt(d * d - radius * radius) + BALL.radius * d < (d - along) * radius)
          return false
      }
    }
    return true
  }
  update(dt, time, camera) {
    this.u.time.value = time
    if (this.tiny) {
      this.tiny.rotation.y = time * 0.05
      this.space.T.value = this.T ?? 1
    }
    const eye = camera.position,
      far = eye.distanceTo(this.group.position)
    const close = far < 60000
    this.near.visible = close && this.seen(camera)
    if (this.dawn) {
      // The crown shader already drops points past 8,200 and the tail of each
      // tree's point list. Bound the depth of every tree before submitting it.
      if (this.near.visible && !this.stage.renderer.xr.isPresenting) {
        const crown = this.trees.children[0].geometry,
          v = camera.matrixWorldInverse.elements,
          p = this.group.position,
          z = -(v[2] * p.x + v[6] * p.y + v[10] * p.z + v[14]) - BALL.radius,
          fraction = z > 8200 ? 0 : clamp(2300 / Math.max(1, z), 0.34, 1)
        crown.setDrawRange(
          0,
          fraction ? Math.floor(crown.attributes.position.count * fraction) + 1 : 0,
        )
      } else this.trees.children[0].geometry.setDrawRange(0, Infinity)
      this.depth.visible = far < 12000 && !this.stage.renderer.xr.isPresenting
      this.stage.haze.enabled = close
      this.dome.visible = close
      this.coat(close)
      this.halo.material.uniforms.k.value = 0.14 + 0.86 * clamp((far - HULL) / 900, 0, 1)
      this.u.k.value = 0.3 + 0.7 * clamp((far - HULL * 0.9) / HULL, 0, 1)
    }
    this.band.rotation.y = time * 0.025
    this.square?.update(dt, time, far, this.stage.renderer, camera)
    if (RICH && this.square) {
      const k = clamp((3200 - far) / 1600, 0, 1),
        g = this.stage.glow
      g.strength = 0.22 + 0.16 * k
      g.radius = 0.28 + 0.2 * k
      g.threshold = 1.0 - 0.1 * k
    }
    this.offices.update(eye, far <= HULL + 1500 && this.near.visible, !!this.stage?.glow.enabled)
  }
}
