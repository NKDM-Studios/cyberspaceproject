// Builds a node body from its description. All nodes share these parts: core (form, material,
// colour), crown (72 marks from the key), ring (one arc per service, bright: open, dim: hinted) and
// space (built by the owner). One language unit is one core radius, UNIT in world units.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { UNIT, PX, DPR, TAU, V, seeded } from './base.js'
import { Built, gates } from './build.js'
import { emblem, isEmblem } from './emblem.js'
import { shared as sharedHalo } from './emblem-kit.js'
export { UNIT, PX, DPR, seeded }

// Core: one smooth function for all forms, with soft bevels instead of hard edges.
const planes = {
  cube: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  crystal: [
    [0, 1, 1.618],
    [0, 1, -1.618],
    [1, 1.618, 0],
    [1, -1.618, 0],
    [1.618, 0, 1],
    [1.618, 0, -1],
  ],
}
for (const k in planes) planes[k] = planes[k].map((n) => V(...n).normalize())
const shapes = {
  sphere: (p) => p.length(),
  cube: (p) => 1.24 * planes.cube.reduce((s, n) => s + Math.abs(p.dot(n)) ** 11, 0) ** (1 / 11),
  crystal: (p) =>
    1.06 * planes.crystal.reduce((s, n) => s + Math.abs(p.dot(n)) ** 46, 0) ** (1 / 46),
  pillar: (p) => ((Math.hypot(p.x, p.z) * 1.45) ** 9 + (Math.abs(p.y) * 0.86) ** 9) ** (1 / 9),
  wave: (p) => {
    const l = p.length() || 1,
      x = p.x / l,
      y = p.y / l,
      z = p.z / l
    return (
      l /
      (0.92 +
        0.13 * Math.sin(x * 4.2 + y * 2.1) * Math.cos(z * 3.7 - y * 1.9) +
        0.07 * Math.sin(y * 6.3 + z * 2))
    )
  },
}
const cores = new Map()
function coreGeometry(form, fine) {
  const id = form + fine
  if (cores.has(id)) return cores.get(id)
  let g
  if (form === 'ring') g = new THREE.TorusGeometry(0.78, 0.27, fine ? 40 : 14, fine ? 110 : 36)
  else {
    const f = shapes[form] ?? shapes.sphere,
      e = 0.004,
      a = V(),
      b = V()
    g = new THREE.SphereGeometry(1, fine ? 120 : 36, fine ? 80 : 24)
    const p = g.attributes.position,
      n = g.attributes.normal,
      v = V()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize()
      v.divideScalar(f(v))
      p.setXYZ(i, v.x, v.y, v.z)
      a.set(0, 0, 0)
      for (const k of ['x', 'y', 'z']) {
        b.copy(v)[k] += e
        const up = f(b)
        b.copy(v)[k] -= e
        a[k] = up - f(b)
      }
      a.normalize()
      n.setXYZ(i, a.x, a.y, a.z)
    }
  }
  cores.set(id, g)
  return g
}

// Fine engraved lines around the core. detail sets their number.
function engrave(material, detail, tint, glow) {
  if (!detail) return material
  // away.js dims this colour.
  const ink = (material.userData.ink = new THREE.Color(tint).multiplyScalar(glow))
  material.onBeforeCompile = (s) => {
    s.uniforms.uLines = { value: Math.round(3 + detail * 22) }
    s.uniforms.uTint = { value: ink }
    s.vertexShader =
      'varying vec3 vObj;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;')
    s.fragmentShader =
      'varying vec3 vObj; uniform float uLines; uniform vec3 uTint;\n' +
      s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
          #include <emissivemap_fragment>
          {
            float y = vObj.y * uLines * 0.5 + 0.25, w = fwidth(y), l = abs(fract(y) - 0.5);
            float ink = 1.0 - smoothstep(0.004 + w * 0.25, 0.004 + w * 1.15, l);
            totalEmissiveRadiance += uTint * ink * clamp(0.07 / max(w, 0.001), 0.0, 1.0);
          }
        `,
      )
  }
  material.customProgramCacheKey = () => 'engraved'
  return material
}
const RIM = {
  v: `
    varying vec3 n;
    varying vec3 e;
    void main() {
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      n = normalize(normalMatrix * normal);
      e = normalize(-p.xyz);
      gl_Position = projectionMatrix * p;
    }
  `,
  f: `
    uniform vec3 c;
    uniform float k;
    uniform float q;
    varying vec3 n;
    varying vec3 e;
    void main() {
      float r = 1.0 - abs(dot(normalize(n), normalize(e)));
      gl_FragColor = vec4(c * pow(r, q) * k, 1.0);
    }
  `,
}
const rim = (color, k, q) =>
  new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(color) }, k: { value: k }, q: { value: q } },
    vertexShader: RIM.v,
    fragmentShader: RIM.f,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })

let haloMap
const halo = () => {
  if (!haloMap) {
    const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }),
      g = c.getContext('2d'),
      r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (let i = 0; i <= 12; i++) {
      const t = i / 12
      r.addColorStop(t, `rgba(255,255,255,${(Math.exp(-t * t * 5.5) * (1 - t)).toFixed(3)})`)
    }
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
    haloMap = new THREE.CanvasTexture(c)
  }
  return haloMap
}
function core(form, material, color, color2, detail, fine) {
  const g = new THREE.Group(),
    geo = coreGeometry(form, fine),
    c = new THREE.Color(color),
    add = (m, s = 1, order = 0) => {
      const x = new THREE.Mesh(geo, m)
      x.scale.setScalar(s)
      x.renderOrder = order
      g.add(x)
      return x
    }
  if (material === 'metal')
    add(
      engrave(
        new THREE.MeshPhysicalMaterial({
          color: c.clone().lerp(new THREE.Color('#ffffff'), 0.12),
          metalness: 1,
          roughness: 0.26,
          clearcoat: 0.6,
          clearcoatRoughness: 0.12,
        }),
        detail,
        color2,
        0.8,
      ),
    )
  else if (material === 'matte')
    add(
      engrave(
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.62,
          metalness: 0,
          sheen: 0.5,
          sheenColor: new THREE.Color(color2),
          sheenRoughness: 0.5,
        }),
        detail,
        color2,
        0.7,
      ),
    )
  else if (material === 'light')
    add(
      engrave(
        new THREE.MeshStandardMaterial({
          color: '#000000',
          emissive: c,
          emissiveIntensity: 0.95,
          roughness: 1,
        }),
        detail,
        color2,
        1.6,
      ),
    )
  else {
    // Glass: dark and clear with a light inside, everything else is reflection.
    if (form !== 'ring') {
      const l = new THREE.Mesh(
          new THREE.SphereGeometry(0.1, 24, 16),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(color2).multiplyScalar(2.2) }),
        ),
        h = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: halo(),
            color: new THREE.Color(color2).lerp(c, 0.45).multiplyScalar(0.42),
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        )
      h.scale.setScalar(1.55)
      g.add(l, h)
    }
    const m = engrave(
      new THREE.MeshPhysicalMaterial({
        color: c.clone().multiplyScalar(0.08),
        roughness: 0.035,
        metalness: 0,
        ior: 1.9,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        envMapIntensity: 1.5,
      }),
      detail,
      color2,
      0.75,
    )
    add(m, 1, 2)
    const back = engrave(
      new THREE.MeshPhysicalMaterial({
        color: c.clone().multiplyScalar(0.12),
        roughness: 0.12,
        metalness: 0,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.BackSide,
      }),
      detail,
      color,
      0.25,
    )
    add(back, 1, 1)
  }
  add(material === 'glass' ? rim(color, 1.5, 4.5) : rim(color, 0.5, 2.6), 1.012, 3)
  return g
}

// Crown and ring.
const flat = (color, k = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) })
export function crown(key, color, r = 1.72) {
  const rnd = seeded('crown/' + key),
    parts = [new THREE.TorusGeometry(r, 0.0035, 4, 160)]
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU,
      v = rnd(),
      l = i % 18 === 0 ? 0.13 : v < 0.3 ? 0 : v < 0.62 ? 0.035 : v < 0.86 ? 0.07 : 0.11
    if (!l) continue
    parts.push(new THREE.BoxGeometry(l, 0.009, 0.009).translate(r + l / 2, 0, 0).rotateZ(a))
  }
  return new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed())), flat(color, 0.62))
}
function serviceRing(services, color, r = 2.2) {
  const g = new THREE.Group(),
    n = services.length
  if (!n) return g
  g.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.0035, 4, 180), flat(color, 0.3)))
  const each = TAU / Math.max(n, 5),
    len = Math.min(each * 0.8, 0.9)
  services.forEach((s, i) => {
    const mine = s.attrs.show === 'me',
      open = !mine && s.attrs.show !== 'hint',
      a = i * each
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(r, open ? 0.024 : 0.012, 8, 48, len),
      open
        ? new THREE.MeshPhysicalMaterial({
            color,
            emissive: new THREE.Color(color),
            emissiveIntensity: 0.75,
            roughness: 0.25,
            metalness: 0.4,
          })
        : flat(color, mine ? 0.12 : 0.34),
    )
    arc.rotation.z = a
    g.add(arc)
    if (open)
      for (const e of [a, a + len]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), arc.material)
        b.position.set(Math.cos(e) * r, Math.sin(e) * r, 0)
        g.add(b)
      }
    arc.userData.service = s
  })
  return g
}

// A link is a bead on a thin stalk. The thread to the other node starts there.
function linkBeads(links, key, color, r = 2.75) {
  const g = new THREE.Group(),
    rnd = seeded('links/' + key),
    lit = flat(color, 0.9),
    dim = flat(color, 0.2),
    stalk = flat(color, 0.22)
  g.userData.ports = links.map((l, i) => {
    const a = i * 2.39996 + rnd() * 0.5,
      y = (rnd() - 0.5) * 1.1,
      d = V(Math.cos(a), y, Math.sin(a)).normalize(),
      at = d.clone().multiplyScalar(r)
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 16, 12),
      l.attrs.show === 'me' || l.attrs.show === 'hint' ? dim : lit,
    )
    bead.position.copy(at)
    g.add(
      bead,
      new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.LineCurve3(d.clone().multiplyScalar(1.35), at),
          1,
          0.006,
          4,
        ),
        stalk,
      ),
    )
    return at
  })
  return g
}

// doc: language tree. key: sets crown and tilt. fine: only for the nearest nodes.
// lite: no movement or reaction, for heavy nodes far away. level: of the emblem to begin with.
export function buildNode(doc, key, fine = true, lite = false, level) {
  const a = doc.attrs,
    r = seeded('body/' + key),
    g = new THREE.Group(),
    color = a.color ?? '#ffb765',
    color2 = a.color2 ?? '#ffe9c8',
    size = a.size ?? 1,
    services = doc.children.filter((c) => c.tag === 'service').slice(0, 12)
  const worn = isEmblem(a.form) ? emblem(a.form, color, color2, fine ? 0 : 1, level) : null,
    middle =
      worn ?? core(a.form ?? 'sphere', a.material ?? 'glass', color, color2, a.detail ?? 0.5, fine),
    marks = crown(key, color2),
    offers = serviceRing(services, color)
  const tilt = (o, x, z) => {
    const t = new THREE.Group()
    t.rotation.set(x, 0, z)
    t.add(o)
    g.add(t)
  }
  if (!worn) middle.rotation.set(0.25, 0, 0.12) // An emblem stands upright.
  g.add(middle)
  const lean = [Math.PI / 2 + 0.3 + r() * 0.22, (r() - 0.5) * 0.75]
  tilt(marks, ...lean)
  tilt(offers, ...lean) // Same plane for both.
  const built = new Built(
    doc,
    { ...doc, children: [...doc.children, ...gates(doc, 3.4, color2)] },
    { color, material: a.material ?? 'metal', key, lite },
  )
  g.add(built.group)
  const links = doc.children.filter((c) => c.tag === 'link').slice(0, 24),
    beads = linkBeads(links, key, color2)
  g.add(beads)
  g.scale.setScalar(UNIT * size)
  const measure = () => {
    const now = g.scale.x
    g.scale.setScalar(UNIT * size)
    g.updateMatrixWorld(true)
    // An emblem stays within one unit; its glow must not count.
    if (worn) worn.removeFromParent()
    const box = new THREE.Box3().setFromObject(g)
    if (worn) g.add(worn)
    box.translate(g.position.clone().negate())
    g.scale.setScalar(now)
    return Math.max(
      UNIT * size * 2.3,
      box.isEmpty() ? 0 : Math.max(box.min.length(), box.max.length()) * 0.72,
    )
  }
  g.userData = {
    built,
    middle,
    emblem: worn?.userData ?? null,
    measure,
    links: links.map((l, i) => ({
      to: l.attrs.to,
      at: beads.userData.ports[i].multiplyScalar(UNIT * size),
    })),
    radius: measure(),
    animate: (t, dt = 0) => {
      middle.rotation.y = t * (a.spin ?? 0.3)
      worn?.userData.animate(t)
      marks.rotation.z = t * 0.03
      offers.rotation.z = -t * 0.05
      built.move(dt)
    },
  }
  return g
}
export function dispose(g) {
  g.userData.built?.dispose()
  g.userData.built?.group.removeFromParent()
  release(g)
}
export function release(g) {
  const shared = new Set(cores.values())
  g.traverse((o) => {
    if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose()
    if (o.material) {
      const map = o.material.map
      if (map !== haloMap && !sharedHalo(map)) map?.dispose()
      o.material.dispose()
    }
  })
}
