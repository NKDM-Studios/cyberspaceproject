// Text avatars use the node language and geometry builder. Asset paths, interactions, animation
// code and lights from a visitor are not accepted.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Built } from './build.js'
import { parseAvatar, AVATAR_BYTES } from './avatar-text.mjs'
import { AVATAR_GLB_BYTES, isAvatarGlb, parseAvatarGlb } from './avatar-glb.mjs'
import { geometryFor, pictureFor, disposePicture } from './avatar-mesh.js'

const MAX_BYTES = AVATAR_GLB_BYTES,
  NEAR = 185,
  RADIUS = 1.55
const ease = (x) => x * x * (3 - 2 * x)
const clamp = (x) => Math.max(0, Math.min(x, 1))

// Low resolution primitives are kept even for a single part. All finishes are merged into one draw
// call, with a per vertex finish instead of extra lights.
class Silhouette extends Built {
  draw(part, bag, el, w, look, many, scope) {
    super.draw(part, bag, el, w, look, Math.max(401, many), scope)
  }
  melt(part, bag) {
    const shapes = []
    for (const [material, list] of Object.entries(bag)) {
      const finish = { matte: 0, metal: 1, glass: 2, light: 3 }[material]
      for (const g of list) {
        const color = g.getAttribute('color')
        for (let i = 0; i < color.count; i++) {
          const g = color.getY(i),
            b = color.getZ(i)
          color.setXYZ(i, Math.min(color.getX(i), g, b, 0.86), Math.min(g, 0.86), Math.min(b, 0.86))
        }
        g.setAttribute(
          'finish',
          new T.BufferAttribute(new Float32Array(color.count).fill(finish), 1),
        )
        shapes.push(g)
      }
    }
    if (!shapes.length) throw Error('Empty avatar')
    try {
      this.shape = mergeGeometries(shapes)
    } finally {
      for (const shape of shapes) shape.dispose()
    }
  }
}

const vertexShader =
  'varying vec3 pigment,normalEye,sight; varying float surface;\n' +
  'attribute float finish;\n' +
  '#ifdef AVATAR_IMAGE\nattribute float mapped; varying vec3 coordinates;\n#endif\n' +
  `
    void main() {
      vec4 p=modelViewMatrix*vec4(position,1.);
      sight=-p.xyz;
      normalEye=normalMatrix*normal;
  ` +
  '\n#ifdef AVATAR_IMAGE\ncoordinates=vec3(uv,mapped);\n#endif\n' +
  'pigment=color; surface=finish; gl_Position=projectionMatrix*p; }'
const fragmentShader = [
  'varying vec3 pigment,normalEye,sight; varying float surface;',
  'uniform float fade,wave;',
  '#ifdef AVATAR_IMAGE',
  'uniform sampler2D avatarImage; varying vec3 coordinates;',
  '#endif',
  'void main(){',
  '  vec3 tone=pigment;',
  '#ifdef AVATAR_IMAGE',
  '  tone*=mix(vec3(1.),texture2D(avatarImage,coordinates.xy).rgb,coordinates.z);',
  '#endif',
  // The final sample can combine texture, material and vertex colours. The limit is applied after
  // filtering, so it also covers warm pixels of an image.
  '  tone=clamp(tone,0.,.86);',
  '  tone.r=min(tone.r,min(tone.g,tone.b));',
  '  tone.b=max(tone.b,.82*tone.g); tone.g=max(tone.g,.34*tone.b);',
  '  vec3 v=normalize(sight), n=normalize(normalEye)*(gl_FrontFacing?1.:-1.);',
  '  vec3 light=normalize(vec3(-.44,.81,.39)), ice=vec3(.62,.89,1.);',
  '  float lit=max(dot(n,light),0.), rim=pow(1.-clamp(dot(n,v),0.,1.),2.);',
  '  float highlight=pow(max(0.,dot(n,normalize(light+v))),28.);',
  '  vec3 c=tone*(.27+.65*lit)+ice*(.08*rim+.04*highlight);',
  '  if(surface>2.5) c=tone*.96+ice*.09;',
  '  else if(surface>1.5) c=tone*(.12+.32*lit)+ice*(.54*rim+.42*highlight);',
  '  else if(surface>.5) c=tone*(.14+.62*lit)+ice*(.22*rim+.62*highlight);',
  '  c=mix(c,ice,clamp(wave,0.,1.)*.32);',
  '  gl_FragColor=vec4(clamp(c,0.,.94),fade);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}',
].join('\n')

// The caller owns the returned mesh, geometry and material. The rotation origin is the centre of a
// sphere that encloses all vertices.
export function buildAvatar(text) {
  const doc = parseAvatar(text)
  const { shape } = new Silhouette(doc, doc, { lite: true, color: '#76bacc', material: 'matte' })
  return fitted(shape)
}
export async function buildGlbAvatar(bytes) {
  const model = parseAvatarGlb(bytes),
    shape = geometryFor(model)
  let map
  try {
    map = await pictureFor(model.images[0])
  } catch (error) {
    shape.dispose()
    throw error
  }
  return fitted(shape, map)
}
function fitted(shape, map = null) {
  try {
    shape.computeBoundingSphere()
    const { center, radius } = shape.boundingSphere
    if (!Number.isFinite(radius) || radius <= 0) throw Error('Invalid avatar dimensions')
    const s = RADIUS / radius
    shape.translate(-center.x, -center.y, -center.z)
    shape.scale(s, s, s)
    shape.computeBoundingSphere()
    if (
      !Number.isFinite(shape.boundingSphere.radius) ||
      shape.boundingSphere.radius > RADIUS + 0.0001
    )
      throw Error('Invalid avatar dimensions')
    const material = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      vertexColors: true,
      defines: map ? { AVATAR_IMAGE: 1 } : {},
      uniforms: { fade: { value: 1 }, wave: { value: 0 }, avatarImage: { value: map } },
      side: T.DoubleSide,
      transparent: true,
      forceSinglePass: true,
    })
    const mesh = new T.Mesh(shape, material)
    mesh.name = 'Avatar'
    mesh.raycast = () => {}
    return mesh
  } catch (error) {
    shape?.dispose()
    disposePicture(map)
    throw error
  }
}
export function disposeAvatar(mesh) {
  mesh.removeFromParent()
  mesh.geometry.dispose()
  disposePicture(mesh.material.uniforms.avatarImage?.value)
  mesh.material.dispose()
}

async function checkedModel(response, slot, stats) {
  const type = response.headers.get('content-type')?.split(';')[0]?.toLowerCase()
  const glb = type === 'model/gltf-binary'
  if (
    response.status !== 200 ||
    (!glb && (type !== 'text/plain' || slot.size > AVATAR_BYTES)) ||
    Number(response.headers.get('content-length')) > MAX_BYTES
  )
    throw Error('Avatar unavailable')
  const bytes = new Uint8Array(slot.size),
    reader = response.body.getReader()
  let offset = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    stats.bytes += value.byteLength
    if (offset + value.byteLength > bytes.length) {
      reader.cancel().catch(() => {})
      throw Error('Oversized avatar')
    }
    bytes.set(value, offset)
    offset += value.byteLength
    slot.progress = offset / slot.size
  }
  if (offset !== bytes.length) throw Error('Incomplete avatar')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== slot.hash)
    throw Error('Wrong avatar')
  if (glb !== isAvatarGlb(bytes)) throw Error('Wrong avatar format')
  return glb ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export class Models {
  constructor(scene, { limit = 12, blocked = [], request = fetch } = {}) {
    this.scene = scene
    this.request = request
    this.slots = new Map()
    this.order = []
    this.stats = { shown: 0, waiting: 0, loading: 0, requested: 0, bytes: 0, failed: 0, peak: 0 }
    this.configure({ limit, blocked })
  }
  configure({ limit = this.limit, blocked } = {}) {
    this.limit = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 12)) : 0
    if (blocked !== undefined) this.blocked = new Set(blocked)
    this.order = this.order.filter((s) => !this.blocked.has(s.key)).slice(0, this.limit)
    for (const s of this.slots.values()) if (!this.order.includes(s)) this.drop(s)
    this.pump()
  }
  drop(s) {
    this.slots.delete(s.key)
    s.controller?.abort()
    if (s.mesh) disposeAvatar(s.mesh)
  }
  into(scene) {
    this.scene = scene
    this.order = []
    for (const s of this.slots.values()) this.drop(s)
    this.stats.shown = this.stats.waiting = 0
  }
  dispose() {
    this.into(null)
    this.limit = 0
  }
  async load(s) {
    const { stats, request } = this,
      controller = (s.controller = new AbortController())
    const timer = setTimeout(() => controller.abort(), 8000)
    s.progress = 0
    stats.requested++
    stats.peak = Math.max(stats.peak, ++stats.loading)
    try {
      const response = await request('/avatars', {
        method: 'POST',
        mode: 'same-origin',
        redirect: 'error',
        signal: controller.signal,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'fetch', key: s.key, hash: s.hash }),
      })
      const data = await checkedModel(response, s, stats)
      if (this.slots.get(s.key) !== s || controller.signal.aborted) throw Error('Stale avatar')
      const mesh = typeof data === 'string' ? buildAvatar(data) : await buildGlbAvatar(data)
      if (this.slots.get(s.key) !== s || controller.signal.aborted) {
        disposeAvatar(mesh)
        throw Error('Stale avatar')
      }
      s.mesh = mesh
      s.mesh.visible = false
      this.scene.add(s.mesh)
    } catch {
      if (this.slots.get(s.key) === s) {
        stats.failed++
        s.retry = performance.now() + 5000
      }
    } finally {
      clearTimeout(timer)
      stats.loading--
      s.controller = null
      this.pump()
    }
  }
  pump() {
    const now = performance.now(),
      stats = this.stats
    stats.shown = stats.waiting = 0
    for (const s of this.order) {
      if (s.mesh?.visible) stats.shown++
      if (s.controller || s.mesh || s.retry > now) continue
      if (stats.loading < 2) this.load(s)
      else stats.waiting++
    }
  }
  // Visitors come from the verified signed presence channel. Anonymous poses have no model. The
  // distance order is updated before each frame is scheduled.
  update(dt, eye, others) {
    if (!this.limit || !this.scene) return
    const eligible = []
    for (const o of others instanceof Map ? others.values() : others) {
      if (
        o.guest ||
        !o.body?.visible ||
        !o.model ||
        this.blocked.has(o.key) ||
        typeof o.key !== 'string' ||
        !/^ed25519:[A-Za-z0-9_-]{43}$/.test(o.key)
      )
        continue
      const { hash, size } = o.model
      if (
        !Number.isInteger(size) ||
        size <= 0 ||
        size > MAX_BYTES ||
        typeof hash !== 'string' ||
        !/^[0-9a-f]{64}$/.test(hash)
      )
        continue
      const d = o.body.position.distanceTo(eye)
      if (d >= 3 && d < NEAR) eligible.push({ o, d, hash, size })
    }
    eligible.sort((a, b) => a.d - b.d)
    const chosen = new Map()
    this.order = []
    for (const { o, d, hash, size } of eligible) {
      const key = o.key
      if (chosen.has(key)) continue
      let s = this.slots.get(key)
      if (!s || s.hash !== hash || s.size !== size) {
        s = { key, hash, size, age: 0, fraction: 0, small: { scale: new T.Vector3() } }
      }
      s.visitor = o
      chosen.set(key, s)
      this.order.push(s)
      if (s.mesh) {
        s.age = clamp(s.age + dt / 0.28)
        s.fraction = ease(s.age) * ease(clamp((NEAR - d) / 16))
        s.mesh.visible = s.fraction > 0
        s.mesh.position.copy(o.body.position)
        s.mesh.quaternion.copy(o.body.quaternion)
        s.mesh.scale.setScalar(0.7 + 0.3 * s.fraction)
        s.mesh.material.uniforms.fade.value = s.fraction
        s.mesh.material.uniforms.wave.value = clamp(
          1 - (performance.now() - (o.wave ?? -10000)) / 1400,
        )
      }
      if (chosen.size === this.limit) break
    }
    for (const s of this.slots.values()) if (chosen.get(s.key) !== s) this.drop(s)
    this.slots = chosen
    this.pump()
  }
  // The point of light shrinks while the model appears. The original pose is not changed, since it
  // controls collisions, labels and picking.
  placeholder(o) {
    const s = this.slots.get(o.key)
    if (!s?.fraction || s.visitor !== o) return o.body
    if (s.fraction >= 0.999) return null
    s.small.position = o.body.position
    s.small.quaternion = o.body.quaternion
    s.small.scale.copy(o.body.scale).multiplyScalar(1 - s.fraction)
    return s.small
  }
}
