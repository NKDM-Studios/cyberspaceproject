// Lighting of the sphere city: themes, shared light shaders, baked maps, sky, shaft and haze.
// The shadow map, the density volume and the reflection cube map are rendered once; only the haze
// pass (class Haze) runs every frame. setTheme() switches themes at run time; ?theme=<name> selects
// one in the URL. The earlier look is in skyline.js (?look=classic).
import * as THREE from 'three'
import { glassView, lens } from './glass.js'
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { PROBE, RICH, GLITTER } from './surface.js'
import { seeded, V, TAU } from './base.js'
import {
  HULL,
  HEART,
  HALF,
  SLAB,
  PLINTH,
  ROOM,
  LEVELS,
  AVENUES,
  dir,
  roof,
  sectors,
  free,
} from './plan.js'

// Themes: all colours (linear) and strengths. A theme is only a set of values.
// shaft: colour of the central light; breath: colour of the haze it lights; a surface receives
// power / (distance + soft); core, halo, width: the shaft, its core, the glow around it, its half
// width.
// above, below: ambient light; glass: body of towers and houses; floor: levels and streets; inner:
// light that passes through glass; mirror: reflectance of glass at normal incidence; front: body of
// the offices seen from far away; open: additional light from above on the outer parts.
// line, edge, dots, spill, horizon, lights, stars: strengths of thin lines, edge lines, points,
// street light, the horizon ring, moving lights and stars.
// space, seam: colour and shape of the light around the sphere; outer: open space; gold marks
// places that are taken or occupied; writing, cover: the band on the sphere.
// afar: values for the view from outside (more light on surfaces facing the shaft, bright mist
// inside the ring, glowing sea); room: office colours as [taken, lit, free] for on (fully lit) and
// lamp.
export const THEMES = {
  // Day: the sky is the main light source and the shaft is thin.
  day: {
    shaft: [0.66, 0.92, 1.0],
    breath: [0.5, 0.82, 1.0],
    power: 380,
    soft: 80,
    core: 2.6,
    halo: 0.22,
    width: 8,
    above: [0.105, 0.185, 0.29],
    below: [0.052, 0.13, 0.23],
    glass: [0.16, 0.27, 0.375],
    floor: [0.2, 0.3, 0.39],
    inner: [0.008, 0.026, 0.046],
    mirror: 0.1,
    front: 0.6,
    open: 0,
    line: 1.6,
    edge: 1.0,
    dots: 1.5,
    spill: 0.5,
    horizon: 0.5,
    lights: 1,
    stars: 0,
    sky: {
      high: [0.042, 0.16, 0.43],
      mid: [0.11, 0.31, 0.61],
      low: [0.29, 0.53, 0.76],
      deep: [0.11, 0.29, 0.54],
      rim: [0.7, 0.86, 0.97],
      band: 0.85,
    },
    haze: {
      high: [0.12, 0.3, 0.54],
      low: [0.17, 0.39, 0.62],
      thin: 0.00006,
      wisps: 0.00013,
      column: 0.00036,
      sea: 0.001,
      level: -1230,
      glow: 0.056,
    },
    space: [0.09, 0.26, 0.44],
    seam: [0.2, 0.16, 0.16],
    outer: {
      low: [0.02, 0.085, 0.23],
      high: [0.06, 0.19, 0.4],
      veil: [0.03, 0.075, 0.12],
      fold: [0.025, 0.07, 0.11],
    },
    gold: [1.8, 0.95, 0.32],
    writing: [0.9, 1.0, 1.0],
    cover: 0.6,
    afar: { light: 0.8, tops: 0.6, mist: 0.0006, glow: 0.8, sea: 0.4 },
    contrast: 1.18,
    lift: [0, 0, 0],
    vignette: 0.08,
    room: {
      on: [1.0, 0.95, 0.9],
      lamp: [0.85, 0.95, 0.85],
      lit: 0.34,
      wall: [0.3, 0.42, 0.56],
      taken: [0.36, 0.42, 0.48],
      floor: [0.13, 0.22, 0.31],
      sky: [0.24, 0.46, 0.72],
    },
    gate: '#86b6dc',
  },
  // Blue hour, the default theme: bright, with bright haze.
  blue: {
    shaft: [0.54, 0.9, 1.0],
    breath: [0.26, 0.78, 1.0],
    power: 640,
    soft: 80,
    core: 1.7,
    halo: 0.26,
    width: 8,
    above: [0.016, 0.048, 0.086],
    below: [0.02, 0.076, 0.128],
    glass: [0.048, 0.093, 0.126],
    floor: [0.054, 0.091, 0.119],
    inner: [0.0026, 0.012, 0.023],
    mirror: 0.08,
    front: 0.32,
    open: 2.4,
    line: 1.55,
    edge: 1.0,
    dots: 2.2,
    spill: 1.0,
    horizon: 0.9,
    lights: 1,
    stars: 1,
    sky: {
      high: [0.0042, 0.022, 0.072],
      mid: [0.013, 0.074, 0.18],
      low: [0.08, 0.27, 0.44],
      deep: [0.017, 0.086, 0.165],
      rim: [0.28, 0.56, 0.72],
      band: 0.85,
    },
    haze: {
      high: [0.0052, 0.028, 0.074],
      low: [0.025, 0.104, 0.185],
      thin: 0.00006,
      wisps: 0.00018,
      column: 0.0006,
      sea: 0.0012,
      level: -1230,
      glow: 0.106,
    },
    space: [0.03, 0.15, 0.3],
    seam: [0.2, 0.16, 0.16],
    outer: {
      low: [0.0031, 0.0136, 0.037],
      high: [0.005, 0.024, 0.06],
      veil: [0.005, 0.025, 0.048],
      fold: [0.0055, 0.026, 0.054],
    },
    gold: [1.0, 0.6, 0.24],
    writing: [0.72, 0.95, 1.0],
    cover: 0.6,
    afar: { light: 1.6, tops: 1.0, mist: 0.0014, glow: 2.5, sea: 1.7 },
    contrast: 1.12,
    lift: [0.0014, 0.006, 0.013],
    vignette: 0.16,
    room: {
      on: [1.0, 0.8, 0.72],
      lamp: [0.85, 0.95, 0.85],
      lit: 0.34,
      wall: [0.135, 0.255, 0.36],
      taken: [0.187, 0.267, 0.328],
      floor: [0.05, 0.098, 0.13],
      sky: [0.1, 0.3, 0.46],
    },
    gate: '#5f8ba0',
  },
  // Night: dark glass, almost all light comes from the shaft.
  night: {
    shaft: [0.4, 0.9, 1.0],
    breath: [0.4, 0.9, 1.0],
    power: 410,
    soft: 80,
    core: 1.7,
    halo: 0.26,
    width: 8,
    above: [0.0062, 0.0245, 0.046],
    below: [0.011, 0.047, 0.068],
    glass: [0.026, 0.062, 0.084],
    floor: [0.02, 0.044, 0.058],
    inner: [0, 0, 0],
    mirror: 0.065,
    front: 1.0,
    open: 0,
    line: 1.55,
    edge: 1.0,
    dots: 2.2,
    spill: 1.0,
    horizon: 0.9,
    lights: 1,
    stars: 1,
    sky: {
      high: [0.0016, 0.0066, 0.018],
      mid: [0.0034, 0.0165, 0.033],
      low: [0.01, 0.044, 0.066],
      deep: [0.0024, 0.012, 0.022],
      rim: [0.01, 0.044, 0.066],
      band: 0,
    },
    haze: {
      high: [0.0018, 0.009, 0.0205],
      low: [0.0026, 0.015, 0.032],
      thin: 0.00005,
      wisps: 0.00023,
      column: 0.0006,
      sea: 0.0012,
      level: -1230,
      glow: 0.17,
    },
    space: [0.022, 0.105, 0.185],
    seam: [0.34, 0.14, 0.05],
    outer: {
      low: [0.0016, 0.0058, 0.014],
      high: [0.0026, 0.0105, 0.0225],
      veil: [0.0036, 0.015, 0.0185],
      fold: [0.003, 0.013, 0.026],
    },
    gold: [1.0, 0.6, 0.24],
    writing: [0.72, 0.95, 1.0],
    cover: 0.6,
    afar: { light: 0.6, tops: 0.4, mist: 0.00035, glow: 0.5, sea: 0.3 },
    contrast: 1.12,
    lift: [0.001, 0.0034, 0.0064],
    vignette: 0.3,
    room: {
      on: [1.0, 0.42, 0.24],
      lamp: [1.7, 0.16, 0.012],
      lit: 0,
      wall: [0.14, 0.24, 0.3],
      taken: [0.14, 0.24, 0.3],
      floor: [0.03, 0.052, 0.064],
      sky: [0.06, 0.16, 0.21],
    },
    gate: '#27404c',
  },
}
// All shaders read the theme from one shared vector array. A theme change only refills the array.
const COLORS = {
  SHAFT: 'shaft',
  BREATH: 'breath',
  ABOVE: 'above',
  BELOW: 'below',
  GLASS: 'glass',
  FLOOR: 'floor',
  INNER: 'inner',
  GOLD: 'gold',
  SPACE: 'space',
  SEAM: 'seam',
  LIFT: 'lift',
  WRITING: 'writing',
  SKY_HIGH: 'sky.high',
  SKY_MID: 'sky.mid',
  SKY_LOW: 'sky.low',
  SKY_DEEP: 'sky.deep',
  SKY_RIM: 'sky.rim',
  HAZE_HIGH: 'haze.high',
  HAZE_LOW: 'haze.low',
  OUT_LOW: 'outer.low',
  OUT_HIGH: 'outer.high',
  OUT_VEIL: 'outer.veil',
  OUT_FOLD: 'outer.fold',
  WALL: 'room.wall',
  WALL_TAKEN: 'room.taken',
  ROOM_FLOOR: 'room.floor',
  ROOM_SKY: 'room.sky',
  ROOM_ON: 'room.on',
  ROOM_LAMP: 'room.lamp',
}
const NUMBERS = {
  POWER: 'power',
  SOFT: 'soft',
  CORE: 'core',
  HALO: 'halo',
  WIDTH: 'width',
  LINE: 'line',
  EDGE: 'edge',
  DOTS: 'dots',
  SPILL: 'spill',
  HORIZON: 'horizon',
  LIGHTS: 'lights',
  STARS: 'stars',
  MIRROR: 'mirror',
  FRONT: 'front',
  OPEN: 'open',
  COVER: 'cover',
  ROOM_LIT: 'room.lit',
  BAND: 'sky.band',
  THIN: 'haze.thin',
  WISPS: 'haze.wisps',
  COLUMN: 'haze.column',
  SEA: 'haze.sea',
  LEVEL: 'haze.level',
  HAZE_GLOW: 'haze.glow',
  FAR_LIGHT: 'afar.light',
  FAR_TOPS: 'afar.tops',
  FAR_MIST: 'afar.mist',
  FAR_GLOW: 'afar.glow',
  FAR_SEA: 'afar.sea',
  CONTRAST: 'contrast',
  VIGNETTE: 'vignette',
}
const colors = Object.entries(COLORS),
  numbers = Object.entries(NUMBERS),
  SLOTS = colors.length + Math.ceil(numbers.length / 3),
  read = (t, path) => path.split('.').reduce((o, k) => o[k], t),
  heard = []
export const MOOD = {} // Values of the active theme, for example MOOD.name and MOOD.outer.low.
// Uniform with the same values for shaders; MOODS names the slots.
export const mood = { value: new Float32Array(SLOTS * 3) }
export const MOODS = `
  uniform vec3 mood[${SLOTS}];
  ${colors.map(([k], i) => `#define ${k} mood[${i}]`).join('\n')}
  ${numbers.map(([k], i) => `#define ${k} mood[${colors.length + Math.floor(i / 3)}].${'xyz'[i % 3]}`).join('\n')}
`
function put(name) {
  const t = THEMES[name]
  Object.assign(MOOD, t, { name })
  colors.forEach(([, p], i) => mood.value.set(read(t, p), i * 3))
  numbers.forEach(([, p], i) => {
    mood.value[colors.length * 3 + i] = read(t, p)
  })
}
if (PROBE)
  // The test option of surface.js.
  Object.assign(THEMES.blue, {
    above: [0.0082, 0.025, 0.047],
    below: [0.007, 0.025, 0.044],
    power: 760,
    spill: 0.8,
    open: 1.6,
    line: 1.2,
    contrast: 1.3,
    lift: [0.0004, 0.0016, 0.004],
    vignette: 0.3,
    haze: {
      high: [0.004, 0.019, 0.05],
      low: [0.0085, 0.036, 0.068],
      thin: 0.00007,
      wisps: 0.0002,
      column: 0.0006,
      sea: 0.0007,
      level: -1230,
      glow: 0.075,
    },
    sky: {
      ...THEMES.blue.sky,
      low: [0.042, 0.15, 0.27],
      deep: [0.006, 0.028, 0.056],
      rim: [0.23, 0.46, 0.61],
      band: 0.7,
    },
  })
if (RICH)
  (Object.assign(THEMES.blue, {
    above: [0.0036, 0.0118, 0.025],
    below: [0.0034, 0.0125, 0.024],
    power: 620,
    line: 1.9,
    edge: 1.35,
    contrast: 1.4,
    spill: 1.0,
  }),
    // Darker low sky for more contrast with bright lights.
    (THEMES.blue.sky.low = [0.026, 0.098, 0.19]))
if (GLITTER)
  // Denser lit haze between the towers.
  THEMES.blue.haze = {
    ...THEMES.blue.haze,
    high: [0.005, 0.024, 0.062],
    low: [0.012, 0.048, 0.09],
    thin: 0.00012,
    wisps: 0.0003,
    glow: 0.1,
  }
put('blue')
// h.before() runs before a theme change, h.after() after it, to repaint what is painted only once.
export const onTheme = (h) => heard.push(h)
export function setTheme(name) {
  if (!THEMES[name]) name = 'blue'
  if (name === MOOD.name) return
  for (const h of heard) h.before?.()
  put(name)
  for (const h of heard) h.after?.()
}
// Light colour of each level, seen from below: blue to turquoise; entries 0 and 6 are cool white.
export const TINTS = [
  [0.62, 0.9, 1.0],
  [0.1, 0.38, 0.78],
  [0.12, 0.48, 0.84],
  [0.17, 0.66, 0.9],
  [0.2, 0.76, 0.88],
  [0.34, 0.86, 0.94],
  [0.7, 0.93, 1.0],
]
const SIZE = 2500,
  CELLS = 64,
  f3 = (v) => `vec3(${v.map((x) => x.toFixed(5)).join(', ')})`,
  f1 = (x) => x.toFixed(6)

// Signs of free offices: dark glass with thin letters. plate: linear colour; cover: opacity.
export const SIGN = {
  plate: [0.004, 0.012, 0.019],
  cover: 0.72,
  letter: [0.74, 0.93, 1.0],
  white: 0.8,
  letters: 0.62,
  glow: 0.03,
  line: 0.3,
}

const NOISE = `
  float hash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1130));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }
  float h31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float n3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 o = vec2(0.0, 1.0);
    return mix(mix(mix(h31(i), h31(i + o.yxx), f.x), mix(h31(i + o.xyx), h31(i + o.yyx), f.x), f.y),
      mix(mix(h31(i + o.xxy), h31(i + o.yxy), f.x), mix(h31(i + o.xyy), h31(i + o.yyy), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
      s += a * n3(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }
`

// Level colour and shaft visibility, for vertex and fragment shaders.
export const REACH = `
  ${MOODS}uniform highp sampler2D sunMap;
  vec3 tint(float k) {
    ${TINTS.map((t, i) => `if (k < ${i}.5) return ${f3(t)};`).join(' ')}
    return vec3(1.0);
  }
  vec2 around(vec3 p) {
    return vec2(atan(p.x, p.z) * ${f1(1 / TAU)} + 0.5, p.y * ${f1(0.5 / HULL)} + 0.5);
  }
  // Shaft visibility at a point.
  float sunAt(vec3 p) {
    return step(length(p.xz) - 8.0, textureLod(sunMap, around(p), 0.0).r * ${HULL.toFixed(1)});
  }
`
// Shared shader code of the city. The position p is relative to the city centre.
export const GLOW = `
  precision highp sampler3D;
  uniform sampler3D airMap;
  uniform samplerCube envMap;
  uniform sampler2D noiseMap;
  uniform float afar;
  uniform float outer;
  ${NOISE}
  ${REACH}
  vec4 airAt(vec3 p) {
    vec4 a = textureLod(airMap, p / ${(2 * SIZE).toFixed(1)} + 0.5, 0.0);
    a.rgb *= a.rgb * 3.0;
    return a;
  }
  vec3 env(vec3 r, float rough) { return textureLod(envMap, r, rough).rgb; }
  vec3 sky(vec3 r) { return env(r, 1.5); }
  // Soft shaft shadow for surfaces: the shaft is tall, so shadows are soft vertically and hard
  // horizontally.
  float sunOn(vec3 p, vec3 n) {
    vec3 o = p + n * 9.0;
    float r = max(1.0, length(o.xz)),
      a = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))),
      s = 0.0;
    vec2 q = around(o), w = vec2(5.0 / r, 0.050 * r * ${f1(0.5 / HULL)});
    for (int i = 0; i < 8; i++) {
      float k = sqrt((float(i) + 0.5) / 8.0), t = a + float(i) * 2.39996;
      s += step(r - 6.0,
        textureLod(sunMap, q + vec2(cos(t), sin(t)) * k * w, 0.0).r * ${HULL.toFixed(1)});
    }
    return s / 8.0;
  }
  // Line light: falls off with the distance, not with its square.
  vec3 shaftOn(vec3 p, vec3 n) {
    float r = max(1.0, length(p.xz)),
      d = 2.0 * max(0.0, dot(n.xz, -p.xz / r)) + (0.42 + FAR_TOPS * afar) * abs(n.y);
    return d < 0.01 ? vec3(0.0)
      : SHAFT * (POWER * (1.0 + FAR_LIGHT * afar) / (r + SOFT) * d * sunOn(p, n));
  }
  // Incoming light: the shaft, ambient light and light from the streets.
  vec3 lit(vec3 p, vec3 n) {
    float up = n.y * 0.5 + 0.5, open = exp(-1.7 * airAt(p + n * 80.0).a);
    return mix(BELOW, ABOVE, up)
      * (2.4 + 2.4 * OPEN * outer * (1.4 * smoothstep(750.0, 1500.0, length(p.xz)) - 0.2)) * open
      + shaftOn(p, n) + airAt(p + n * 42.0).rgb * SPILL;
  }
  // Reflection of the shaft in glass, based on how close the reflected ray passes the axis.
  vec3 gleam(vec3 p, vec3 n, vec3 e, float rough) {
    vec3 r = reflect(-e, n);
    float h = max(1e-4, length(r.xz));
    vec2 d = r.xz / h;
    float way = -dot(p.xz, d);
    if (way < 0.0) return vec3(0.0);
    float miss = p.x * d.y - p.z * d.x, y = p.y + r.y / h * way, w = WIDTH + rough * way;
    return SHAFT
      * (CORE * WIDTH * 1.6 / w * exp(-clamp(miss * miss / (w * w), 0.0, 40.0))
      + 0.10 * exp(-abs(miss) / (60.0 + 2.5 * w)))
      * smoothstep(${(HULL * 1.02).toFixed(1)}, ${(HULL * 0.5).toFixed(1)}, abs(y))
      * sunAt(p + n * 9.0);
  }
  float graze(vec3 n, vec3 e) { return clamp(1.0 - abs(dot(n, e)), 0.0, 1.0); }
  // Haze is applied afterwards to the whole image (class Haze).
  vec3 air(vec3 c, vec3 p, vec3 eye) { return c; }
  vec3 safe(vec3 c) { return min(max(c, vec3(0.0)), vec3(60.0)); }
  // Coverage of a pixel by a repeated strip.
  float cover(float x, float a, float b, float w) {
    w = max(w, 1e-5);
    vec2 e = vec2(x - 0.5 * w, x + 0.5 * w),
      f = floor(e) * (b - a) + clamp(fract(e) - a, 0.0, b - a);
    return clamp((f.y - f.x) / w, 0.0, 1.0);
  }
  // Dark glass, the main material of the city.
  vec3 dark(vec3 p, vec3 n, vec3 e, float rough, vec3 body) {
    float g = graze(n, e), f = MIRROR + 0.72 * g * g * g * g;
    return body * lit(p, n) + env(reflect(-e, n), 1.0 + 3.5 * rough) * f
      + gleam(p, n, e, 0.012 + 0.16 * rough) * f;
  }
`
const PAINT = `
  // Sky of the sphere, painted once: dark above, a bright band at the horizon, dark below.
  vec3 paint(vec3 r) {
    float h = r.y, v = fbm(vec3(r.x * 2.2, h * 5.0, r.z * 2.2) + 3.0),
      w = fbm(vec3(r.x * 1.1, h * 2.0, r.z * 1.1) + 11.0);
    vec3 c = mix(SKY_LOW, SKY_MID, smoothstep(-0.04, 0.30, h + (v - 0.5) * 0.16));
    c = mix(c, SKY_HIGH, smoothstep(0.16, 0.82, h + (w - 0.5) * 0.30));
    c = mix(c, SKY_DEEP, smoothstep(0.06, 0.62, (v - 0.5) * 0.20 - h));
    c = mix(c, SKY_RIM, BAND * exp(-pow((h - 0.015 + (v - 0.5) * 0.05) / 0.075, 2.0)));
    c *= 0.80 + 0.45 * w;
    vec3 k = r * 170.0, i = floor(k), f = fract(k) - 0.5;
    float a = h31(i + 2.0), b = h31(i + 9.0);
    c += STARS * vec3(0.5, 0.85, 1.0) * step(0.994, a) * smoothstep(0.24, 0.0, length(f))
      * (0.03 + 0.35 * b * b * b) * smoothstep(0.25, 0.80, h);
    return c;
  }
`
const SKYLIGHT = `vec3 dome(vec3 r) { return textureLod(domeMap, r, 0.0).rgb; }`

// Density volume: rgb = spilled light, a = built mass around the point. Built in steps of a few
// milliseconds for any plan: levels may be rings or arcs, the centre may be missing.
export function* airBlock(
  towers,
  { levels = LEVELS, sectors: houses = sectors, heart = HEART } = {},
) {
  const n = CELLS,
    c = (2 * SIZE) / n,
    d = new Float32Array(n * n * n * 4),
    at = (i) => (i + 0.5) * c - SIZE,
    cell = (v) => Math.min(n - 1, Math.max(0, Math.floor((v + SIZE) / c)))
  const put = (i, j, k, o, tint, e) => {
    const q = (k * n * n + j * n + i) * 4
    if (tint) {
      d[q] += tint[0] * e
      d[q + 1] += tint[1] * e
      d[q + 2] += tint[2] * e
    }
    d[q + 3] = Math.min(1, d[q + 3] + o)
  }
  const box = (x0, x1, y0, y1, z0, z1, f) => {
    for (let k = cell(z0); k <= cell(z1); k++)
      for (let j = cell(y0); j <= cell(y1); j++)
        for (let i = cell(x0); i <= cell(x1); i++) f(i, j, k, at(i), at(j), at(k))
  }
  const share = (y, a, b) => Math.max(0, Math.min(y + c / 2, b) - Math.max(y - c / 2, a)) / c,
    lamp = TINTS[0]
  for (const l of levels) {
    yield
    const o = l.outer + c,
      t = TINTS[l.no] ?? TINTS[6]
    box(-o, o, l.y - SLAB - c, l.y + c, -o, o, (i, j, k, x, y, z) => {
      const r = Math.hypot(x, z)
      if (r < l.inner - c / 2 || r > l.outer + c / 2) return
      if (l.arcs) {
        const a = Math.atan2(x, z)
        if (!l.arcs.some((q) => (a - q.start + 2 * TAU) % TAU <= q.end - q.start)) return
      }
      const s = share(y, l.y - SLAB, l.y),
        over = share(y, l.y, l.y + 30),
        road = l.streets.some((q) => Math.abs(q - r) < 52) ? 1 : 0,
        edge = Math.min(Math.abs(r - l.inner), Math.abs(r - l.outer)) < c * 0.6 ? 1 : 0
      put(
        i,
        j,
        k,
        s * 1.4,
        t,
        over * (0.3 + 1.1 * road) + s * edge * 1.6 + share(y, l.y - SLAB - 26, l.y - SLAB) * 0.45,
      )
    })
  }
  for (const s of houses) {
    yield
    const o = s.mid + HALF,
      y0 = s.level.y,
      y1 = roof(s.level, s.storeys)
    box(-o, o, y0, y1, -o, o, (i, j, k, x, y, z) => {
      const r = Math.hypot(x, z),
        a = (Math.atan2(x, z) + TAU) % TAU
      if (Math.abs(r - s.mid) > HALF || a < s.from || a > s.to) return
      put(
        i,
        j,
        k,
        share(y, y0, y1),
        lamp,
        Math.abs(r - s.mid) > HALF - c * 0.8 ? 0.55 * share(y, y0, y1 - 16) : 0,
      )
    })
  }
  yield
  for (const t of towers) {
    const p = t.c,
      w = t.wide * 0.9,
      y0 = Math.min(t.y, t.y + t.h),
      y1 = Math.max(t.y, t.y + t.h)
    box(p.x - w, p.x + w, y0, y1, p.z - w, p.z + w, (i, j, k, x, y, z) => {
      const near = Math.min(1, Math.max(0, (w + c * 0.5 - Math.hypot(x - p.x, z - p.z)) / c))
      put(i, j, k, near * share(y, y0, y1) * 0.9, lamp, near * 0.16)
    })
  }
  const R = heart?.r
  if (heart) {
    box(-R, R, HEART.y - R, HEART.y + R, -R, R, (i, j, k, x, y, z) => {
      if (Math.hypot(x, y - HEART.y, z) < R) put(i, j, k, 0, THEMES.blue.shaft, 0.75)
    })
    box(-HEART.plaza, HEART.plaza, -SLAB, 0, -HEART.plaza, HEART.plaza, (i, j, k, x, y, z) => {
      const r = Math.hypot(x, z)
      if (r > HEART.r + 34 && r < HEART.plaza) put(i, j, k, share(y, -SLAB, 0) * 1.4, lamp, 0.25)
    })
  }
  const step = [4, n * 4, n * n * 4],
    line = new Float64Array(n),
    blur = (axis, ch, w) => {
      const s = step[axis],
        [u, v] = [0, 1, 2].filter((x) => x !== axis).map((x) => step[x]),
        k = 1 / (2 * w + 1)
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
          const o = a * u + b * v + ch
          let sum = 0
          for (let i = 0; i < n; i++) line[i] = d[o + i * s]
          for (let i = -w; i <= w; i++) sum += line[Math.min(n - 1, Math.max(0, i))]
          for (let i = 0; i < n; i++) {
            d[o + i * s] = sum * k
            sum += line[Math.min(n - 1, i + w + 1)] - line[Math.max(0, i - w)]
          }
        }
    }
  for (let ch = 0; ch < 4; ch++)
    for (let axis = 0; axis < 3; axis++) {
      yield
      blur(axis, ch, 1)
      if (ch < 3) blur(axis, ch, 1)
    }
  const wide = d.slice()
  for (let ch = 0; ch < 3; ch++)
    // Bright near a lamp, faint far from it.
    for (let axis = 0; axis < 3; axis++) {
      yield
      blur(axis, ch, 3)
      blur(axis, ch, 3)
    }
  yield
  const out = new Uint8Array(d.length)
  for (let i = 0; i < d.length; i++)
    out[i] =
      i % 4 === 3
        ? Math.min(255, d[i] * 255)
        : Math.min(255, Math.sqrt((wide[i] * 0.62 + d[i] * 0.95) / 3) * 255)
  const t = new THREE.Data3DTexture(out, n, n, n)
  t.format = THREE.RGBAFormat
  t.type = THREE.UnsignedByteType
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
function noiseMap(n = 256) {
  // Four channels of seamless soft noise.
  const out = new Uint8Array(n * n * 4)
  for (let ch = 0; ch < 4; ch++) {
    const sum = new Float32Array(n * n)
    let amp = 1,
      all = 0
    for (let g = 4 << (ch % 2); g <= 128; g *= 2) {
      const r = seeded('noise' + ch + g),
        grid = Float32Array.from({ length: g * g }, () => r()),
        s = g / n
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = x * s,
            v = y * s,
            i = Math.floor(u),
            j = Math.floor(v),
            a = u - i,
            b = v - j,
            p = a * a * (3 - 2 * a),
            q = b * b * (3 - 2 * b),
            k = (I, J) => grid[(J % g) * g + (I % g)]
          sum[y * n + x] +=
            amp *
            ((k(i, j) * (1 - p) + k(i + 1, j) * p) * (1 - q) +
              (k(i, j + 1) * (1 - p) + k(i + 1, j + 1) * p) * q)
        }
      all += amp
      amp *= 0.55
    }
    let lo = 1e9,
      hi = -1e9
    for (const v of sum) {
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    for (let i = 0; i < n * n; i++) out[i * 4 + ch] = ((sum[i] - lo) / (hi - lo)) * 255
  }
  const t = new THREE.DataTexture(out, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

// Baked light. Its uniforms are used by every shader of the city.
// Runs all steps at once.
export const whole = (steps) => {
  let s
  do s = steps.next()
  while (!s.done)
  return s.value
}
const stage = (list, over = null) => {
  const s = new THREE.Scene()
  s.children = list
  s.overrideMaterial = over
  s.matrixWorldAutoUpdate = false
  for (const o of list) o.updateWorldMatrix(true, true)
  return s
}
export class Dawn {
  constructor(renderer, towers, u) {
    this.renderer = renderer
    const empty = new THREE.DepthTexture(4096, 2048, THREE.FloatType)
    empty.minFilter = empty.magFilter = THREE.NearestFilter
    empty.wrapS = THREE.RepeatWrapping
    this.shadow = new THREE.WebGLRenderTarget(4096, 2048, {
      depthTexture: empty,
      generateMipmaps: false,
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
    })
    const cube = (size, mips) =>
      new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType,
        generateMipmaps: mips,
        minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      })
    this.domeCube = cube(1024, false)
    this.first = cube(128, true)
    this.around = cube(512, true)
    this.noise = noiseMap()
    this.block = whole(airBlock(towers))
    this.u = u
    Object.assign(u, {
      sunMap: { value: empty },
      airMap: { value: this.block },
      envMap: { value: this.first.texture },
      noiseMap: { value: this.noise },
      domeMap: { value: this.domeCube.texture },
      // outer: 1 gives the outer parts more light from above (Cyber Central), 0 in the capitals,
      // which also have thinner central mist; afar: 0 inside the sphere, 1 seen from outside; shift:
      // hue rotation of the city in radians.
      shift: { value: 0 },
      afar: { value: 0 },
      outer: { value: 1 },
      mood,
    })
    this.paint()
  }
  paint() {
    // Sky, painted again for every theme.
    this.without((r) => {
      const paint = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          uniforms: { mood },
          depthTest: false,
          depthWrite: false,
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
            ${PAINT}
            void main() { gl_FragColor = vec4(paint(normalize(d)), 1.0); }
          `,
        }),
        s = new THREE.Scene(),
        ball = new THREE.SphereGeometry(1000, 48, 32)
      s.add(new THREE.Mesh(ball, paint))
      for (const t of [this.domeCube, this.first]) new THREE.CubeCamera(1, 3000, t).update(r, s)
      paint.dispose()
      ball.dispose()
    })
  }
  without(f) {
    const r = this.renderer,
      tone = r.toneMapping,
      target = r.getRenderTarget()
    r.toneMapping = THREE.NoToneMapping
    f(r)
    r.toneMapping = tone
    r.setRenderTarget(target)
  }
  // Compiles all shaders in parallel while the rest is built.
  ready(group, scene) {
    const r = this.renderer,
      target = r.getRenderTarget()
    r.setRenderTarget(this.around)
    // Three includes the scene's lights in the program key even for our
    // unlit shaders. Match it when baking the reflection, too.
    this.lights = scene.children.filter((o) => o.isLight)
    r.compile(group, new THREE.Camera(), scene)
    r.setRenderTarget(target)
  }
  // Another city shares these maps; the city in view has to bake them.
  guest(u, block) {
    return Object.assign(u, {
      ...this.u,
      airMap: { value: block },
      envMap: { value: this.around.texture },
      shift: { value: 0 },
      outer: { value: 0 },
      time: u.time,
      k: u.k,
    })
  }
  // solid: shadow casters; seen: objects reflected in glass. Shadow map axes: angle around the
  // axis, height; the depth is the distance from the axis.
  bake(solid, seen, from = dir(TAU / 16, 640, 250)) {
    this.without((r) => {
      const m = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        colorWrite: false,
        vertexShader: `
          attribute vec4 info;
          varying vec2 vH;
          varying float vA;
          void main() {
            vec4 w = vec4(position, 1.0);
            #ifdef USE_INSTANCING
            w = instanceMatrix * w;
            #endif
            float kind = floor(info.x + 0.5);
            vH = w.xz;
            vA = atan(w.x, w.z) * ${f1(2 / TAU)};
            gl_Position = kind == 0.0 || kind == 3.0 || kind == 14.0
              ? vec4(vA, w.y * ${f1(1 / HULL)}, length(w.xz) * ${f1(2 / HULL)} - 1.0, 1.0)
              : vec4(3.0, 3.0, 3.0, 1.0);
          }
        `,
        fragmentShader: `
          varying vec2 vH;
          varying float vA;
          void main() {
            if (abs(atan(vH.x, vH.y) * ${f1(2 / TAU)} - vA) > 0.04) discard;
            gl_FragColor = vec4(1.0);
          }
        `,
      })
      r.setRenderTarget(this.shadow)
      r.clear()
      r.render(
        stage(
          solid.filter((o) => !o.userData.airy),
          m,
        ),
        new THREE.Camera(),
      )
      m.dispose()
    })
    this.seen = [seen, from]
    this.mirror(...this.seen)
  }
  mirror(seen, from) {
    // Reflections for glass.
    this.without((r) => {
      const c = new THREE.CubeCamera(4, 9000, this.around)
      c.position.copy(from)
      c.updateMatrixWorld()
      // A shared cube cannot be sampled while rendering into it. Both
      // cities use the sky as the first bounce, including on a theme change.
      const host = this.host?.u.envMap ?? this.u.envMap
      host.value = this.u.envMap.value = this.first.texture
      try {
        c.update(r, stage([...seen, ...(this.lights ?? [])]))
      } finally {
        host.value = this.u.envMap.value = this.around.texture
      }
    })
  }
}

// Sky of the sphere. Outside the gates the sky continues; the gates widen as the camera approaches
// and show dark space. A thin ring marks the horizon.
export function sky(u, gates) {
  const holes = gates
    .map(
      (g) =>
        `
          if (dot(vP, ${f3(g.toArray())}) > 0.0) {
            float r = length(cross(vP - vec3(0.0, 95.0, 0.0), ${f3(g.toArray())}));
            if (r < 338.0) {
              float wide = 338.0
                * smoothstep(2500.0, 1300.0,
                distance(vEye,
                ${f3(
                  g
                    .clone()
                    .multiplyScalar(HULL * 0.99)
                    .setY(95)
                    .toArray(),
                )}));
              if (r < wide) discard;
              c += SHAFT * (wide > 1.0 && wide < 337.0 ? 0.6 * exp(-(r - wide) / 6.0) : 0.0);
            }
          }
        `,
    )
    .join(' ')
  const o = new THREE.Mesh(
    new THREE.SphereGeometry(HULL * 0.994, 256, 128),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: u,
      vertexShader: `
          varying vec3 vP;
          varying vec3 vEye;
          void main() {
            vP = position;
            vEye = cameraPosition - modelMatrix[3].xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
      fragmentShader: `
        varying vec3 vP;
        varying vec3 vEye;
        uniform samplerCube domeMap;
        ${MOODS}
        ${SKYLIGHT}
        void main() {
          vec3 c = dome(normalize(vP));
          float w = max(fwidth(vP.y), 1e-3), one = max(1.6, w * 0.75);
          c += ${f3(TINTS[5])} * HORIZON * smoothstep(one, one * 0.25, abs(vP.y))
            * min(1.0, 2.4 / one);
          ${holes}
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  )
  o.renderOrder = -2
  return o
}
// Thin band of light around the sphere, seen from space.
export function halo() {
  const o = new THREE.Mesh(
    new THREE.SphereGeometry(HULL * 1.9, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { k: { value: 1 }, mood },
      vertexShader: `
          varying vec3 vP;
          varying vec3 vEye;
          void main() {
            vP = position;
            vEye = cameraPosition - modelMatrix[3].xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
      fragmentShader: `
        uniform float k;
        varying vec3 vP;
        varying vec3 vEye;
        ${MOODS}
        void main() {
          vec3 d = normalize(vP - vEye), near = vEye - d * min(0.0, dot(vEye, d));
          float r = length(near), h = max(0.0, r / ${HULL.toFixed(1)} - 0.994),
            end = smoothstep(1.9, 1.35, r / ${HULL.toFixed(1)});
          gl_FragColor =
            vec4(SPACE * k * end
            * (SEAM.x * exp(-h * 70.0) + SEAM.y * exp(-h * 7.0) + SEAM.z * exp(-h * 2.0)), 1.0);
        }
      `,
    }),
  )
  o.renderOrder = -1
  return o
}
// Points of light along lines far below the haze, visible through its gaps.
export function clouds(u) {
  const r = seeded('depth'),
    p = [],
    c = []
  for (let i = 0; i < 5200; i++) {
    const ring = i % 3 > 0,
      a = ring ? r() * TAU : (Math.floor(r() * 48) * TAU) / 48,
      q = ring ? 180 + 105 * Math.floor(Math.sqrt(r()) * 14) : Math.sqrt(r()) * 1700,
      y = -1660 - 190 * r() - 220 * (1 - q / 1700)
    if (Math.hypot(q, y) > HULL * 0.985) continue
    p.push(Math.sin(a) * q + (r() - 0.5) * 9, y, Math.cos(a) * q + (r() - 0.5) * 9)
    c.push(0.6 + r() ** 4 * 3.6)
  }
  const o = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
      .setAttribute('power', new THREE.BufferAttribute(new Float32Array(c), 1)),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: u,
      vertexShader: `
          attribute float power;
          varying float vA;
          void main() {
            vec4 v = modelViewMatrix * vec4(position, 1.0);
            vA = power;
            gl_PointSize = clamp(9000.0 / max(1.0, -v.z), 1.6, 6.0);
            gl_Position = projectionMatrix * v;
          }
        `,
      fragmentShader: `
        varying float vA;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          gl_FragColor = vec4(${f3(TINTS[5])} * vA * exp(-r * r * 3.0), 1.0);
        }
      `,
    }),
  )
  o.frustumCulled = false
  o.renderOrder = -1
  return o
}
// Central shaft: computed per pixel from the distance of the view ray to the axis, with thin
// threads and rising particles.
export function shaft(u, PX, DPR, top = HULL * 0.985) {
  const g = new THREE.Group(),
    R = 170,
    add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(R, R, 2 * top, 48, 1, true),
    new THREE.ShaderMaterial({
      ...add,
      side: THREE.BackSide,
      uniforms: { ...u, px: PX },
      vertexShader: `
          varying vec3 vP;
          varying vec3 vEye;
          void main() {
            vP = position;
            vEye = cameraPosition - modelMatrix[3].xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
      fragmentShader: `
        uniform float time;
        uniform float px;
        uniform sampler2D noiseMap;
        varying vec3 vP;
        varying vec3 vEye;
        ${MOODS}
        void main() {
          vec3 d = normalize(vP - vEye);
          float h = max(0.02, length(d.xz)), t = max(0.0, -dot(vEye.xz, d.xz) / (h * h)),
            side = (vEye.x * d.z - vEye.z * d.x) / h, m = abs(side), y = vEye.y + d.y * t,
            one = t / px, far_ = smoothstep(1300.0, 3000.0, t),
            w = max(WIDTH * mix(0.36, 1.0, far_),
            (1.7 + 1.1 * smoothstep(1800.0, 4200.0, t)) * one);
          float a = texture(noiseMap, vec2(side / 95.0, y / 2600.0 - time * 0.020)).r,
            b = texture(noiseMap, vec2(side / 41.0 + 0.37, y / 1500.0 - time * 0.047)).b,
            thread = mix(1.0, 0.55 + 1.9 * a * b, smoothstep(3.0, 0.8, one));
          float c = CORE * mix(0.34, 1.0, far_) * exp(-m * m / (w * w)) * min(1.0, WIDTH / w)
            + HALO * mix(0.30, 1.0, far_) * exp(-m / 26.0) * thread
            + (0.045 + 0.34 * smoothstep(1500.0, 4000.0, t)) * exp(-m / 62.0) * thread;
          c *= smoothstep(${R.toFixed(1)}, 90.0, m) * (0.80 + 0.35 * b)
            * smoothstep(${(-top).toFixed(1)}, ${(-top * 0.8).toFixed(1)}, y)
            * mix(1.0, 0.60, smoothstep(1100.0, ${top.toFixed(1)}, y));
          gl_FragColor =
            vec4(mix(SHAFT, vec3(0.86, 0.98, 1.0), exp(-m * m / (w * w)) * 0.8) * c, 1.0);
        }
      `,
    }),
  )
  beam.renderOrder = 3
  beam.frustumCulled = false
  g.add(beam)
  const n = 2600,
    r = seeded('motes'),
    p = new Float32Array(n * 3),
    s = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    p.set([r() * TAU, 10 + 260 * r() ** 2.2, r()], i * 3)
    s.set([0.4 + r(), r()], i * 2)
  }
  const motes = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(p, 3))
      .setAttribute('own', new THREE.BufferAttribute(s, 2)),
    new THREE.ShaderMaterial({
      ...add,
      uniforms: { ...u, px: PX, dpr: DPR },
      vertexShader: `
        attribute vec2 own;
        uniform float time;
        uniform float px;
        uniform float dpr;
        varying float vA;
        void main() {
          float h = fract(position.z + time * 0.0085 * own.x),
            a = position.x + time * 0.05 * own.x + h * 5.0, y = (h - 0.5) * ${(2 * top).toFixed(1)};
          vec4 v = modelViewMatrix * vec4(sin(a) * position.y, y, cos(a) * position.y, 1.0);
          float z = max(1.0, -v.z), q = (0.5 + 1.3 * own.y * own.y) * px / z;
          gl_PointSize = clamp(q, 1.2 * dpr, 14.0);
          vA = min(1.0, 0.25 + q / dpr) * (0.35 + 1.6 * own.y * own.y)
            * smoothstep(300.0, 30.0, position.y) * smoothstep(0.0, 0.2, h)
            * smoothstep(1.0, 0.8, h) * smoothstep(8.0, 60.0, z);
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
        varying float vA;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          gl_FragColor = vec4(${f3(TINTS[6])} * vA * exp(-r * r * 3.5), 1.0);
        }
      `,
    }),
  )
  motes.renderOrder = 3
  motes.frustumCulled = false
  g.add(motes)
  return g
}

// Moving lights on streets, ramps and air lanes.
export function lanes(ramps, towers) {
  const out = [],
    ring = (r, y) => Array.from({ length: 129 }, (_, i) => dir((TAU * i) / 128, r, y)),
    add = (points, count, speed, tint, back, wide = 1) =>
      out.push({ points, count, speed, tint, back, wide })
  for (const l of LEVELS)
    for (const r of l.streets) {
      const half = l.no === 3 ? 44 : 34
      for (const [k, s] of [
        [0.62, 1],
        [0.34, 1],
        [-0.34, -1],
        [-0.62, -1],
      ])
        add(
          ring(r + k * half, l.y + 4),
          Math.round(r / 150),
          s * (100 + 30 * Math.abs(k)),
          s > 0 ? 0 : l.no,
          0,
        )
    }
  for (const r of ramps) {
    const c = new THREE.CatmullRomCurve3(r.points)
    for (const [k, s] of [
      [0.42, 1],
      [-0.42, -1],
    ]) {
      const pts = c.getSpacedPoints(128)
      add(
        pts.map((p, i) => {
          const t = V()
            .subVectors(pts[Math.min(128, i + 1)], pts[Math.max(0, i - 1)])
            .setY(0)
            .normalize()
          return V(p.x - t.z * k * r.half, p.y + 5, p.z + t.x * k * r.half)
        }),
        Math.round(c.getLength() / 330),
        s * 110,
        s > 0 ? 0 : 3,
        0,
      )
    }
  }
  for (let k = 0; k < AVENUES; k += 2)
    for (const [q, s] of [
      [34, 1],
      [16, 1],
      [-16, -1],
      [-34, -1],
    ]) {
      const a = (k * TAU) / AVENUES,
        side = V(Math.cos(a), 0, -Math.sin(a))
      add(
        Array.from({ length: 129 }, (_, i) =>
          dir(a, HULL * 0.98 - ((HULL * 0.98 - HEART.plaza) * i) / 128, 6).addScaledVector(side, q),
        ),
        5,
        s * 135,
        s > 0 ? 0 : 6,
        0,
      )
    }
  // Routes to the four gates of the square (square.js): from an avenue, along the way around the
  // globe and over the bridge, and the same way back.
  const turn = TAU / AVENUES
  for (let g = 1; g < AVENUES; g += 2)
    for (const q of [-1, 1]) {
      const a = g * turn,
        from = a + q * turn,
        side = (at, w) => V(Math.cos(at), 0, -Math.sin(at)).multiplyScalar(w),
        line = (at, r0, r1, y, w) =>
          Array.from({ length: 9 }, (_, i) =>
            dir(at, r0 + ((r1 - r0) * i) / 8, y).add(side(at, w)),
          ),
        arc = (r) =>
          Array.from({ length: 13 }, (_, i) =>
            dir(from + (a - from) * (0.14 + (0.72 * i) / 12), r, 6),
          )
      const up = (w) => [
        dir(a, 630, 12).add(side(a, w)),
        dir(a, 664, 44).add(side(a, w * 0.8)),
        dir(a, 690, 92).add(side(a, w * 0.5)),
      ]
      add(
        [
          ...line(from, 900, 500, 6, -q * 25),
          ...arc(424),
          ...line(a, 500, 600, 6, q * 22),
          ...up(q * 22),
        ],
        5,
        150,
        6,
        0,
        1.2,
      )
      add(
        [
          ...up(q * 34).reverse(),
          ...line(a, 600, 500, 6, q * 34),
          ...arc(410).reverse(),
          ...line(from, 500, 900, 6, -q * 40),
        ],
        3,
        130,
        4,
        0,
        1.0,
      )
    }
  // Air lanes outside the city between the gates of the sphere, only where they clear towers and
  // levels.
  for (const [r, y] of [
    [2215, 300],
    [2215, 335],
    [2222, -170],
    [2222, -205],
    [2150, 620],
    [2150, 655],
    [2120, 830],
  ]) {
    const p = ring(r, y)
    if (p.every((q) => q.length() < HULL - 40 && free(q, towers) > 14))
      add(
        p,
        Math.round(r / 90),
        (Math.round(y / 35) % 2 ? 1 : -1) * 190,
        Math.round(y / 35) % 2 ? 0 : 6,
        0,
        1.25,
      )
  }
  if (GLITTER) {
    // More moving lights between the houses, at several heights.
    for (const [r, y, s] of [
      [935, 300, 1],
      [935, 318, -1],
      [1100, 330, -1],
      [1100, 352, 1],
      [1100, 446, 1],
      [1545, 260, 1],
      [1545, 282, -1],
      [1545, 400, 1],
    ]) {
      const p = ring(r, y)
      if (p.every((q) => free(q, towers) > 8))
        add(p, Math.round(r / 110), s * 170, s > 0 ? 0 : 5, 0, 1.7)
    }
    for (let k = 0; k < AVENUES; k++)
      for (const [y, q, s] of [
        [150, 26, 1],
        [150, -26, -1],
        [262, 18, 1],
        [262, -18, -1],
        [372, 30, 1],
        [372, -30, -1],
      ]) {
        const a = k * turn,
          side = V(Math.cos(a), 0, -Math.sin(a)),
          p = Array.from({ length: 65 }, (_, i) =>
            dir(a, 2120 - (1000 * i) / 64, y).addScaledVector(side, q),
          )
        if (p.every((x) => free(x, towers) > 6)) add(p, 3, s * 190, s > 0 ? 6 : 4, 0, 1.6)
      }
  }
  return out
}
export function traffic(u, list, PX) {
  const n = list.length,
    w = 129,
    d = new Float32Array(n * w * 4),
    rnd = seeded('traffic'),
    info = [],
    more = []
  list.forEach((l, j) => {
    const len = l.points.reduce((s, p, i) => s + (i ? p.distanceTo(l.points[i - 1]) : 0), 0),
      c = new THREE.CatmullRomCurve3(l.points).getSpacedPoints(w - 1)
    c.forEach((p, i) => d.set([p.x, p.y, p.z, len], (j * w + i) * 4))
    for (let k = 0; k < l.count; k++) {
      info.push(
        j + 0.5,
        (k + rnd() * 0.8) / l.count,
        (l.speed * (0.92 + 0.16 * rnd())) / len,
        l.tint,
      )
      more.push(
        l.wide * (0.75 + rnd() * 0.5),
        ((34 + 70 * rnd() ** 2) * (l.wide > 1.4 ? 3.2 : 1)) / len,
      )
    }
  })
  const map = new THREE.DataTexture(d, w, n, THREE.RGBAFormat, THREE.FloatType)
  map.needsUpdate = true
  const g = new THREE.InstancedBufferGeometry(),
    S = 6,
    p = [],
    ix = []
  for (let i = 0; i <= S; i++) for (const s of [-1, 1]) p.push(i / S, s, 0)
  for (let i = 0; i < S; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
    .setAttribute('info', new THREE.InstancedBufferAttribute(new Float32Array(info), 4))
    .setAttribute('more', new THREE.InstancedBufferAttribute(new Float32Array(more), 2))
    .setIndex(ix)
  g.instanceCount = info.length / 4
  const o = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...u, laneMap: { value: map }, px: PX },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 info;
        attribute vec2 more;
        uniform sampler2D laneMap;
        uniform float time;
        uniform float px;
        varying vec2 vU;
        varying vec3 vC;
        ${MOODS}
        vec3 on(float t) {
          float x = clamp(t, 0.0, 1.0) * ${(w - 1).toFixed(1)},
            i = min(floor(x), ${(w - 2).toFixed(1)});
          return mix(texelFetch(laneMap, ivec2(int(i), int(info.x)), 0).xyz,
            texelFetch(laneMap, ivec2(int(i) + 1, int(info.x)), 0).xyz, x - i);
        }
        vec3 tint(float k) {
          ${TINTS.map((t, i) => `if (k < ${i}.5) return ${f3(t)};`).join(' ')}
          return vec3(1.0);
        }
        void main() {
          float run = info.z > 0.0 ? 1.0 : -1.0, head = fract(info.y + time * info.z),
            t = head - position.x * more.y * run;
          bool closed = distance(on(0.0), on(1.0)) < 1.0;
          float gone = 0.0;
          if (closed) t = fract(t);
          else { gone = step(t, 0.0) + step(1.0, t); }
          vec3 a = on(t), b = on(closed ? fract(t + 0.004) : min(1.0, t + 0.004)),
            c = on(closed ? fract(t - 0.004) : max(0.0, t - 0.004)),
            dirn = normalize(b - c + vec3(1e-5));
          vec4 v = modelViewMatrix * vec4(a, 1.0);
          vec3 along = normalize(mat3(modelViewMatrix) * dirn),
            side = normalize(cross(along, normalize(v.xyz)) + vec3(1e-6));
          float z = max(1.0, -v.z), w = more.x * 0.34 * (1.0 - 0.5 * position.x),
            least = 0.60 * z / px, wide = clamp(w, least, 2.8 * least);
          v.xyz += side * position.y * wide * 2.0;
          vU = vec2(position.x, position.y);
          vC = LIGHTS * mix(tint(info.w), vec3(0.70, 0.94, 1.0), 0.30 * (1.0 - position.x))
            * min(1.0, w / wide * 1.5) * smoothstep(60.0, 420.0, z) * (1.0 - min(1.0, gone));
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
          varying vec2 vU;
          varying vec3 vC;
          void main() {
            float a = pow(clamp(1.0 - vU.x, 0.0, 1.0), 1.8), b = max(0.0, 1.0 - vU.y * vU.y);
            gl_FragColor =
              vec4(max(vC, vec3(0.0))
              * (a * b * b * 0.34
              + 1.0 * smoothstep(0.0, 0.03, vU.x) * smoothstep(0.12, 0.03, vU.x) * b * b), 1.0);
          }
        `,
    }),
  )
  o.frustumCulled = false
  o.renderOrder = 3
  return o
}
// Street lamps and roof lights. Each point is [position, size, colour, blink pattern].
export function lamps(u, list, PX, DPR) {
  const p = [],
    i = []
  for (const [q, size, tint, beat = 0] of list) {
    p.push(q.x, q.y, q.z)
    i.push(size, tint, beat)
  }
  const g = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3))
    .setAttribute('info', new THREE.BufferAttribute(new Float32Array(i), 3))
  const o = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...u, px: PX, dpr: DPR },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 info;
        uniform float px;
        uniform float dpr;
        uniform float time;
        varying vec3 vC;
        ${MOODS}
        vec3 tint(float k) {
          ${TINTS.map((t, i) => `if (k < ${i}.5) return ${f3(t)};`).join(' ')}
          return vec3(1.0);
        }
        void main() {
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          float z = max(1.0, -v.z), s = info.x * px / z,
            beat = info.z > 0.0
            ? 0.25 + 0.75 * smoothstep(0.55, 1.0, sin(time * 1.6 + info.z * 40.0)) : 1.0;
          gl_PointSize = clamp(s, 1.5 * dpr, 40.0);
          vC = LIGHTS * tint(info.y) * beat * min(1.0, 0.25 + s * 0.35 / dpr)
            * smoothstep(6.0, 40.0, z);
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: `
          varying vec3 vC;
          void main() {
            float r = length(gl_PointCoord * 2.0 - 1.0);
            if (r > 1.0) discard;
            gl_FragColor = vec4(vC * (exp(-r * r * 26.0) * 2.0 + 0.10 * pow(1.0 - r, 2.0)), 1.0);
          }
        `,
    }),
  )
  o.frustumCulled = false
  o.renderOrder = 3
  return o
}

// Haze pass over the whole sphere: glow of the shaft, light beams between the towers, distance fog.
const QUAD = 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
export class Haze extends Pass {
  constructor(camera) {
    super()
    this.camera = camera
    this.enabled = false
    this.fine = 0.5
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    })
    this.view = {
      colorMap: { value: null },
      depthMap: { value: null },
      hazeMap: { value: this.target.texture },
      back: { value: new THREE.Matrix4() },
      turn: { value: new THREE.Matrix4() },
      eye: { value: V() },
      range: { value: new THREE.Vector2() },
      half_: { value: new THREE.Vector2() },
      padding: { value: 0 },
    }
  }
  use(u, group) {
    // Sets the light and position of the city; can be called again for another city.
    this.group = group
    Object.assign(this.view, glassView(group), {
      time: u.time,
      sunMap: u.sunMap,
      airMap: u.airMap,
      envMap: u.envMap,
      noiseMap: u.noiseMap,
      shift: u.shift,
      afar: u.afar,
      outer: u.outer,
      mood: u.mood,
    })
    if (this.march) {
      for (const q of [this.march, this.mix]) q.material.uniforms = this.view
      return
    }
    this.march = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: this.view,
        depthTest: false,
        depthWrite: false,
        vertexShader: QUAD,
        fragmentShader: `
          varying vec2 vU;
          uniform sampler2D depthMap;
          uniform mat4 back;
          uniform mat4 turn;
          uniform vec3 eye;
          uniform float time;
          ${GLOW}
          // Thin, patchy haze; far below, a soft layer with gaps.
          float thick(vec3 p, float t) {
            float a = textureLod(noiseMap, p.xz / 1900.0 + vec2(time * 0.0009, p.y / 1300.0),
              1.0).r, b = textureLod(noiseMap, p.zy / 1500.0 + vec2(p.x / 2100.0, time * 0.0006),
              1.0).g, gap =
              textureLod(noiseMap, p.xz / 2300.0 + vec2(0.31 - time * 0.0007, time * 0.0004),
              2.0).b, swell = 150.0 * (a - 0.5) + 90.0 * (gap - 0.5);
            float low = exp(clamp((LEVEL + swell - p.y) / 135.0, -8.0, 1.1));
            return (THIN + WISPS * a * b * 2.0
              + COLUMN * exp(-length(p.xz) / 230.0) * (0.55 + 0.9 * a)
              * (0.14 + 1.26 * smoothstep(1100.0, 3600.0, t))) * smoothstep(80.0, 1300.0, t)
              + afar * FAR_MIST * (0.25 + 0.75 * outer) * exp(-dot(p.xz, p.xz) / 780000.0)
              * smoothstep(2100.0, 900.0, abs(p.y)) * (0.45 + 1.1 * a)
              + SEA * low * (0.16 + 1.15 * smoothstep(0.30, 0.72, gap))
              * smoothstep(20.0, 400.0, t);
          }
          void main() {
            vec4 v = back * vec4(vU * 2.0 - 1.0, texture(depthMap, vU).r * 2.0 - 1.0, 1.0);
            v.xyz /= v.w;
            float far = length(v.xyz);
            vec3 d = mat3(turn) * (v.xyz / far);
            float b = dot(eye, d), q = b * b - dot(eye, eye) + ${((HULL * 0.994) ** 2).toFixed(1)};
            if (q < 0.0) {
              gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
              return;
            }
            q = sqrt(q);
            float t0 = max(0.0, -b - q), t1 = min(far, -b + q);
            if (t1 <= t0) {
              gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
              return;
            }
            // Sample steps are denser where the view ray passes the axis.
            float flat_ = max(1e-3, dot(d.xz, d.xz)), tc = -dot(eye.xz, d.xz) / flat_,
              wide = max(80.0, length(eye.xz + d.xz * tc)) / sqrt(flat_),
              A = atan((t0 - tc) / wide), B = atan((t1 - tc) / wide), open = 1.0,
              j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))),
              was = t0;
            vec3 sum = vec3(0.0);
            const float N = 30.0;
            for (float i = 0.0; i < N; i++) {
              float s = (i + 1.0) / N,
                next = mix(t0 + (t1 - t0) * s, tc + wide * tan(mix(A, B, s)), 0.55),
                dt = max(0.0, next - was), t = was + dt * j;
              was = next;
              vec3 p = eye + d * t;
              vec4 a = airAt(p);
              float w = thick(p, t), cut = exp(-w * dt), r = length(p.xz),
                deep_ = smoothstep(-820.0, -1150.0, p.y),
                reach = max(sunAt(p), deep_)
                * smoothstep(${HULL.toFixed(1)}, ${(HULL * 0.45).toFixed(1)}, abs(p.y));
              vec3 blue = mix(HAZE_LOW, HAZE_HIGH, smoothstep(-1500.0, 800.0, p.y))
                * exp(-0.8 * a.a);
              sum += open * (1.0 - cut)
                * (blue + BREATH
                * (POWER * HAZE_GLOW
                * (1.0 + afar * (FAR_GLOW * (0.45 + 0.55 * outer) + FAR_SEA * deep_))
                / (r + SOFT * (1.0 + 2.0 * afar)) * (0.10 + 0.90 * reach)) + a.rgb * 0.30);
              open *= cut;
              if (open < 0.01) break;
            }
            gl_FragColor = vec4(min(sum, vec3(30.0)), open);
          }
        `,
      }),
    )
    this.mix = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: this.view,
        depthTest: false,
        depthWrite: false,
        vertexShader: QUAD,
        fragmentShader: `
          varying vec2 vU;
          uniform sampler2D colorMap;
          uniform sampler2D depthMap;
          uniform sampler2D hazeMap;
          uniform vec2 range;
          uniform vec2 half_;
          uniform float padding;
          uniform mat4 back;
          uniform mat4 turn;
          uniform vec3 eye;
          uniform float shift;
          ${MOODS}
          float deep(vec2 u) {
            return range.x * range.y / (range.y - texture(depthMap, u).r * (range.y - range.x));
          }
          ${lens}
          void main() {
            vec4 v = back * vec4(vU * 2.0 - 1.0, 1.0, 1.0);
            vec3 d = normalize(mat3(turn) * v.xyz / v.w);
            float b = dot(eye, d), q = b * b - dot(eye, eye) + ${((HULL * 0.994) ** 2).toFixed(1)};
            vec4 s = texture(colorMap, vU);
            vec2 k = vU * 2.0 - 1.0;
            float shade = 1.0 - VIGNETTE * smoothstep(0.45, 1.9, dot(k, k));
            // Outside the sphere every tap of the bilateral filter is clear.
            // Keep a full filter footprint at the limb, even at reduced resolution.
            if (q < -padding || (b > 0.0 && dot(eye, eye) > ${((HULL * 0.994) ** 2).toFixed(1)} + padding)) {
              gl_FragColor = vec4(max(s.rgb * shade, vec3(0.0)), s.a);
              return;
            }
            float z = deep(vU), all = 0.0;
            vec4 h = vec4(0.0);
            vec2 c = floor(vU / half_ - 0.5);
            for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
              vec2 u = clamp((c + vec2(float(x), float(y)) + 0.5) * half_, half_ * 0.5,
                1.0 - half_ * 0.5);
              float w = 1.0 / (0.02 + abs(deep(u) - z) / z);
              w *= w;
              h += texture(hazeMap, u) * w;
              all += w;
            }
            h /= all;
            float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))
              - 0.5;
            vec3 glint = vec3(0.);
            if (coated && q > 0. && sqrt(q) > b)
              glint = throughGlass(s.rgb, d, b, q, z * length(v.xyz) / -v.z);
            vec3 o = s.rgb * h.a + h.rgb * (1.0 + n * 0.02);
            float l = max(1e-4, dot(o, vec3(0.2627, 0.6780, 0.0593)));
            if (q > 0.0 && sqrt(q) > b) {
              o *= clamp(pow(l / 0.10, CONTRAST - 1.0), 0.60, 1.20)
                / (1.0 + 0.30 * max(0.0, l - 0.60));
              o += LIFT;
              if (shift != 0.0)
                o = max(vec3(0.0),
                o * cos(shift) + cross(vec3(0.57735), o) * sin(shift)
                + vec3(0.57735) * dot(vec3(0.57735), o) * (1.0 - cos(shift)));
            }
            o = (o + glint) * shade;
            gl_FragColor = vec4(max(o, vec3(0.0)), s.a);
          }
        `,
      }),
    )
  }
  setSize(w, h) {
    this.target.setSize(
      Math.max(1, Math.round(w * this.fine)),
      Math.max(1, Math.round(h * this.fine)),
    )
  }
  render(renderer, write, read) {
    const v = this.view,
      c = this.camera
    v.colorMap.value = read.texture
    v.depthMap.value = read.depthTexture
    v.back.value.copy(c.projectionMatrixInverse)
    v.turn.value.copy(c.matrixWorld)
    v.eye.value.setFromMatrixPosition(c.matrixWorld).sub(this.group.position)
    v.afar.value = THREE.MathUtils.smoothstep(v.eye.value.length(), HULL * 0.96, HULL * 1.3)
    v.range.value.set(c.near, c.far)
    v.half_.value.set(1 / this.target.width, 1 / this.target.height)
    const f = c.projectionMatrix.elements,
      margin = 8 * v.eye.value.length() * Math.max(v.half_.value.x / f[0], v.half_.value.y / f[5])
    v.padding.value = margin * (2 * HULL + margin)
    renderer.setRenderTarget(this.target)
    this.march.render(renderer)
    renderer.setRenderTarget(this.renderToScreen ? null : write)
    this.mix.render(renderer)
  }
}
