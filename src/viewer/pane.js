// A picture with a title or a line is a window: the picture lies behind glass with round corners
// and a fine edge of light. The words stand small and calm at its lower edge, on a soft shade.
import * as THREE from 'three'
import { face as signFace } from './words.js'

const BEHIND = 0.05, // Depth of the picture behind the glass, in heights of the window.
  INK = '#f3eee4'
const vertexShader = `
  varying vec2 vP;
  varying vec3 vEye;
  void main() {
    vP = position.xy;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const fragmentShader = `
  uniform sampler2D art;
  uniform sampler2D words;
  uniform vec2 size;
  uniform vec3 tone;
  uniform float high; // Part of the height that the words take.
  uniform float k;
  varying vec2 vP;
  varying vec3 vEye;
  float edge(vec2 p, vec2 half_, float r) {
    vec2 q = abs(p) - half_ + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    float h = size.y, r = min(size.x, h) * 0.045, unit = max(length(fwidth(vP)) * 0.7, 1e-5);
    float d = edge(vP, size * 0.5, r);
    if (d > unit) discard;
    vec3 eye = normalize(vEye);
    float side = gl_FrontFacing ? 1.0 : -1.0, facing = abs(eye.z);
    // The picture lies a little behind the glass and moves against its edge.
    vec2 slip = clamp(-eye.xy / max(facing, 0.25), -1.2, 1.2) * h * ${BEHIND.toFixed(3)} * side;
    vec2 room = size * 0.5 / (size * 0.5 + h * ${(BEHIND * 1.2).toFixed(3)});
    vec2 uv = (vP + slip) / size * room + 0.5;
    vec3 col = texture2D(art, uv).rgb;
    // The frame throws a soft shadow onto the picture.
    float inner = edge(vP + slip, size * 0.5, r);
    col *= 0.62 + 0.38 * smoothstep(0.0, -0.09 * h, inner);
    if (side > 0.0) {
      float y = vP.y / h + 0.5, shade = smoothstep(high * 1.45, high * 0.25, y);
      col = mix(col, vec3(0.004, 0.014, 0.024), 0.86 * shade * step(0.001, high));
      if (high > 0.0 && y < high) {
        vec4 ink = texture2D(words, vec2(vP.x / size.x + 0.5, y / high));
        col = mix(col, ink.rgb / max(ink.a, 0.001), ink.a);
      }
    } else col = mix(vec3(0.004, 0.014, 0.024), col, 0.3);
    // Glass: a calm band of light that wanders with the view, brighter when seen from the side.
    float band = vP.x / h * 0.8 - vP.y / h + eye.x * 1.6;
    float sheen = smoothstep(0.0, 0.5, band) * smoothstep(0.62, 0.5, band);
    float rise = pow(1.0 - facing, 3.0);
    col += tone * (0.028 * sheen + 0.22 * rise);
    // The edge: bright above and to the left, and again fainter on the back of the glass.
    vec2 out_ = normalize(vP / size + 1e-5);
    float lit = 0.34 + 0.66 * smoothstep(-0.5, 0.9, dot(out_, vec2(-0.45, 0.89)));
    float wide = max(h * 0.0045, unit * 0.9);
    float line = smoothstep(wide + unit, wide, -d) * min(1.0, h * 0.0045 / unit + 0.45);
    float back = smoothstep(unit * 1.6, 0.0, abs(inner + h * 0.012)) * 0.16;
    col += tone * (line * lit * 0.95 + back * lit + 0.10 * exp(d / h * 46.0) * lit);
    gl_FragColor = vec4(col, k * smoothstep(unit, -unit * 0.4, d));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
// Draws the words at the lower left; a long line takes two rows, then smaller letters.
function caption({ title, line }, wide, high, tone, budget) {
  const W = Math.min(1536, Math.sqrt((budget * wide) / (high * 0.4))),
    h = (W * high) / wide,
    c = document.createElement('canvas'),
    g = c.getContext('2d'),
    left = Math.max(h * 0.075, W * 0.04),
    most = W - left * 2,
    font = (size, weight, words) => `${weight} ${size}px ${signFace(words)}`
  let size = h * 0.088,
    rows = []
  if (line)
    for (let i = 0; i < 6; i++, size *= 0.86) {
      g.font = font(size, 500, line)
      rows = ['']
      for (const word of line.split(/(?<=\s)/)) {
        if (rows.at(-1) && g.measureText((rows.at(-1) + word).trimEnd()).width > most) rows.push('')
        rows[rows.length - 1] += word
      }
      if (rows.length < 3 && rows.every((r) => g.measureText(r.trimEnd()).width <= most)) break
    }
  const small = h * (line ? 0.046 : 0.062),
    foot = h * 0.085,
    gap = title && line ? h * 0.032 : 0,
    tall = foot + rows.length * size * 1.16 + gap + (title ? small * 1.3 : 0)
  c.width = Math.ceil(W)
  c.height = Math.ceil(tall)
  g.textBaseline = 'alphabetic'
  const rtl = /[\u0590-\u08ff]/.test(line || title),
    x = rtl ? W - left : left
  g.textAlign = rtl ? 'right' : 'left'
  let y = tall - foot
  g.fillStyle = INK
  g.font = font(size, 500, line)
  for (const row of rows.toReversed()) {
    g.fillText(row.trimEnd(), x, y, most)
    y -= size * 1.16
  }
  if (title) {
    if (rows.length) y += size * 1.16 - size * 0.82 - gap - small * 0.2
    g.fillStyle = tone
    g.font = font(small, 600, title)
    if (!rtl) g.letterSpacing = small * 0.05 + 'px'
    g.fillText(title, x, y, most)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return { t, high: tall / h, pixels: c.width * c.height }
}

export function pane(texture, wide, { title = '', line = '', color }, budget = 6e5) {
  const high = (wide * texture.image.height) / texture.image.width,
    words = title || line ? caption({ title, line }, wide, high, color ?? '#ffcf96', budget) : null,
    material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        art: { value: texture },
        words: { value: words?.t ?? null },
        size: { value: new THREE.Vector2(wide, high) },
        tone: { value: new THREE.Color(color ?? '#cfe9f2') },
        high: { value: words?.high ?? 0 },
        k: { value: 1 },
      },
    })
  // The material owns both pictures.
  material.addEventListener('dispose', () => {
    texture.image?.close?.()
    texture.dispose()
    words?.t.dispose()
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), material)
  return { mesh, material, pixels: words?.pixels ?? 0 }
}
