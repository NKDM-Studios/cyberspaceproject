// Runs the code that the owner's AI wrote for "make" once, in a worker inside a locked frame
// (sandbox.html): no network, storage or files, only the named images. The result is a plain model.
// Classic script; studio.js prepends three.js and mergeGeometries. Visitors get only the model.
/* global THREE, mergeGeometries */
const MOST = { triangles: 60000, vertices: 180000, side: 1024, images: 12, nodes: 480, frames: 160 }
const say = (type, more = {}, give = []) => self.postMessage({ type, ...more }, give)

self.onmessage = async ({ data }) => {
  const notes = [],
    note = (t) => {
      if (notes.length < 14 && !notes.includes(t)) notes.push(t)
    }
  try {
    // Globals available to the code.
    let s = data.seed >>> 0 || 7
    const random = () => (s = (Math.imul(s, 48271) >>> 0) % 2147483647 || 1) / 2147483647,
      pictures = new Map(),
      scene = new THREE.Group(),
      moves = []
    Math.random = random // Seeded, so the same code gives the same result.
    const canvas = (w = 512, h = 512) => new OffscreenCanvas(w, h)
    const image = (name) => {
      const p = data.images[name]
      if (!p)
        throw new Error(
          trText('maker.imageMissingReceivedListReferences', {
            v0: name,
            v1: Object.keys(data.images).join(', ') || '–',
          }),
        )
      if (!pictures.has(name)) {
        const c = canvas(p.width, p.height)
        c.getContext('2d').putImageData(
          new ImageData(new Uint8ClampedArray(p.data), p.width, p.height),
          0,
          0,
        )
        pictures.set(name, c)
      }
      return pictures.get(name)
    }
    const animate = (object, seconds, fn, { frames } = {}) => {
      if (!object?.isObject3D || typeof seconds !== 'number' || typeof fn !== 'function')
        throw new Error(trText('maker.animateObjectSecondsTNeeds'))
      moves.push({ object, seconds: Math.min(600, Math.max(0.1, seconds)), fn, frames })
      return object
    }
    const no = (what) => () => {
      throw new Error(what)
    }
    const document = {
      createElement: (t) =>
        String(t).toLowerCase() === 'canvas'
          ? canvas(300, 150)
          : no(trText('maker.createelementIsUnavailableUseCanvas', { v0: t }))(),
      createElementNS: (_, t) => document.createElement(t),
    }
    const window = {
      document,
      devicePixelRatio: 1,
      innerWidth: 1024,
      innerHeight: 640,
      addEventListener() {},
    }
    const loop = no(trText('maker.useAnimateInsteadOfRequestAnimationFrame'))
    const print = (...a) =>
      note(
        trText('maker.output') +
          a
            .map((x) => {
              try {
                return typeof x === 'object' ? JSON.stringify(x) : String(x)
              } catch {
                return String(x)
              }
            })
            .join(' ')
            .slice(0, 300),
      )
    const console = { log: print, info: print, warn: print, error: print, debug: print }

    // Run the code.
    const code = data.code
      .replace(/^\s*import\s[^;\n]*?from\s*['"][^'"]+['"]\s*;?/gm, (m) => m.replace(/[^\n]/g, ''))
      .replace(/^(\s*)export\s+default\s+/m, '$1__made = ')
      .replace(/^(\s*)export\s+(?=const|let|var|function|class|async)/gm, '$1')
    const names = {
      THREE,
      scene,
      image,
      animate,
      random,
      canvas,
      mergeGeometries,
      BufferGeometryUtils: { mergeGeometries },
      node: data.node,
      document,
      window,
      console,
      requestAnimationFrame: loop,
      setInterval: loop,
      fetch: no(trText('maker.networkDisabledSupplyPicturesIn')),
      XMLHttpRequest: undefined,
      WebSocket: undefined,
      importScripts: undefined,
      indexedDB: undefined,
      caches: undefined,
      navigator: undefined,
      self: undefined,
      globalThis: undefined,
      postMessage: undefined,
      close: undefined,
    }
    const Run = Object.getPrototypeOf(async () => {}).constructor
    let made
    try {
      made = await new Run(
        ...Object.keys(names),
        `let __made; const __back = await (async () => { ${code}\n})(); return __back ?? __made;`,
      )(...Object.values(names))
    } catch (e) {
      const at = /<anonymous>:(\d+):(\d+)/.exec(e?.stack ?? '')
      throw Object.assign(new Error(e?.message ?? String(e)), {
        line: at ? Math.max(1, +at[1] - 2) : 0,
      })
    }
    if (typeof made === 'function')
      made = await made(THREE, {
        scene,
        image,
        animate,
        random,
        canvas,
        mergeGeometries,
        node: data.node,
      })
    if (Array.isArray(made)) {
      for (const o of made) scene.add(o)
      made = null
    }
    if (made?.scene?.isObject3D) made = made.scene
    if (made?.isBufferGeometry)
      made = new THREE.Mesh(made, new THREE.MeshStandardMaterial({ color: data.node.color }))
    if (made && !made.isObject3D) throw new Error(trText('maker.returnATHREEObject3D'))
    const root = made ?? scene
    if (made && made !== scene && scene.children.length) {
      let above = made
      while (above && above !== scene) above = above.parent
      if (!above) made.add(...scene.children.slice())
    }

    // Motion is sampled as position, rotation and scale; nothing else can move.
    const times = new Map()
    for (const m of moves) {
      const o = m.object,
        count = Math.min(MOST.frames, Math.max(9, m.frames ?? Math.round(m.seconds * 12) + 1)),
        rest = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() },
        out = { seconds: m.seconds, count, p: [], q: [], s: [] }
      let last = null
      for (let i = 0; i < count; i++) {
        m.fn(i / (count - 1), o)
        const q = o.quaternion.clone()
        if (last && last.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
        last = q
        out.p.push(...o.position.toArray())
        out.q.push(...q.toArray())
        out.s.push(...o.scale.toArray())
      }
      o.position.copy(rest.p)
      o.quaternion.copy(rest.q)
      o.scale.copy(rest.s)
      times.set(o, out)
    }
    root.updateMatrixWorld(true)

    // Everything at rest relative to the same moving object is merged into one shape per material.
    const images = [],
      pictureIds = new Map(),
      groups = new Map(),
      sizes = []
    let triangles = 0,
      vertices = 0
    const holder = (o) => {
      for (; o && o !== root.parent; o = o.parent) if (times.has(o)) return o
      return null
    }
    const V = new THREE.Vector3()
    async function picture(t, what) {
      if (!t) return undefined
      const src = t.image ?? t.source?.data
      if (!src) {
        note(trText('maker.emptyTexture', { v0: what }))
        return undefined
      }
      if (pictureIds.has(src)) return pictureIds.get(src)
      if (images.length >= MOST.images)
        throw new Error(trText('maker.atMostTexturesPerModel', { v0: MOST.images }))
      const w = src.width,
        h = src.height,
        k = Math.min(1, MOST.side / Math.max(w, h))
      if (k < 1) note(trText('maker.textureReducedFromTo', { v0: w, v1: h, v2: MOST.side }))
      let from = src
      if (src.data && !(src instanceof OffscreenCanvas)) {
        const n = w * h,
          d = new Uint8ClampedArray(n * 4),
          per = src.data.length / n,
          unit = src.data instanceof Float32Array ? 255 : 1
        for (let i = 0; i < n; i++)
          for (let j = 0; j < 4; j++)
            d[i * 4 + j] =
              j < per
                ? src.data[i * per + j] * unit
                : j === 3
                  ? 255
                  : per === 1
                    ? src.data[i * per] * unit
                    : 0
        from = canvas(w, h)
        from.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0)
      }
      const c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))),
        g = c.getContext('2d')
      g.drawImage(from, 0, 0, c.width, c.height)
      const blob = await c.convertToBlob({ type: 'image/webp', quality: 0.88 }),
        type = blob.type === 'image/webp' ? 'webp' : 'png'
      images.push({ type, bytes: new Uint8Array(await blob.arrayBuffer()) })
      pictureIds.set(src, images.length - 1)
      return images.length - 1
    }
    async function material(m) {
      if (m.isShaderMaterial || m.isRawShaderMaterial)
        throw new Error(trText('maker.customShadersAreUnavailableVisitors'))
      if (m.isMeshMatcapMaterial || m.isMeshNormalMaterial || m.isMeshDepthMaterial)
        note(trText('maker.convertedToABasicMaterial', { v0: m.type }))
      if (m.clearcoat || m.sheen || m.iridescence || m.transmission)
        note(trText('maker.meshphysicalmaterialIsReducedToIts'))
      const glass = m.transmission > 0 ? 1 - m.transmission * 0.72 : 1,
        plain = !!m.isMeshBasicMaterial || !!m.isLineBasicMaterial || !!m.isPointsMaterial,
        glow =
          m.emissive && !plain
            ? m.emissive.clone().multiplyScalar(m.emissiveIntensity ?? 1)
            : new THREE.Color(0),
        power = Math.max(1, glow.r, glow.g, glow.b)
      if (m.roughnessMap && m.metalnessMap && m.roughnessMap !== m.metalnessMap)
        note(trText('maker.roughnessAndMetalnessMapsUse'))
      return {
        opacity: Math.min(1, Math.max(0, m.opacity ?? 1)) * glass,
        blend: !!m.transparent || glass < 1,
        cut: m.alphaTest || 0,
        metal: m.metalness ?? 0,
        rough: m.roughness ?? (m.shininess ? Math.max(0.15, 1 - Math.sqrt(m.shininess) / 12) : 0.8),
        glow: glow.toArray().map((x) => x / power),
        power,
        both: m.side !== THREE.FrontSide,
        unlit: plain,
        bumpBy: m.normalScale?.x ?? 1,
        map: await picture(m.map, 'map'),
        roughMap: await picture(m.roughnessMap ?? m.metalnessMap, 'roughnessMap'),
        bump: await picture(m.normalMap, 'normalMap'),
        glowMap: await picture(m.emissiveMap, 'emissiveMap'),
      }
    }
    const looks = new Map(),
      look = async (m) => {
        if (!looks.has(m)) looks.set(m, await material(m))
        return looks.get(m)
      }
    async function add(o, geometry, m, matrix, tint) {
      const count = (geometry.index?.count ?? geometry.attributes.position.count) / 3
      triangles += count
      vertices += geometry.attributes.position.count
      if (triangles > MOST.triangles || vertices > MOST.vertices * 2)
        throw new Error(
          trText('maker.overTrianglesLargestPartsReduce', {
            v0: MOST.triangles,
            v1: (sizes.length ? sizes : [[o.name || o.geometry?.type || o.type, count]])
              .sort((a, b) => b[1] - a[1])
              .slice(0, 4)
              .map(([n, c]) => `${n} ${Math.round(c)}`)
              .join(', '),
          }),
        )
      const kind = await look(m),
        by = holder(o),
        flat = !!m.flatShading,
        t = m.map ?? m.emissiveMap ?? m.normalMap ?? m.roughnessMap ?? m.metalnessMap
      const color = new THREE.Color(1, 1, 1)
      if (m.color) color.copy(m.color)
      if (tint) color.multiply(tint)
      const inner = by
          ? new THREE.Matrix4().copy(by.matrixWorld).invert().multiply(matrix)
          : new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(matrix),
        key = [by?.uuid ?? '', flat, !!t, JSON.stringify(kind)].join('|')
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { by, flat, mapped: !!t, kind, colors: new Set(), pieces: [] }))
      const painted = m.vertexColors && geometry.attributes.color
      g.colors.add(
        painted ? 'many' : color.getHexString(THREE.LinearSRGBColorSpace) + color.r.toFixed(4),
      )
      if (t) t.updateMatrix?.()
      g.pieces.push({ geometry, matrix: inner, color, painted, t })
    }
    const beam = (a, b, r) => {
      const d = V.subVectors(b, a),
        l = d.length()
      if (l < 1e-6) return null
      const g = new THREE.CylinderGeometry(r, r, l, 4, 1, true)
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          a.clone().add(b).multiplyScalar(0.5),
          new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            d.clone().normalize(),
          ),
          new THREE.Vector3(1, 1, 1),
        ),
      )
      return g
    }
    const all = []
    root.traverseVisible((o) => all.push(o))
    const whole = new THREE.Box3().setFromObject(root),
      extent = Math.max(1e-3, whole.isEmpty() ? 1 : whole.getSize(new THREE.Vector3()).length())
    for (const o of all) {
      if (o.isSkinnedMesh) throw new Error(trText('maker.skinnedmeshBonesAreUnavailable'))
      if (o.isLight) {
        note(trText('maker.lightsAreOmitted'))
        continue
      }
      if (o.isSprite) {
        note(trText('maker.spritesAreUnavailableUseA'))
        continue
      }
      const p = o.geometry?.attributes?.position
      if (!p) continue
      if (Object.keys(o.geometry.morphAttributes ?? {}).length)
        note(trText('maker.morphTargetsAreOmitted'))
      if (o.isLine || o.isPoints) {
        // Drawn as thin solids, because lines have no thickness in the 3D view.
        const list = [],
          m = Array.isArray(o.material) ? o.material[0] : o.material,
          r = o.isPoints
            ? (m.size ?? 1) / 2
            : Math.max(extent * 0.0016, (m.linewidth ?? 1) * extent * 0.0012),
          at = (i) => new THREE.Vector3().fromBufferAttribute(p, i),
          ix = o.geometry.index,
          n = ix ? ix.count : p.count,
          get = (i) => at(ix ? ix.getX(i) : i)
        if (n > 7000)
          throw new Error(trText('maker.hasPointsMaximum7000Use', { v0: o.type, v1: n }))
        if (o.isPoints)
          for (let i = 0; i < n; i++)
            list.push(new THREE.OctahedronGeometry(r).toNonIndexed().translate(...get(i).toArray()))
        else
          for (let i = 0; i + 1 < n; i += o.isLineSegments ? 2 : 1) {
            const g = beam(get(i), get(i + 1), r)
            if (g) list.push(g.toNonIndexed())
          }
        if (o.isLineLoop && n > 2) {
          const g = beam(get(n - 1), get(0), r)
          if (g) list.push(g.toNonIndexed())
        }
        if (list.length) {
          const g = mergeGeometries(list)
          g.deleteAttribute('uv')
          await add(o, g, m, o.matrixWorld)
        }
        continue
      }
      if (!o.isMesh) continue
      const mats = Array.isArray(o.material) ? o.material : null,
        count = ((o.geometry.index?.count ?? p.count) / 3) * (o.isInstancedMesh ? o.count : 1)
      sizes.push([o.name || o.geometry.type || 'Mesh', count])
      const slices =
        mats && o.geometry.groups.length
          ? o.geometry.groups.map((gr) => {
              const g = o.geometry.clone()
              const ix = g.index
                ? Array.from(g.index.array)
                : Array.from({ length: p.count }, (_, i) => i)
              g.setIndex(ix.slice(gr.start, gr.start + Math.min(gr.count, 1e9)))
              g.clearGroups()
              return [g, mats[gr.materialIndex] ?? mats[0]]
            })
          : [[o.geometry, mats ? mats[0] : o.material]]
      for (const [g, m] of slices) {
        if (o.isInstancedMesh) {
          if (triangles + count > MOST.triangles) {
            triangles += count
            await add(o, g, m, o.matrixWorld)
          }
          const one = new THREE.Matrix4(),
            c = new THREE.Color()
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, one)
            if (o.instanceColor) o.getColorAt(i, c)
            await add(
              o,
              g,
              m,
              new THREE.Matrix4().multiplyMatrices(o.matrixWorld, one),
              o.instanceColor ? c.clone() : null,
            )
          }
        } else await add(o, g, m, o.matrixWorld)
      }
    }
    if (!groups.size) throw new Error(trText('maker.noVisibleOutput'))

    // One shape per group, with equal vertices shared.
    const materials = [],
      meshOf = new Map(),
      meshes = [],
      box = new THREE.Box3(),
      n = new THREE.Vector3(),
      uv = new THREE.Vector2(),
      give = []
    for (const g of groups.values()) {
      const many = g.colors.size > 1 || g.colors.has('many'),
        position = [],
        normal = [],
        color = [],
        coord = [],
        index = [],
        seen = new Map()
      for (const { geometry, matrix, color: c, painted, t } of g.pieces) {
        let x = geometry
        if (!g.flat && !x.attributes.normal) {
          x = x.clone()
          x.computeVertexNormals()
        }
        const p = x.attributes.position,
          no3 = x.attributes.normal,
          u = x.attributes.uv,
          ix = x.index,
          turn = new THREE.Matrix3().getNormalMatrix(matrix),
          mirrored = matrix.determinant() < 0,
          total = ix ? ix.count : p.count,
          tri = []
        if (g.mapped && !u) note(trText('maker.aTexturedPartIsMissing'))
        for (let i = 0; i < total - (total % 3); i++) {
          const j = ix ? ix.getX(i) : i
          V.fromBufferAttribute(p, j).applyMatrix4(matrix)
          if (!Number.isFinite(V.x + V.y + V.z))
            throw new Error(trText('maker.aPartHasInvalidCoordinates'))
          const row = [V.x, V.y, V.z].map((v) => Math.round(v * 1e4) / 1e4)
          if (!g.flat) {
            n.fromBufferAttribute(no3, j).applyMatrix3(turn).normalize()
            row.push(...[n.x, n.y, n.z].map((v) => Math.round(v * 500) / 500))
          }
          if (many)
            row.push(
              ...(painted
                ? [painted.getX(j) * c.r, painted.getY(j) * c.g, painted.getZ(j) * c.b]
                : [c.r, c.g, c.b]
              ).map((v) => Math.round(v * 255) / 255),
            )
          if (g.mapped) {
            uv.set(u ? u.getX(j) : 0, u ? u.getY(j) : 0)
            if (t?.matrix) uv.applyMatrix3(t.matrix)
            row.push(
              Math.round(uv.x * 1e4) / 1e4,
              Math.round((t?.flipY === false ? uv.y : 1 - uv.y) * 1e4) / 1e4,
            )
          }
          const id = row.join()
          let k = seen.get(id)
          if (k === undefined) {
            seen.set(id, (k = position.length / 3))
            let at = 0
            position.push(row[at++], row[at++], row[at++])
            if (!g.flat) normal.push(row[at++], row[at++], row[at++])
            if (many) color.push(row[at++], row[at++], row[at++])
            if (g.mapped) coord.push(row[at++], row[at++])
          }
          tri.push(k)
        }
        for (let i = 0; i < tri.length; i += 3)
          index.push(tri[i], tri[i + (mirrored ? 2 : 1)], tri[i + (mirrored ? 1 : 2)])
      }
      if (!index.length) continue
      const only = g.pieces[0].color
      materials.push({
        color: many ? [1, 1, 1] : only.toArray().map((v) => Math.min(1, Math.max(0, v))),
        ...g.kind,
      })
      const primitive = {
        position: Float32Array.from(position),
        index: Uint32Array.from(index),
        material: materials.length - 1,
      }
      if (normal.length) primitive.normal = Float32Array.from(normal)
      if (color.length) primitive.color = Float32Array.from(color)
      if (coord.length) primitive.uv = Float32Array.from(coord)
      if (!meshOf.has(g.by)) {
        meshOf.set(g.by, meshes.length)
        meshes.push([])
      }
      meshes[meshOf.get(g.by)].push(primitive)
    }

    // Objects: the static part, and one chain per moving object.
    const nodes = [],
      roots = [],
      clips = [],
      place = new Map(),
      fresh = (more) => {
        nodes.push({ t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], children: [], ...more })
        return nodes.length - 1
      }
    if (meshOf.has(null)) roots.push(fresh({ mesh: meshOf.get(null) }))
    const chain = (o) => {
      if (place.has(o)) return place.get(o)
      const by = holder(o.parent),
        up = by ? by.matrixWorld : root.matrixWorld,
        from = new THREE.Matrix4()
          .copy(up)
          .invert()
          .multiply(o === root || !o.parent ? up : o.parent.matrixWorld)
      const self = fresh({
          t: o.position.toArray(),
          r: o.quaternion.toArray(),
          s: o.scale.toArray(),
          ...(meshOf.has(o) ? { mesh: meshOf.get(o) } : {}),
        }),
        base = fresh({ matrix: from.toArray(), children: [self] }),
        parent = by ? chain(by) : null
      if (parent === null) roots.push(base)
      else nodes[parent].children.push(base)
      place.set(o, self)
      const m = times.get(o),
        step = Float32Array.from({ length: m.count }, (_, i) => (i / (m.count - 1)) * m.seconds),
        moving = (a, per) => a.some((v, i) => Math.abs(v - a[i % per]) > 1e-5),
        channels = []
      if (moving(m.p, 3))
        channels.push({
          node: self,
          path: 'translation',
          step: false,
          times: step,
          values: Float32Array.from(m.p),
        })
      if (moving(m.q, 4))
        channels.push({
          node: self,
          path: 'rotation',
          step: false,
          times: step,
          values: Float32Array.from(m.q),
        })
      if (moving(m.s, 3))
        channels.push({
          node: self,
          path: 'scale',
          step: false,
          times: step,
          values: Float32Array.from(m.s),
        })
      if (channels.length) clips.push({ channels })
      else note(trText('maker.anAnimationHasNoEffect'))
      return self
    }
    for (const o of times.keys()) {
      let above = o
      while (above && above !== root) above = above.parent
      if (above) chain(o)
      else note(trText('maker.anAnimatedObjectIsOutside'))
    }
    if (nodes.length > MOST.nodes)
      throw new Error(trText('maker.tooManyIndependentlyAnimatedObjects'))
    root.updateMatrixWorld(true)
    box.setFromObject(root)
    const size = box
        .getSize(new THREE.Vector3())
        .toArray()
        .map((v) => +v.toFixed(3)),
      middle = box
        .getCenter(new THREE.Vector3())
        .toArray()
        .map((v) => +v.toFixed(3))
    say(
      'done',
      { model: { nodes, roots, meshes, materials, images, clips }, notes, size, middle },
      give,
    )
  } catch (e) {
    say('error', { message: String(e?.message ?? e).slice(0, 900), line: e?.line || 0, notes })
  }
}
say('ready')
