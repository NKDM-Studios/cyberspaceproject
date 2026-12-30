// The emblems a node can wear besides its plain form: eight small worlds here, six keepsakes in
// emblems-more.js. Each is about one unit in radius and drawn by code alone. Warm light comes on
// only through home(k), which emblem.js sets while somebody is there.
import * as THREE from 'three'
import {
  V,
  TAU,
  random,
  noise,
  fbm,
  at,
  Parts,
  sign,
  dim,
  lamp,
  windowLight as lit,
  glow,
  lights,
  skin,
  globe,
  beam,
  tube,
  rock,
} from './emblem-kit.js'
import { MORE } from './emblems-more.js'

const box = (...s) => new THREE.BoxGeometry(...s)
const cyl = (a, b, h, n = 24, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open)
const lathe = (pts, n = 48) =>
  new THREE.LatheGeometry(
    pts.map((p) => new THREE.Vector2(...p)),
    n,
  )
const STONE = { color: '#39444a', rough: 0.85, grain: 1 }
const WHITE = { color: '#c9ccc6', rough: 0.7, grain: 0.5 }
const SLATE = { color: '#1b262c', rough: 0.45, grain: 0.5 }
const IRON = { color: '#10171b', rough: 0.35, metal: 0.8 }
const WOOD = { color: '#4a382a', rough: 0.8, grain: 0.8 }
const warm = (...args) => lamp(glow(...args))
const PEARL = '#d9f6ff'

// Water that fills the lower part of a glass ball. h: level, r: radius of the ball.
function sea(r, h, tint, level, seed = 1) {
  const g = new THREE.Group(),
    R = Math.sqrt(r * r - h * h) * 0.995
  const rings = dim(level, 56, 24, 8),
    seg = dim(level, 112, 60, 25),
    pos = [0, h, 0],
    idx = []
  for (let i = 1; i <= rings; i++)
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU,
        q = (i / rings) * R,
        x = Math.cos(a) * q,
        z = Math.sin(a) * q
      const edge = 1 - (i / rings) ** 10
      pos.push(
        x,
        h +
          edge *
            (0.034 * (fbm(x * 5 + seed, z * 7, 3) - 0.47) +
              0.012 * Math.sin(x * 26 + 5 * noise(x * 4, z * 4, 1)) * noise(x * 3, 9, z * 3)),
        z,
      )
    }
  for (let j = 0; j < seg; j++) idx.push(0, 1 + ((j + 1) % seg), 1 + j)
  for (let i = 0; i < rings - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = 1 + i * seg + j,
        b = 1 + i * seg + ((j + 1) % seg)
      idx.push(a, b, a + seg, b, b + seg, a + seg)
    }
  const s = new THREE.BufferGeometry()
  s.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  s.setIndex(idx)
  s.computeVertexNormals()
  const under = new THREE.SphereGeometry(
    r * 0.992,
    dim(level, 64, 32, 18),
    dim(level, 32, 12, 6),
    0,
    TAU,
    Math.acos(h / r),
    Math.PI - Math.acos(h / r),
  )
  const deep = new THREE.Mesh(
    under,
    new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(tint) }, h: { value: h }, r: { value: r } },
      side: THREE.FrontSide,
      vertexShader: `varying vec3 n,e,o;void main(){vec4 p=modelViewMatrix*vec4(position,1.);o=position;n=normalize(normalMatrix*normal);
          e=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform vec3 c;uniform float h,r;varying vec3 n,e,o;
      void main(){float t=clamp((h-o.y)/(r+h),0.,1.),f=1.-max(0.,dot(normalize(n),normalize(e)));
      vec3 k=c*vec3(.55,.9,1.)*(.17*pow(1.-t,4.)+.012)+c*pow(f,4.5)*.5+c*.55*smoothstep(.014,.0,h-o.y);
          gl_FragColor=vec4(k,1.);}`,
    }),
  )
  g.add(deep)
  return { group: g, surface: s }
}

function hut(parts, color2, x, y, z, turn, s = 1, snowy = false) {
  const level = parts.level
  const m = (a) => at(x, y, z, 0, turn, 0, s).multiply(a)
  parts.add(box(0.3, 0.15, 0.17), WHITE, m(at(0, 0.075, 0)))
  const roof = new THREE.BufferGeometry(),
    w = 0.17,
    d = 0.115,
    u = 0.145,
    t = 0.255
  roof.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-w, u, d, w, u, d, w, t, 0, -w, t, 0, w, u, -d, -w, u, -d, -w, t, 0, w, t, 0],
      3,
    ),
  )
  roof.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  roof.computeVertexNormals()
  parts.add(roof, SLATE, m(at()))
  const back = roof.clone()
  back.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6])
  back.computeVertexNormals()
  parts.add(back, SLATE, m(at(0, -0.008, 0)))
  const gable = new THREE.BufferGeometry()
  gable.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0.15, 0.15, 0.085, 0.15, 0.15, -0.085, 0.15, 0.245, 0, -0.15, 0.15, -0.085, -0.15, 0.15,
        0.085, -0.15, 0.245, 0,
      ],
      3,
    ),
  )
  gable.setIndex([0, 1, 2, 3, 4, 5])
  gable.computeVertexNormals()
  parts.add(gable, WHITE, m(at()))
  parts.add(box(0.035, 0.1, 0.035), STONE, m(at(0.085, 0.265, 0.02)))
  if (snowy) {
    // A thick, uneven blanket on both sides of the roof.
    for (const side of [1, -1]) {
      const b = new THREE.BoxGeometry(
          0.352,
          0.022,
          0.168,
          dim(level, 36, 9, 3),
          dim(level, 3, 1, 1),
          dim(level, 18, 5, 1),
        ),
        q = b.attributes.position
      for (let i = 0; i < q.count; i++) {
        const X = q.getX(i),
          Z = q.getZ(i),
          up = q.getY(i) > 0
        const e =
          Math.min(1, (0.176 - Math.abs(X)) * 40 + 0.25) * Math.min(1, (0.084 - Z) * 40 + 0.25)
        q.setY(
          i,
          up ? 0.004 + 0.02 * Math.sqrt(e) * (0.7 + 0.6 * fbm(X * 16, side, Z * 16, 2)) : -0.004,
        )
        if (Z > 0.07) q.setZ(i, Z + 0.012 * (noise(X * 38, side, 1) - 0.4))
      }
      b.computeVertexNormals()
      const slope = Math.atan2(0.11, 0.115)
      parts.add(
        b,
        { color: '#a9c2cf', rough: 0.8, grain: 0.15 },
        m(at(0, 0.2, 0, 0, side > 0 ? 0 : Math.PI, 0)).multiply(at(0, 0, 0.0575, slope, 0, 0)),
      )
    }
    parts.add(box(0.041, 0.014, 0.041), { color: '#a9c2cf', rough: 0.8 }, m(at(0.085, 0.319, 0.02)))
    for (const wx of [-0.09, 0.1])
      parts.add(box(0.058, 0.007, 0.014), { color: '#a9c2cf', rough: 0.8 }, m(at(wx, 0.06, 0.09)))
    for (const wx of [-0.128, -0.052, 0.062, 0.138])
      parts.add(
        box(0.02, 0.056, 0.005),
        { color: '#27505c', rough: 0.7, grain: 0.4 },
        m(at(wx, 0.088, 0.087)),
      )
    // Timber walls.
    if (level < 2)
      for (let i = 0; i < 9; i++)
        for (const zz of [0.0858, -0.0858])
          parts.add(
            box(0.302, 0.0135, 0.004),
            { ...WOOD, color: '#5b4331' },
            m(at(0, 0.009 + i * 0.0165, zz)),
          )
    if (level < 2)
      for (let i = 0; i < 9; i++)
        for (const xx of [0.151, -0.151])
          parts.add(
            box(0.004, 0.0135, 0.172),
            { ...WOOD, color: '#5b4331' },
            m(at(xx, 0.009 + i * 0.0165, 0)),
          )
  }
  for (const wx of [-0.09, 0.1]) {
    parts.add(box(0.046, 0.052, 0.004), lit(color2), m(at(wx, 0.088, 0.086)))
    parts.add(box(0.004, 0.056, 0.006), SLATE, m(at(wx, 0.088, 0.088)))
    parts.add(box(0.05, 0.004, 0.006), SLATE, m(at(wx, 0.088, 0.088)))
  }
  parts.add(box(0.05, 0.088, 0.006), WOOD, m(at(0.005, 0.044, 0.087)))
}

const originals = {
  lighthouse({ color, color2, px, bare, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      h = -0.3,
      water = sea(1, h, color, level)
    const wet = (c, x, y) =>
      c.multiplyScalar(0.35 + 0.65 * Math.min(1, Math.max(0, (y - h - 0.01) * 14)))
    const land = (r, ...m) =>
      p.add(
        r,
        {
          ...STONE,
          paint: (c, x, y, z) => {
            if (y > -0.1 && noise(x * 9, y * 9, z * 9) > 0.45)
              c.lerp(new THREE.Color('#2c4238'), 0.55)
            return wet(c, x, y)
          },
        },
        at(...m),
      )
    land(rock(1, dim(level, 22, 6, 2)), 0, -0.3, 0, 0, 0.4, 0, [0.46, 0.24, 0.4])
    land(rock(2, dim(level, 14, 3, 0)), 0.3, -0.31, 0.16, 0, 1, 0, [0.26, 0.13, 0.2])
    land(rock(3, dim(level, 12, 3, 0)), -0.34, -0.33, 0.12, 0, 2, 0, [0.2, 0.12, 0.17])
    land(rock(4, dim(level, 8, 2, 0)), 0.52, -0.33, 0.34, 0, 0, 0, [0.1, 0.07, 0.08])
    land(rock(5, dim(level, 8, 1, 0)), -0.5, -0.33, 0.38, 0, 3, 0, [0.08, 0.06, 0.1])
    land(rock(6, dim(level, 6, 1, 0)), -0.16, -0.33, 0.5, 0, 1, 0, [0.09, 0.05, 0.06])
    // Tower, from the plinth to the vane.
    const y0 = -0.09,
      X = -0.07
    const tower = [
      [0.128, 0],
      [0.128, 0.025],
      [0.112, 0.035],
      [0.1, 0.09],
      [0.088, 0.2],
      [0.079, 0.33],
      [0.074, 0.45],
      [0.073, 0.49],
      [0.082, 0.505],
      [0.098, 0.52],
      [0.108, 0.528],
      [0.108, 0.542],
      [0.0, 0.542],
    ]
    p.add(
      lathe(tower, dim(level, 64, 20, 8)),
      {
        ...WHITE,
        paint: (c, x, y) => {
          const t = y - y0
          if (t > 0.2 && t < 0.33) c.set(color).multiplyScalar(0.42)
          if (t < 0.036) c.set('#4a5459')
          return c
        },
      },
      at(X, y0, 0),
    )
    if (level < 2)
      p.add(
        new THREE.TorusGeometry(0.104, 0.0028, dim(level, 6, 4, 3), dim(level, 64, 20, 10)),
        IRON,
        at(X, y0 + 0.592, 0, Math.PI / 2),
      )
    if (level < 2)
      p.add(
        new THREE.TorusGeometry(0.104, 0.0016, dim(level, 6, 4, 3), dim(level, 64, 20, 10)),
        IRON,
        at(X, y0 + 0.568, 0, Math.PI / 2),
      )
    for (let i = 0; i < dim(level, 20, 10, 0); i++) {
      const a = (i / dim(level, 20, 10, 1)) * TAU
      p.add(
        cyl(0.0016, 0.0016, 0.05, 5),
        IRON,
        at(X + Math.cos(a) * 0.104, y0 + 0.567, Math.sin(a) * 0.104),
      )
    }
    p.add(cyl(0.056, 0.058, 0.03, dim(level, 32, 12, 6)), WHITE, at(X, y0 + 0.557, 0))
    if (level < 2)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU
        p.add(
          box(0.004, 0.092, 0.004),
          IRON,
          at(X + Math.cos(a) * 0.053, y0 + 0.615, Math.sin(a) * 0.053, 0, -a),
        )
      }
    if (!level)
      for (const q of [0.6, 0.632])
        p.add(new THREE.TorusGeometry(0.053, 0.0018, 5, 40), IRON, at(X, y0 + q, 0, Math.PI / 2))
    p.add(
      lathe(
        [
          [0.066, 0],
          [0.066, 0.008],
          [0.058, 0.02],
          [0.042, 0.042],
          [0.02, 0.056],
          [0.008, 0.06],
          [0.008, 0.07],
          [0.013, 0.078],
          [0.008, 0.088],
          [0.002, 0.094],
          [0.0015, 0.15],
          [0, 0.15],
        ],
        dim(level, 40, 12, 6),
      ),
      SLATE,
      at(X, y0 + 0.66, 0),
    )
    p.add(
      lathe(
        [
          [0, -0.03],
          [0.016, -0.022],
          [0.021, 0],
          [0.016, 0.022],
          [0, 0.03],
        ],
        dim(level, 24, 10, 5),
      ),
      lit(color2, 5),
      at(X, y0 + 0.615, 0),
    )
    for (const [t, a] of [
      [0.13, 0.35],
      [0.27, 0.9],
      [0.4, 0.2],
    ]) {
      const r = t < 0.2 ? 0.097 : t < 0.3 ? 0.084 : 0.077
      p.add(
        box(0.024, 0.036, 0.01),
        lit(color2, 1.8),
        at(X + Math.sin(a) * r, y0 + t, Math.cos(a) * r, 0, a),
      )
      p.add(
        box(0.032, 0.005, 0.014),
        STONE,
        at(X + Math.sin(a) * r, y0 + t - 0.021, Math.cos(a) * r, 0, a),
      )
      p.add(
        box(0.003, 0.036, 0.012),
        SLATE,
        at(X + Math.sin(a) * r, y0 + t, Math.cos(a) * (r + 0.001), 0, a),
      )
    }
    hut(p, color2, 0.13, -0.12, 0.07, -0.35, 0.92)
    // Steps down to the jetty.
    if (level < 2)
      for (let i = 0; i < 11; i++)
        p.add(
          box(0.06, 0.012, 0.024),
          { ...STONE, color: '#59646a' },
          at(0.16 + i * 0.012, -0.13 - i * 0.0145, 0.2 + i * 0.021, 0, 0.25),
        )
    for (let i = 0; i < 9; i++)
      p.add(
        box(0.07, 0.007, 0.022),
        WOOD,
        at(0.3 + i * 0.006, h + 0.035, 0.45 + i * 0.026, 0, 0.23),
      )
    if (level < 2)
      for (const i of [0, 4, 8])
        for (const s of [-1, 1])
          p.add(
            cyl(0.005, 0.005, 0.1, 6),
            WOOD,
            at(0.3 + i * 0.006 + s * 0.034, h + 0.012, 0.45 + i * 0.026),
          )
    p.add(cyl(0.0025, 0.0025, 0.1, 6), IRON, at(0.386, h + 0.085, 0.65))
    p.add(
      new THREE.SphereGeometry(0.009, dim(level, 10, 6, 4), dim(level, 8, 4, 2)),
      lit(color2, 4),
      at(0.386, h + 0.138, 0.65),
    )
    p.add(water.surface, { color: '#04141b', rough: 0.1, grain: -1 })
    const lampAt = [X, y0 + 0.615, 0]
    const m = p.mesh({
      lamps: [
        [...lampAt, 0.62],
        [0.386, h + 0.138, 0.65, 0.1],
        [0.1, -0.03, 0.24, 0.13],
        [X + 0.03, 0.02, 0.2, 0.05],
      ],
      lamp: color2,
      rim: color,
      rimPower: 0.22,
    })
    g.add(m, water.group)
    const beams = new THREE.Group()
    beams.position.set(...lampAt)
    for (const a of [0, Math.PI]) {
      const b = lamp(beam(0.92, 0.012, 0.13, color2, 0.5))
      b.rotation.set(0, a, 0.02)
      beams.add(b)
    }
    beams.rotation.y = 0.35
    g.add(
      beams,
      warm(color2, 1.5, 0.42, ...lampAt),
      warm('#ffffff', 1.1, 0.1, ...lampAt),
      warm(color2, 0.5, 0.11, 0.386, h + 0.138, 0.65),
      warm(color2, 0.25, 0.3, 0.1, -0.05, 0.2),
    )
    if (!bare) g.add(globe(1, color, level))
    g.motion = (t) => {
      beams.rotation.y = 0.35 + t * 0.32
    }
    return g
  },

  house({ color, color2, px, bare, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      r = random('house'),
      R = 0.955
    const height = (x, z) =>
      -0.36 + 0.2 * (fbm(x * 2.2 + 4, z * 2.2, 2) - 0.45) + 0.1 * Math.exp(-(x * x + z * z) * 9)
    const seg = dim(level, 96, 48, 22),
      rings = dim(level, 40, 20, 7),
      pos = [0, height(0, 0), 0],
      idx = []
    for (let i = 1; i <= rings; i++)
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU,
          q0 = i / rings,
          x0 = Math.cos(a) * q0,
          z0 = Math.sin(a) * q0,
          y = height(x0 * 0.9, z0 * 0.9),
          q = Math.sqrt(R * R - y * y) * q0
        pos.push(Math.cos(a) * q, y, Math.sin(a) * q)
      }
    for (let j = 0; j < seg; j++) idx.push(0, 1 + ((j + 1) % seg), 1 + j)
    for (let i = 0; i < rings - 1; i++)
      for (let j = 0; j < seg; j++) {
        const a = 1 + i * seg + j,
          b = 1 + i * seg + ((j + 1) % seg)
        idx.push(a, b, a + seg, b, b + seg, a + seg)
      }
    const snow = new THREE.BufferGeometry()
    snow.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    snow.setIndex(idx)
    snow.computeVertexNormals()
    p.add(snow, { color: '#8fa9b8', rough: 0.8, grain: 0.22 })
    // Earth below the snow, following the ball.
    const cup = new THREE.SphereGeometry(
        R,
        dim(level, 72, 38, 18),
        dim(level, 30, 14, 6),
        0,
        TAU,
        Math.PI * 0.5,
        Math.PI * 0.5,
      ),
      cp = cup.attributes.position
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i),
        z = cp.getZ(i),
        y = cp.getY(i)
      if (y > -0.36) {
        const l = Math.hypot(x, z) || 1,
          t = height((x / l) * 0.9, (z / l) * 0.9),
          q = Math.sqrt(R * R - t * t)
        cp.setXYZ(i, (x / l) * q, t, (z / l) * q)
      }
    }
    cup.computeVertexNormals()
    p.add(cup, { color: '#17242b', rough: 0.4, grain: 0.8 })
    hut(p, color2, 0, height(0, 0) - 0.01, 0.02, 0.45, 1.7, true)
    const fir = (x, z, s) => {
      const y = height(x, z) - 0.02,
        lean = r() * TAU
      p.add(cyl(0.012 * s, 0.018 * s, 0.12 * s, 7), WOOD, at(x, y + 0.05 * s, z))
      for (let i = 0; i < 6; i++) {
        const w = (0.15 - i * 0.022) * s,
          c = new THREE.ConeGeometry(w, 0.15 * s, dim(level, 22, 18, 8), dim(level, 3, 2, 1), true),
          q = c.attributes.position
        for (let k = 0; k < q.count; k++) {
          const a = Math.atan2(q.getZ(k), q.getX(k)),
            low = 0.5 - q.getY(k) / (0.15 * s),
            f =
              1 +
              0.2 * low * Math.sin(a * 9 + i * 2 + lean) +
              0.12 * low * (noise(a * 3 + i, x * 9, z * 9) - 0.5)
          q.setXYZ(
            k,
            q.getX(k) * f,
            q.getY(k) - 0.02 * s * low * (1 + Math.sin(a * 9 + i * 2 + lean)),
            q.getZ(k) * f,
          )
        }
        c.computeVertexNormals()
        p.add(
          c,
          {
            color: '#17342f',
            rough: 0.85,
            grain: 0.9,
            paint: (t, X, Y, Z) =>
              t.lerp(
                new THREE.Color('#9fb8c4'),
                Math.max(0, noise(X * 34, Y * 26, Z * 34) * 1.7 - 0.85),
              ),
          },
          at(x, y + (0.13 + i * 0.075) * s, z, 0, i, 0),
        )
      }
    }
    for (const [x, z, s] of [
      [-0.42, -0.1, 1.15],
      [-0.6, 0.2, 0.8],
      [0.45, -0.22, 1.3],
      [0.62, 0.1, 0.72],
      [0.18, -0.5, 1.1],
      [-0.2, -0.5, 1.35],
      [-0.35, 0.5, 0.55],
    ])
      fir(x, z, s)
    // Trodden path to the door, with two small lanterns.
    if (level < 2)
      for (let i = 0; i < 9; i++) {
        const t = i / 8,
          x = 0.09 + 0.16 * t + 0.05 * Math.sin(t * 5),
          z = 0.2 + t * 0.5
        p.add(
          new THREE.SphereGeometry(1, dim(level, 12, 6, 4), dim(level, 8, 4, 2)),
          { color: '#5f7885', rough: 0.9, grain: 0.4 },
          at(x, height(x / 0.95, z / 0.95) - 0.004, z, 0, t, 0, [0.036, 0.008, 0.026]),
        )
      }
    const posts = []
    for (const [x, z] of [
      [0.2, 0.36],
      [0.17, 0.62],
    ]) {
      const y = height(x, z)
      p.add(cyl(0.003, 0.003, 0.1, 6), IRON, at(x, y + 0.05, z))
      p.add(box(0.016, 0.022, 0.016), lit(color2, 3.4), at(x, y + 0.105, z))
      posts.push([x, y + 0.105, z])
    }
    const y = height(0, 0)
    g.add(
      p.mesh({
        lamps: [
          [0.16, y + 0.12, 0.34, 0.24],
          [...posts[0], 0.09],
          [...posts[1], 0.09],
          [-0.25, y + 0.15, 0.2, 0.08],
        ],
        lamp: color2,
        rim: color,
        rimPower: 0.26,
      }),
    )
    const flakes = [],
      smoke = []
    for (let i = 0; i < 260; i++) {
      const a = r() * TAU,
        u = r() * 1.7 - 0.8,
        q = Math.sqrt(1 - Math.min(1, u * u)) * Math.sqrt(r()) * 0.93
      if (u > -0.33)
        flakes.push([
          Math.cos(a) * q,
          u * 0.95,
          Math.sin(a) * q,
          0.006 + r() * 0.006,
          0.35 + r() * 0.5,
          0,
        ])
    }
    for (let i = 0; i < 46; i++) {
      const t = i / 46
      smoke.push([
        0.15 + 0.12 * t * t + (r() - 0.5) * 0.07 * t,
        y + 0.57 + t * 0.36,
        0.0 + (r() - 0.5) * 0.07 * t,
        0.03 + 0.06 * t,
        0.045 * (1 - t),
        0.35,
      ])
    }
    g.add(lights(flakes, '#dff2ff', '#ffffff', px, 'snow'), lights(smoke, '#bcd', PEARL, px))
    g.add(warm(color2, 0.22, 0.6, 0.08, y + 0.14, 0.24))
    for (const q of posts) g.add(warm(color2, 0.7, 0.12, ...q))
    if (!bare) g.add(globe(1, color, level))
    return g
  },

  tree({ color, color2, px, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      r = random('tree'),
      leaves = [],
      sparks = []
    const grow = (from, dir, len, rad, depth) => {
      const bend = V(r() - 0.5, r() * 0.35, r() - 0.5).multiplyScalar(0.55),
        mid = from
          .clone()
          .addScaledVector(dir, len * 0.5)
          .addScaledVector(bend, len * 0.35)
      const end = from
        .clone()
        .addScaledVector(dir, len)
        .addScaledVector(bend, len * 0.2)
      tube(
        [from, mid, end],
        rad,
        rad * 0.62,
        p,
        {
          color: '#1c2b31',
          rough: 0.28,
          grain: 0.5,
          paint: (c, x, y) => c.lerp(new THREE.Color(color), depth < 2 ? 0.12 : 0.2),
        },
        dim(level, depth > 3 ? 7 : 5, 5, 3),
        dim(level, depth > 3 ? 12 : 6, depth > 2 ? 6 : 3, depth > 3 ? 3 : 1),
      )
      if (depth <= 2)
        for (let i = 0; i < (depth ? 14 : 40); i++) {
          const c = end
              .clone()
              .lerp(mid, r() * 0.8)
              .add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.19)),
            k = r()
          leaves.push([
            c.x,
            c.y,
            c.z,
            0.007 + 0.012 * k * k,
            0.35 + 0.95 * r() ** 2,
            r() < 0.2 ? 1 : 0.0,
          ])
        }
      if (!depth) return
      const n = depth > 3 ? 3 : 2 + (r() < 0.45 ? 1 : 0),
        spin = r() * TAU
      for (let i = 0; i < n; i++) {
        const a = spin + (i / n) * TAU + r() * 0.6,
          axis = V(Math.cos(a), 0, Math.sin(a)),
          open = 0.42 + r() * 0.35
        const d = dir
          .clone()
          .multiplyScalar(Math.cos(open))
          .addScaledVector(axis.addScaledVector(dir, -axis.dot(dir)).normalize(), Math.sin(open))
        d.y += 0.08
        d.normalize()
        grow(end, d, len * (0.7 + r() * 0.14), rad * 0.62, depth - 1)
      }
    }
    grow(V(0, -0.52, 0), V(0.05, 1, 0).normalize(), 0.42, 0.062, 5)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + r() * 0.4,
        l = 0.24 + r() * 0.2
      tube(
        [
          V(0, -0.4, 0),
          V(Math.cos(a) * 0.09, -0.53, Math.sin(a) * 0.09),
          V(Math.cos(a) * l, -0.6 - r() * 0.05, Math.sin(a) * l),
          V(Math.cos(a + 0.2) * l * 1.35, -0.74 - r() * 0.12, Math.sin(a + 0.2) * l * 1.35),
        ],
        0.034,
        0.003,
        p,
        { color: '#1c2b31', rough: 0.3, grain: 0.5 },
        dim(level, 6, 5, 3),
        dim(level, 14, 8, 4),
      )
    }
    p.add(
      rock(8, dim(level, 18, 8, 3), 0.35),
      {
        ...STONE,
        paint: (c, x, y, z) =>
          y > -0.63 && noise(x * 8, y * 8, z * 8) > 0.35
            ? c.lerp(new THREE.Color('#24473f'), 0.7)
            : c,
      },
      at(0, -0.74, 0, 0, 0, 0, [0.46, 0.2, 0.42]),
    )
    g.add(
      p.mesh({
        lamps: [
          [0, 0.1, 0.12, 0.34],
          [0.2, 0.35, 0.25, 0.18],
          [-0.25, 0.3, 0.1, 0.18],
          [0, -0.42, 0.3, 0.1],
        ],
        lamp: color2,
        rim: color,
        rimPower: 0.5,
      }),
    )
    for (let i = 0; i < 90; i++) {
      const a = r() * TAU,
        q = 0.1 + r() * 0.7
      sparks.push([
        Math.cos(a) * q,
        -0.6 + r() * 1.2,
        Math.sin(a) * q,
        0.005 + r() * 0.004,
        0.3 + r() * 0.6,
        1,
      ])
    }
    g.add(
      lights(leaves, color, PEARL, px, 'leaves'),
      lights(sparks, color, PEARL, px),
      glow(color, 0.16, 1.7, 0, 0.32, 0),
      warm(color2, 0.8, 0.5, 0, 0.12, 0.12),
    )
    return g
  },

  jellyfish({ color, color2, px, level }) {
    const g = new THREE.Group(),
      r = random('jelly'),
      prof = [],
      slices = dim(level, 30, 22, 8)
    for (let i = 0; i <= slices; i++) {
      const t = i / slices,
        a = t * 1.86
      prof.push(
        new THREE.Vector2(
          Math.sin(Math.min(a, 1.62)) * 0.56 * (1 - 0.13 * Math.max(0, a - 1.45)),
          0.22 + Math.cos(a) * 0.46,
        ),
      )
    }
    const ripple = (geo, k, amp) => {
      const p = geo.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          a = Math.atan2(z, x),
          low = Math.max(0, 0.28 - y) * 2.2,
          f = 1 + amp * low * Math.cos(a * k)
        p.setXYZ(i, x * f, y + 0.045 * low * Math.cos(a * k), z * f)
      }
      geo.computeVertexNormals()
      return geo
    }
    const bell = ripple(new THREE.LatheGeometry(prof, dim(level, 144, 96, 48)), 16, 0.09)
    g.add(
      skin(bell, color, {
        power: 0.95,
        sharp: 2.1,
        base: 0.045,
        lines: 32,
        side: THREE.DoubleSide,
      }),
    )
    const inner = ripple(
      new THREE.LatheGeometry(
        prof.map((v) => new THREE.Vector2(v.x * 0.72, 0.23 + (v.y - 0.22) * 0.72)),
        dim(level, 96, 64, 24),
      ),
      8,
      0.05,
    )
    g.add(skin(inner, color, { power: 0.42, sharp: 1.5, base: 0.04, side: THREE.DoubleSide }))
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.5,
        q = new THREE.SphereGeometry(
          0.1,
          dim(level, 24, 16, 8),
          dim(level, 16, 10, 5),
        ).applyMatrix4(at(Math.cos(a) * 0.14, 0.43, Math.sin(a) * 0.14, 0, 0, 0, [1, 0.75, 1]))
      g.add(lamp(skin(q, color2, { power: 0.55, sharp: 1.6, base: 0.05 })))
    }
    // Four frilled arms and many fine threads.
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3,
        w = [],
        n = dim(level, 46, 34, 17),
        idx = [],
        uv = []
      for (let k = 0; k <= n; k++)
        for (let j = 0; j <= 4; j++) {
          const t = k / n,
            s = j / 4 - 0.5,
            tw = t * 7 + i,
            wide = 0.15 * (1 - t) ** 0.7 * (0.75 + 0.3 * Math.sin(t * 40 + j * 2.2 + i))
          const cx =
              Math.cos(a) * (0.1 + 0.05 * Math.sin(t * 4 + i)) + 0.1 * t * Math.sin(t * 3.4 + i),
            cz = Math.sin(a) * (0.1 + 0.05 * Math.cos(t * 4)) + 0.1 * t * Math.cos(t * 3 + i * 2)
          w.push(
            cx + Math.cos(tw) * s * wide + 0.02 * Math.sin(t * 60 + i) * Math.abs(s) * 2,
            0.3 - t * 1.02,
            cz + Math.sin(tw) * s * wide,
          )
          uv.push(s, t)
        }
      for (let k = 0; k < n; k++)
        for (let j = 0; j < 4; j++) {
          const q = k * 5 + j
          idx.push(q, q + 5, q + 1, q + 1, q + 5, q + 6)
        }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(w, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeVertexNormals()
      g.add(
        skin(geo, new THREE.Color(color).lerp(new THREE.Color(PEARL), 0.55), {
          power: 0.55,
          sharp: 1.3,
          base: 0.12,
          fade: '1.-u.y*.92',
        }),
      )
    }
    const line = [],
      shade = [],
      dots = [],
      c = new THREE.Color(color)
    for (let i = 0; i < 40; i++) {
      const a = ((i + r() * 0.5) / 40) * TAU,
        l = 0.65 + r() * 0.55,
        ph = r() * 6
      let last
      for (let k = 0; k <= 34; k++) {
        const t = k / 34,
          q = 0.53 - 0.2 * t + 0.045 * Math.sin(t * 6 + ph),
          b = a + 0.22 * Math.sin(t * 3 + ph),
          v = [Math.cos(b) * q, 0.12 - t * l, Math.sin(b) * q]
        if (last) {
          line.push(...last, ...v)
          const e = 0.55 * (1 - t) ** 1.2
          for (let m = 0; m < 2; m++) shade.push(c.r * e, c.g * e, c.b * e)
        }
        last = v
        if (k % 5 === 2) dots.push([...v, 0.0075, 0.8 * (1 - t) + 0.08, i % 4 ? 0 : 1])
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(line, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3))
    const threads = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    threads.renderOrder = 4
    for (let i = 0; i < 60; i++) {
      const a = r() * TAU,
        q = 0.3 + r() * 0.65
      dots.push([Math.cos(a) * q, r() * 1.7 - 0.9, Math.sin(a) * q, 0.005, 0.3 * r() + 0.1, 0])
    }
    g.add(
      threads,
      lights(dots, color, PEARL, px),
      warm(color2, 0.5, 0.75, 0, 0.36, 0),
      glow(color, 0.12, 1.8, 0, 0.1, 0),
    )
    const bells = g.children.slice(0, 2)
    g.motion = (t) => {
      const k = Math.sin(t * 1.15)
      for (const b of bells) b.scale.set(1 + 0.034 * k, 1 - 0.03 * k, 1 + 0.034 * k)
      threads.rotation.y = 0.06 * Math.sin(t * 0.83)
    }
    g.rotation.z = -0.22
    g.scale.setScalar(1.25)
    g.position.y = 0.12
    return g
  },

  whale({ color, color2, px, level }) {
    const g = new THREE.Group(),
      r = random('whale'),
      n = dim(level, 96, 68, 34),
      m = dim(level, 56, 48, 20)
    const spine = new THREE.CatmullRomCurve3([
      V(-0.93, -0.02, 0),
      V(-0.55, 0.03, 0),
      V(-0.1, 0.02, 0),
      V(0.35, -0.03, 0),
      V(0.68, 0.02, 0),
      V(0.92, 0.17, 0),
    ])
    const line = (t, list) => {
      for (let i = 1; i < list.length; i++)
        if (t <= list[i][0]) {
          const [a, x] = list[i - 1],
            [b, y] = list[i],
            k = (t - a) / (b - a),
            s = k * k * (3 - 2 * k)
          return x + (y - x) * s
        }
      return list.at(-1)[1]
    }
    const wide = (t) =>
      line(t, [
        [0, 0.012],
        [0.04, 0.1],
        [0.14, 0.17],
        [0.3, 0.215],
        [0.45, 0.195],
        [0.65, 0.115],
        [0.82, 0.055],
        [0.94, 0.026],
        [1, 0.012],
      ])
    const tall = (t) =>
      line(t, [
        [0, 0.012],
        [0.04, 0.085],
        [0.14, 0.165],
        [0.3, 0.225],
        [0.45, 0.205],
        [0.65, 0.12],
        [0.82, 0.055],
        [0.94, 0.035],
        [1, 0.012],
      ])
    const pos = [],
      uv = [],
      idx = [],
      c = V(),
      d = V()
    for (let i = 0; i <= n; i++) {
      const t = i / n
      spine.getPoint(t, c)
      spine.getTangent(t, d)
      const up = V(-d.y, d.x, 0)
      for (let j = 0; j <= m; j++) {
        const a = (j / m) * TAU,
          s = Math.sin(a),
          k = Math.cos(a),
          belly = s < 0 ? 1.1 : 0.95
        const pleat =
          s < -0.15 && t < 0.5
            ? 0.012 * Math.sin(a * 26) * Math.min(1, t * 9) * Math.max(0, 1 - t * 1.9) * -s
            : 0
        const ridge = s > 0.97 ? 0.012 * Math.exp(-((t - 0.63) ** 2) * 900) * 4 : 0
        const y = (tall(t) * belly + pleat) * s + ridge,
          z = (wide(t) + pleat) * k
        pos.push(c.x + up.x * y, c.y + up.y * y, z)
        uv.push(j / m, t)
      }
    }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const q = i * (m + 1) + j
        idx.push(q, q + m + 1, q + 1, q + 1, q + m + 1, q + m + 2)
      }
    const body = new THREE.BufferGeometry()
    body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    body.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    body.setIndex(idx)
    body.computeVertexNormals()
    const wing = (outline, thick, matrix) => {
      const s = new THREE.Shape()
      s.moveTo(...outline[0])
      s.splineThru(outline.slice(1).map((q) => new THREE.Vector2(...q)))
      const e = new THREE.ExtrudeGeometry(s, {
        depth: thick,
        bevelEnabled: level < 2,
        bevelThickness: thick,
        bevelSize: 0.012,
        bevelSegments: level ? 1 : 3,
        curveSegments: dim(level, 40, 10, 4),
      })
      e.translate(0, 0, -thick / 2)
      const q = e.attributes.position
      for (let i = 0; i < q.count; i++) {
        const u = Math.abs(q.getY(i))
        q.setZ(i, q.getZ(i) * Math.max(0.25, 1 - u * 1.6) + u * u * 0.55)
      }
      e.computeVertexNormals()
      return e.applyMatrix4(matrix)
    }
    const fin = [
      [0, 0],
      [0.07, -0.13],
      [0.17, -0.3],
      [0.27, -0.42],
      [0.3, -0.43],
      [0.27, -0.33],
      [0.2, -0.16],
      [0.13, -0.02],
      [0.06, 0.02],
      [0, 0],
    ]
    const fluke = [
      [0, -0.02],
      [0.06, 0.05],
      [0.13, 0.17],
      [0.23, 0.28],
      [0.27, 0.29],
      [0.24, 0.2],
      [0.2, 0.09],
      [0.17, 0],
      [0.2, -0.09],
      [0.24, -0.2],
      [0.27, -0.29],
      [0.23, -0.28],
      [0.13, -0.17],
      [0.06, -0.05],
      [0, -0.02],
    ]
    const p = new Parts(level),
      FIN = { color: '#2b5363', rough: 0.45, grain: 0.35 },
      SKIN = {
        color: '#1b3d4c',
        rough: 0.42,
        grain: 0.4,
        paint: (t, x, y) =>
          t.lerp(new THREE.Color('#a9c6d0'), Math.min(1, Math.max(0, -y * 6 - 0.3)) * 0.75),
      }
    p.add(body, SKIN)
    for (const s of [1, -1])
      p.add(wing(fin, 0.012, at(-0.45, -0.08, s * 0.15, s * -0.75, 0, 0.12, [1.35, 1.35, 1])), FIN)
    p.add(wing(fluke, 0.01, at(0.86, 0.155, 0, Math.PI / 2, 0.5, 0, [1.25, 1.25, 1])), FIN)
    p.add(
      wing(
        [
          [0, 0],
          [0.05, 0.035],
          [0.1, 0.05],
          [0.11, 0.045],
          [0.1, 0],
          [0, 0],
        ],
        0.006,
        at(0.27, 0.13, 0),
      ),
      SKIN,
    )
    for (const s of [1, -1])
      p.add(
        new THREE.SphereGeometry(0.011, dim(level, 12, 8, 4), dim(level, 10, 6, 3)),
        lit(color2, 3),
        at(-0.6, -0.035, s * 0.158),
      )
    g.add(
      p.mesh({
        lamps: [
          [-0.35, 0.42, 0.25, 0.1],
          [0.3, 0.4, 0.2, 0.06],
        ],
        lamp: color2,
        rim: color,
        rimPower: 1.15,
        side: THREE.DoubleSide,
      }),
    )
    // Stars on the skin: many along the back, few below.
    const dots = []
    for (let i = 0; i < 620; i++) {
      const t = 0.03 + r() * 0.93,
        a = r() < 0.75 ? r() * Math.PI : r() * TAU,
        k = (Math.round(t * n) * (m + 1) + Math.round((a / TAU) * m)) * 3,
        b = r()
      if (Math.sin(a) < -0.2) continue
      dots.push([
        pos[k] * 1.0,
        pos[k + 1] + Math.sin(a) * 0.006,
        pos[k + 2] + Math.cos(a) * 0.006,
        0.0045 + 0.009 * b ** 5,
        0.3 + b,
        r() < 0.12 ? 1 : 0,
      ])
    }
    for (let i = 0; i < 170; i++) {
      const t = r(),
        a = r() * TAU,
        q = 0.2 + r() * 0.4
      dots.push([
        -1 + 2.1 * t,
        Math.sin(a) * q * 0.8,
        Math.cos(a) * q,
        0.005 + r() * 0.004,
        0.12 + r() * 0.3,
        0,
      ])
    }
    g.add(lights(dots, color, PEARL, px), glow(color, 0.1, 2, 0, 0, 0))
    // A small house rides on the back: somebody lives here.
    const q = new Parts(level)
    q.add(
      rock(9, dim(level, 10, 3, 0), 0.3),
      { ...STONE, color: '#2c4640' },
      at(-0.2, 0.225, 0, 0, 0, 0, [0.15, 0.05, 0.1]),
    )
    hut(q, color2, -0.2, 0.245, 0.0, 0.25, 0.42)
    g.add(
      q.mesh({ lamps: [[-0.18, 0.28, 0.09, 0.05]], lamp: color2, rim: color, rimPower: 0.3 }),
      warm(color2, 0.7, 0.2, -0.19, 0.28, 0.05),
    )
    g.motion = (t) => {
      g.position.y = 0.026 * Math.sin(t * 0.63)
      g.rotation.z = 0.12 + 0.035 * Math.sin(0.63 * t + 0.8)
    }
    g.rotation.set(0.16, 0.62, 0.12)
    g.scale.setScalar(1.22)
    return g
  },

  boat({ color, color2, px, bare, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      h = -0.2,
      water = sea(1, h, color, level, 7)
    p.add(water.surface, { color: '#04141b', rough: 0.08, grain: -1 })
    // Folded paper: each side is one flat sheet, seen from both sides.
    const L = 0.56,
      W = 0.2,
      y0 = h - 0.05,
      y1 = 0.06,
      top = 0.14,
      P = (x, y, z) => [x, y, z]
    const keel = [P(-0.3, y0, 0), P(0.3, y0, 0)],
      bow = P(L, y1 + 0.12, 0),
      stern = P(-L, y1 + 0.12, 0)
    const sheet = (pts, tris, look) => {
      const s = new THREE.BufferGeometry()
      s.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          tris.flatMap((t) => t.flatMap((i) => pts[i])),
          3,
        ),
      )
      s.computeVertexNormals()
      p.add(s, look)
    }
    const PAPER = { color: '#d9d4c6', rough: 0.85, grain: 0.18 }
    for (const s of [1, -1]) {
      const a = [stern, bow, keel[0], keel[1], P(0, y1, s * W), P(0, y0 + 0.02, s * 0.075)]
      sheet(
        a,
        [
          [0, 2, 5],
          [2, 3, 5],
          [3, 1, 5],
          [0, 5, 4],
          [5, 1, 4],
        ].map((t) => (s > 0 ? t : [t[0], t[2], t[1]])),
        PAPER,
      )
      sheet(
        [stern, bow, P(0, y1, s * W), P(-0.26, y1 - 0.02, 0), P(0.26, y1 - 0.02, 0)].map((q) => [
          q[0],
          q[1] - 0.004,
          q[2] * 0.985,
        ]),
        [
          [0, 2, 3],
          [3, 2, 4],
          [4, 2, 1],
        ].map((t) => (s > 0 ? t : [t[0], t[2], t[1]])),
        PAPER,
      )
      sheet(
        [P(-0.25, y1 - 0.02, s * 0.03), P(0.25, y1 - 0.02, s * 0.03), P(0, 0.52, 0)],
        [s > 0 ? [0, 1, 2] : [1, 0, 2]],
        PAPER,
      )
    }
    p.add(
      cyl(0.02, 0.02, 0.05, 20),
      { color: '#efe6d2', rough: 0.6, glow: 0.35 },
      at(0.02, y1 + 0.02, 0.095),
    )
    p.add(
      new THREE.SphereGeometry(0.011, 12, 10),
      lit(color2, 5),
      at(0.02, y1 + 0.062, 0.095, 0, 0, 0, [0.8, 1.9, 0.8]),
    )
    const flame = [0.02, y1 + 0.066, 0.1]
    g.add(
      p.mesh({
        lamps: [
          [...flame, 0.2],
          [0, h + 0.1, 0.42, 0.12],
          [-0.1, 0.12, -0.12, 0.08],
        ],
        lamp: color2,
        rim: color,
        rimPower: 0.18,
        side: THREE.DoubleSide,
      }),
      water.group,
    )
    const r = random('boat'),
      dots = []
    for (let i = 0; i < 150; i++) {
      const a = r() * TAU,
        u = r(),
        q = Math.sqrt(1 - u * u) * 0.94
      dots.push([
        Math.cos(a) * q,
        u * 0.94,
        Math.sin(a) * q,
        0.004 + 0.008 * r() ** 4,
        0.25 + r() * 0.7,
        r() < 0.15 ? 1 : 0,
      ])
    }
    g.motion = (t) => {
      g.rotation.z = 0.022 * Math.sin(t * 0.9)
    }
    g.add(
      lights(dots, '#cfeeff', PEARL, px),
      warm(color2, 0.95, 0.5, ...flame),
      warm('#ffffff', 0.8, 0.07, ...flame),
    )
    if (!bare) g.add(globe(1, color, level))
    return g
  },

  planet({ color, color2, px, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      a = new THREE.Color(color),
      r = random('planet'),
      ball = new THREE.SphereGeometry(0.56, dim(level, 128, 80, 36), dim(level, 96, 58, 24))
    p.add(ball, {
      rough: 0.45,
      paint: (c, x, y, z) => {
        const w = y + 0.05 * (fbm(x * 3, y * 7, z * 3) - 0.5) * 2,
          t = fbm(3, w * 19, 1 + 0.4 * noise(x * 4, y * 9, z * 4)),
          s = fbm(x * 4, w * 26, z * 4)
        return c
          .copy(a)
          .multiplyScalar(0.08 + 0.5 * t * t)
          .lerp(new THREE.Color('#0a1c26'), 0.55 * s)
          .lerp(new THREE.Color('#e4f4fa'), Math.max(0, s - 0.52) * 0.9)
      },
    })
    // Towns glow on the night side.
    const dots = []
    for (let i = 0; i < 900 && dots.length < 230; i++) {
      const u = r() * 1.7 - 0.85,
        f = r() * TAU,
        q = Math.sqrt(1 - u * u),
        v = V(Math.cos(f) * q, u, Math.sin(f) * q)
      if (v.x > 0.12 || noise(v.x * 5 + 3, v.y * 5, v.z * 5) < 0.56) continue
      v.multiplyScalar(0.565)
      dots.push([v.x, v.y, v.z, 0.006 + 0.006 * r(), 0.7 + r() * 0.8, 1])
    }
    const m = p.mesh({ lamps: [], rim: color, rimPower: 0.9 })
    g.add(m, lamp(lights(dots, color, color2, px)), warm(color2, 0.48, 0.47, -0.32, 0.08, 0.47))
    const air = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, dim(level, 96, 40, 20), dim(level, 64, 26, 13)),
      new THREE.ShaderMaterial({
        uniforms: { c: { value: a } },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 n,e;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);
          e=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
        fragmentShader: `uniform vec3 c;varying vec3 n,e;void main(){vec3 N=normalize(n);float k=abs(dot(N,normalize(e)));
          gl_FragColor=vec4(c*pow(k,3.)*3.2*(.35+.65*smoothstep(-.6,.6,dot(-N,normalize(vec3(-.6,-.3,0.))))),1.);}`,
      }),
    )
    g.add(air)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1.18, dim(level, 200, 80, 36), 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { c: { value: a }, w: { value: new THREE.Color(color2) } },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        vertexShader:
          'varying vec3 o;void main(){o=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform vec3 c,w;varying vec3 o;float h(float n){return fract(sin(n*78.233)*43758.5453);
          }float n(float x){float i=floor(x),f=fract(x);return mix(h(i),h(i+1.),f*f*(3.-2.*f));}
        void main(){float r=length(o.xz),t=(r-.72)/.46,k=n(r*60.)*.5+n(r*170.)*.35+n(r*420.)*.25;
          float gap=smoothstep(.0,.012,abs(t-.62)-.022);
        float a=smoothstep(0.,.06,t)*smoothstep(1.,.93,t)*gap*(.18+k*.75);vec3 L=normalize(vec3(.62,.34,.7));
          float b=dot(o,L);float sh=length(o-L*b);float s=b<0.?smoothstep(.5,.6,sh):1.;
        gl_FragColor=vec4(mix(c,vec3(.9,.97,1.),.45)*(.12+.8*k)*(.06+.94*s)+w*.5*smoothstep(.012,.0,abs(t-.62))*0.,
          a);}`,
      }),
    )
    ring.renderOrder = 2
    g.add(ring)
    p.list.length = 0
    p.add(
      new THREE.IcosahedronGeometry(1, dim(level, 3, 2, 1)),
      { color: '#6f7f86', rough: 0.9, grain: 1 },
      at(0.86, 0.36, 0.34, 0, 0, 0, 0.065),
    )
    const moon = p.mesh({ rim: color, rimPower: 0.4 })
    g.add(moon)
    g.motion = (t) => {
      moon.rotation.y = t * 0.09
    }
    g.rotation.set(0.32, 0, -0.32)
    return g
  },

  balloon({ color, color2, px, level }) {
    const g = new THREE.Group(),
      p = new Parts(level),
      r = random('balloon'),
      prof = [
        [0.075, -0.3],
        [0.1, -0.26],
        [0.2, -0.13],
        [0.34, 0.05],
        [0.44, 0.22],
        [0.485, 0.4],
        [0.465, 0.57],
        [0.385, 0.73],
        [0.25, 0.85],
        [0.1, 0.905],
        [0, 0.915],
      ]
    const curve = new THREE.CatmullRomCurve3(prof.map((q) => V(q[0], q[1], 0))),
      pts = curve
        .getPoints(dim(level, 60, 36, 14))
        .map((v) => new THREE.Vector2(Math.max(0, v.x), v.y)),
      env = new THREE.LatheGeometry(pts, dim(level, 192, 112, 64)),
      e = env.attributes.position,
      N = 16
    for (let i = 0; i < e.count; i++) {
      const x = e.getX(i),
        z = e.getZ(i),
        a = Math.atan2(z, x),
        f = 1 - 0.055 * Math.abs(Math.cos((a * N) / 2)) ** 6
      e.setX(i, x * f)
      e.setZ(i, z * f)
    }
    env.computeVertexNormals()
    const stripe = new THREE.Color(PEARL),
      cool = new THREE.Color(color)
    const cloth = new THREE.Mesh(
      env,
      new THREE.ShaderMaterial({
        uniforms: { w: { value: stripe }, c: { value: cool } },
        side: THREE.DoubleSide,
        vertexShader: `varying vec3 n,e,o;void main(){vec4 p=modelViewMatrix*vec4(position,1.);o=position;n=normalize(normalMatrix*normal);
          e=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
        fragmentShader: `uniform vec3 w,c;varying vec3 n,e,o;
          void main(){float a=atan(o.z,o.x)*16./6.2831853,g=abs(fract(a)-.5)*2.,id=mod(floor(a),2.);
        float t=clamp((o.y+.3)/1.2,0.,1.),face=abs(dot(normalize(n),normalize(e))),seam=smoothstep(.0,.07,
          1.-g)*.75+.25;
        float inside=exp(-t*2.3)*1.9+.12;vec3 dye=mix(c*.42+w*.06,vec3(.86,.86,.82),id);
          float band=smoothstep(.0,.006,abs(o.y-.40)-.032);dye=mix(vec3(.95,.93,.88)*.9,dye,band);
        float dark=(1.-id)*band;vec3 k=mix(dye*w,c*vec3(.35,.45,.62)*.62,dark)*mix(inside,.35+inside*.5,
          dark)*(.35+.65*face)*seam+dye*c*.10*(1.-t*.3)+c*pow(1.-face,3.5)*.55;gl_FragColor=vec4(k,1.);}`,
      }),
    )
    g.add(cloth)
    // Basket, ropes, burner.
    p.add(
      lathe(
        [
          [0, 0],
          [0.066, 0],
          [0.074, 0.03],
          [0.078, 0.1],
          [0.082, 0.104],
          [0.082, 0.114],
          [0.072, 0.114],
          [0.07, 0.02],
          [0, 0.02],
        ],
        dim(level, 28, 16, 8),
      ),
      { ...WOOD, color: '#6b4c31' },
      at(0, -0.66, 0),
    )
    if (level < 2)
      for (let i = 0; i < 6; i++)
        p.add(
          new THREE.TorusGeometry(
            0.0735 + i * 0.0009,
            0.0022,
            dim(level, 5, 4, 3),
            dim(level, 36, 16, 8),
          ),
          { ...WOOD, color: '#8a6644' },
          at(0, -0.638 + i * 0.015, 0, Math.PI / 2),
        )
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU,
        A = V(Math.cos(a) * 0.076, -0.55, Math.sin(a) * 0.076),
        B = V(Math.cos(a) * 0.082, -0.29, Math.sin(a) * 0.082),
        d = B.clone().sub(A),
        q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())
      p.add(
        cyl(0.0014, 0.0014, d.length(), 4),
        IRON,
        new THREE.Matrix4().compose(A.lerp(B, 0.5), q, V(1, 1, 1)),
      )
    }
    p.add(cyl(0.016, 0.02, 0.03, 14), IRON, at(0, -0.4, 0))
    p.add(
      lathe(
        [
          [0, 0],
          [0.013, 0.012],
          [0.01, 0.04],
          [0, 0.085],
        ],
        14,
      ),
      lit(color2, 5),
      at(0, -0.385, 0),
    )
    if (level < 2)
      for (const a of [0.6, 2.4, 4.3]) {
        p.add(
          new THREE.SphereGeometry(0.017, 10, 8),
          { color: '#7d5a35', rough: 0.95, grain: 1 },
          at(Math.cos(a) * 0.086, -0.6, Math.sin(a) * 0.086, 0, 0, 0, [1, 1.5, 1]),
        )
      }
    g.motion = (t) => {
      g.rotation.z = 0.05 + 0.04 * Math.sin(t * 0.59)
      g.position.y = -0.1 + 0.03 * Math.sin(t * 0.83)
    }
    g.scale.setScalar(1.18)
    g.position.y = -0.1
    g.rotation.z = 0.05
    g.add(
      p.mesh({ lamps: [[0, -0.36, 0, 0.13]], lamp: color2, rim: color, rimPower: 0.35 }),
      warm(color2, 0.85, 0.34, 0, -0.345, 0),
    )
    const dots = []
    for (let i = 0; i < 130; i++) {
      const a = r() * TAU,
        q = 0.3 + r() * 0.7,
        t = r()
      dots.push([
        Math.cos(a) * q,
        -0.95 + 1.9 * t,
        Math.sin(a) * q,
        0.005 + r() * 0.004,
        0.2 + r() * 0.5,
        r() < 0.2 ? 1 : 0,
      ])
    }
    g.add(lights(dots, color, PEARL, px), warm(color2, 0.16, 1.7, 0, 0.15, 0))
    return g
  },
}

export const SHAPES = {
  ...Object.fromEntries(Object.entries(originals).map(([key, build]) => [key, sign(build)])),
  ...MORE,
}

// Projected diameter in physical pixels. A small dead band prevents toggling near either boundary.
export function levelFor(pixels, previous) {
  if (pixels > (previous === 0 ? 176 : 192)) return 0
  if (pixels < (previous === 2 ? 61 : 54)) return 2
  return 1
}
