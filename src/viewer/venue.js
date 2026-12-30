// Rentable places are an overlay on the existing city plan. Never renumber or
// mutate rooms, faces, towers or roads. The result is serialisable plain data.
// A real tenant already on any door always keeps that individual office.
import * as T from './vendor/three/three.module.js'

const programDoors = ['3-051', '3-490', '3-052']
const position = (r, a, y) => [r * Math.sin(a), y, r * Math.cos(a)]
const radius = (p) => Math.hypot(p.x, p.z)
const arcDistance = (t, f) => {
  const d = t.a < f.from ? f.from - t.a : t.a > f.to ? t.a - f.to : 0
  return t.r * Math.sin(Math.min(d, Math.PI / 2))
}

export function venues(
  { code = 'central', rooms, faces, towers = [], program = code === 'central' ? programDoors : [] },
  taken = () => false,
) {
  const address = (r) => (r.id.includes('/') ? r.id : code + '/' + r.id)
  const house = new Set(program.map((id) => (id.includes('/') ? id : code + '/' + id)))
  const closed = (r) => house.has(address(r)) || !!r.tenant || taken(address(r))
  const fixed = (r) => closed(r) || address(r) === code + '/3-042'
  const places = [],
    byOffice = {},
    retired = new Set()
  const rows = faces.map((f) => ({
    f,
    doors: rooms.slice(f.first, f.first + f.count * f.storeys),
  }))
  const add = (kind, doors, f, extra = {}) => {
    const first = doors[0],
      offices = doors.map(address)
    const p = {
      id: offices[0],
      kind,
      offices,
      level: first.level.no,
      storey: first.storey,
      free: !doors.some(closed),
      program: house.has(offices[0]),
      front: [first.front.x, first.front.y, first.front.z],
      turn: first.turn,
      normal: [first.normal.x, 0, first.normal.z],
      street: first.street,
      size: [doors.reduce((w, r) => w + r.w, 0), first.h, first.d],
      shell: { first: first.index, count: doors.length, side: f.side },
      ...extra,
    }
    for (const id of offices) {
      if (Object.hasOwn(byOffice, id)) throw Error('Overlapping place ' + id)
      byOffice[id] = places.length
    }
    places.push(p)
  }

  // A hall: one uninterrupted wing, open at both ends to the cross streets. Its depth stays within
  // one row of offices, also at a bend. Towers that collide with the raised roof are removed; no
  // street is moved.
  for (const { f, doors } of rows) {
    if (f.side !== 1 || f.count < 6 || doors.some(fixed)) continue
    const r = doors[0],
      bottom = r.front.y,
      top = bottom + 3 * r.h
    const inner = f.r - r.d,
      outer = f.r,
      width = (f.to - f.from) * f.r
    if (width < 6 * 128 || rows.some(({ f: g }) => g.level.y > f.level.y && g.level.y - 30 < top))
      continue
    if (Math.hypot(outer + 8, Math.max(Math.abs(top), Math.abs(bottom))) >= 2400) continue
    towers.forEach((t, index) => {
      const w = 1.7 * t.wide + 5
      if (
        t.r + w >= inner &&
        t.r - w <= outer &&
        arcDistance(t, f) <= w &&
        Math.max(t.y, t.y + t.h) > bottom &&
        Math.min(t.y, t.y + t.h) < top + 8
      )
        retired.add(index)
    })
    const lane = (inner + outer) / 2,
      n = Math.ceil(((f.to - f.from) * lane) / 24),
      half = 22
    const flight = Array.from({ length: n + 1 }, (_, i) =>
      position(lane, f.from + ((f.to - f.from) * i) / n, bottom + 58),
    )
    add('hall', doors, f, {
      size: [width, top - bottom, r.d],
      columns: f.count,
      storeys: 3,
      clear: { inner, outer, from: f.from, to: f.to, bottom, top },
      // The building pass omits the original partitions, floors above the entrance, cornice and end
      // walls. The two short sides are portals.
      remove: {
        rooms: doors.map((r) => r.index),
        towers: [...retired],
        roof: true,
        endWalls: true,
      },
      through: { points: flight, half },
      openFront: true,
    })
    break
  }
  // A tower is rented as a whole through the closest office on the roof row. That office's door
  // remains its address.
  const candidates = towers
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => !retired.has(i) && t.h > 0)
    .sort((a, b) => b.t.h - a.t.h || a.i - b.i)
  for (const { t, i } of candidates) {
    const row = rows.find(
      ({ f }) =>
        f.side === 1 &&
        f.mid === t.r &&
        t.a >= f.from &&
        t.a < f.to &&
        Math.abs(t.y - (f.level.y + 8 + f.storeys * 107 + 16)) < 0.01,
    )
    if (!row) continue
    const { f, doors } = row
    const r = doors[(f.storeys - 1) * f.count + Math.floor((t.a - f.from) / f.step)]
    if (!r || fixed(r) || Object.hasOwn(byOffice, address(r))) continue
    add('tower', [r], f, {
      tower: i,
      size: [2 * t.wide, t.h, 2 * t.wide],
      base: position(t.r, t.a, t.y),
    })
    break
  }
  let ordinal = 0
  for (const { f, doors } of rows)
    for (let floor = 0; floor < f.storeys; floor++) {
      const row = doors.slice(floor * f.count, (floor + 1) * f.count)
      for (let i = 0; i < row.length;) {
        const r = row[i]
        if (Object.hasOwn(byOffice, address(r))) {
          i++
          continue
        }
        const pattern = ['window', 'office', 'shop', 'office', 'dock', 'office', 'shop', 'office']
        let kind = fixed(r) ? 'office' : pattern[ordinal++ % pattern.length]
        let count = 1
        if (kind === 'shop') {
          const max = 2 + (r.index % 3)
          while (
            count < max &&
            i + count < row.length &&
            !fixed(row[i + count]) &&
            !Object.hasOwn(byOffice, address(row[i + count]))
          )
            count++
          if (count === 1) kind = 'office'
        }
        const extra =
          kind === 'window'
            ? { size: [r.w, 36, 8] }
            : kind === 'dock'
              ? { landing: position(radius(r.front) - f.side * 54, r.a, r.front.y + 12) }
              : kind === 'shop'
                ? { openFront: true }
                : {}
        add(kind, row.slice(i, i + count), f, extra)
        i += count
      }
    }
  if (Object.keys(byOffice).length !== rooms.length) throw Error('Incomplete plan')
  return { version: 1, code, places, byOffice }
}

export function venueAt(layout, id) {
  const key = id.includes('/') ? id : layout.code + '/' + id
  return layout.places[layout.byOffice[key]] ?? null
}

// Sign texts per language. Sizes are in plan units (metres).
const words = {
  en: 'FOR RENT|Window|Office|Shop|Hall|Tower|Dock',
  de: 'ZU MIETEN|Fenster|Büro|Laden|Halle|Turm|Dock',
  fr: 'À LOUER|Vitrine|Bureau|Boutique|Halle|Tour|Quai',
  es: 'EN ALQUILER|Escaparate|Oficina|Tienda|Pabellón|Torre|Muelle',
  pt: 'PARA ALUGAR|Vitrine|Escritório|Loja|Pavilhão|Torre|Doca',
  it: 'IN AFFITTO|Vetrina|Ufficio|Negozio|Padiglione|Torre|Molo',
  pl: 'DO WYNAJĘCIA|Witryna|Biuro|Sklep|Hala|Wieża|Dok',
  tr: 'KİRALIK|Vitrin|Ofis|Mağaza|Salon|Kule|İskele',
  uk: 'В ОРЕНДУ|Вітрина|Офіс|Крамниця|Зала|Вежа|Док',
  ja: '入居者募集|ショーケース|オフィス|店舗|ホール|タワー|ドック',
  zh: '出租|橱窗|办公室|商店|展厅|塔楼|码头',
  hi: 'किराये पर|शोकेस|कार्यालय|दुकान|हॉल|टावर|डॉक',
  ar: 'للإيجار|واجهة|مكتب|متجر|قاعة|برج|رصيف',
}
export function signText(place, locale = 'en') {
  const lang = String(locale).toLowerCase().split('-')[0]
  const [title, ...types] = (Object.hasOwn(words, lang) ? words[lang] : words.en).split('|')
  const type = types[['window', 'office', 'shop', 'hall', 'tower', 'dock'].indexOf(place.kind)]
  const size =
    place.size
      .slice(0, 2)
      .map((n) => Math.round(n))
      .join(' × ') + ' m'
  return { title, type, size, address: place.id, rtl: lang === 'ar' }
}

function drawSign(sprite, p, locale) {
  const label = signText(p, locale)
  const map = sprite.material.map,
    c = map.image,
    g = c.getContext('2d')
  g.clearRect(0, 0, c.width, c.height)
  const gradient = g.createLinearGradient(0, 0, c.width, 0)
  gradient.addColorStop(0, 'rgba(9,43,59,.96)')
  gradient.addColorStop(1, 'rgba(2,18,31,.96)')
  g.fillStyle = gradient
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#86e4f7'
  g.fillRect(0, 0, 6, c.height)
  g.fillRect(c.width - 54, 0, 54, 4)
  g.fillRect(c.width - 4, 0, 4, 36)
  const write = (value, x, y, size, color, align, max, rtl = false) => {
    g.direction = rtl ? 'rtl' : 'ltr'
    g.textAlign = align
    g.textBaseline = 'middle'
    g.font =
      '600 ' +
      size +
      'px "Segoe UI", "Yu Gothic", "Microsoft YaHei", "Nirmala UI", Tahoma, sans-serif'
    g.fillStyle = color
    g.fillText(value, x, y, max)
  }
  write(label.title, 44, 74, 87, '#e1faff', 'left', 597, label.rtl)
  write(label.type, 980, 74, 61, '#94ddf3', 'right', 304, label.rtl)
  g.fillStyle = '#267389'
  g.fillRect(44, 134, 936, 2)
  write(label.address, 44, 192, 65, '#c4f2ff', 'left', 548)
  write(label.size, 980, 192, 55, '#abdcf2', 'right', 378)
  sprite.userData = { label, id: p.id, locale }
  map.needsUpdate = true
}

// At most three signs. Occupied, back-facing and distant fronts are filtered out, then close,
// centred and already visible signs are preferred. Projected rectangles are kept apart by a gap.
// Depth testing hides signs behind walls.
export class RentSigns {
  constructor(group, layout) {
    this.group = group
    this.signs = Array.from({ length: 3 }, () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 })
      const map = new T.CanvasTexture(canvas)
      map.colorSpace = T.SRGBColorSpace
      const sprite = new T.Sprite(
        new T.SpriteMaterial({
          map,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          fog: false,
        }),
      )
      sprite.visible = false
      sprite.renderOrder = 8
      group.add(sprite)
      return sprite
    })
    this.setLayout(layout)
  }
  setLayout(layout) {
    this.candidates = layout.places
      .filter((p) => p.free)
      .map((p) => {
        const normal = new T.Vector3(...p.normal)
        const anchor = new T.Vector3(...p.front).addScaledVector(normal, 2)
        anchor.y += 57
        return { p, normal, anchor }
      })
    this.hide()
  }
  hide() {
    for (const s of this.signs) s.visible = false
  }
  dispose() {
    for (const s of this.signs) {
      s.removeFromParent()
      s.material.map.dispose()
      s.material.dispose()
    }
    this.signs.length = 0
  }
  update(camera, locale = 'en', available = () => true) {
    const group = this.group
    group.updateWorldMatrix(true, false)
    camera.updateWorldMatrix(true, false)
    const eye = group.worldToLocal(camera.getWorldPosition(new T.Vector3()))
    const proj = new T.Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(group.matrixWorld)
    const focus = new T.Vector3(),
      delta = new T.Vector3(),
      ranked = []
    const previous = new Set(this.signs.filter((s) => s.visible).map((s) => s.userData.id))
    const fx = camera.projectionMatrix.elements[0],
      fy = camera.projectionMatrix.elements[5]
    for (const c of this.candidates) {
      delta.subVectors(eye, c.anchor)
      const d = delta.length()
      if (d < 2 || d > 680 || delta.dot(c.normal) < 0.39 * d) continue
      focus.copy(c.anchor).applyMatrix4(proj)
      if (focus.z < 0 || focus.z > 1 || Math.abs(focus.x) > 0.91 || Math.abs(focus.y) > 0.93)
        continue
      const width = Math.min(115, d * 0.43, (d * 1.21) / fx)
      const w = (width * fx) / (2 * d),
        h = (width * fy) / (8 * d)
      if (Math.abs(focus.x) + w > 1 || Math.abs(focus.y) + h > 1 || !available(c.p)) continue
      const score = d / 500 + Math.hypot(focus.x, focus.y) - (previous.has(c.p.id) ? 0.15 : 0)
      ranked.push({ ...c, x: focus.x, y: focus.y, w, h, width, score })
    }
    const selected = []
    for (const c of ranked.sort((a, b) => a.score - b.score)) {
      if (
        selected.some(
          (b) => Math.abs(b.x - c.x) < b.w + c.w + 0.055 && Math.abs(b.y - c.y) < b.h + c.h + 0.055,
        )
      )
        continue
      selected.push(c)
      if (selected.length === 3) break
    }
    this.signs.forEach((s, i) => {
      const row = selected[i]
      s.visible = !!row
      if (!row) return
      if (s.userData.id !== row.p.id || s.userData.locale !== locale) drawSign(s, row.p, locale)
      s.position.copy(row.anchor)
      s.scale.set(row.width, row.width / 4, 1)
    })
    return selected.map((c) => c.p.id)
  }
}

// Holograms use the GLB reader and renderer of the viewer. Original maps, material parameters,
// hierarchy and orientation are kept. A moving model is shown in its rest pose. No timed noise,
// flashing or per-frame textures.
const vector = () => new T.Vector3()
const ink = '#77eaff'
const pedestal = () => {
  const shape = new T.Mesh(
    new T.PlaneGeometry(1.48, 1.48),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: [
        'varying vec2 p;',
        'void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      ].join('\n'),
      fragmentShader: [
        'varying vec2 p;',
        'void main(){',
        '  float r=length(p), aa=max(fwidth(r),.002);',
        '  float halo=exp(-abs(r-.76)*20.);',
        '  float rim=1.-smoothstep(.006,.006+aa,abs(r-.76));',
        '  float thin=1.-smoothstep(.001,.001+aa,abs(r-.81));',
        '  float field=(1.-smoothstep(.74,.77,r))*(.2+.65*exp(-r*r*5.));',
        '  float v=field+.46*halo+.81*rim+.42*thin;',
        '  gl_FragColor=vec4(mix(vec3(.016,.14,.27),vec3(.56,.96,1.),rim),min(v,1.));',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
    }),
  )
  shape.rotation.x = -Math.PI / 2
  return shape
}

function projection(material, solid) {
  // A depth-only pass fixes the nearest surface before blending, so that a rotating model with
  // several parts does not pop when two centres swap draw order.
  material.transparent = true
  material.forceSinglePass = true
  material.depthWrite = false
  material.polygonOffset = true
  material.polygonOffsetFactor = 1
  material.polygonOffsetUnits = 1
  material.customProgramCacheKey = () => 'venue-projection-1'
  material.onBeforeCompile = (shader) => {
    const varyings = 'varying vec3 holoEye, holoNormal;\n'
    shader.uniforms.holoSolid = solid
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        [
          '#include <project_vertex>',
          'holoEye=-mvPosition.xyz;holoNormal=normalMatrix*normal;',
        ].join('\n'),
      )
    shader.fragmentShader =
      varyings +
      'uniform float holoSolid;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        [
          'vec3 hn=holoNormal/max(.000001,length(holoNormal));',
          'float f=pow(1.-clamp(abs(dot(hn,normalize(holoEye))),0.,1.),2.3);',
          'float l=.38+.55*abs(dot(hn,vec3(-.351,.80,.485)));',
          'vec3 projected=vec3(.003,.40,.68)*l+vec3(.36,.88,1.)*f+outgoingLight*.13;',
          'outgoingLight=mix(projected,outgoingLight,holoSolid);',
          'diffuseColor.a*=mix(.54+.42*f,1.,holoSolid);',
          '#include <opaque_fragment>',
        ].join('\n'),
      )
  }
}

function decorate(model, solid, centre, diameter) {
  const all = [],
    meshes = [],
    pieces = [],
    edges = new Map(),
    depth = new Map()
  model.traverse((o) => {
    if (o.isMesh) all.push(o)
  })
  const wire = new T.LineBasicMaterial({
    color: ink,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  })
  // Each GLB node is one part, keeping its materials together. With a single node, its primitives
  // are the parts.
  const nodes = [...new Set(all.map((m) => m.parent))]
  const groups =
    nodes.length === 1 ? all.map((m) => [m]) : nodes.map((n) => all.filter((m) => m.parent === n))
  for (const [i, group] of groups.entries()) {
    const bound = new T.Box3()
    for (const mesh of group) bound.expandByObject(mesh, true)
    const direction = bound
      .getCenter(vector())
      .sub(centre)
      .multiplyScalar(1 / diameter)
    if (direction.lengthSq() < 0.0025) {
      const t = (i * Math.PI * 2) / groups.length
      direction.set(Math.cos(t), 0.68 * Math.sin(t), 0.34 * Math.sin(2 * t))
    }
    direction.normalize().multiplyScalar(0.37 * diameter)
    const toLocal = group[0].parent.matrixWorld.clone().invert()
    const offset = direction.applyMatrix4(toLocal).sub(vector().applyMatrix4(toLocal))
    pieces.push({ meshes: group.map((mesh) => ({ mesh, base: mesh.position.clone() })), offset })
  }
  for (const mesh of all) {
    const { geometry: g, material: m } = mesh
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    if (!depth.has(m)) {
      const pass = new T.MeshDepthMaterial({
        side: m.side,
        map: m.map,
        alphaTest: m.alphaTest,
        colorWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
      depth.set(m, pass)
      projection(m, solid)
    }
    const mask = new T.Mesh(g, depth.get(m))
    mask.renderOrder = -2
    mesh.renderOrder = 2
    mesh.add(mask)
    if (!edges.has(g)) edges.set(g, new T.EdgesGeometry(g, 27))
    const outline = edges.get(g)
    if (outline.getAttribute('position').count) {
      const lines = new T.LineSegments(outline, wire)
      lines.renderOrder = 3
      mesh.add(lines)
    }
    meshes.push(mesh)
  }
  return { pieces, meshes, wire }
}

// One collection per visible place. at: centre of the pedestal in local units. hit() returns only
// an item whose mesh the ray hits. name and board are plain text for the caller to show beside the
// selected object.
export class Exhibits {
  constructor(parent) {
    this.root = new T.Group()
    parent.add(this.root)
    this.items = []
    this.active = null
    this.triangles = 0
    this.disposed = false
  }
  async add(
    bytes,
    { size = 2, at = [0, 0, 0], turn = [0, 0, 0], spin = 0.21, name = '', board = '' } = {},
  ) {
    if (
      !Array.isArray(at) ||
      at.length !== 3 ||
      !at.every(Number.isFinite) ||
      !Array.isArray(turn) ||
      turn.length !== 3 ||
      !turn.every(Number.isFinite) ||
      !Number.isFinite(size) ||
      size <= 0 ||
      !Number.isFinite(spin)
    )
      throw Error('Ungültige Position oder Größe')
    if (this.bounds) {
      // Half diagonal of a unit cube plus 0.37 for separated parts. This covers every rotation and
      // the pedestal, also with nested parts.
      const r = size * 1.24
      if (at.some((v, i) => Math.abs(v + (i === 1 ? 0.79 * size : 0)) + r > this.bounds[i]))
        throw Error('Das Exponat passt nicht in dieses Büro')
    }
    const [{ readGlb }, { model, wipe }] = await Promise.all([
      import('./glb.mjs'),
      import('./build.js'),
    ])
    if (this.disposed) throw Error('Closed exhibition')
    const data = readGlb(bytes)
    if (this.items.length >= 400 || this.triangles + data.triangles > 1500000)
      throw Error('Zu viele Exponate oder Dreiecke')
    const { group } = await model(data)
    if (this.disposed || this.items.length >= 400 || this.triangles + data.triangles > 1500000) {
      wipe(group)
      throw Error('Ausstellung geschlossen oder voll')
    }
    const bounds = new T.Box3().setFromObject(group, true)
    const centre = bounds.getCenter(vector()),
      extent = bounds.getSize(vector())
    const diameter = Math.max(extent.x, extent.y, extent.z)
    if (!Number.isFinite(diameter) || diameter <= 0 || !Number.isFinite(size) || size <= 0) {
      wipe(group)
      throw Error('Das Modell hat keine sichtbare Größe')
    }
    const root = new T.Group(),
      rotor = new T.Group(),
      orientation = new T.Group(),
      solid = { value: 0 }
    const { pieces, meshes, wire } = decorate(group, solid, centre, diameter)
    root.position.fromArray(at)
    root.scale.setScalar(size)
    root.add(pedestal(), rotor)
    rotor.position.y = 0.79
    rotor.add(orientation)
    orientation.rotation.set(...turn.map(T.MathUtils.degToRad))
    orientation.scale.setScalar(1 / diameter)
    group.position.copy(centre).negate()
    orientation.add(group)
    const item = {
      root,
      rotor,
      wire,
      meshes,
      pieces,
      solid,
      spin: T.MathUtils.clamp(spin, -0.6, 0.6),
      name,
      board,
      size,
      apart: 0,
      triangles: data.triangles,
    }
    this.items.push(item)
    this.triangles += item.triangles
    this.root.add(root)
    return item
  }
  hit(ray) {
    if (!this.root.visible || this.disposed) return null
    const hits = ray.intersectObjects(
      this.items.filter((i) => i.root.visible).flatMap((i) => i.meshes),
      false,
    )
    if (!hits.length) return null
    return this.items.find((i) => i.meshes.includes(hits[0].object)) ?? null
  }
  select(item) {
    this.active = item !== this.active && this.items.includes(item) ? item : null
    return this.active
  }
  update(camera, seconds) {
    if (this.lease && !this.lease()) this.dispose()
    if (this.disposed || !this.root.visible) return
    const eye = camera.getWorldPosition(vector()),
      at = vector(),
      scale = vector()
    const dt = T.MathUtils.clamp(seconds, 0, 0.1)
    for (const item of this.items) {
      const { rotor, root, wire, solid, pieces } = item
      if (!root.visible) continue
      rotor.rotation.y = (rotor.rotation.y + item.spin * dt) % (2 * Math.PI)
      const d =
        rotor.getWorldPosition(at).distanceTo(eye) / Math.max(0.000001, root.getWorldScale(scale).x)
      solid.value = 1 - T.MathUtils.smoothstep(d, 1.95, 4.7)
      wire.opacity = 0.61 - 0.53 * solid.value
      const target = this.active === item && pieces.length > 1 ? 1 : 0
      if (item.apart === target) continue
      const open = T.MathUtils.damp(item.apart, target, 6.6, dt)
      item.apart = Math.abs(target - open) < 0.001 ? target : open
      for (const { meshes, offset } of pieces)
        for (const { mesh, base } of meshes)
          mesh.position.copy(base).addScaledVector(offset, item.apart)
    }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.root.removeFromParent()
    const resources = new Set()
    this.root.traverse((o) => {
      if (o.geometry) resources.add(o.geometry)
      if (!o.material) return
      resources.add(o.material)
      for (const t of Object.values(o.material)) if (t?.isTexture) resources.add(t)
    })
    for (const object of resources) {
      object.image?.close?.()
      object.dispose()
    }
    this.root.clear()
    this.items = []
    this.active = null
    this.triangles = 0
  }
}

// The offices of the open rings as a rental layout. plan.js owns the order and thresholds. Pass the
// same taken value and isOpen function as the city uses, and refresh the layout when occupancy
// changes.
export function ringOffices(rooms, taken, isOpen) {
  const places = [],
    byOffice = {}
  for (const r of rooms) {
    if (programDoors.includes(r.id) || !isOpen(r.id, taken)) continue
    const id = 'central/' + r.id
    byOffice[id] = places.length
    places.push({
      id,
      offices: [id],
      kind: 'office',
      level: r.level.no,
      storey: r.storey,
      free: !r.tenant && !taken?.has?.(r.id),
      front: r.front.toArray(),
      normal: r.normal.toArray(),
      turn: r.turn,
      street: r.street,
      size: [r.w, r.h, r.d],
      shell: { first: r.index, count: 1 },
    })
  }
  return { version: 1, code: 'central', places, byOffice }
}

// Attach exhibits only for the current tenant, after city.fill(). Positions and sizes are in a
// local box covering the middle of the office. Dispose on the next city renewal; a lost lease also
// closes on the next frame.
export function officeExhibits(parent, room, taken, isOpen) {
  const tenant = room?.tenant,
    node = tenant?.node
  const allowed = () =>
    !!node &&
    !tenant.example &&
    !tenant.house &&
    !programDoors.includes(room.id) &&
    room.tenant?.node === node &&
    typeof isOpen === 'function' &&
    isOpen(room.id, taken)
  if (!allowed()) return null
  const collection = new Exhibits(parent)
  collection.address = 'central/' + room.id
  collection.lease = allowed
  collection.bounds = [12.5, 10, 10]
  const g = collection.root
  g.position.copy(room.front).addScaledVector(room.normal, -room.d / 2)
  g.position.y += room.h / 2
  g.rotation.y = room.turn
  g.scale.setScalar(
    Math.min(
      (room.w * (1 - Math.abs(room.taper)) * 0.85) / 25,
      (room.h * 0.85) / 20,
      (room.d * 0.8) / 20,
    ),
  )
  return collection
}
