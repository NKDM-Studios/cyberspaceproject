// The virtual capitals in the earth view: small cities of light that stand on the ground where the
// real capital lies. Streets, a river and a glow lie flat on the land; towers of dark glass rise
// from them, the nearest cities in fine detail. Warm light marks countries where a real node
// stands.
import * as THREE from 'three'
import { V, TAU, seeded } from './base.js'
import { HULL } from './plan.js'
import { onEarth, TOP } from './earth.js'
import { sites } from './capital-sites.js'

const clamp = THREE.MathUtils.clamp,
  UP = V(0, 1, 0),
  FINE = 14, // How many cities are drawn finely, and from which distance in radii.
  CLOSE = 34,
  BLOCK = 0.042,
  river = (x) => 0.13 * Math.sin(x * 3.1 + 0.6) + 0.05 * Math.sin(x * 7.3) - 0.06

// Towers of one city with radius 1, on a street grid and highest in the middle. The height is
// drawn anew for every city in the shader.
function towers(fine) {
  const rnd = seeded(fine ? 71 : 29),
    position = [],
    house = [],
    wall = [],
    many = fine ? 640 : 40,
    tall = fine ? 70 : 12,
    step = fine ? BLOCK : BLOCK * 2.4,
    taken = new Set(),
    faces = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]
  // One box from the height share low to high, half as wide as w and as deep as d.
  const box = (x, z, w, d, low, high, far, id) => {
    const put = (px, py, pz, along, face) => {
      position.push(x + px * w, py, z + pz * d)
      house.push(far, id)
      wall.push(along, face)
    }
    faces.forEach(([nx, nz], i) => {
      const c = (s, y) => put(nx - nz * s, y, nz + nx * s, s * (nx ? d : w), i / 4)
      for (const [s, y] of [
        [-1, low],
        [-1, high],
        [1, high],
        [-1, low],
        [1, high],
        [1, low],
      ])
        c(s, y)
    })
    for (const [px, pz] of [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [1, -1],
    ])
      put(px, high, pz, 0, -1)
  }
  for (let n = 0, tries = 0; n < many && tries < 20000; tries++) {
    const core = n < tall,
      r = core ? Math.pow(rnd(), 0.8) * 0.3 : Math.sqrt(rnd()) * 0.76,
      a = rnd() * TAU,
      x = (Math.round((Math.cos(a) * r) / step) + 0.5) * step,
      z = (Math.round((Math.sin(a) * r) / step) + 0.5) * step,
      key = x.toFixed(3) + z.toFixed(3)
    if (taken.has(key) || Math.abs(z - river(x)) < 0.036) continue
    if (!core && rnd() < r * 0.9) continue // Looser towards the edge.
    taken.add(key)
    n++
    const far = Math.hypot(x, z),
      wide = BLOCK * (core ? 0.17 + 0.12 * rnd() : (fine ? 0.24 : 0.5) + 0.17 * rnd()),
      deep = BLOCK * (core ? 0.17 + 0.12 * rnd() : (fine ? 0.24 : 0.5) + 0.17 * rnd()),
      id = rnd() * 0.5 + (core ? 0.5 : 0)
    if (!core || !fine) box(x, z, wide, deep, 0, 1, far, id)
    else {
      // Slim and stepped, with a mast of light on top.
      box(x, z, wide, deep, 0, 0.62 + 0.2 * rnd(), far, id)
      box(x, z, wide * 0.68, deep * 0.68, 0, 0.93, far, id)
      if (n % 3 === 0) box(x, z, 0.0009, 0.0009, 0.93, 1.14, far, id)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('house', new THREE.Float32BufferAttribute(house, 2))
  g.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 2))
  return g
}
// The ground of a city: a disc that follows the curve of the globe.
function ground() {
  const g = new THREE.RingGeometry(0.0001, 1, 40, 8)
  g.rotateX(-Math.PI / 2)
  return g
}
const HASH = `
  float h1(float n) { return fract(sin(n * 91.345 + 4.7) * 47453.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`
const TINT = 'vec3 tint = mix(vec3(0.50, 0.80, 1.0), vec3(1.0, 0.62, 0.28), vCity.y);'
const TOWER = {
  vertexShader: `
    attribute vec2 house;
    attribute vec2 wall;
    attribute vec2 city;
    uniform float k;
    varying vec2 vCity;
    varying vec3 vWall;
    varying float vHigh;
    varying float vTop;
    ${HASH}
    void main() {
// Identities above a half are the towers of the middle, the others low quarters.
      float own = h1(house.y + city.x), far = house.x, core = step(0.5, house.y);
      float high = mix(0.006 + 0.026 * own * own + 0.018 * exp(-far * far * 12.0),
        0.07 + 0.40 * exp(-far * far * 17.0) * (0.30 + 0.70 * own), core);
      vCity = city;
      vWall = vec3(wall, house.y);
      vHigh = high;
      vec3 p = vec3(position.x, position.y * high * k, position.z);
      vWall.x += 3.0 * wall.y;
      float r = length(instanceMatrix[0].xyz);
      p.y -= dot(p.xz, p.xz) * r / ${(2 * TOP).toFixed(1)} + 0.004;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      vHigh = position.y * high;
      vTop = core * position.y;
    }
  `,
  fragmentShader: `
    uniform float light;
    varying vec2 vCity;
    varying vec3 vWall;
    varying float vHigh;
    varying float vTop;
    ${HASH}
    void main() {
      ${TINT}
float base = exp(-vHigh * 46.0), side = pow(0.5 + 0.5 * cos((vWall.y + 0.12) * 6.2832), 2.0);
      vec3 c = mix(vec3(0.003, 0.011, 0.024), vec3(0.012, 0.042, 0.072), side) + tint * base * (0.035 + 0.10 * step(0.5, vWall.z));
      if (vWall.y < -0.5) c = mix(vec3(0.007, 0.024, 0.042), tint * 0.5, step(0.9, vTop));
      else {
        // Lit floors; where they are finer than a pixel only their mean remains.
        vec2 q = vec2(vWall.x * 210.0, vHigh * 190.0), w = fwidth(q), i = floor(q),
          f = abs(fract(q) - 0.5);
        float on = step(0.66, h2(vec2(floor(i.x * 0.34), i.y) + vWall.z * 97.0 + vCity.x));
        float pane = on * step(f.x, 0.36) * step(f.y, 0.24) * (0.4 + 0.6 * h2(i + 3.0));
        float mean = 0.045 * (0.4 + 1.2 * h1(vWall.z));
        c += tint * mix(pane, mean, clamp(max(w.x, w.y) * 2.4 - 0.5, 0.0, 1.0)) * 0.9;
        c += tint * step(0.935, vTop) * 0.8;
      }
      gl_FragColor = vec4(clamp(c * light, 0.0, 1.6), 1.0);
    }
  `,
}
const LAND = {
  vertexShader: `
    attribute vec2 city;
    varying vec2 vCity;
    varying vec2 vP;
    void main() {
      vCity = city;
      vP = position.xz;
      vec3 p = position;
      p.y -= dot(p.xz, p.xz) * length(instanceMatrix[0].xyz) / ${(2 * TOP).toFixed(1)};
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    }
  `,
  fragmentShader: `
    uniform float k;
    varying vec2 vCity;
    varying vec2 vP;
    ${HASH}
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y);
    }
    // A line every s units, w wide; its mean where it is finer than a pixel.
    float road(float x, float s, float w) {
      float p = fwidth(x), f = abs(fract(x / s - 0.5) - 0.5) * s;
      return mix(1.0 - smoothstep(w, w + max(p, 1e-4), f), 2.0 * w / s, clamp(p / s * 2.4 - 0.2, 0.0, 1.0));
    }
    void main() {
      ${TINT}
      float r = length(vP), a = atan(vP.y, vP.x + 1e-5);
      float rough = noise(vP * 5.0 + vCity.x * 31.0) * 0.6 + noise(vP * 13.0 + vCity.x * 7.0) * 0.4;
      float town = smoothstep(0.02, 0.42, 1.0 - r - rough * 0.62);
      float water = abs(vP.y - (0.13 * sin(vP.x * 3.1 + 0.6) + 0.05 * sin(vP.x * 7.3) - 0.06));
      float bank = smoothstep(0.012, 0.020, water);
      float lamps = 0.55 + 0.75 * h2(floor(vP * 90.0));
      float streets = max(road(vP.x, ${BLOCK}, 0.0022), road(vP.y, ${BLOCK}, 0.0022)) * lamps;
      float px = fwidth(r) + 1e-4;
      float ring = 0.0;
      for (int i = 0; i < 3; i++)
        ring += 1.0 - smoothstep(0.004, 0.004 + px, abs(r - 0.24 - 0.22 * float(i)));
      float spoke = 1.0 - smoothstep(0.004, 0.004 + px, abs(sin(a * 4.0 + vCity.x * 6.0)) * r * 0.25);
      spoke *= smoothstep(0.86, 0.3, r);
      float core = exp(-r * r * 13.0), halo = exp(-r * r * 4.2) * smoothstep(1.0, 0.7, r);
      vec3 c = tint * (streets * town * bank * (0.22 + 0.75 * core)
        + max(ring * town, spoke) * (0.16 + 0.42 * core) * bank + core * core * 0.55 + core * 0.16 + halo * 0.05);
      gl_FragColor = vec4(clamp(c, 0.0, 1.6) * k, 1.0);
    }
  `,
}

export class TownModels {
  constructor(scene, space, phone) {
    Object.assign(this, { scene, space, phone, list: null, k: 0, wait: 0, shown: 0 })
  }
  // Large countries first. A city that would touch one already placed is left out; its country
  // still opens with a click on the land.
  place() {
    this.list = []
    for (const s of [...this.space.states.values()].sort((a, b) => b.r - a.r)) {
      if (!/^[A-Z]{2}$/.test(s.id)) continue
      const r = clamp(s.r * 0.3, 46, 280),
        site = sites.get(s.id),
        here = site && this.space.earth.countryAt(...site),
        up = here ? onEarth(...site, 1) : s.at.clone().normalize(),
        at = up.clone().multiplyScalar(TOP + 5)
      if (this.list.some((o) => o.at.distanceTo(at) < (o.r + r) * 0.8)) continue
      const seed = (s.id.charCodeAt(0) * 31 + s.id.charCodeAt(1) * 17) % 97
      const turn = new THREE.Quaternion()
        .setFromUnitVectors(UP, up)
        .multiply(new THREE.Quaternion().setFromAxisAngle(UP, seed * 1.7))
      this.list.push({
        s,
        r,
        at,
        up,
        seed: seed / 97,
        matrix: new THREE.Matrix4().compose(at, turn, V(r, r, r)),
      })
    }
    this.uniforms = { k: { value: 0 }, light: { value: 1 } }
    const { uniforms } = this,
      tower = new THREE.ShaderMaterial({ ...TOWER, uniforms, side: THREE.DoubleSide }),
      land = new THREE.ShaderMaterial({
        ...LAND,
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      all = this.list.length
    this.meshes = [
      [towers(true), tower, FINE],
      [towers(false), tower, all],
      [ground(), land, all],
    ].map(([geometry, material, many]) => {
      geometry.setAttribute(
        'city',
        new THREE.InstancedBufferAttribute(new Float32Array(many * 2), 2),
      )
      const m = new THREE.InstancedMesh(geometry, material, many)
      m.name = 'TownModels'
      m.frustumCulled = false
      m.renderOrder = 4
      m.count = 0
      this.scene.add(m)
      return m
    })
  }
  // Which models are drawn, and how. A capital that is open hides the models around it.
  sort(eye, open, level) {
    const lives = new Set(
        [...this.space.real]
          .filter((n) => n.region)
          .map((n) => this.space.earth.countryAt(...n.region)?.code),
      ),
      globe = 11800 * 11800,
      seen = []
    for (const o of this.list) {
      if (open && o.at.distanceTo(open) < HULL * 1.25 + o.r) continue
      // Beyond the horizon of the globe.
      if (
        o.at.dot(eye) <
        globe -
          Math.sqrt(Math.max(0, o.at.lengthSq() - globe) * Math.max(0, eye.lengthSq() - globe))
      )
        continue
      o.d = o.at.distanceTo(eye)
      seen.push(o)
    }
    seen.sort((a, b) => a.d - b.d)
    const many = this.phone || level > 1 ? 0 : FINE,
      near = seen.filter((o, i) => i < many && o.d < o.r * CLOSE).length
    for (const [m, part] of [
      [this.meshes[0], seen.slice(0, near)],
      [this.meshes[1], seen.slice(near)],
      [this.meshes[2], seen],
    ]) {
      part.forEach((o, i) => {
        m.setMatrixAt(i, o.matrix)
        m.geometry.attributes.city.setXY(i, o.seed, lives.has(o.s.id) ? 1 : 0)
      })
      m.count = part.length
      m.instanceMatrix.needsUpdate = true
      m.geometry.attributes.city.needsUpdate = true
    }
    this.visible = seen
    this.shown = seen.length
  }
  // on: chosen in the settings; open: centre of the open capital or null.
  update(dt, eye, on, open, level) {
    const { space } = this,
      want = on && space.order === 'earth' && space.earth.k > 0.5 && space.states ? 1 : 0
    if (!want && this.k <= 0) return
    if (!this.list) this.place()
    this.k = clamp(
      this.k + Math.sign(want - this.k) * Math.min(Math.abs(want - this.k), dt * 1.6),
      0,
      1,
    )
    this.uniforms.k.value = this.k
    for (const m of this.meshes) m.visible = this.k > 0
    this.wait -= dt
    if (this.wait <= 0 || open !== this.open) {
      this.wait = 0.25
      this.open = open
      this.sort(eye, open, level)
    }
  }
  // The model a ray meets first: { s, distance } or null.
  pick(ray) {
    if (this.k < 0.5) return null
    const p = V()
    for (const o of this.visible ?? []) {
      const along = p.copy(o.at).sub(ray.origin).dot(ray.direction)
      if (along > 0 && ray.distanceSqToPoint(o.at) < o.r * o.r * 1.1)
        return { s: o.s, distance: along }
    }
    return null
  }
}
