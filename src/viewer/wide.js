// Surroundings without an edge for the skies sea, stars and planet: water to the horizon and empty
// land at every distance. Both stand in the room, so near and far shift when a visitor moves.
import * as THREE from 'three'
import { PX, UNIT, V, seeded } from './base.js'
import { AIR, SUN } from './wide-art.js'

export const WIDE = Object.keys(SUN)
const LOOK = `
  uniform samplerCube art;
  uniform bool done;
  vec3 look(vec3 d, float level) {
    if (!done) return vec3(.007, .018, .041);
    vec3 a = textureLod(art, d, level).rgb;
    return a * a * 2.;
  }
`
const flat = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const kept = new WeakMap()
// Heights of the swell, one picture that repeats without a seam. Kept for the next room.
export function swell(renderer) {
  let target = kept.get(renderer)
  if (target) return target.texture
  target = new THREE.WebGLRenderTarget(1024, 1024, {
    type: THREE.HalfFloatType,
    format: THREE.RGFormat,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
    anisotropy: 8,
  })
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader: flat,
    fragmentShader: `
      varying vec2 u;
      float h(vec2 p, float m) {
        p = mod(p, m);
        return fract(sin(dot(p, vec2(12.9898, 78.233)) + m) * 43758.5453);
      }
      float n(vec2 p, float m) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(h(i, m), h(i + vec2(1, 0), m), f.x),
          mix(h(i + vec2(0, 1), m), h(i + 1., m), f.x), f.y);
      }
      float waves(vec2 p, float m) {
        float s = 0., a = .5;
        for (int i = 0; i < 7; i++) {
          s += a * n(p * m, m);
          m *= 2.;
          a *= .52;
        }
        return s;
      }
      void main() { gl_FragColor = vec4(waves(u, 6.), waves(u, 16.), 0., 1.); }
    `,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    scene = new THREE.Scene(),
    old = renderer.getRenderTarget(),
    face = renderer.getActiveCubeFace(),
    level = renderer.getActiveMipmapLevel(),
    xr = renderer.xr.enabled
  quad.frustumCulled = false
  scene.add(quad)
  try {
    renderer.xr.enabled = false
    renderer.setRenderTarget(target)
    renderer.render(scene, new THREE.Camera())
  } finally {
    renderer.setRenderTarget(old, face, level)
    renderer.xr.enabled = xr
    quad.geometry.dispose()
    material.dispose()
  }
  kept.set(renderer, target)
  return target.texture
}
// A round sheet, fine in the middle and coarse at the horizon.
function sheet(far, around = 96, rings = 40) {
  const at = [0, 0, 0],
    index = []
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      const d = 12 * Math.pow(far / 12, i / (rings - 1)),
        a = ((j + (i % 2) * 0.5) / around) * Math.PI * 2
      at.push(Math.cos(a) * d, 0, Math.sin(a) * d)
    }
  for (let j = 0; j < around; j++) index.push(0, 1 + ((j + 1) % around), 1 + j)
  for (let i = 0; i < rings - 1; i++)
    for (let j = 0; j < around; j++) {
      const a = 1 + i * around + j,
        b = 1 + i * around + ((j + 1) % around)
      index.push(a, b, a + around, b, b + around, a + around)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  return g
}
// One piece of land: a low top to build on, bare stone below.
// Ten fixed shapes at most. Keep only the CPU arrays, not room meshes,
// materials or GPU buffers. Each room still owns its disposable geometry.
const land = new Map()
function rock(detail, shape, level) {
  const key = [detail, shape, level].join()
  if (!land.has(key)) land.set(key, island(detail, shape, level))
  const { points, normals, index } = land.get(key),
    g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(points, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}
// A corner used to be shaped, lit and uploaded once per triangle. Index it
// before bending it. The closest two vertices are orders of magnitude farther
// apart than this grid, including at the finest detail of 34.
function island(detail, shape, level) {
  const sphere = new THREE.IcosahedronGeometry(1, detail).attributes.position,
    points = new Float32Array(3 * (10 * (detail + 1) ** 2 + 2)),
    p = new THREE.BufferAttribute(points, 3),
    index = new Uint16Array(sphere.count),
    ids = new Map(),
    v = V()
  for (let i = 0; i < sphere.count; i++) {
    const { x, y, z } = v.fromBufferAttribute(sphere, i),
      key = (Math.round(x * 1e4) * 32768 + Math.round(y * 1e4)) * 32768 + Math.round(z * 1e4)
    if (!ids.has(key)) {
      p.setXYZ(ids.size, x, y, z)
      ids.set(key, ids.size)
    }
    index[i] = ids.get(key)
  }
  const bump = (x, y, z, s) =>
    Math.sin(x * 2.1 * s + shape) * Math.cos(z * 2.4 * s + shape * 1.7) +
    Math.sin((x + y) * 3.7 * s + shape * 0.6) * Math.cos((z - y) * 4.3 * s) * 0.5
  for (let i = 0; i < p.count; i++) {
    const { x, y, z } = v.fromBufferAttribute(p, i).normalize(),
      k = 1 + 0.15 * bump(x, y, z, 1) + 0.07 * bump(x, y, z, 2.6) + 0.03 * bump(x, y, z, 6.1)
    if (y > 0) {
      const hills = 0.15 + 0.13 * bump(x, 0, z, 1.5) + 0.07 * Math.abs(bump(x, 0, z, 3.4)),
        top = level
          ? Math.pow(y, 1.6) * 0.1 * (1 + 0.5 * bump(x, 0, z, 1.4))
          : Math.pow(y, 1.25) * Math.max(0.05, hills)
      v.set(x * k, top, z * k)
    } else {
      const taper = 1 - 0.35 * y * y,
        deep = (0.62 + 0.2 * bump(x * 1.3, 0, z * 1.3, 1.9)) * (1 + 0.12 * bump(x, y, z, 5))
      v.set(x * k * taper, -Math.pow(-y, 1.25) * deep, z * k * taper)
    }
    p.setXYZ(i, v.x, v.y, v.z)
  }
  // Give each incident face equal weight, just like the unindexed version.
  const sums = new Float64Array(points.length),
    normals = new Float32Array(points.length),
    a = V(),
    c = V()
  for (let i = 0; i < index.length; i += 3) {
    v.fromBufferAttribute(p, index[i + 1])
    a.fromBufferAttribute(p, index[i]).sub(v)
    c.fromBufferAttribute(p, index[i + 2])
      .sub(v)
      .cross(a)
    c.set(Math.fround(c.x), Math.fround(c.y), Math.fround(c.z)).normalize()
    for (let j = i; j < i + 3; j++) {
      const k = index[j] * 3
      sums[k] += Math.fround(c.x)
      sums[k + 1] += Math.fround(c.y)
      sums[k + 2] += Math.fround(c.z)
    }
  }
  for (let i = 0; i < sums.length; i += 3) v.fromArray(sums, i).normalize().toArray(normals, i)
  return { points, normals, index }
}
export class Wide {
  // sky: the uniforms of the painted cube. r: radius of the room.
  constructor(scene, name, r, sky, few = false) {
    const unit = r / 18,
      water = name !== 'planet'
    Object.assign(this, { name, few, unit, sky, floor: -0.146 * r })
    this.reach = r * 6
    this.level = this.floor - (water ? 0.25 * unit : 0)
    if (water) this.water = this.level
    this.time = { value: 0 }
    this.light = { value: 0 }
    this.still = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    this.group = new THREE.Group()
    scene.add(this.group)
    if (water) this.sea(r)
    this.land()
    this.motes()
  }
  sea(r) {
    const { name, unit, sky } = this
    const m = new THREE.ShaderMaterial({
      defines: { KIND: 4 + WIDE.indexOf(name) },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        art: sky.art,
        done: sky.done,
        hills: sky.hills,
        sun: { value: V(...SUN[name]) },
        time: this.time,
        light: this.light,
        unit: { value: unit },
        size: { value: r },
      },
      vertexShader: `
        varying vec3 w;
        void main() {
          vec4 p = modelMatrix * vec4(position, 1.);
          w = p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: `
        uniform sampler2D hills;
        uniform float time, unit, size, light;
        varying vec3 w;
        ${AIR}${LOOK}
        float wave(vec2 q) {
          float t = time * .010;
          return texture2D(hills, q * .021 + vec2(t, -t * .6)).r * 1.1
            + texture2D(hills, q * .077 + vec2(-t * 1.7, t)).g * .32;
        }
        void main() {
          vec3 E = w - cameraPosition, V = normalize(E), A = air(V);
          vec2 p = w.xz / ${UNIT.toFixed(1)}, e = vec2(.12, 0.);
          float D = length(E) / unit;
          vec2 g = vec2(wave(p + e) - wave(p - e), wave(p + e.yx) - wave(p - e.yx)) * 1.9;
          g /= 1. + length(E) * ${(0.03 / UNIT).toFixed(4)};
          #if KIND == 5
            g *= .16;
          #endif
          vec3 N = normalize(vec3(-g.x, 1., -g.y)), R = reflect(V, N);
          R.y = abs(R.y) + .002;
          float fr = .03 + .97 * pow(1. - max(0., dot(-V, N)), 5.);
          vec3 deep = vec3(.0015, .016, .026)
            + vec3(.0, .030, .036) * pow(max(0., N.y * -V.y), 1.5);
          #if KIND == 5
            vec3 back = look(R, clamp(.2 + D * .006, 0., 2.));
            fr = .30 + .70 * fr;
          #else
            vec3 back = look(R, clamp(1. + D * .02, 0., 4.));
          #endif
          vec3 col = mix(deep, back, clamp(fr * 1.05 + .05, 0., 1.));
          vec2 q = abs(w.xz + g * size * .5) / size;
          col += light * vec3(.34, .57, .72) * exp(-9. * q.x - 2. * q.y) * .6;
          col = mix(col, A, 1. - exp(-D * .0011));
          gl_FragColor = vec4(col, mix(.80, 1., smoothstep(.02, .5, fr)));
        }
      `,
    })
    const sea = new THREE.Mesh(sheet(60000), m)
    sea.position.y = this.level
    sea.renderOrder = -6
    sea.frustumCulled = false
    this.group.add(sea)
  }
  stone(mirror, bare) {
    const { name, unit, sky, level } = this,
      planet = name === 'planet',
      sun = planet
        ? V(-0.72, 0.16, -0.66)
        : name === 'sea'
          ? V(-0.8, 0.4, -0.4)
          : V(-0.42, 0.42, -0.8)
    return new THREE.ShaderMaterial({
      transparent: mirror,
      depthWrite: !mirror,
      side: mirror ? THREE.BackSide : THREE.FrontSide,
      defines: { MIRROR: +mirror, WATER: +!planet },
      uniforms: {
        art: sky.art,
        done: sky.done,
        hills: sky.hills,
        from: { value: sun.normalize() },
        unit: { value: unit },
        level: { value: level },
        haze: { value: planet ? 0.0034 : 0.0022 },
        bare: { value: bare },
      },
      vertexShader: `
        varying vec3 w, n;
        void main() {
          vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.);
          w = p.xyz;
          n = normalize(transpose(inverse(mat3(instanceMatrix))) * normal);
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: `
        varying vec3 w, n;
        uniform vec3 from;
        uniform float unit, level, haze, bare;
        uniform sampler2D hills;
        ${LOOK}
        // Rise along both directions, and the height itself.
        vec3 side(vec2 p, vec2 e) {
          p *= .030;
          e *= .030;
          float h = texture2D(hills, p).r;
          return vec3(vec2(texture2D(hills, p + e).r, texture2D(hills, p + e.yx).r) - h, h * .06) / .06;
        }
        void main() {
          vec3 E = w - cameraPosition, V = normalize(E), N = normalize(n), q = w / unit;
          float D = length(E) / unit, a = 1.;
          #if MIRROR == 1
            if (w.y > level) discard;
            N.y *= -1.;
          #endif
          // Relief from the kept picture, seen from three sides. Its smaller copies calm it far away.
          vec3 k = pow(abs(N), vec3(4.));
          k /= k.x + k.y + k.z;
          vec2 e = vec2(.06, 0.);
          vec3 x = side(q.zy, e), y = side(q.xz, e), z = side(q.xy, e);
          float h = dot(k, vec3(x.z, y.z, z.z));
          vec3 slope = k.x * vec3(0., x.y, x.x) + k.y * vec3(y.x, 0., y.y) + k.z * vec3(z.xy, 0.);
          float plain = smoothstep(.80, .97, N.y);
          // Rain stays in the hollows of the top and shows the sky.
          float pool = bare * plain * smoothstep(.485, .435, h);
          N = normalize(mix(N - slope * .55, vec3(0., 1., 0.), pool));
          float top = smoothstep(.62, .92, N.y) * (1. - bare * .7), li = max(0., dot(N, from));
          float rim = pow(1. - max(0., dot(N, -V)), 3.), up = (w.y - level) / unit;
          float grain = smoothstep(.30, .72, h);
          #if WATER == 1
            float wet = smoothstep(.22, .02, up + (h - .5) * .2);
          #else
            float wet = 0.;
          #endif
          vec3 stone = mix(vec3(.030, .042, .050), vec3(.120, .142, .152), grain);
          vec3 moss = mix(vec3(.014, .044, .046), vec3(.050, .110, .104), grain);
          vec3 sky = vec3(.10, .20, .28) * (.5 + .5 * N.y) + .03;
          vec3 c = mix(stone, moss, top * .85) * (1. - .5 * wet) * (1. - .8 * pool)
            * (li * vec3(1.05, 1.55, 1.75) + sky) + vec3(.04, .14, .18) * rim * (.15 + li) * (1. - top);
          float mirror = max((.02 + .5 * rim) * (.10 + .90 * wet), pool * (.10 + .80 * rim));
          c += look(reflect(V, N), mix(3., 1., pool)) * mirror;
          c = mix(c, look(V, 3.5), 1. - exp(-D * haze));
          #if MIRROR == 1
            a = (.30 + .70 * pow(1. - abs(V.y), 5.)) * .8 * exp(-(level - w.y) / unit * .10);
          #endif
          gl_FragColor = vec4(c, a);
        }
      `,
    })
  }
  // Room for whatever somebody wants to build, from the next island to the horizon.
  land() {
    const { name, few, unit, level } = this,
      planet = name === 'planet',
      r = seeded('land/' + name),
      o = new THREE.Object3D(),
      count = (planet ? 64 : name === 'sea' ? 46 : 120) * (few ? 0.6 : 1),
      near = [],
      away = []
    const put = (list, detail, shape, bare, plain) => {
      const g = rock(detail, shape, plain)
      for (const mirror of planet ? [false] : [false, true]) {
        const m = new THREE.InstancedMesh(g, this.stone(mirror, bare), list.length)
        list.forEach(([x, y, z, wide, high, deep, turn], i) => {
          o.position.set(x * unit, level + (mirror ? -y : y) * unit, z * unit)
          o.rotation.set(0, turn, 0)
          o.scale.set(wide * unit, (mirror ? -high : high) * unit, deep * unit)
          o.updateMatrix()
          m.setMatrixAt(i, o.matrix)
        })
        m.frustumCulled = false
        m.renderOrder = mirror ? -5 : 0
        this.group.add(m)
      }
    }
    for (let i = 0; i < count; i++) {
      const k = Math.pow((i + r()) / count, 0.85),
        d = (planet ? 30 : name === 'sea' ? 34 : 20) * Math.exp(k * (planet ? 3.6 : 4.1)),
        a = i * 2.39996 + r() * 0.9,
        s = (1.4 + r() * r() * 5.2) * Math.pow(d / 20, planet ? 0.5 : 0.62),
        turn = r() * 6.3,
        wide = 0.7 + r() * 0.7,
        rise = r()
      // Nothing between the entrance and the middle.
      if (d < 34 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a)) - Math.PI / 2) < 0.75) continue
      const y = planet ? (rise - 0.72) * d * 0.34 : -0.012 * s
      ;(d < 60 ? near : away).push([Math.cos(a) * d, y, Math.sin(a) * d, s * wide, s, s, turn])
    }
    put(near, few ? 14 : 26, 1.7, 0, planet)
    put(away, few ? 7 : 11, 1.7, 0, planet)
    // The place itself stands on the largest one.
    put(
      [[0, planet ? -0.4 : 0, 0, 7.6, planet ? 4.2 : 2.1, 6.8, 0.5]],
      few ? 20 : 34,
      3.1,
      0.6,
      true,
    )
  }
  // Small lights, from arm's length to the horizon.
  motes() {
    const { name, few, unit, floor } = this,
      r = seeded('motes/' + name),
      at = [],
      big = [],
      tint = [],
      cool = new THREE.Color('#9fe4f4'),
      warm = new THREE.Color('#ffd9a8')
    for (let i = 0; i < (few ? 350 : 900); i++) {
      const d = 9 * unit * Math.exp(r() * 5.6),
        a = r() * Math.PI * 2,
        side = name === 'planet' && r() < 0.5 ? -1 : 1,
        h = side * Math.pow(r(), 2.4) * Math.min(d * 0.32, 260 * unit) + 0.3 * unit,
        c = r() < 0.14 ? warm : cool,
        b = 0.25 + 0.75 * r()
      at.push(Math.cos(a) * d, floor + h, Math.sin(a) * d)
      big.push(0.55 + r() * 1.1)
      tint.push(c.r * b, c.g * b, c.b * b)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    g.setAttribute('big', new THREE.Float32BufferAttribute(big, 1))
    g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3))
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { px: PX, time: this.time },
      vertexShader: `
        attribute float big;
        attribute vec3 tint;
        varying vec3 c;
        uniform float px, time;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.);
          float s = big * px * .9 / -p.z;
          c = tint * (.75 + .25 * sin(time * .8 + position.x)) * min(1., .22 + s * s * .4);
          gl_PointSize = clamp(s, 2.2, 9.);
          gl_Position = projectionMatrix * p;
        }
      `,
      fragmentShader: `
        varying vec3 c;
        void main() {
          float d = length(gl_PointCoord - .5) * 2.;
          gl_FragColor = vec4(c * exp(-d * d * 5.) * (1. - smoothstep(.8, 1., d)), 1.);
        }
      `,
    })
    const points = new THREE.Points(g, m)
    points.frustumCulled = false
    this.group.add(points)
  }
  update(dt) {
    if (!this.still) this.time.value += dt
  }
}
