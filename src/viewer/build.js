// Turns a validated node description into renderable parts and manages their resources.
// Used by the body and model builders. Assembly stays within fixed resource limits.
import { face as signFace, t as trText } from './words.js'
// Static geometry is merged into a few meshes; everything that moves, reacts or can be touched
// becomes its own Part. Pictures and models are loaded later, with a faint placeholder until then.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PARTS, alive, survey, walk } from './lang.mjs'
import { limits, fit } from './allowance.mjs'
import { poster } from './room-screen.js'
import { pane } from './pane.js'
import { door } from './door.js'
import { imageInfo, readGlb } from './glb.mjs'
import { UNIT, PX, TAU, V, rad, seeded } from './base.js'

const solids = {
  glass: { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.4, clearcoat: 1 },
  metal: { roughness: 0.28, metalness: 1 },
  matte: { roughness: 0.65, metalness: 0 },
  light: null,
}
const euler = (a) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.map(rad))),
  UP = V(0, 1, 0)

class Part {
  constructor(up, el, m, scope) {
    const a = el?.attrs ?? {}
    Object.assign(this, {
      up,
      el,
      m,
      scope,
      o: new THREE.Group(),
      kids: [],
      heirs: [],
      tints: [],
      mats: [],
      ons: [],
      at: V(...(a.at ?? [])),
      turn: V(...(a.turn ?? [])),
      scale: a.scale ?? 1,
      spin: a.spin ?? 0,
      angle: 0,
      shown: a.visible === 'no' ? 0 : 1,
      color: null,
      to: a.to || null,
    })
    this.o.matrixAutoUpdate = false
    this.o.userData.part = this
    if (up) {
      up.kids.push(this)
      up.o.add(this.o)
    }
    this.place()
  }
  place() {
    this.o.matrix
      .compose(
        this.at,
        new THREE.Quaternion()
          .setFromAxisAngle(UP, this.angle)
          .multiply(euler(this.turn.toArray())),
        V(1, 1, 1).multiplyScalar(this.scale),
      )
      .premultiply(this.m)
    this.o.matrixWorldNeedsUpdate = true
  }
  tint(color) {
    this.color = color
    for (const m of this.tints) m.color?.set(color) ?? m.uniforms.c.value.set(color)
    for (const p of this.heirs) p.tint(color)
  }
  owns(m) {
    this.mats.push({ m, opacity: m.opacity, clear: m.transparent })
    return m
  }
  get seen() {
    return this.shown * (this.up?.seen ?? 1)
  }
  fade(above = this.up?.seen ?? 1) {
    // Visibility of this part, including everything inside it.
    const k = above * this.shown
    this.o.visible = k > 0.004
    for (const { m, opacity, clear } of this.mats) {
      if (m.uniforms?.k) {
        m.uniforms.k.value = k
        continue
      }
      m.opacity = opacity * k
      const t = clear || k < 0.999
      if (m.transparent !== t) {
        m.transparent = t
        m.needsUpdate = true
      }
    }
    for (const p of this.kids) p.fade(k)
  }
  get touchable() {
    return !!this.to || this.ons.some((o) => o.el.attrs.event === 'touch')
  }
}
class Scope {
  // Names are valid inside one copy of a template or repetition.
  constructor(up) {
    this.up = up
    this.names = new Map()
    this.below = []
    this.state = new Map()
    up?.below.push(this)
  }
  add(id, part) {
    ;(this.names.get(id) ?? this.names.set(id, []).get(id)).push(part)
  }
  all(id) {
    return [...(this.names.get(id) ?? []), ...this.below.flatMap((s) => s.all(id))]
  }
  find(id) {
    for (let s = this; s; s = s.up) {
      const list = s.all(id)
      if (list.length) return list
    }
    return []
  }
  get(name) {
    for (let s = this; s; s = s.up) if (s.state.has(name)) return s.state.get(name)
    return undefined
  }
}

const dots = (color, size) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Color(color) }, s: { value: size }, k: { value: 1 }, px: PX },
    vertexShader: `
        uniform float s;
        uniform float px;
        varying float a;
        void main() {
          vec4 v = modelViewMatrix * vec4(position, 1.0);
          float w = s * 0.22 * px / max(-v.z, 1.0);
          gl_PointSize = clamp(w, 1.3, 40.0);
          a = clamp(w / 1.3, 0.25, 1.0);
          gl_Position = projectionMatrix * v;
        }
      `,
    fragmentShader: `
        uniform vec3 c;
        uniform float k;
        varying float a;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = dot(p, p);
          gl_FragColor = vec4(c * k * a * (exp(-r * 4.5) + 0.2 * max(0.0, 1.0 - r)), 1.0);
        }
      `,
  })

// Limits for one scene, whatever its description asks for.
const TEXT_PIXELS = 32e6,
  COARSE_FACES = 600_000,
  MOST_FACES = 1_500_000,
  MOST_GATES = 48

export class Built {
  // root: the whole description. scene: the node itself or one of its places.
  constructor(
    root,
    scene,
    { color = '#ffb765', material = 'metal', key = '', lite = false, seen = null } = {},
  ) {
    this.lite = lite
    this.made = [root, scene, { color, material, key }]
    this.found = seen
    this.sheet = survey(root)
    this.rnd = seeded(key)
    this.assets = []
    this.parts = []
    this.mixers = []
    this.texts = 0
    this.drawn = 0
    this.dead = false
    this.textPixels = 0
    this.faces = 0
    this.root = new Part(null, null, new THREE.Matrix4(), new Scope(null))
    this.group = this.root.o
    this.root.ons = scene.children
      .filter((c) => c.tag === 'on')
      .map((el) => ({ el, scope: this.root.scope }))
    this.count = scene.children.length > 200 ? 300 : 0
    const bag = {}
    this.run(
      this.root,
      bag,
      scene.children,
      new THREE.Matrix4(),
      { color, material, src: null },
      1,
      this.root.scope,
    )
    this.melt(this.root, bag)
    for (const p of this.parts) if (!p.shown) p.fade()
  }
  run(part, bag, children, m, look, many, scope) {
    for (const el of children) {
      // The door is not part of the language; only gates() below creates it.
      if (el.tag !== 'door' && !PARTS.includes(el.tag)) continue
      const a = el.attrs
      if (this.lite && a.visible === 'no') continue
      if (!this.lite && alive(el, this.sheet)) {
        // A separate object that rotates around its own center.
        const p = new Part(part, el, m, scope),
          own = {}
        this.parts.push(p)
        if (a.id) scope.add(a.id, p)
        if (!a.color && look.src) look.src.heirs.push(p)
        p.color = a.color ?? look.color
        p.ons = el.children.filter((c) => c.tag === 'on').map((c) => ({ el: c, scope }))
        this.draw(
          p,
          own,
          el,
          new THREE.Matrix4(),
          { color: p.color, material: a.material ?? look.material, src: p },
          many,
          scope,
        )
        this.melt(p, own)
      } else
        this.draw(
          part,
          bag,
          el,
          m
            .clone()
            .multiply(
              new THREE.Matrix4().compose(
                V(...(a.at ?? [])),
                euler(a.turn ?? [0, 0, 0]),
                V(1, 1, 1).multiplyScalar(a.scale ?? 1),
              ),
            ),
          {
            color: a.color ?? look.color,
            material: a.material ?? look.material,
            src: a.color ? null : look.src,
          },
          many,
          scope,
        )
    }
  }
  draw(part, bag, el, w, look, many, scope) {
    const a = el.attrs
    const put = (g) => {
      if (this.found) this.note(el, part, w, g, look)
      this.put(bag, look, g, w)
    }
    const n = Math.max(many, this.count, this.faces > COARSE_FACES ? 301 : 0)
    if (this.faces > MOST_FACES) return
    switch (el.tag) {
      case 'group':
        return this.run(part, bag, el.children, w, look, many, scope)
      case 'use': {
        const def = this.sheet.defs.get(a.of)
        if (!def) return
        const inner = new Scope(scope)
        part.ons =
          part.el === el
            ? [
                ...def.children.filter((c) => c.tag === 'on').map((c) => ({ el: c, scope: inner })),
                ...part.ons.map((o) => ({ ...o, scope: inner })),
              ]
            : part.ons
        return this.run(part, bag, def.children, w, look, many, inner)
      }
      case 'repeat': {
        const count = Math.round(a.count ?? 6),
          r = a.r ?? 4,
          on = a.on ?? (a.step ? 'line' : 'ring'),
          step = V(...(a.step ?? [1, 0, 0]))
        for (let i = 0; i < count; i++) {
          const p = V(),
            q = new THREE.Quaternion()
          if (on === 'line') p.copy(step).multiplyScalar(i)
          else if (on === 'ring') {
            const t = (i / count) * TAU
            p.set(Math.cos(t) * r, 0, Math.sin(t) * r)
            q.setFromAxisAngle(UP, -t)
          } else {
            const t = i * 2.39996,
              y = count > 1 ? 1 - (2 * (i + 0.5)) / count : 0,
              k = Math.sqrt(1 - y * y)
            if (on === 'ball') p.set(Math.cos(t) * k, y, Math.sin(t) * k).multiplyScalar(r)
            else {
              const u = (i + 1) / count
              p.set(
                Math.cos(u * TAU * 2.5) * r * u,
                step.y * (a.step ? i : 0),
                Math.sin(u * TAU * 2.5) * r * u,
              )
            }
            if (p.lengthSq() > 1e-9) q.setFromUnitVectors(V(1, 0, 0), p.clone().normalize())
          }
          this.run(
            part,
            bag,
            el.children,
            w.clone().multiply(new THREE.Matrix4().compose(p, q, V(1, 1, 1))),
            look,
            many * count,
            new Scope(scope),
          )
        }
        return
      }
      case 'ball':
        return put(new THREE.IcosahedronGeometry(a.r ?? 0.4, n > 300 ? 1 : n > 40 ? 2 : 8))
      case 'box':
        return put(
          new THREE.BoxGeometry(
            ...(a.size ?? [0.6, 0.6, 0.6]).map((x) => Math.max(0.001, Math.abs(x))),
          ),
        )
      case 'tube': {
        const r = a.r ?? 0.3
        return put(new THREE.CylinderGeometry(a.top ?? r, r, a.height ?? 1.5, n > 40 ? 16 : 56))
      }
      case 'ring':
        return put(
          new THREE.TorusGeometry(
            a.r ?? 3,
            (a.width ?? 0.06) / 2,
            n > 40 ? 5 : 10,
            n > 40 ? 32 : 120,
            rad(a.arc ?? 360),
          ).rotateX(Math.PI / 2),
        )
      case 'line': {
        const to = V(...(a.end ?? [0, 3, 0]))
        if (to.lengthSq() < 1e-9) return
        const side = to
          .clone()
          .cross(Math.abs(to.y) > to.length() * 0.9 ? V(1, 0, 0) : UP)
          .normalize()
          .multiplyScalar(a.bend ?? 0)
        return put(
          new THREE.TubeGeometry(
            new THREE.QuadraticBezierCurve3(V(), to.clone().multiplyScalar(0.5).add(side), to),
            a.bend ? 28 : 1,
            (a.width ?? 0.036) / 2,
            (a.width ?? 0) > 0.1 ? 14 : 5,
          ),
        )
      }
      case 'shape': {
        const s = new THREE.Shape()
        for (let i = 0; i < a.points.length; i += 2)
          s[i ? 'lineTo' : 'moveTo'](a.points[i], a.points[i + 1])
        return put(
          a.depth
            ? new THREE.ExtrudeGeometry(s, { depth: a.depth, bevelEnabled: false }).translate(
                0,
                0,
                -a.depth / 2,
              )
            : new THREE.ShapeGeometry(s),
        )
      }
      case 'door':
        for (const o of door(a)) {
          part.owns(o.material)
          this.own(part, o, w)
        }
        this.drawn++
        return
      case 'swarm':
        if (this.found) this.note(el, part, w, new THREE.IcosahedronGeometry(a.r ?? 5, 1), look)
        return this.swarm(part, a, w, look)
      case 'text': {
        const o = this.text(part, a, w, look)
        if (this.found)
          this.note(el, part, w, o.geometry, look, { letter: (a.height ?? 0.6) * 0.52 })
        return
      }
      case 'video':
        return this.later(part, { ...el, tag: 'image', movie: a.to }, w)
      case 'image':
      case 'model':
        return this.later(part, el, w)
    }
  }
  // For the workshop: the position of each element, in units of the language.
  note(el, part, w, g, look, more = {}) {
    if (this.found.length >= 6000) return
    const m = w.clone()
    let spins = false
    for (let p = part; p; p = p.up) {
      m.premultiply(p.o.matrix)
      spins ||= !!p.spin
    }
    g.computeBoundingBox()
    this.found.push({
      el,
      box: g.boundingBox.clone().applyMatrix4(m),
      color: look.color,
      material: look.material,
      spins,
      normal: V(0, 0, 1).transformDirection(m),
      ...more,
    })
  }
  trace() {
    if (!this.found) {
      const [root, scene, look] = this.made,
        t = new Built(root, scene, { ...look, seen: [] })
      this.found = t.found
      t.dispose()
      this.group.updateWorldMatrix(true, true)
      const back = this.group.matrixWorld.clone().invert()
      for (const { el, holder } of this.assets)
        this.found.push({
          el,
          box: new THREE.Box3().setFromObject(holder).applyMatrix4(back),
          color: null,
          spins: true,
        })
    }
    return this.found
  }
  put(bag, look, g, m) {
    // Colors are baked into the vertices, except those that can change with their part.
    if (g.index) g = g.toNonIndexed()
    this.faces += g.attributes.position.count / 3
    g.applyMatrix4(m)
    this.drawn++
    for (const k of Object.keys(g.attributes))
      if (!['position', 'normal'].includes(k)) g.deleteAttribute(k)
    const c = new THREE.Color(look.src ? '#ffffff' : look.color),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(a, 3))
    ;(bag[look.material + (look.src ? '*' : '')] ??= []).push(g)
  }
  melt(part, bag) {
    for (const [id, list] of Object.entries(bag)) {
      const name = id.replace('*', ''),
        s = solids[name],
        both = { vertexColors: true, side: THREE.DoubleSide },
        m = part.owns(
          s
            ? new THREE.MeshPhysicalMaterial({ ...s, ...both, depthWrite: name !== 'glass' })
            : new THREE.MeshBasicMaterial(both),
        ),
        o = new THREE.Mesh(mergeGeometries(list), m)
      if (id.endsWith('*')) {
        m.color.set(part.color)
        part.tints.push(m)
      }
      if (name === 'glass') o.renderOrder = 2
      part.o.add(o)
      list.forEach((g) => g.dispose())
    }
  }
  own(part, o, w) {
    o.applyMatrix4(w)
    part.o.add(o)
    return o
  }
  swarm(part, a, w, look) {
    const n = Math.round(a.count ?? 200),
      r = a.r ?? 5,
      p = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const y = this.rnd() * 2 - 1,
        t = this.rnd() * TAU,
        k = Math.sqrt(1 - y * y),
        q = r * (0.35 + 0.65 * Math.cbrt(this.rnd()))
      p.set([Math.cos(t) * k * q, y * q, Math.sin(t) * k * q], i * 3)
    }
    const m = part.owns(dots(look.color, (a.size ?? 0.3) * UNIT))
    if (look.src) part.tints.push(m)
    this.own(
      part,
      new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)),
        m,
      ),
      w,
    )
  }
  text(part, a, w, look) {
    const c = document.createElement('canvas'),
      g = c.getContext('2d'),
      h = a.height ?? 0.6,
      line = 132
    const styles = {
      display: '"Bahnschrift", "Arial Black"',
      book: 'Georgia, Palatino',
      mono: 'Consolas, Menlo, "Courier New"',
    }
    const family = (a.face ? styles[a.face] + ', ' : '') + signFace(a.value)
    const face = (k) => (a.face === 'display' ? '700 ' : '500 ') + 96 * k + 'px ' + family
    g.font = face(1)
    const room = a.width ? Math.max(120, (a.width / h) * line - 24) : Infinity,
      rows = []
    for (const row of (a.value ?? '').split('\n')) {
      let now = ''
      for (const word of row.split(/(?<=\s)/)) {
        if (now && g.measureText((now + word).trimEnd()).width > room) {
          rows.push(now.trimEnd())
          now = word
        } else now += word
      }
      rows.push(now.trimEnd())
    }
    const wide = Math.max(8, Math.ceil(Math.max(...rows.map((r) => g.measureText(r).width))) + 24),
      high = rows.length * line
    // Each text may use an eighth of what is left, so the sum stays below the budget.
    const share = this.share()
    const k = Math.min(
      1,
      4096 / wide,
      4096 / high,
      Math.sqrt(share / (wide * high)),
      ++this.texts > 60 ? 0.35 : 1,
    )
    this.textPixels += wide * high * k * k
    c.width = Math.ceil(wide * k)
    c.height = Math.ceil(high * k)
    g.font = face(k)
    g.fillStyle = '#fff'
    g.textBaseline = 'middle'
    if (a.face) {
      g.shadowColor = '#030f20'
      g.shadowBlur = 8 * k
      g.shadowOffsetY = 3 * k
    }
    rows.forEach((r, i) => g.fillText(r, 12 * k, (68 + i * line) * k))
    const t = new THREE.CanvasTexture(c)
    t.anisotropy = 8
    const m = part.owns(
      new THREE.MeshBasicMaterial({
        map: t,
        color: look.color,
        transparent: true,
        forceSinglePass: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    if (look.src) part.tints.push(m)
    const o = this.own(
      part,
      new THREE.Mesh(new THREE.PlaneGeometry((h * wide) / line, h * rows.length), m),
      w,
    )
    o.renderOrder = 3
    return o
  }
  share() {
    return Math.max(4096, (TEXT_PIXELS - this.textPixels) / 8)
  }
  // Pictures and models.
  later(part, el, w) {
    const g = new THREE.Group(),
      a = el.attrs,
      wide = el.tag === 'image' ? (a.width ?? 3) : (a.size ?? 2)
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(
        el.tag === 'image'
          ? new THREE.PlaneGeometry(wide, wide * 0.66)
          : new THREE.OctahedronGeometry(wide / 2),
      ),
      new THREE.LineBasicMaterial({ color: '#f3eee4', transparent: true, opacity: 0.22 }),
    )
    g.add(frame)
    this.own(part, g, w)
    this.assets.push({ part, el, holder: g, frame })
  }
  // resolve(file) returns the address. side: longest texture edge. triangles: model budget of the
  // whole scene.
  async load(
    resolve,
    {
      side = 2048,
      triangles = 1_500_000,
      outside = false,
      phone = false,
      sizes = {},
      signal,
      onProgress,
    } = {},
  ) {
    if (this.loading) return this.loading
    this.abortLoad = new AbortController()
    const stop = signal ? AbortSignal.any([signal, this.abortLoad.signal]) : this.abortLoad.signal
    const files = new Map(),
      problems = [],
      cap = limits(phone)
    const most = Math.min(
      side,
      Math.max(256, Math.floor(Math.sqrt(24e6 / Math.max(1, this.assets.length)))),
    )
    const bill = (this.bill = { bytes: 0, gpu: 0, steps: 0 })
    const pause = () => new Promise((resolve) => setTimeout(resolve, 16))
    let stage = 0,
      index = 0
    async function bytes(f) {
      if (files.has(f)) return files.get(f)
      if (outside && stage && stage + (sizes?.[f] ?? cap.outside) > cap.outside) {
        await pause()
        stop.throwIfAborted()
        stage = 0
      }
      const r = await fetch(resolve(f), { signal: stop, redirect: 'error', cache: 'no-store' })
      if (!r.ok) throw new Error(trText('build.fileIsMissing', { v0: f }))
      const max = /\.glb$/i.test(f) ? 3e6 : 1.5e6
      const total = Number(r.headers.get('content-length')) || sizes?.[f] || max
      if (total > max) {
        await r.body.cancel()
        throw Error('File too large')
      }
      const reader = r.body.getReader(),
        chunks = []
      let n = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        n += value.length
        if (n > max) {
          await reader.cancel()
          throw Error('File too large')
        }
        chunks.push(value)
        onProgress?.((index + Math.min(1, n / total)) / count)
      }
      const b = new Uint8Array(n)
      let off = 0
      for (const chunk of chunks) {
        b.set(chunk, off)
        off += chunk.length
      }
      if (!stage) bill.steps++
      stage += n
      bill.bytes += n
      files.set(f, b)
      return b
    }
    const count = this.assets.length,
      room = this.made[1].attrs
    // In a wide room, allocate pixels in proportion to the picture's angular size at arrival.
    // Leave models, video and full-width screens alone. Keep spare resolution for a closer visit.
    function textureSide(el) {
      if (!room.sky || el.tag !== 'image' || el.movie) return most
      const fraction = (el.attrs.width ?? 3) / (room.size ?? 24)
      return Math.min(most, Math.round(Math.max(576, fraction * (side <= 1024 ? 1580 : 2050))))
    }
    return (this.loading = (async () => {
      for (const { part, el, holder, frame } of this.assets) {
        if (stop.aborted || this.dead) break
        try {
          const b = await bytes(el.attrs.file)
          if (stop.aborted || this.dead) break
          const data = el.tag === 'image' ? imageInfo(b) : readGlb(b)
          const plan = fit(data, textureSide(el), outside ? cap.gpu - bill.gpu : Infinity)
          if (!plan) throw Error(trText('store.outside'))
          bill.gpu += plan.gpu
          const done = (o) => {
            if (this.dead || stop.aborted) return wipe(o)
            holder.remove(frame)
            frame.geometry.dispose()
            frame.material.dispose()
            holder.add(o)
            part.fade()
          }
          if (el.tag === 'image') {
            const t = await texture(b, plan.side),
              wide = el.attrs.width ?? 3
            if (this.dead || stop.aborted) {
              t.image?.close?.()
              t.dispose()
              break
            }
            poster(t, part, el.movie)
            const { title, line } = el.attrs
            if (!el.movie && (title || line)) {
              const p = pane(t, wide, el.attrs, Math.min(6e5, this.share()))
              this.textPixels += p.pixels
              part.owns(p.material)
              done(p.mesh)
            } else {
              const panel = part.owns(
                new THREE.MeshBasicMaterial({
                  map: t,
                  color: el.attrs.color ?? '#ffffff',
                  transparent: true,
                  alphaTest: 0.02,
                  forceSinglePass: true,
                  side: THREE.DoubleSide,
                }),
              )
              done(
                new THREE.Mesh(
                  new THREE.PlaneGeometry(wide, (wide * t.image.height) / t.image.width),
                  panel,
                ),
              )
            }
          } else {
            const r = data
            if ((triangles -= r.triangles) < 0)
              throw new Error(trText('build.tooManyTrianglesInThis'))
            const { group, clips } = await model(
              r,
              Math.min(1024, plan.side),
              (m) => part.owns(m),
              el.attrs.color,
            )
            if (this.dead || stop.aborted) {
              wipe(group)
              break
            }
            const size = new THREE.Box3().setFromObject(group).getSize(V()),
              long = Math.max(size.x, size.y, size.z, 1e-6)
            if (el.attrs.size || long > 60) group.scale.setScalar((el.attrs.size ?? 60) / long)
            group.userData.triangles = r.triangles
            done(group)
            if (clips.length) {
              const mixer = new THREE.AnimationMixer(group)
              clips.forEach((c) => mixer.clipAction(c).play())
              this.mixers.push(mixer)
            }
          }
        } catch (e) {
          if (!stop.aborted) problems.push(el.attrs.file + ': ' + e.message)
        }
        if (stop.aborted || this.dead) break
        onProgress?.((index + 1) / count)
        if (++index < count && (index % 8 === 0 || (outside && stage >= cap.outside))) {
          await pause()
          stage = 0
        }
      }
      return problems
    })())
  }
  // Per frame.
  move(dt) {
    for (const p of this.parts)
      if (p.spin) {
        p.angle += p.spin * dt
        p.place()
      }
    for (const m of this.mixers) m.update(dt)
  }
  // The touchable part under a ray, or null.
  hit(ray) {
    const list = this.parts.filter((p) => p.touchable && p.seen > 0.1)
    if (!list.length) return null
    for (const h of ray.intersectObjects(
      list.map((p) => p.o),
      true,
    )) {
      let part = null,
        seen = true
      for (let o = h.object; o; o = o.parent) {
        if (!o.visible) seen = false
        const p = o.userData.part
        if (p?.touchable && !part) part = p
      }
      if (seen && part) return { part, distance: h.distance }
    }
    return null
  }
  dispose() {
    this.dead = true
    this.abortLoad?.abort()
    wipe(this.group)
  }
}

// A place inside needs an entrance. If the description has none (a part with to="#id"), this one
// is generated, written in the node language.
export function gates(scene, r, color, inner = false) {
  // inner: the gates stand opposite the arrival point and face the center.
  const own = new Set(),
    part = (tag, attrs, children = []) => ({ tag, attrs, children })
  for (const c of scene.children)
    if (c.tag !== 'place')
      walk(c, (e) => {
        if (PARTS.includes(e.tag) && e.attrs.to?.startsWith('#')) own.add(e.attrs.to.slice(1))
      })
  const open = scene.children
    .filter((c) => c.tag === 'place' && (c.attrs.at || !own.has(c.attrs.id)))
    .slice(0, MOST_GATES)
  return open.map((c, i) => {
    const hint = c.attrs.show === 'hint' || !c.attrs.id,
      k = inner
        ? 180 + (i % 2 ? 1 : -1) * (32 + (i >> 1) * Math.min(26, 200 / open.length))
        : 21 + (i % 2 ? -1 : 1) * (48 + (i >> 1) * Math.min(38, 264 / open.length)),
      at =
        c.attrs.at ??
        [Math.sin(rad(k)) * r, inner ? 0 : -0.35, Math.cos(rad(k)) * r].map((v) => +v.toFixed(3)),
      side = +(
        (c.attrs.at ? (Math.atan2(at[0], at[2]) * 180) / Math.PI : k) + (inner ? 180 : 0)
      ).toFixed(2),
      tone = c.attrs.color ?? color
    return part(
      'group',
      {
        at,
        turn: [0, side, 0],
        color: tone,
        scale: inner ? 1.8 : 1,
        ...(hint ? {} : { to: '#' + c.attrs.id }),
      },
      [
        part('door', { at: [0, 0.1, 0], sky: c.attrs.sky, tone, hint }),
        ...(hint || !c.attrs.name
          ? []
          : [part('text', { value: c.attrs.name, at: [0, -0.92, 0], height: 0.24 })]),
      ],
    )
  })
}
export function wipe(o) {
  o.traverse((x) => {
    x.geometry?.dispose()
    for (const m of [x.material].flat())
      if (m) {
        for (const k of ['map', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap']) {
          m[k]?.image?.close?.()
          m[k]?.dispose()
        }
        m.dispose()
      }
  })
}

export async function texture(bytes, side, color = true) {
  const { width, height } = imageInfo(bytes, 3e6),
    k = Math.min(1, side / Math.max(width, height))
  let image = await createImageBitmap(new Blob([bytes]), {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    ...(color ? {} : { colorSpaceConversion: 'none' }),
  })
  if (k < 1) {
    const small = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * k)),
      resizeHeight: Math.max(1, Math.round(image.height * k)),
      resizeQuality: 'high',
    })
    image.close()
    image = small
  }
  const t = new THREE.Texture(image)
  t.flipY = false
  if (color) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}
// r: the result of readGlb. Moving pieces stay separate objects, so the group mirrors the nodes
// of the file.
export async function model(r, side = 1024, owns = (m) => m, tint = null) {
  let last = Promise.resolve() // Images are decoded one after another; each can take 64 MB.
  const maps = new Map()
  const load = async (i, color) => {
    const t = await texture(r.images[i].bytes, side, color)
    t.flipY = false
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    return t
  }
  const map = async (i, color) => {
    if (i === undefined) return null
    const id = i + (color ? 'c' : '')
    if (!maps.has(id)) maps.set(id, (last = last.catch(() => {}).then(() => load(i, color))))
    return maps.get(id)
  }
  const mats = await Promise.all(
    [
      ...r.materials,
      { color: [0.8, 0.8, 0.8], opacity: 1, metal: 0, rough: 0.7, glow: [0, 0, 0], power: 1 },
    ].map(async (m) => {
      const color = new THREE.Color().fromArray(m.color),
        base = {
          color: tint ? color.multiply(new THREE.Color(tint)) : color,
          opacity: m.opacity,
          transparent: !!m.blend,
          alphaTest: m.cut || 0,
          side: m.both ? THREE.DoubleSide : THREE.FrontSide,
          map: await map(m.map, true),
        }
      return m.unlit
        ? new THREE.MeshBasicMaterial(base)
        : new THREE.MeshStandardMaterial({
            ...base,
            metalness: m.metal,
            roughness: m.rough,
            emissive: new THREE.Color().fromArray(m.glow),
            emissiveIntensity: m.power,
            emissiveMap: await map(m.glowMap, true),
            normalMap: await map(m.bump, false),
            normalScale: new THREE.Vector2(m.bumpBy ?? 1, m.bumpBy ?? 1),
            roughnessMap: await map(m.roughMap, false),
            metalnessMap: await map(m.roughMap, false),
          })
    }),
  )
  const kinds = new Map(),
    kind = (i, colors, flat) => {
      const id = [i, colors, flat].join()
      if (!kinds.has(id)) {
        const m = mats[i ?? mats.length - 1].clone()
        m.vertexColors = colors
        if (flat) m.flatShading = true
        if (m.transparent) m.depthWrite = false
        kinds.set(id, owns(m))
      }
      return kinds.get(id)
    }
  const shapes = r.meshes.map((list) =>
    list.map((p) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(p.position, 3))
      if (p.normal) g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3))
      if (p.uv) g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2))
      if (p.color) g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(p.color), 3))
      if (p.index) g.setIndex(new THREE.BufferAttribute(p.index, 1))
      return { g, m: kind(p.material, !!p.color, !p.normal) }
    }),
  )
  const nodes = r.nodes.map((n, i) => {
    const o = new THREE.Group()
    o.name = 'n' + i
    if (n.matrix)
      new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale)
    else {
      o.position.fromArray(n.t)
      o.quaternion.fromArray(n.r)
      o.scale.fromArray(n.s)
    }
    if (n.mesh !== undefined)
      for (const { g, m } of shapes[n.mesh]) {
        const x = new THREE.Mesh(g, m)
        if (m.transparent) x.renderOrder = 2
        o.add(x)
      }
    return o
  })
  const group = new THREE.Group(),
    inner = new THREE.Group()
  r.nodes.forEach((n, i) => n.children.forEach((c) => nodes[i].add(nodes[c])))
  r.roots.forEach((i) => inner.add(nodes[i]))
  group.add(inner)
  const clips = r.clips.map(
    (c, i) =>
      new THREE.AnimationClip(
        'c' + i,
        -1,
        c.channels.map(
          (k) =>
            new (k.path === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack)(
              `n${k.node}.${{ translation: 'position', rotation: 'quaternion', scale: 'scale' }[k.path]}`,
              k.times,
              k.values,
              k.step ? THREE.InterpolateDiscrete : THREE.InterpolateLinear,
            ),
        ),
      ),
  )
  return { group, clips }
}
