// The door of a room: a tall frame of dark glass with cut corners and fine lines of light. Through
// the opening one sees the sky of the room behind it, along a corridor of light, before entering.
// Closed doors (hint) stay dim and show nothing of what lies behind.
import * as THREE from 'three'
import { V } from './base.js'
import { FIRST, glimpse } from './backdrop.js'

const W = 0.5,
  H = 0.8,
  CUT = 0.2,
  BAND = 0.042,
  calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
// Outline of the opening, wider by d. Two corners are cut deeply, the other two only slightly.
const outline = (d, path = new THREE.Shape()) => {
  const w = W + d,
    h = H + d,
    a = CUT + d * 0.59,
    b = 0.05 + d * 0.59
  path.moveTo(-w + a, h)
  for (const [x, y] of [
    [w - b, h],
    [w, h - b],
    [w, -h + a],
    [w - a, -h],
    [-w + b, -h],
    [-w, -h + b],
    [-w, h - a],
  ])
    path.lineTo(x, y)
  path.closePath()
  return path
}
const vertexShader = `
  varying vec3 vP;
  varying vec3 vEye;
  void main() {
    vP = position;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const fragmentShader = `
  uniform samplerCube art;
  uniform float done;
  uniform float time;
  uniform float open;
  uniform float k;
  uniform float water;
  uniform float lift; // Height of the look: above the water, or down to the planet.
  uniform vec3 tone;
  uniform vec3 low;
  uniform vec3 high;
  varying vec3 vP;
  varying vec3 vEye;
  // Distance to the outline of the opening, negative inside.
  float edge(vec2 p) {
    vec2 q = abs(p) - vec2(${W.toFixed(3)}, ${H.toFixed(3)});
    float box = max(q.x, q.y);
    float deep = p.x * p.y < 0.0 ? ${CUT.toFixed(3)} : 0.05;
    return max(box, (q.x + q.y + deep) * 0.7071);
  }
  float line(float d, float w, float px) {
    return (1.0 - smoothstep(w, w + px * 1.4, abs(d))) * min(1.0, w / px + 0.35);
  }
  void main() {
    vec2 p = vP.xy;
    float unit = max(length(fwidth(p)) * 0.7, 1e-5), d = edge(p), turn = atan(p.y * 0.62, p.x) / 6.28318;
    #ifdef HALO
      // Outside: a soft shine and a broken line that wanders slowly around the frame.
      float far = d - ${BAND.toFixed(3)}, walk = fract(turn * 3.0 + time * 0.018);
      float dash = smoothstep(0.0, 0.02, walk) * smoothstep(0.30, 0.28, walk)
        + 0.8 * smoothstep(0.36, 0.38, walk) * smoothstep(0.42, 0.40, walk);
      float ring = line(far - 0.050, 0.0035, unit) * dash;
      float shine = exp(-far * 26.0) * 0.16 * open;
      float a = clamp(ring * (0.25 + 0.65 * open) + shine, 0.0, 1.0);
      gl_FragColor = vec4(tone * (0.6 + 1.2 * ring), a * k * step(0.0, far));
    #else
    // From behind the door looks the same.
    float side = vEye.z < 0.0 ? -1.0 : 1.0;
    vec3 eye = vec3(vEye.x * side, vEye.y, abs(vEye.z)),
      ray = normalize(vec3(p.x * side, p.y, 0.0) - eye);
    // A wide view of the room, set into the frame like a picture, that shifts with the visitor.
    vec3 view = normalize(vec3(p.x * side * 1.15 + ray.x * 0.8, p.y * 0.95 + ray.y * 0.8 + lift, -1.0));
    float under = water * step(view.y, 0.0);
    view.y = mix(view.y, -view.y * (1.0 + 0.25 * sin(view.y * 160.0 + time * 0.9)), under);
    ray = normalize(ray);
    vec3 look = textureCube(art, view).rgb,
      sky = mix(mix(low, high, smoothstep(0.0, 0.45, abs(view.y))), look * look * 2.0, done) * (1.0 - 0.45 * under);
    float dim = mix(0.22, 1.0, open);
    vec3 c = sky * 1.7 * dim;
    // Frames of light behind each other give the opening its depth.
    for (int i = 1; i <= 4; i++) {
      float z = 0.34 * float(i);
      vec2 q = vec2(p.x * side, p.y) + ray.xy * z / max(0.12, -ray.z);
      float e = edge(q), out_ = smoothstep(-0.01, 0.03, e);
      c = mix(c, vec3(0.002, 0.007, 0.013) + tone * 0.018, out_ * (i == 1 ? 0.0 : 0.16));
      float pulse = 0.65 + 0.35 * sin(time * 0.9 - float(i) * 1.1);
      c += tone * line(e, 0.003, unit * (1.0 + z)) * 0.34 * pow(0.62, float(i)) * pulse * dim;
    }
    // The skin of the opening: brighter towards the frame, with a light that runs down it.
    float run = fract(p.y * 0.5 + time * 0.07), film = exp(d * 15.0);
    c += tone * film * (0.10 + 0.22 * pow(run, 9.0)) * dim;
    c += tone * line(d + 0.012, 0.0045, unit) * (0.35 + 1.15 * open);
    gl_FragColor = vec4(c * k, 1.0);
    #endif
  }
`
const steel = () =>
  new THREE.MeshPhysicalMaterial({
    color: '#1d3a48',
    metalness: 0.7,
    roughness: 0.38,
    clearcoat: 0.6,
  })

export function door({ sky, tone, hint }) {
  const color = new THREE.Color(tone),
    first = FIRST[sky] ?? [
      ...[0.1, 0.01].flatMap((l) => color.toArray().map((c) => c * l + 0.004)),
    ],
    uniforms = {
      art: { value: null },
      done: { value: 0 },
      time: { value: 0 },
      open: { value: hint ? 0 : 1 },
      k: { value: 1 },
      lift: { value: sky === 'planet' ? -0.12 : 0.3 },
      water: { value: sky === 'sea' || sky === 'stars' ? 1 : 0 },
      tone: { value: V(...color.toArray()).lerp(V(0.75, 0.95, 1), 0.35) },
      low: { value: V(...first) },
      high: { value: V(...first.slice(3)) },
    },
    look = (more) =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
        ...more,
      }),
    pane = new THREE.Mesh(new THREE.ShapeGeometry(outline(0.01)), look()),
    halo = new THREE.Mesh(
      new THREE.PlaneGeometry((W + 0.2) * 2, (H + 0.2) * 2),
      look({ defines: { HALO: 1 }, transparent: true, depthWrite: false, forceSinglePass: true }),
    ),
    band = outline(BAND)
  band.holes.push(outline(0, new THREE.Path()))
  const frame = new THREE.Mesh(
    new THREE.ExtrudeGeometry(band, {
      depth: 0.05,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    }).translate(0, 0, -0.025),
    steel(),
  )
  halo.renderOrder = 2
  pane.onBeforeRender = (renderer) => {
    if (!calm?.matches) uniforms.time.value = (performance.now() / 1000) % 3600
    const art = sky && !hint ? glimpse(renderer, sky) : null
    uniforms.art.value = art
    uniforms.done.value = art ? Math.min(1, uniforms.done.value + 0.04) : 0
  }
  return [frame, pane, halo]
}
