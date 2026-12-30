// The moon shares its crater field with the ground under the pointer. In flight, a curved
// patch replaces the sphere. Its grid tightens towards the eye while the rock stays fixed.
import * as THREE from 'three'
import { DAY, V, seeded } from './base.js'

export const MOON_R = 2500
const TAU = Math.PI * 2,
  clamp = (x, a, b) => Math.min(b, Math.max(a, x))
// Dark plains: a few slow waves folded into each other.
function plain(x, y, z) {
  const a = x * 1.7 + 1.2 * Math.sin(y * 2.3 + 1.1) + 0.35 * Math.sin(z * 7.1 + x * 3),
    b = y * 1.9 + 1.2 * Math.sin(z * 2.6 + 4.2) + 0.35 * Math.sin(x * 6.3 + 2),
    c = z * 1.8 + 1.2 * Math.sin(x * 2.4 + 2.6) + 0.3 * Math.sin(y * 8.2)
  const w = Math.sin(a) * Math.sin(b + 0.7) + Math.sin(b * 1.2) * Math.sin(c + 2.1),
    t = clamp((w - 0.1) / 0.55, 0, 1)
  return t * t * (3 - 2 * t)
}
// Replay the same impacts on approach. The small height texture then belongs entirely
// to the close view. Even an impact that spans a pole can be interrupted between rows.
function* impacts(width, rim) {
  const height = width / 2,
    up = new Float32Array(width * height),
    cos = new Float64Array(width),
    sin = new Float64Array(width),
    r = seeded('moon')
  for (let i = 0; i < width; i++) {
    const a = ((i + 0.5) / width) * TAU
    cos[i] = Math.cos(a)
    sin[i] = Math.sin(a)
  }
  for (let i = 0; i < 1500; i++) {
    yield
    const size = 0.008 + 0.15 * r() ** 9 + 0.03 * r() ** 3,
      y = r() * 2 - 1,
      lon = r() * TAU,
      lat = Math.asin(y),
      s = Math.cos(lat),
      cx = Math.cos(lon) * s,
      cz = Math.sin(lon) * s,
      old = r(), // An old crater is flat and has lost its rim.
      deep = size * 0.16 * (1 - 0.75 * old),
      far = size * 1.7,
      top = Math.max(0, Math.floor(((lat - far) / Math.PI + 0.5) * height)),
      end = Math.min(height - 1, Math.ceil(((lat + far) / Math.PI + 0.5) * height)),
      least = Math.cos(far)
    for (let j = top; j <= end; j++) {
      if ((j - top) % 4 === 3) yield
      const b = ((j + 0.5) / height - 0.5) * Math.PI,
        cb = Math.cos(b),
        sb = Math.sin(b),
        half = Math.min(width / 2, Math.ceil((far / Math.max(cb, 0.02) / TAU) * width)),
        mid = Math.floor((lon / TAU) * width)
      for (let k = -half; k < half; k++) {
        const col = (((mid + k) % width) + width) % width,
          dot = cos[col] * cb * cx + sb * y + sin[col] * cb * cz
        if (dot < least) continue
        const d = Math.acos(Math.min(1, dot)) / size,
          edge = Math.exp(-(((d - 1) / 0.16) ** 2)),
          at = j * width + col
        up[at] += deep * ((d < 1 ? 0.9 * (d ** 4 - 1) : 0) + 0.45 * edge)
        if (rim) rim[at] = Math.max(rim[at], edge * (1 - old) * clamp(size / 0.05, 0.25, 1))
      }
    }
  }
  return up
}

// Slope to the east and north, brightness and crater rim.
function* surface(width) {
  const height = width / 2,
    rim = new Float32Array(width * height),
    up = yield* impacts(width, rim)
  const px = new Uint8Array(width * height * 4),
    step = TAU / width
  for (let j = 0; j < height; j++) {
    yield
    const b = ((j + 0.5) / height - 0.5) * Math.PI,
      cb = Math.cos(b),
      sb = Math.sin(b),
      above = Math.min(height - 1, j + 1) * width,
      below = Math.max(0, j - 1) * width
    for (let i = 0; i < width; i++) {
      const at = j * width + i,
        a = ((i + 0.5) / width) * TAU,
        east = up[j * width + ((i + 1) % width)] - up[j * width + ((i + width - 1) % width)],
        north = up[above + i] - up[below + i]
      px[at * 4] = 127.5 + 127 * clamp(east / (2 * step * Math.max(cb, 0.05)), -1, 1)
      px[at * 4 + 1] = 127.5 + 127 * clamp(north / (2 * step), -1, 1)
      px[at * 4 + 2] =
        255 *
        (1 - 0.55 * plain(Math.cos(a) * cb, sb, Math.sin(a) * cb)) *
        (up[at] < -0.004 ? 0.88 : 1)
      px[at * 4 + 3] = 255 * rim[at]
    }
  }
  const t = new THREE.DataTexture(px, width, height, THREE.RGBAFormat)
  t.wrapS = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

// A single byte per texel, in world units. The CPU and vertex shader both interpolate
// between pixel centres, wrapping longitude only.
function* heights() {
  const width = 1024,
    height = width / 2,
    up = yield* impacts(width),
    pixels = new Uint8Array(up.length)
  let peak = 0
  for (let j = 0; j < height; j++) {
    if (j % 8 === 0) yield
    for (let i = j * width; i < (j + 1) * width; i++) {
      pixels[i] = clamp(Math.round(up[i] * MOON_R) + 128, 0, 255)
      peak = Math.max(peak, pixels[i] - 128)
    }
  }
  // All longitudes converge at each pole. Average the two end rows so that
  // even a ray straight down the axis gets one well-defined height.
  for (const start of [0, pixels.length - width]) {
    let sum = 0
    for (let i = 0; i < width; i++) sum += pixels[start + i]
    pixels.fill(Math.round(sum / width), start, start + width)
  }
  const map = new THREE.DataTexture(pixels, width, height, THREE.RedFormat)
  map.wrapS = THREE.RepeatWrapping
  map.userData.peak = peak
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

// Small impacts below the spacing of the grid. A seamless patch supplies slopes
// at several scales. Mipmaps filter them out at a grazing angle.
function* dust() {
  const n = 512,
    field = new Float32Array(n * n),
    px = new Uint8Array(n * n * 4),
    random = seeded('moon dust'),
    index = (x, y) => (y & (n - 1)) * n + (x & (n - 1))
  // Subdivide the same field in place. Perturb each new midpoint a little
  // less than its parents. Wrapping neighbours keeps the edges continuous.
  for (let step = 32; step >= 1; step /= 2) {
    const strength = 0.24 * Math.sqrt(step)
    for (let y = 0; y < n; y += step) {
      yield
      for (let x = 0; x < n; x += step) {
        const a = x & step,
          b = y & step
        if (!a && !b) continue
        const base =
          (field[index(x - a, y - b)] +
            field[index(x + a, y - b)] +
            field[index(x - a, y + b)] +
            field[index(x + a, y + b)]) /
          4
        field[index(x, y)] = base + (random() - 0.5) * strength
      }
    }
  }
  for (let i = 0; i < 530; i++) {
    if (i % 8 === 0) yield
    const x = n * random(),
      y = n * random(),
      radius = 2 + 24 * random() ** 10,
      reach = radius * 1.6,
      depth = radius * (0.04 + 0.1 * random())
    for (let b = Math.floor(y - reach); b <= y + reach; b++) {
      for (let a = Math.floor(x - reach); a <= x + reach; a++) {
        const d = ((a - x) ** 2 + (b - y) ** 2) / (radius * radius)
        if (d > 2.56) continue
        field[index(a, b)] += depth * (Math.min(0, d * d - 1) + 0.45 * Math.exp(-10 * (d - 1) ** 2))
      }
    }
  }
  for (let y = 0; y < n; y++) {
    yield
    for (let x = 0; x < n; x++) {
      const i = index(x, y)
      px[i * 4] = clamp(127 + 84 * (field[index(x + 1, y)] - field[index(x - 1, y)]), 0, 255)
      px[i * 4 + 1] = clamp(127 + 84 * (field[index(x, y + 1)] - field[index(x, y - 1)]), 0, 255)
      px[i * 4 + 2] = clamp(127 + 54 * field[i] + 48 * (random() - 0.5), 0, 255)
      px[i * 4 + 3] = 255
    }
  }
  const map = new THREE.DataTexture(px, n, n)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

// Nested rings in a unit disc. The vertex shader projects them onto the sphere
// beyond the horizon, so there is no border to stitch and no second draw call.
function* cap(level) {
  const sectors = [192, 144, 96][level],
    rings = [106, 75, 50][level],
    xy = new Float32Array((1 + rings * sectors) * 3),
    indices = new Uint16Array((rings * 2 - 1) * sectors * 3)
  let k = 0
  for (let j = 0; j < rings; j++) {
    yield
    const t = (j + 1) / rings,
      radius = t * (0.55 + 0.45 * t),
      start = 1 + j * sectors
    for (let i = 0; i < sectors; i++) {
      const a = start + i,
        b = start + ((i + 1) % sectors)
      xy[a * 3] = radius * Math.cos((TAU * i) / sectors)
      xy[a * 3 + 1] = radius * Math.sin((TAU * i) / sectors)
      indices[k++] = j ? a - sectors : 0
      indices[k++] = a
      indices[k++] = b
      if (j) {
        indices[k++] = a - sectors
        indices[k++] = b
        indices[k++] = b - sectors
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(xy, 3))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))
  geo.boundingSphere = new THREE.Sphere(V(), MOON_R + 128)
  return geo
}
const VERTEX = `
  uniform sampler2D hills;
  uniform float extent, relief;
  varying vec3 vP, vV;
  void main() {
    vec4 at;
    if (extent > 0.0) {
      vec2 q = extent * position.xy;
      float r2 = dot(q, q);
      vP = mat3(modelMatrix) * (vec3(2.0 * q, 1.0 - r2) / (1.0 + r2));
      float lon = abs(vP.y) >= 1.0 ? 0.0 : atan(vP.z, vP.x);
      vec2 uv = vec2(lon / 6.2831853, asin(clamp(vP.y, -1.0, 1.0)) / 3.1415927 + 0.5);
      float h = textureLod(hills, uv, 0.0).r * 255.0 - 128.0;
      at = vec4(modelMatrix[3].xyz + vP * (${MOON_R}.0 + relief * h), 1.0);
    } else {
      vP = normalize(position);
      at = modelMatrix * vec4(position, 1.0);
    }
    vV = cameraPosition - at.xyz;
    gl_Position = projectionMatrix * viewMatrix * at;
  }
`
const FRAGMENT = `
  uniform sampler2D map, grain;
  uniform float relief;
  uniform vec3 sun;
  uniform float k, day;
  varying vec3 vP, vV;
  float line(float x, float f, float w) {
    float d = abs(fract(x - 0.5) - 0.5);
    return (1.0 - smoothstep(w * f, (w + 1.2) * f, d)) * clamp(0.35 / max(f, 0.0001), 0.0, 1.0);
  }
  void main() {
    vec3 p = normalize(vP), v = normalize(vV);
    float lat = asin(clamp(p.y, -1.0, 1.0)), lon = abs(p.y) >= 1.0 ? 0.0 : atan(p.z, p.x);
    // The seam at 180 degrees must not pick the smallest picture.
    vec2 uv = vec2(lon / 6.2831853, lat / 3.1415927 + 0.5), dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5);
    dy.x -= floor(dy.x + 0.5);
    vec4 s = textureGrad(map, uv, dx, dy);
    vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(0.00001, 0.0, 0.0)), north = cross(p, east);
    if (north.y < 0.0) north = -north;
    vec2 slope = (s.rg - 0.498) * 2.0 * smoothstep(0.0, 0.25, 1.0 - abs(p.y));
    // Both the grid of light and the fine structure use directions on the displaced
    // surface. Mix three planes near a pole to avoid pinching the small craters.
    if (relief > 0.0) {
      vec3 q = p * 7.5;
      vec3 weights = p * p;
      weights *= weights;
      weights /= dot(weights, vec3(1.0));
      vec3 a = texture2D(grain, q.yz + 0.28 * q.x).rgb - 0.498;
      vec3 b = texture2D(grain, q.zx + 0.28 * q.y).rgb - 0.498;
      vec3 c = texture2D(grain, q.xy + 0.28 * q.z).rgb - 0.498;
      vec3 tilt = weights.x * vec3(0.0, a.rg) + weights.y * vec3(b.g, 0.0, b.r)
                + weights.z * vec3(c.rg, 0.0);
      float rock = dot(weights, vec3(a.b, b.b, c.b));
      slope += relief * vec2(dot(east, tilt), dot(north, tilt)) * 1.18;
      s.b *= 1.0 + relief * 0.52 * rock;
      s.a += relief * max(0.0, rock) * 0.65;
    }
    vec3 n = normalize(p - east * slope.x - north * slope.y);
    float light = max(0.0, dot(n, sun)), edge = pow(1.0 - max(0.0, dot(p, v)), 3.0);
    float net = line(uv.y * 12.0, 12.0 * (abs(dx.y) + abs(dy.y)), 0.2);
    net = max(net, line(uv.x * 24.0, 24.0 * (abs(dx.x) + abs(dy.x)), 0.2) * step(abs(lat), 1.31));
    net *= mix(1.0, 0.25, smoothstep(0.003, 0.01, fwidth(p.y)));
    vec3 c = mix(vec3(0.035, 0.065, 0.095), vec3(0.5, 0.6, 0.65), light) * s.b;
    c += vec3(0.05, 0.09, 0.12) * max(0.0, dot(n, v)) * s.b;
    c += vec3(0.32, 0.72, 0.84) * (net * (0.13 + relief * 0.24) + s.a * 0.1 + edge * 0.35);
    // Cool reflected light keeps the unlit face legible without a second sun.
    c += relief * vec3(0.08, 0.14, 0.18) * (1.0 - light) * (0.25 + dot(n - p, sun) * 0.85) * s.b;
    c *= mix(vec3(1.0), vec3(0.33, 0.44, 0.54), relief);
    gl_FragColor = vec4(mix(c, c * 0.8 + 0.12 - 0.085 * relief, day), k);
  }
`

function* closeView(level, existing) {
  const hills = existing?.hills ?? (yield* heights()),
    grain = existing?.grain ?? (yield* dust()),
    grid = yield* cap(level)
  return { level, hills, grain, grid }
}

// Keep a margin for the renderer. Yield at least once between building the
// picture and starting the close view, even on a direct jump to the surface.
function advance(work, budget) {
  const end = performance.now() + budget
  do {
    const step = work.next()
    if (step.done) return step.value
  } while (performance.now() < end)
}

const smooth = THREE.MathUtils.smoothstep
export class Moon {
  constructor(scene) {
    this.group = new THREE.Group()
    this.group.name = 'Moon'
    this.group.visible = false
    scene.add(this.group)
    this.shown = 0
    this.outer = MOON_R
    this.axis = V(0, 0, 1)
    this.direction = V()
    this.turn = new THREE.Quaternion()
    this.ray = new THREE.Ray()
    this.offset = V()
    this.sample = V()
    this.uniforms = {
      sun: { value: V(0, 1, 0) },
      k: { value: 0 },
      day: DAY,
      extent: { value: 0 },
      relief: { value: 0 },
      hills: { value: null },
      grain: { value: null },
      map: { value: null },
    }
  }
  build(picture) {
    this.uniforms.map.value = picture
    this.sphere = new THREE.SphereGeometry(MOON_R, 96, 48)
    this.mesh = new THREE.Mesh(
      this.sphere,
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    )
    this.group.add(this.mesh)
  }
  leave() {
    this.detailWork = null
    if (!this.detail) return
    this.mesh.geometry = this.sphere
    this.mesh.quaternion.identity()
    this.outer = MOON_R
    this.axis.set(0, 0, 1)
    this.detail.grid.dispose()
    this.detail.hills.dispose()
    this.detail.grain.dispose()
    this.detail = null
    const u = this.uniforms
    u.hills.value = u.grain.value = null
    u.extent.value = u.relief.value = 0
  }
  update(k, dt, time, camera, sun, level = 0) {
    if (k <= 0.01 || !this.mesh) {
      this.shown = 0
      this.group.visible = false
      this.leave()
      if (k > 0 && !this.mesh) {
        this.work ??= surface(level < 2 ? 2048 : 1024)
        const picture = advance(this.work, 3.8)
        if (picture) {
          this.work = null
          this.build(picture)
        }
      }
      return
    }
    const u = this.uniforms
    this.group.visible = true
    this.shown = Math.min(k, this.shown + dt * 1.2)
    u.k.value = this.shown
    if (sun) u.sun.value.copy(sun)
    const axis = this.direction.subVectors(camera.position, this.group.position),
      distance = axis.length() / MOON_R
    if (distance >= 2.8 || distance === 0) return this.leave()
    if (!this.detail && !this.detailWork && distance >= 2.65) return
    if (this.detail?.level !== level) {
      if (!this.detailWork || level !== this.target) {
        this.target = level
        this.detailWork = closeView(level, this.detail)
      }
      const ready = advance(this.detailWork, 2.5)
      if (ready) {
        this.detailWork = null
        this.detail?.grid.dispose()
        this.detail = ready
        this.mesh.geometry = ready.grid
        u.hills.value = ready.hills
        u.grain.value = ready.grain
      }
    } else this.detailWork = null
    if (!this.detail) return
    // Carry the grid around the sphere without a preferred meridian. The spare
    // arc includes the relief beyond the geometric horizon, even over a rim.
    axis.normalize()
    this.mesh.quaternion.premultiply(this.turn.setFromUnitVectors(this.axis, axis)).normalize()
    this.axis.copy(axis)
    u.extent.value = Math.tan((Math.acos(Math.min(1, 1 / distance)) + 0.34) / 2)
    u.relief.value = Math.min(1 - smooth(distance, 1.6, 2.55), u.relief.value + 4 * dt)
    this.outer = MOON_R + this.detail.hills.userData.peak * u.relief.value
  }
  ground(direction) {
    const strength = this.uniforms.relief.value
    if (!strength || !direction.lengthSq()) return MOON_R
    const { data, width, height } = this.detail.hills.image,
      lon = Math.atan2(direction.z, direction.x) / TAU,
      lat = Math.asin(clamp(direction.y / direction.length(), -1, 1)) / Math.PI,
      x = (lon + 1) * width - 0.5,
      y = clamp((lat + 0.5) * height - 0.5, 0, height - 1),
      a = Math.floor(x) % width,
      b = (a + 1) % width,
      i = Math.floor(y) * width,
      j = Math.min(i + width, data.length - width),
      f = x - Math.floor(x),
      g = y - Math.floor(y),
      low = (1 - f) * data[i + a] + f * data[i + b],
      high = (1 - f) * data[j + a] + f * data[j + b]
    return MOON_R + strength * (low + (high - low) * g - 128)
  }
  pick(ray) {
    if (!this.group.visible) return null
    const origin = this.offset.subVectors(ray.origin, this.group.position),
      dir = ray.direction,
      mid = -origin.dot(dir),
      gap = origin.lengthSq() - mid * mid,
      band = 128 * this.uniforms.relief.value,
      outer = this.outer ** 2 - gap
    if (outer < 0) return null
    const start = mid - Math.sqrt(outer),
      end = mid + Math.sqrt(outer)
    if (end < 0) return null
    if (!band) return start >= 0 ? start : end
    // Only march the shells where the terrain can cross the ray. Skip the solid
    // interior and bisect the first crossing, including rays starting in a bowl.
    const inner = Math.sqrt(Math.max(0, (MOON_R - band) ** 2 - gap)),
      clearance = (t) => {
        const p = this.sample.copy(origin).addScaledVector(dir, t)
        return p.length() - this.ground(p)
      }
    let a = Math.max(0, start),
      gapToGround = clearance(a)
    if (Math.abs(gapToGround) < 1e-6) return a
    const outside = gapToGround > 0
    for (let b = a; b < end;) {
      if (b >= mid - inner && b < mid + inner) b = mid + inner
      // Shorten the stride to a quarter of a height texel near a possible hit.
      else b = Math.min(end, b + Math.max(4, Math.abs(gapToGround) * 0.3))
      gapToGround = clearance(b)
      if (gapToGround > 0 !== outside) {
        for (let i = 0; i < 13; i++) {
          const t = (a + b) * 0.5
          if (clearance(t) > 0 === outside) a = t
          else b = t
        }
        return (a + b) * 0.5
      }
      a = b
    }
    return null
  }
  // Reject the common cases with squared distances. Only a grazing ray can
  // require a search of the relief for each visible node.
  covers(eye, point) {
    if (!this.group.visible) return false
    const centre = this.group.position,
      band = 128 * this.uniforms.relief.value,
      outer = this.outer,
      surface = point.distanceToSquared(centre)
    if (surface <= (outer + 0.01) ** 2) {
      if (surface <= (this.ground(this.sample.subVectors(point, centre)) + 0.01) ** 2) return false
    }
    const way = this.ray.direction.subVectors(point, eye),
      far = way.length()
    if (!far) return false
    const t = this.offset.subVectors(centre, eye).dot(way.divideScalar(far))
    if (t <= 0 || t >= far) return false
    const gap = this.offset.lengthSq() - t * t
    if (gap >= outer * outer) return false
    if (gap < (MOON_R - band) ** 2) return true
    if (gap < this.ground(this.sample.copy(way).multiplyScalar(t).sub(this.offset)) ** 2)
      return true
    this.ray.origin.copy(eye)
    const hit = this.pick(this.ray)
    return hit !== null && hit < far
  }
  dispose() {
    this.leave()
    this.work = null
    this.uniforms.map.value?.dispose()
    this.uniforms.map.value = null
    this.sphere?.dispose()
    this.mesh?.material.dispose()
    this.mesh?.removeFromParent()
    this.mesh = this.sphere = null
    this.shown = 0
    this.group.visible = false
    this.group.removeFromParent()
  }
}
