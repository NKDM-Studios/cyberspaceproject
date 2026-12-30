// Build the light rig shared by the room and the open view.
// main.js and room.js attach it to the scene. Light settings must not change who is present.
import * as THREE from 'three'
import { mood, MOODS } from './dawn.js'

export function studio(renderer) {
  // Soft boxes give all materials the same clean highlights.
  const s = new THREE.Scene(),
    box = (color, power, w, h, ...at) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(power),
          side: THREE.DoubleSide,
        }),
      )
      m.position.set(...at)
      m.lookAt(0, 0, 0)
      s.add(m)
    }
  s.background = new THREE.Color('#0a0e11')
  box('#fff4e4', 9, 7, 3.2, 1.5, 8, 2.5)
  box('#ffdcb4', 7, 1.5, 8, 8, 1, 3)
  box('#b9d6e0', 4.5, 1.6, 9, -8, 0.5, 1.5)
  box('#ffffff', 2.2, 8, 1, 0, -7, 4)
  box('#ffb27a', 3, 5, 1.3, -3, 2, -8)
  box('#8fb4c4', 1.6, 9, 2.5, 4, -3, -8)
  const p = new THREE.PMREMGenerator(renderer),
    t = p.fromScene(s, 0.015).texture
  p.dispose()
  return t
}

// The space is bounded by a glass sphere, far enough out that it is rarely reached.
export const EDGE = 96000
const NOISE = `
  float h3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float n3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 o = vec2(0.0, 1.0);
    return mix(mix(mix(h3(i), h3(i + o.yxx), f.x), mix(h3(i + o.xyx), h3(i + o.yyx), f.x), f.y),
      mix(mix(h3(i + o.xxy), h3(i + o.yxy), f.x), mix(h3(i + o.xyy), h3(i + o.yyy), f.x), f.y),
      f.z);
  }
  uniform int octaves;
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < octaves; i++) {
      s += a * n3(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }
`
// Backdrop: deep blue with veils of light and distant stars, painted once per theme (outer in
// dawn.js). warm selects the earlier colours (?look=classic).
export function backdrop(renderer, size = 1024, warm = false) {
  const paint = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { mood, octaves: { value: 6 } },
    vertexShader: `
        varying vec3 d;
        void main() {
          d = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
    fragmentShader: `
      varying vec3 d;
      ${MOODS}
      ${NOISE}
      void main() {
        vec3 n = normalize(d),
          w = n * 1.15 + 0.95 * vec3(fbm(n * 1.3 + 3.0), fbm(n * 1.3 + 11.0), fbm(n * 1.3 + 23.0));
        float veil = fbm(w * 1.7), fold = 1.0 - abs(2.0 * fbm(w * 1.25 + 7.0) - 1.0),
          band = exp(-pow(dot(n, normalize(vec3(0.24, 0.93, -0.28))) * 2.3 + (veil - 0.5) * 1.2,
          2.0));
        vec3 c = mix(${warm ? 'vec3(0.0064, 0.0076, 0.0102)' : 'OUT_LOW'},
          ${warm ? 'vec3(0.0056, 0.0152, 0.0208)' : 'OUT_HIGH'}, smoothstep(-0.8, 0.9, n.y));
        c += ${warm ? 'vec3(0.0036, 0.0150, 0.0185)' : 'OUT_VEIL'} * pow(veil, 2.4) * 2.4
          * (0.4 + band);
        c += ${warm ? 'vec3(0.0175, 0.0088, 0.0046)' : 'OUT_FOLD'}
          * pow(max(0.0, fold - 0.62) * 2.6, 2.0) * (0.25 + band);
        c += vec3(0.0036, 0.0052, 0.0130) * pow(fbm(w * 0.9 + 31.0), 2.0) * 2.0;
        // Dark dust in front of it.
        c *= 0.70 + 0.45 * smoothstep(0.25, 0.7, fbm(w * 3.1 + 5.0));
        vec3 q = n * 210.0, i = floor(q), f = fract(q) - 0.5;
        float s = h3(i + 2.0), t = h3(i + 9.0);
        c += mix(${warm ? 'vec3(1.0, 0.72, 0.46)' : 'vec3(0.80, 0.93, 1.0)'}, vec3(0.62, 0.85, 1.0),
          t) * ${warm ? '1.0' : 'STARS'} * step(0.9905, s) * smoothstep(0.34, 0.0, length(f))
          * (0.05 + 0.30 * pow(t, 7.0)) * (0.35 + band);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  })
  const ball = new THREE.SphereGeometry(1000, 48, 32),
    scene = new THREE.Scene(),
    target = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
    }),
    eye = new THREE.CubeCamera(1, 3000, target)
  const draw = () => {
    const tone = renderer.toneMapping
    renderer.toneMapping = THREE.NoToneMapping
    eye.update(renderer, scene)
    renderer.toneMapping = tone
  }
  scene.add(new THREE.Mesh(ball, paint))
  draw()
  const s = new THREE.Mesh(
    ball,
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: { sky: { value: target.texture } },
      vertexShader: `
          varying vec3 d;
          void main() {
            d = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
      fragmentShader: `
        uniform samplerCube sky;
        varying vec3 d;
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          gl_FragColor =
            vec4(textureCube(sky, vec3(-d.x, d.yz)).rgb + (h(gl_FragCoord.xy) - 0.5) * 0.0018, 1.0);
        }
      `,
    }),
  )
  s.renderOrder = -10
  s.frustumCulled = false
  s.userData.paint = draw // Repaints for another theme.
  return s
}
// The edge: a lattice of light, faint from inside and clear up close.
export function edge() {
  const g = new THREE.IcosahedronGeometry(EDGE, 14),
    seen = new Set(),
    p = [],
    a = g.attributes.position,
    key = (i) => [0, 1, 2].map((k) => Math.round(a.getComponent(i, k))).join(',')
  for (let i = 0; i < a.count; i += 3)
    for (const [m, n] of [
      [i, i + 1],
      [i + 1, i + 2],
      [i + 2, i],
    ]) {
      const k = [key(m), key(n)].sort().join('|')
      if (seen.has(k)) continue
      seen.add(k)
      for (let j = 0; j < 4; j++)
        for (const t of [j / 4, (j + 1) / 4]) {
          const v = new THREE.Vector3()
            .fromBufferAttribute(a, m)
            .lerp(new THREE.Vector3().fromBufferAttribute(a, n), t)
            .setLength(EDGE)
          p.push(v.x, v.y, v.z)
        }
    }
  const o = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(p), 3),
    ),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
          varying float a;
          void main() {
            vec4 v = modelViewMatrix * vec4(position, 1.0);
            float d = length(v.xyz);
            a = 0.0042 + 0.30 * smoothstep(52000.0, 6000.0, d);
            gl_Position = projectionMatrix * v;
          }
        `,
      fragmentShader:
        'varying float a; void main() { gl_FragColor = vec4(vec3(0.62, 0.84, 0.92) * a, 1.0); }',
    }),
  )
  o.frustumCulled = false
  o.renderOrder = -9
  g.dispose()
  return o
}

export function makeDust(count) {
  // A box of dust particles that always surrounds the camera.
  const p = new Float32Array(count * 3).map(() => Math.random()),
    g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)),
    u = { eye: { value: new THREE.Vector3() }, size: { value: 420 }, k: { value: 0 } }
  const o = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
          uniform vec3 eye;
          uniform float size;
          varying float a;
          void main() {
            vec3 w = eye + (fract(position - eye / size) - 0.5) * size;
            vec4 v = viewMatrix * vec4(w, 1.0);
            float d = -v.z;
            a = smoothstep(size * 0.5, size * 0.25, length(w - eye)) * smoothstep(4.0, 30.0, d);
            gl_PointSize = clamp(190.0 / max(d, 1.0), 1.2, 3.0);
            gl_Position = projectionMatrix * v;
          }
        `,
      fragmentShader: `
          uniform float k;
          varying float a;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float r = dot(p, p);
            if (r > 1.0) discard;
            gl_FragColor = vec4(vec3(0.72, 0.92, 1.0) * a * k * (1.0 - r), 1.0);
          }
        `,
    }),
  )
  o.frustumCulled = false
  o.userData.update = (camera, speed, dt) => {
    u.eye.value.copy(camera.position)
    const want = 0.07 + 0.2 * Math.min(1, speed / 120) * (speed > 1500 ? 0 : 1)
    u.k.value += (want - u.k.value) * Math.min(1, dt * 4)
  }
  return o
}
