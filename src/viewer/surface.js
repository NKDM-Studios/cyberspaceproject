// City surfaces: materials on facades and ground, colored picture walls and their glow. ?probe=a
// disables them, ?probe=b removes the colors. No file is loaded: a 2048 px sheet (half on phones)
// is drawn at start. Fields: 0 facade, 1 edges, 2 ground, 3 machines; a field is 128 units (~40 m).
import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { seeded, TAU } from './base.js'

export const PROBE = ((q) => (q === 'a' ? '' : q === 'b' ? 'b' : q === 'e' ? 'e' : 'd'))(
  typeof location === 'undefined' ? '' : new URLSearchParams(location.search).get('probe'),
)
export const RICH = PROBE === 'd' || PROBE === 'e',
  GLITTER = PROBE === 'e' // d: color comes from light only. e: everything glitters in addition.
export const HUES = [
  [0.16, 0.66, 0.92],
  [0.95, 0.045, 0.46],
  [0.01, 0.78, 0.66],
  [1.0, 0.27, 0.035],
] // Ice, magenta, turquoise, amber. This amber is redder than the gold that marks presence.
const FRONT = 1186,
  SIGNS = { wide: 2048, high: 64, top: 520 } // The picture walls as seen from the center, unrolled.

function sheet(N) {
  const make = () => {
      const c = document.createElement('canvas')
      c.width = c.height = N
      return c
    },
    hc = make(),
    mc = make(),
    h = hc.getContext('2d', { alpha: false }),
    m = mc.getContext('2d', { alpha: false }),
    r = seeded('surface'),
    S = 1024,
    k = N / 2048,
    gray = (v) => `rgb(${v | 0},${v | 0},${v | 0})`,
    mat = (a, l, g) => `rgb(${a | 0},${l | 0},${g | 0})`
  // h: height. m: material color (a: lightness, l: lamp, g: roughness).
  const box = (x, y, w, d, high, a, rough, lamp = 0) => {
    h.fillStyle = gray(high)
    h.fillRect(x, y, w, d)
    m.fillStyle = mat(a, lamp, rough)
    m.fillRect(x, y, w, d)
  }
  const pipe = (x, y, w, d, high, a) => {
    const across = w < d,
      g = across ? h.createLinearGradient(x, 0, x + w, 0) : h.createLinearGradient(0, y, 0, y + d)
    for (const [t, v] of [
      [0, 0.1],
      [0.2, 0.7],
      [0.5, 1],
      [0.8, 0.7],
      [1, 0.1],
    ])
      g.addColorStop(t, gray(90 + (high - 90) * v))
    h.fillStyle = g
    h.fillRect(x, y, w, d)
    m.fillStyle = mat(a, 0, 80)
    m.fillRect(x, y, w, d)
  }
  const field = (i, f) => {
    for (const g of [h, m]) {
      g.save()
      g.setTransform(k, 0, 0, k, (i % 2) * S * k, (i >> 1) * S * k)
      g.beginPath()
      g.rect(0, 0, S, S)
      g.clip()
    }
    f()
    h.restore()
    m.restore()
  }
  const louvers = (x, y, w, d, step = 9) => {
    box(x, y, w, d, 70, 60, 170)
    for (let q = y + 3; q < y + d - 4; q += step) {
      h.fillStyle = gray(135)
      h.fillRect(x + 3, q, w - 6, step * 0.5)
      m.fillStyle = mat(150, 0, 120)
      m.fillRect(x + 3, q, w - 6, step * 0.5)
    }
  }
  const fan = (x, y, q) => {
    box(x - q * 1.15, y - q * 1.15, q * 2.3, q * 2.3, 165, 140, 120)
    for (const [t, v, a] of [
      [1, 60, 40],
      [0.9, 150, 150],
      [0.8, 60, 40],
      [0.62, 140, 130],
      [0.54, 60, 40],
      [0.36, 140, 130],
      [0.28, 60, 50],
      [0.16, 170, 160],
    ])
      for (const [g, s] of [
        [h, gray(v)],
        [m, mat(a, 0, 130)],
      ]) {
        g.fillStyle = s
        g.beginPath()
        g.arc(x, y, q * t, 0, TAU)
        g.fill()
      }
  }
  const dirt = (n, long, strong) => {
    m.globalCompositeOperation = 'multiply'
    for (let i = 0; i < n; i++) {
      const x = r() * S,
        y = r() * S,
        w = 3 + r() * 22,
        d = long * (0.3 + r()),
        g = m.createLinearGradient(0, y, 0, y + d),
        v = 255 - strong * r()
      g.addColorStop(0, `rgb(${v | 0},255,255)`)
      g.addColorStop(1, 'rgb(255,255,255)')
      m.fillStyle = g
      m.fillRect(x, y, w, d)
    }
    m.globalCompositeOperation = 'source-over'
  }
  const split = (x, y, w, d, least, f) => {
    if (w > least * 2 || d > least * 2 || (Math.max(w, d) > least * 1.4 && r() < 0.6)) {
      const t = Math.round((0.32 + 0.36 * r()) * 8) / 8
      if (w > d * (0.7 + 0.6 * r())) {
        split(x, y, w * t, d, least, f)
        split(x + w * t, y, w * (1 - t), d, least, f)
      } else {
        split(x, y, w, d * t, least, f)
        split(x, y + d * t, w, d * (1 - t), least, f)
      }
    } else f(x, y, w, d)
  }
  field(0, () => {
    box(0, 0, S, S, 60, 30, 200)
    split(0, 0, S, S, 250, (x, y, w, d) => {
      const v = 124 + r() * 14,
        a = 138 + r() * 34,
        q = r()
      box(x + 3, y + 3, w - 6, d - 6, v, a, 90 + r() * 90)
      h.strokeStyle = gray(v + 26)
      h.lineWidth = 2
      h.strokeRect(x + 5, y + 5, w - 10, d - 10)
      for (const [i, j] of [
        [14, 14],
        [w - 14, 14],
        [14, d - 14],
        [w - 14, d - 14],
      ]) {
        h.fillStyle = gray(v + 50)
        h.fillRect(x + i - 2, y + j - 2, 5, 5)
      }
      if (q < 0.12) louvers(x + 26, y + 26, w - 52, 70)
      else if (q < 0.22) {
        box(x + w * 0.2, y + d * 0.18, w * 0.6, d * 0.64, v - 34, a * 0.72, 110)
        box(x + w * 0.2 + 5, y + d * 0.18 + 5, w * 0.6 - 10, d * 0.64 - 10, v + 14, a * 0.92, 120)
        box(x + w * 0.68, y + d * 0.48, 7, 22, v + 60, 210, 60)
      } else if (q < 0.34) box(x + 26, y + d - 34, w - 52, 5, v + 18, 230, 60, 150)
    })
    for (const x of [512, 540]) {
      pipe(x, 0, 16, S, 220, 150)
      for (let y = 128; y < S; y += 256) box(x - 5, y, 28, 14, 245, 120, 100)
    }
    h.lineWidth = 4
    m.lineWidth = 4
    for (let i = 0; i < 2; i++) {
      const x = r() * S,
        y = r() * S,
        q = r() * 160 - 80,
        d = 180 + r() * 260
      for (const [g, s] of [
        [h, gray(190)],
        [m, mat(40, 0, 160)],
      ]) {
        g.strokeStyle = s
        g.beginPath()
        g.moveTo(x, y)
        g.bezierCurveTo(x + q, y + d * 0.4, x - q, y + d * 0.7, x + q * 0.4, y + d)
        g.stroke()
      }
    }
    dirt(110, 300, 85)
  })
  field(1, () => {
    for (let y = 0; y < S;) {
      const d = 128,
        v = 122 + r() * 10,
        a = 140 + r() * 26
      box(0, y, S, d, 60, 40, 180)
      for (let x = 0; x < S;) {
        const w = Math.min(S - x, r() < 0.5 ? 512 : 256)
        box(x + 2, y + 2, w - 4, d - 4, v, a * (0.95 + 0.1 * r()), 110 + r() * 30)
        x += w
      }
      y += d
    }
    dirt(70, 200, 70)
  })
  field(2, () => {
    box(0, 0, S, S, 70, 40, 210)
    const w = 128
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) {
        const v = 124 + r() * 9
        if (r() < 0.25)
          for (const [a, b] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ])
            box(
              i * w + a * 64 + 1.5,
              j * w + b * 64 + 1.5,
              61,
              61,
              v + r() * 6,
              120 + r() * 70,
              130 + r() * 60,
            )
        else box(i * w + 1.5, j * w + 1.5, w - 3, w - 3, v, 115 + r() * 80, 120 + r() * 80)
      }
    louvers(256, 0, 26, S, 12)
    m.globalCompositeOperation = 'multiply'
    for (let i = 0; i < 260; i++) {
      const x = r() * S,
        y = r() * S,
        q = 6 + 60 * r() ** 3,
        v = 255 - 110 * r(),
        g = m.createRadialGradient(x, y, 0, x, y, q)
      g.addColorStop(0, `rgb(${v | 0},255,${v | 0})`)
      g.addColorStop(1, 'rgb(255,255,255)')
      m.fillStyle = g
      m.fillRect(x - q, y - q, q * 2, q * 2)
    }
    m.globalCompositeOperation = 'source-over'
    h.strokeStyle = gray(80)
    h.lineWidth = 1.5
    for (let i = 0; i < 16; i++) {
      let x = r() * S,
        y = r() * S
      h.beginPath()
      h.moveTo(x, y)
      for (let j = 0; j < 7; j++) h.lineTo((x += r() * 50 - 25), (y += r() * 50 - 20))
      h.stroke()
    }
  })
  field(3, () => {
    box(0, 0, S, S, 60, 50, 180)
    split(0, 0, S, S, 300, (x, y, w, d) => {
      const q = r()
      box(x + 4, y + 4, w - 8, d - 8, 118 + r() * 16, 115 + r() * 30, 130)
      if (q < 0.16) fan(x + w / 2, y + d / 2, Math.min(w, d) * 0.22)
      else if (q < 0.3) louvers(x + 30, y + 30, w - 60, 90, 12)
      else if (q < 0.55) box(x + 40, y + d / 2 - 4, w - 80, 7, 150, 220, 60, 130)
    })
    for (const y of [500, 534]) {
      pipe(0, y, S, 22, 225, 140)
      for (let x = 128; x < S; x += 256) box(x, y - 4, 16, 32, 250, 110, 110)
    }
    dirt(50, 220, 80)
  })
  return [hc, mc]
}
export function surfaces(renderer, phone) {
  // Two output maps: slope and shade; lightness, lamp and roughness.
  const N = phone ? 1024 : 2048,
    [hc, mc] = sheet(N),
    tex = (c) => {
      const t = new THREE.CanvasTexture(c)
      t.flipY = false
      t.generateMipmaps = true
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = 16
      return t
    },
    high = tex(hc),
    matter = tex(mc)
  const target = new THREE.WebGLRenderTarget(N, N, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 16,
    }),
    q = new FullScreenQuad(
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { high: { value: high } },
        vertexShader:
          'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform sampler2D high;
          varying vec2 u;
          float H(vec2 o) { return textureLod(high, u + o / ${N}.0, 0.0).r; }
          void main() {
            float h = H(vec2(0.0)), x = H(vec2(1.0, 0.0)) - H(vec2(-1.0, 0.0)),
              y = H(vec2(0.0, 1.0)) - H(vec2(0.0, -1.0)), deep = 0.0;
            for (int i = 2; i < 6; i++) deep += max(0.0, textureLod(high, u, float(i)).r - h);
            gl_FragColor =
              vec4(clamp(0.5 - vec2(x, y) * 1.6, 0.0, 1.0), clamp(1.0 - 1.1 * deep, 0.0, 1.0), h);
          }
        `,
      }),
    )
  const tone = renderer.toneMapping,
    was = renderer.getRenderTarget()
  renderer.toneMapping = THREE.NoToneMapping
  renderer.setRenderTarget(target)
  q.render(renderer)
  renderer.setRenderTarget(was)
  renderer.toneMapping = tone
  high.dispose()
  q.material.dispose()
  q.dispose()
  return { skinMap: { value: target.texture }, matterMap: { value: matter } }
}
export function signMap(walls) {
  // Which color shines from where, for the glow of the walls on ground and houses.
  const c = Object.assign(document.createElement('canvas'), {
      width: SIGNS.wide,
      height: SIGNS.high,
    }),
    g = c.getContext('2d', { alpha: false })
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  for (const w of walls) {
    if (w.around) continue
    const p = w.path.slice(...(w.path.front ? [w.path.front[0], w.path.front[1] + 1] : [0])),
      a = p.map((q) => Math.atan2(q.x, q.z)),
      base = a[0],
      span = a.map((x) => ((x - base + 3 * Math.PI) % TAU) - Math.PI),
      lo = base + Math.min(...span),
      wide = Math.max(...span) - Math.min(...span),
      x = ((((lo / TAU + 0.5) % 1) + 1) % 1) * c.width,
      y0 = (1 - w.y1 / SIGNS.top) * c.height,
      d = ((w.y1 - w.y0) / SIGNS.top) * c.height,
      u = HUES[w.hue ?? 0],
      k = w.lit ? 1.0 : w.hue ? 1.0 : 0.4,
      r = seeded('sign' + w.seed),
      css = (f) =>
        `rgb(${u.map((v) => (255 * Math.min(1, (w.lit && !w.hue ? 0.5 + 0.5 * v : v) * k * f)) | 0).join(',')})`
    for (const o of [0, -c.width])
      for (let q = 0, all = (wide / TAU) * c.width; q < all;) {
        const s = Math.min(all - q, 1 + 5 * r())
        g.fillStyle = css(PROBE === 'b' ? 0.8 : 0.1 + 1.35 * r() ** 2.2)
        g.fillRect(x + o + q, y0, s + 0.3, d)
        q += s
      }
  } // Narrow stripes, which wet ground turns into long broken streaks.
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}

// Needs GLOW before it. S: slope applied to the normal, tone and shade of the body, roughness,
// small lamps.
export const SURFACE = `
  uniform sampler2D skinMap;
  uniform sampler2D matterMap;
  uniform sampler2D signMap;
  struct Skin {
    vec3 n;
    float tone;
    float rough;
    float shade;
    float lamp;
  };
  Skin skin(vec3 p, vec3 n, float quad, float size, vec2 at, float own) {
    float r = length(p.xz);
    vec2 o = p.xz / max(r, 1.0);
    vec3 T, B;
    vec2 st;
    float R = 1200.0 * exp2(floor(log2(max(r, 60.0) / 1200.0) * 2.0 + 0.5) * 0.5);
    if (abs(n.y) > 0.7) {
      st = p.xz;
      T = vec3(1.0, 0.0, 0.0);
      B = vec3(0.0, 0.0, 1.0);
    } else if (abs(dot(n.xz, o)) > 0.6) {
      st = vec2(atan(p.x, p.z) * R, -p.y);
      T = vec3(o.y, 0.0, -o.x);
      B = vec3(0.0, -1.0, 0.0);
    } else {
      st = vec2(r, -p.y);
      T = vec3(o.x, 0.0, o.y);
      B = vec3(0.0, -1.0, 0.0);
    }
    if (own > 0.5) {
      st = at;
      T = normalize(vec3(n.z, 1e-4, -n.x));
      B = vec3(0.0, -1.0, 0.0);
    }
    st /= size;
    vec2 dx = dFdx(st), dy = dFdy(st);
    if (max(dot(dx, dx), dot(dy, dy)) > 4.0) {
      dx = vec2(0.02, 0.0);
      dy = vec2(0.0, 0.02);
    }
    vec2 I = floor(st), q = fract(st);
    float w = hash(I + quad);
    if (quad < 0.5 && w > 0.5) {
      q.x = 1.0 - q.x;
      dx.x = -dx.x;
      dy.x = -dy.x;
      T = -T;
    }
    q = (clamp(q, 0.0005, 0.9995) + vec2(mod(quad, 2.0), floor(quad / 2.0))) * 0.5;
    vec4 a = textureGrad(skinMap, q, dx * 0.5, dy * 0.5),
      b = textureGrad(matterMap, q, dx * 0.5, dy * 0.5);
    vec2 s = (a.xy - 0.5) * 2.2;
    Skin k;
    k.n = normalize(n + T * s.x + B * s.y);
    k.tone = 0.25 + 1.45 * b.r * b.r * 1.3;
    k.rough = b.b;
    k.shade = a.z;
    k.lamp = b.g;
    return k;
  }
  vec3 signAt(vec2 q, float lod) { return textureLod(signMap, q, lod).rgb; }
  // Reflection of the picture walls in a wet or smooth surface, stretched vertically.
  vec3 signs(vec3 p, vec3 r, float rough) {
    float A = dot(r.xz, r.xz), C = dot(p.xz, p.xz) - ${(FRONT * FRONT).toFixed(1)},
      b = dot(p.xz, r.xz), D = b * b - A * C;
    if (outer < 0.5 || A < 1e-4 || C > 3.4e5 || D < 0.0 || (C > 0.0 && b > 0.0)) return vec3(0.0);
    float t = (-b + sqrt(D)) / A;
    vec3 q = p + r * t, sum = vec3(0.0);
    float w = 6.0 + rough * t, lod = clamp(log2(w / 4.5), 0.0, 6.0),
      x = atan(q.x, q.z) * 0.1591549 + 0.5, all = 0.0;
    for (int i = -3; i <= 3; i++) {
      float f = float(i), k = exp(-f * f * 0.16), y = (q.y + f * w * 0.9) / ${SIGNS.top.toFixed(1)};
      all += k;
      if (y > 0.0 && y < 1.0) sum += k * signAt(vec2(x, y), lod);
    }
    return sum / all;
  }
  // Desaturates the glow on walls; ground and water keep some color.
  vec3 calm_(vec3 c) {
    return mix(c, vec3(0.20, 0.66, 0.90) * dot(c, vec3(0.45, 0.45, 0.10)), 0.86);
  }
  // Soft light that the walls cast on nearby surfaces.
  vec3 spill(vec3 p, vec3 n) {
    if (outer < 0.5) return vec3(0.0);
    float r = length(p.xz), y = clamp(p.y, 210.0, 440.0), x = atan(p.x, p.z) * 0.1591549 + 0.5,
      near = exp(-abs(${FRONT.toFixed(1)} - r) / 230.0) * exp(-abs(p.y - y) / 150.0)
      * smoothstep(1330.0, 1250.0, r);
    vec3 c = signAt(vec2(x, y / ${SIGNS.top.toFixed(1)}), 5.0) * near;
    return (c * (0.55 + 0.45 * abs(n.y))
      + signAt(vec2(x + 0.5, 0.6), 7.0) * 0.05 * smoothstep(1330.0, 1190.0, r)
      * smoothstep(-40.0, 0.0, p.y));
  }
  // Rooms painted behind the panes: furniture and light, no people.
  vec4 behind(vec3 p, vec3 n, vec3 e, out float glass) {
    float r = length(p.xz);
    vec2 o = p.xz / r;
    vec3 T;
    float s;
    if (abs(dot(n.xz, o)) > 0.6) {
      T = vec3(o.y, 0.0, -o.x);
      s = atan(p.x, p.z) * 1200.0 * exp2(floor(log2(r / 1200.0) * 2.0 + 0.5) * 0.5);
    } else {
      T = vec3(o.x, 0.0, o.y);
      s = r;
    }
    vec2 size = vec2(46.0, 40.0), g = vec2(s, p.y) / size, I = floor(g), f = fract(g);
    float px = max(fwidth(p.y), 0.02), band = step(0.50, hash(vec2(floor(s / 230.0), I.y * 3.1))),
      id = hash(I + 0.7);
    vec2 m = vec2(0.07, 0.13);
    glass = band * smoothstep(m.x - 0.01, m.x + 0.01 + px * 0.02, f.x)
      * smoothstep(1.0 - m.x + 0.01, 1.0 - m.x - 0.01 - px * 0.02, f.x)
      * smoothstep(m.y - 0.01, m.y + 0.01 + px * 0.02, f.y)
      * smoothstep(1.0 - m.y + 0.01, 1.0 - m.y - 0.01 - px * 0.02, f.y);
    if (glass < 0.01) return vec4(0.0);
    vec3 d = vec3(dot(-e, T), -e.y, max(0.05, dot(e, n))), q = vec3(f * size, 0.0),
      box = vec3(size, 34.0), t3 = (mix(vec3(0.0), box, step(0.0, d)) - q) / (d + vec3(1e-5));
    float t = min(min(t3.x, t3.y), t3.z);
    vec3 h = q + d * t;
    float on = id < 0.60 ? 0.015 : id < 0.84 ? 0.16 : 0.9, lamp = 0.0;
    vec3 c = vec3(0.10, 0.15, 0.18);
    if (t == t3.z) {
      float kind = hash(I + 5.0);
      vec2 u = h.xy / size;
      if (kind < 0.24) {
        vec2 v = vec2(u.x * 2.0, u.y * 4.0), F = fract(v);
        float n_ = floor(u.x * 24.0);
        c = mix(vec3(0.045, 0.06, 0.07),
          vec3(0.11, 0.14, 0.155)
          * mix(0.55 + 0.8 * hash(vec2(n_, floor(v.y)) + I), 0.95, smoothstep(0.5, 1.6, px)),
          step(0.10, F.y) * step(F.y, 0.45 + 0.3 * hash(vec2(floor(u.x * 8.0), floor(v.y)) + I))
          * step(0.3, hash(vec2(floor(u.x * 5.0), floor(v.y) + 3.0) + I)));
      } else if (kind < 0.40)
        c *= mix(0.55 + 0.45 * step(0.35, fract(u.x * 14.0)), 0.84, smoothstep(0.8, 2.0, px));
      else if (kind < 0.55)
        c *= 1.0 - 0.85 * step(abs(u.x - 0.5), 0.33) * step(abs(u.y - 0.55), 0.24);
    } else if (t == t3.y) {
      c *= d.y > 0.0 ? 1.2 : 0.55;
      lamp = d.y > 0.0 ? step(abs(h.z - 14.0), 1.6) * step(abs(h.x / size.x - 0.5), 0.36) : 0.0;
    } else c *= 0.8;
    if (h.y < 12.0 && h.z > 18.0 && abs(h.x / size.x - 0.35 - 0.3 * hash(I + 9.0)) < 0.22)
      c *= 0.25;
    float blind = step(1.0 - 0.75 * step(0.62, hash(I + 2.0)) * hash(I + 3.0), f.y);
    vec3 warm = mix(vec3(0.50, 0.86, 1.0), vec3(0.86, 0.95, 1.0), hash(I + 4.0));
    c = c * warm * on * (0.35 + 0.65 * h.y / size.y) * 1.5 + warm * lamp * on * 1.6;
    c = mix(c, vec3(0.10, 0.15, 0.18) * (0.12 + on * 0.5)
      * (0.6 + 0.4 * step(0.4, fract(f.y * 22.0))), blind * step(px, 1.2));
    return vec4(mix(c, vec3(0.07, 0.11, 0.13) * on, smoothstep(2.0, 7.0, px)), id);
  }
  // Ground after rain: dry slabs, darker damp ones and still pools.
  vec3 wet(vec3 p, vec3 n, vec3 e, Skin S, float shade) {
    float a = texture(noiseMap, p.xz / 560.0).r * 0.6 + texture(noiseMap, p.zx / 190.0).r * 0.4,
      pool = smoothstep(0.50, 0.58, a), damp = smoothstep(0.36, 0.52, a);
    S.n = normalize(mix(n, S.n, 0.45));
    vec3 m = normalize(mix(S.n,
      n + (vec3(texture(noiseMap, p.xz / 40.0 + time * 0.004).b, 0.5,
      texture(noiseMap, p.zx / 40.0 - time * 0.004).b) - 0.5) * 0.030, pool * 0.97));
    float g = graze(m, e), f = mix(0.05, 0.11, damp) + mix(0.40, 0.86, damp) * g * g * g * g,
      rough = mix(mix(0.30, 0.13, damp) + 0.16 * S.rough, 0.018, pool);
    vec3 r = reflect(-e, m), body = FLOOR * 0.50 * S.tone * mix(1.0, 0.42, damp);
    return (body * (lit(p, S.n) * shade + mix(calm_(spill(p, n)), spill(p, n), 0.40) * 1.0))
      * S.shade + (env(r, 1.0 + 6.0 * rough) * 0.75 * shade
      + signs(p, r, rough * 0.8 + 0.02) * 2.1
      * mix(0.22, 1.25,
      smoothstep(0.34, 0.66,
      texture(noiseMap, p.xz / 74.0).r * 0.6 + texture(noiseMap, p.zx / 31.0).g * 0.4))) * f
      + gleam(p, m, e, 0.012 + 0.10 * rough) * f;
  }
  // Still dark water that reflects the surroundings of the square.
  vec3 basin(vec3 p, vec3 e) {
    vec2 q = p.xz;
    vec3 m = normalize(vec3(0.0, 1.0, 0.0)
      + (vec3(texture(noiseMap, q / 70.0 + time * 0.006).b, 0.5,
      texture(noiseMap, q.yx / 58.0 - time * 0.007).b) - 0.5) * 0.045);
    float g = graze(m, e), f = 0.07 + 0.88 * pow(g, 3.2);
    vec3 r = reflect(-e, m);
    return BELOW * 0.10 + (env(r, 0.8) * 0.62 + signs(p, r, 0.012) * 2.9) * f
      + gleam(p, m, e, 0.014) * f;
  }
`
