// Workshop camera: renders a draft with the viewer stage, takes snapshots, measures it and runs
// "make" in a sandboxed frame. studio.html loads it, headless from the node (src/node/eyes.mjs) or
// hidden in the owner's viewer. Previews stay out of the live world.
import { workerWords, t as trText, locale } from './words.js'
import * as THREE from 'three'
import { Stage } from './stage.js'
import { Space } from './space.js'
import { Act } from './act.js'
import { Room } from './room.js'
import { buildNode, dispose } from './body.js'
import { model, wipe } from './build.js'
import { readGlb, writeGlb } from './glb.mjs'
import { parse, visible, survey, walk } from './lang.mjs'
import { UNIT, V } from './base.js'

const key = new URLSearchParams(location.search).get('key'),
  stage = new Stage(document.createElement('canvas')),
  { renderer, scene, camera } = stage,
  SIDE = V(0.38, 0.27, 1).normalize()
renderer.info.autoReset = false
const space = new Space(scene, 5000)
const problems = [],
  problem = (t) => {
    if (!problems.includes(t)) problems.push(t)
  }

// The current draft.
let now = null // { id, doc, n, body, act, rooms }
const source = (f) => 'mine/' + encodeURIComponent(f),
  quality = { side: 2048, triangles: 1_200_000 }
function clear() {
  if (!now) return
  scene.remove(now.body)
  dispose(now.body)
  for (const r of now.rooms.values()) r.room.dispose()
  now = null
}
async function show(job) {
  const id = job.text + '\n' + job.stamp + (job.others ? '\nothers' : '')
  if (now?.id === id && !now.used) return now
  clear()
  const whole = parse(job.text, { strict: false }),
    copies = job.others ? new WeakMap() : null,
    doc = copies ? visible(whole, copies) : whole,
    a = doc.attrs,
    tld = a.domain?.includes('.') ? '.' + a.domain.split('.').at(-1).toLowerCase() : null
  const n = {
    key: job.address,
    real: true,
    own: true,
    name: a.name ?? '',
    color: a.color ?? '#ffb765',
    size: a.size ?? 1,
    block: (job.block ?? '192.168.0').split('.').map(Number),
    tld,
    region: a.region ?? null,
    near: a.near ?? null,
    height: a.height ?? null,
  }
  space.setReal([n])
  const body = buildNode(doc, job.address, true),
    u = body.userData
  u.emblem?.light(1) // The owner is here.
  space.at(n, body.position)
  scene.add(body)
  ;(await u.built.load(source, quality)).forEach(problem)
  u.radius = u.measure()
  body.updateMatrixWorld(true)
  return (now = {
    id,
    whole,
    doc,
    copies,
    n,
    body,
    u,
    act: new Act(u.built, UNIT * n.size, {
      say: (t) => said.push(t),
      go: (to) => said.push('→ ' + to),
    }),
    rooms: new Map(),
    clock: 0,
    used: false,
  })
}
const said = []
async function room(id) {
  if (now.rooms.has(id)) return now.rooms.get(id)
  if (!survey(now.doc).places.has(id)) throw new Error(trText('studio.roomIsHidden', { v0: id }))
  const r = new Room(now.doc, id, now.n.key, stage.environment)
  ;(await r.built.load(source, quality)).forEach(problem)
  r.scene.updateMatrixWorld(true)
  // The workshop has no continuous render loop, so a room cube map is finished here.
  while (r.backdrop && !r.backdrop.ready) {
    r.scene.onBeforeRender(stage.renderer)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const out = {
    room: r,
    act: new Act(r.built, UNIT, { say: (t) => said.push(t), go: (to) => said.push('→ ' + to) }),
  }
  now.rooms.set(id, out)
  return out
}
// Advance time in small steps, as during a normal visit.
function wait(at, seconds) {
  for (let t = 0; t < seconds - 1e-6; t += 1 / 30) {
    const dt = Math.min(1 / 30, seconds - t)
    now.clock += dt
    if (at) {
      at.room.update(dt, camera, 0)
      at.act.play(dt, camera.position)
    } else {
      now.u.animate(now.clock, dt)
      now.act.play(dt, camera.position)
    }
  }
  now.used ||= at ? at.act.waits.length > 0 : now.act.waits.length > 0
}
function look(eye, target) {
  camera.position.copy(eye)
  camera.up.set(0, 1, 0)
  const d = V().subVectors(target, eye)
  if (Math.abs(d.y) > d.length() * 0.999) camera.up.set(0, 0, -1)
  camera.lookAt(target)
  camera.updateMatrixWorld(true)
}
function render(at) {
  if (!at) {
    const d = camera.position.distanceTo(now.body.position),
      k = THREE.MathUtils.smoothstep(d, 950 * 0.45, 950 * 0.95)
    now.body.visible = d < 950
    space.hide(now.n, k)
    space.update(0.016, now.clock, camera, stage.height, true)
    stage.sky.position.copy(camera.position)
    stage.dust.userData.update(camera, 0, 1)
  }
  renderer.info.reset()
  stage.render(at ? at.room.scene : scene)
}

// Views.
const NAMES = {
  near: trText('studio.near'),
  front: trText('studio.frontView'),
  middle: trText('studio.medium'),
  far: trText('studio.far'),
  phone: trText('studio.onAPhone'),
}
function views(job, at, frameOf) {
  // Returns a list of { eye, target, label, w, h }.
  const W = 1024,
    H = 640,
    list = [],
    add = (label, eye, target, w = W, h = H) => list.push({ label, eye, target, w, h }),
    v = job.view ?? 'near'
  if (at) {
    const r = at.room.r,
      mid = V(0, 0, 0)
    if (v === 'sides') {
      add(trText('studio.onArrival'), at.room.arrival, mid, 384, 288)
      for (const [label, x, z] of [
        [trText('studio.left'), -1, 0],
        [trText('studio.right'), 1, 0],
        [trText('prefs.back862'), 0, 1],
      ])
        add(label, V(0, r * 0.05, 0), V(x * r, 0, z * r), 384, 288)
      add(trText('studio.fromAbove'), V(0, r * 1.02, 0.01), mid, 384, 288)
      add(trText('studio.sideView'), V(r * 0.95, r * 0.2, 0), mid, 384, 288)
    } else if (v === 'front')
      add(trText('studio.fromTheCentreFacingForward'), V(0, 0, r * 0.15), V(0, 0, -r))
    else if (v === 'middle' || v === 'far')
      add(trText('studio.fromTheEdge'), V(r * 0.55, r * 0.35, r * 0.75), mid)
    else if (v === 'phone') add(NAMES.phone, at.room.arrival, mid, 480, 960)
    else add(trText('studio.onArrival'), at.room.arrival, mid)
    return list
  }
  const c = now.body.position,
    f = (w, h) => frameOf(now.u.radius, w, h)
  if (v === 'sides')
    for (const [label, d] of [
      [trText('studio.front'), V(0, 0.08, 1)],
      [trText('prefs.right'), V(1, 0.08, 0)],
      [trText('studio.back'), V(0, 0.08, -1)],
      [trText('prefs.left'), V(-1, 0.08, 0)],
      [trText('studio.top'), V(0, 1, 0.001)],
      [trText('studio.bottom'), V(0, -1, 0.001)],
    ])
      add(label, c.clone().addScaledVector(d.normalize(), f(384, 288)), c, 384, 288)
  else if (v === 'distances')
    for (const [label, k] of [
      [trText('studio.near'), 1],
      [trText('studio.medium'), 7],
      [trText('studio.far'), 60],
    ])
      add(label, c.clone().addScaledVector(SIDE, f(384, 288) * k), c, 384, 288)
  else if (v === 'phone')
    add(NAMES.phone, c.clone().addScaledVector(SIDE, f(480, 960)), c, 480, 960)
  else
    add(
      NAMES[v] ?? trText('studio.near'),
      c
        .clone()
        .addScaledVector(
          v === 'front' ? V(0, 0.04, 1).normalize() : SIDE,
          f(W, H) * ({ middle: 7, far: 60 }[v] ?? 1),
        ),
      c,
    )
  return list
}
const frameOf = (radius, w, h) => {
  const fov = w < h ? 62 : 50
  return (radius / Math.tan(THREE.MathUtils.degToRad(fov / 2)) / Math.min(1, w / h)) * 1.12
}
const inTree = (root, path) => {
  const part = path.reduce((e, i) => e?.children[i], root)
  return now.copies ? now.copies.get(part) : part
}
function focus(job, at, el) {
  // One part fills the picture.
  const inside = new Set()
  walk(el, (e) => inside.add(e))
  const box = new THREE.Box3(),
    find = (b) => {
      b.group.updateMatrixWorld(true)
      for (const p of b.found ?? []) if (inside.has(p.el)) box.union(p.box)
    }
  const b = at ? at.room.built : now.u.built
  b.trace()
  find(b)
  if (box.isEmpty()) throw new Error(trText('studio.thisPartIsnTVisible'))
  const k = at ? UNIT : UNIT * now.n.size,
    c = box.getCenter(V()).multiplyScalar(k),
    r = Math.max(2, (box.getSize(V()).length() / 2) * k)
  if (!at) c.add(now.body.position)
  return [
    {
      label: '',
      eye: c.clone().addScaledVector(SIDE, frameOf(r, 1024, 640)),
      target: c,
      w: 1024,
      h: 640,
    },
  ]
}
function sheet(cells, columns) {
  // Images side by side, each with its label.
  const rows = Math.ceil(cells.length / columns),
    w = cells[0].w,
    h = cells[0].h,
    c = Object.assign(document.createElement('canvas'), {
      width: w * columns + (columns - 1) * 4,
      height: h * rows + (rows - 1) * 4,
    }),
    g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.fillStyle = '#2a2f33'
  g.fillRect(0, 0, c.width, c.height)
  return {
    c,
    put(i, image, label, fit) {
      const x = (i % columns) * (w + 4),
        y = Math.floor(i / columns) * (h + 4)
      if (fit) {
        g.fillStyle = '#101315'
        g.fillRect(x, y, w, h)
        const k = Math.min(w / image.width, h / image.height)
        g.drawImage(
          image,
          x + (w - image.width * k) / 2,
          y + (h - image.height * k) / 2,
          image.width * k,
          image.height * k,
        )
      } else g.drawImage(image, x, y, w, h)
      if (label) {
        g.font = '600 15px "Segoe UI", system-ui, sans-serif'
        const l = g.measureText(label).width
        g.fillStyle = '#000a'
        g.fillRect(x, y, l + 16, 24)
        g.fillStyle = '#f3eee4'
        g.fillText(label, x + 8, y + 17)
      }
    },
  }
}
const base64 = (blob) =>
  new Promise((done) => {
    const r = new FileReader()
    r.onload = () => done(r.result.slice(r.result.indexOf(',') + 1))
    r.readAsDataURL(blob)
  })
const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const jpeg = async (c, q = 0.86) =>
  base64(await new Promise((done) => c.toBlob(done, 'image/jpeg', q)))

const JOBS = {
  async avatar(job) {
    const { avatarPictures } = await import('./avatar-studio.js')
    return avatarPictures(stage, job)
  },
  async look(job) {
    const t0 = performance.now()
    await show(job)
    const el = job.path ? inTree(now.whole, job.path) : null,
      at = job.place ? await room(job.place) : null
    said.length = 0
    const k = at ? UNIT : UNIT * now.n.size,
      origin = at ? V() : now.body.position,
      there = (a) =>
        V(...a)
          .multiplyScalar(k)
          .add(origin)
    let list = job.eye
      ? [
          {
            label: '',
            eye: there(job.eye),
            target: there(job.target ?? [0, 0, 0]),
            w: 1024,
            h: 640,
          },
        ]
      : el && !job.others
        ? focus(job, at, el)
        : views(job, at, frameOf)
    const settle = 1.4,
      reference = job.reference && (await createImageBitmap(new Blob([bytesOf(job.reference)]))),
      out = []
    if (job.strip) {
      const { frames, seconds, touch } = job.strip,
        v = { ...list[0], w: 384, h: 288 },
        s = sheet(Array(frames).fill(v), 3)
      stage.size(v.w, v.h, v.w < 500 ? 2 : 1)
      if (!job.eye && !el)
        v.eye
          .sub(v.target)
          .multiplyScalar(at ? 1 : frameOf(1, 384, 288) / frameOf(1, 1024, 640))
          .add(v.target)
      look(v.eye, v.target)
      if (touch) {
        wait(at, settle)
        render(at)
        const e = inTree(now.whole, touch),
          b = at ? at.room.built : now.u.built,
          p =
            b.parts.find((p) => p.el === e && p.touchable) ??
            b.parts.find(
              (p) =>
                p.touchable &&
                e &&
                [
                  ...(function* up(x) {
                    for (; x; x = x.up) yield x.el
                  })(p),
                ].includes(e),
            )
        if (!p) throw new Error(trText('studio.thisPartHasNoTouch'))
        ;(at ?? now).act.touch(p)
      }
      for (let i = 0; i < frames; i++) {
        if (i || !touch) wait(at, i ? seconds / (frames - 1) : 0.034)
        render(at)
        s.put(i, renderer.domElement, `${((i * seconds) / (frames - 1)).toFixed(1)} s`)
      }
      now.used = true
      out.push(await jpeg(s.c))
    } else {
      if (reference) list = [{ ...list[0], w: 640, h: 560 }]
      const cells = reference ? [list[0], list[0]] : list,
        s = sheet(cells, reference ? 2 : list.length > 1 ? 3 : 1)
      if (reference) s.put(0, reference, trText('design.template'), true)
      for (const [i, v] of list.entries()) {
        stage.size(v.w, v.h, v.w < 500 ? 2 : 1)
        if (reference && !job.eye && !el)
          v.eye
            .sub(v.target)
            .multiplyScalar(at ? 1 : frameOf(1, v.w, v.h) / frameOf(1, 1024, 640))
            .add(v.target)
        look(v.eye, v.target)
        wait(at, i ? 0.3 : settle)
        render(at)
        s.put(
          reference ? 1 : i,
          renderer.domElement,
          reference ? trText('studio.node') : list.length > 1 ? v.label : '',
        )
      }
      out.push(await jpeg(s.c))
    }
    const d = list[0].eye.distanceTo(list[0].target) / k
    return {
      images: out,
      label: list
        .map((v) => v.label)
        .filter(Boolean)
        .join(', '),
      distance: +d.toFixed(1),
      said: [...new Set(said)],
      ms: Math.round(performance.now() - t0),
    }
  },
  async check(job) {
    await show(job)
    const warn = [],
      facts = [],
      short = (el) =>
        trText('studio.line', {
          v0: el.tag,
          v1: el.attrs.id ? ' ' + el.attrs.id : '',
          v2: el.line,
        }),
      scenes = [null, ...survey(now.doc).places.keys()]
    const light = (c) => {
      const x = new THREE.Color(c)
      return 0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b
    }
    for (const id of scenes) {
      const at = id ? await room(id) : null,
        b = at ? at.room.built : now.u.built,
        where = id ? trText('studio.room', { v0: id }) : '',
        size = at?.room.size
      b.trace()
      const eye = at
          ? at.room.arrival.divideScalar(UNIT)
          : SIDE.clone().multiplyScalar(frameOf(now.u.radius, 1024, 640) / UNIT / now.n.size),
        px = 640 / 2 / Math.tan(THREE.MathUtils.degToRad(25))
      let triangles = 0
      const once = new Set(),
        tell = (el, text) => {
          const t = `${where}${short(el)} ${text}`
          if (el.line && !once.has(el.line + text.slice(0, 12))) {
            once.add(el.line + text.slice(0, 12))
            warn.push(t)
          }
        }
      for (const { el, box, color, letter, normal, spins, material } of b.found) {
        const c = box.getCenter(V()),
          far = [box.min, box.max].reduce((m, v) => Math.max(m, v.length()), 0),
          d = c.distanceTo(eye)
        if (!at && far < 0.97 && el.tag !== 'swarm')
          tell(el, trText('studio.isEntirelyHiddenInsideThe'))
        if (at && c.length() > size * 1.04)
          tell(el, trText('studio.isOutsideTheRoomRadius', { v0: size }))
        if (at && box.distanceToPoint(eye) < 1.2 && el.tag !== 'swarm')
          tell(el, trText('studio.blocksArrivingVisitorsAtZ', { v0: (size * 0.6).toFixed(1) }))
        if (letter) {
          const p = (letter * px) / Math.max(0.5, d)
          if (p < 8) tell(el, trText('studio.isTooSmallToRead', { v0: Math.max(1, Math.round(p)) }))
          if (!spins && normal && normal.dot(eye.clone().sub(c).normalize()) < -0.15)
            tell(el, trText('studio.facesAwayOnArrivalTurn'))
        }
        if (color && light(color) < (letter ? 0.06 : material === 'light' ? 0.02 : 0.012))
          tell(el, trText('studio.isAlmostAsDarkAs', { v0: color }))
      }
      const eyeWorld = eye.clone().multiplyScalar(at ? UNIT : UNIT * now.n.size)
      if (!at) eyeWorld.add(now.body.position)
      stage.size(1024, 640, 1)
      look(eyeWorld, at ? V() : now.body.position)
      wait(at, 0.4)
      const gl = renderer.getContext(),
        px1 = new Uint8Array(4),
        sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1)
      render(at)
      sync()
      const t = performance.now()
      for (let i = 0; i < 12; i++) render(at)
      sync()
      const ms = (performance.now() - t) / 12
      ;(at ? at.room.world : now.body).traverse((o) => {
        const g = o.geometry
        if (g && o.isMesh) triangles += (g.index?.count ?? g.attributes.position.count) / 3
      })
      facts.push({
        place: id,
        triangles: Math.round(triangles),
        calls: renderer.info.render.calls,
        ms: +ms.toFixed(2),
        moving: b.parts.length,
      })
      if (triangles > 400_000)
        warn.push(
          trText('studio.drawsTrianglesTooManyFor', {
            v0: where,
            v1: Math.round(triangles).toLocaleString(locale),
          }),
        )
      if (ms > 12) warn.push(trText('studio.oneFrameTakesMsAim', { v0: where, v1: ms.toFixed(1) }))
    }
    return { warn: warn.slice(0, 24), facts }
  },
  async make(job) {
    // The only place where code written by an AI runs.
    const t0 = performance.now(),
      images = {}
    for (const [name, data] of Object.entries(job.images ?? {})) {
      const b = await createImageBitmap(new Blob([bytesOf(data)])),
        k = Math.min(1, 1024 / Math.max(b.width, b.height)),
        w = Math.round(b.width * k),
        h = Math.round(b.height * k),
        c = new OffscreenCanvas(w, h),
        g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(b, 0, 0, w, h)
      images[name] = { width: w, height: h, data: g.getImageData(0, 0, w, h).data.buffer }
    }
    const r = await locked(
      { code: job.code, images, seed: job.seed, node: job.node },
      job.seconds ?? 20,
    )
    if (r.type === 'error') return { failed: r.message, line: r.line, notes: r.notes }
    let bytes
    try {
      bytes = writeGlb(r.model)
    } catch (e) {
      return { failed: e.message, line: 0, notes: r.notes }
    }
    const ran = Math.round(performance.now() - t0)
    let image = null,
      triangles = 0,
      broken = null
    try {
      const m = readGlb(bytes)
      triangles = m.triangles
      image = await portrait(m)
    } catch (e) {
      broken = e.message
    }
    if (broken) return { failed: broken, line: 0, notes: r.notes }
    return {
      glb: await base64(new Blob([bytes])),
      images: image ? [image] : [],
      notes: r.notes,
      size: r.size,
      middle: r.middle,
      triangles,
      moving: r.model.clips.length,
      ran,
      ms: Math.round(performance.now() - t0),
    }
  },
  async shrink(job) {
    const b = await createImageBitmap(new Blob([bytesOf(job.data)])),
      k = Math.min(1, job.side / Math.max(b.width, b.height)),
      c = Object.assign(document.createElement('canvas'), {
        width: Math.round(b.width * k),
        height: Math.round(b.height * k),
      }),
      g = c.getContext('2d')
    g.drawImage(b, 0, 0, c.width, c.height)
    const clear =
        job.keep &&
        g.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v < 250),
      blob = await new Promise((done) => c.toBlob(done, clear ? 'image/webp' : 'image/jpeg', 0.88))
    return {
      data: await base64(blob),
      mime: blob.type,
      width: c.width,
      height: c.height,
      was: [b.width, b.height],
    }
  },
}
async function portrait(m) {
  // The new model alone, from four sides, in the light of the space.
  const s = new THREE.Scene(),
    { group, clips } = await model(m)
  s.environment = stage.environment
  s.environmentIntensity = 0.95
  s.background = new THREE.Color('#39434a')
  const sun = new THREE.DirectionalLight('#fff1de', 1.5)
  sun.position.set(0.5, 0.9, 0.6)
  s.add(sun, group)
  const box = new THREE.Box3().setFromObject(group),
    c = box.getCenter(V()),
    r = box.getSize(V()).length() / 2,
    k = 40 / Math.max(r, 1e-6)
  group.scale.setScalar(k)
  group.position.copy(c).multiplyScalar(-k)
  const mixer = new THREE.AnimationMixer(group)
  clips.forEach((x) => mixer.clipAction(x).play())
  const list = [
      [trText('studio.oblique'), V(0.7, 0.45, 1)],
      [trText('studio.front'), V(0, 0, 1)],
      [trText('prefs.right'), V(1, 0, 0)],
      [trText('studio.top'), V(0, 1, 0.001)],
    ],
    cells = sheet(
      list.map(() => ({ w: 440, h: 330 })),
      2,
    )
  stage.size(440, 330, 2)
  list.forEach(([label, d], i) => {
    mixer.update(i ? 0.7 : 0.01)
    look(d.normalize().multiplyScalar(frameOf(40, 440, 330) * 0.92), V())
    renderer.info.reset()
    stage.render(s)
    cells.put(i, renderer.domElement, label)
  })
  const image = await jpeg(cells.c)
  mixer.stopAllAction()
  wipe(group)
  return image
}

// The sandboxed frame.
let program = null,
  frame = null
async function assemble() {
  // three.js as one classic script, then the maker.
  const get = (f) =>
      fetch(f).then((r) => {
        if (!r.ok) throw new Error(f)
        return r.text()
      }),
    [core, utils, maker] = await Promise.all([
      get('vendor/three/three.core.js'),
      get('vendor/three/jsm/utils/BufferGeometryUtils.js'),
      get('maker.js'),
    ]),
    end = core.lastIndexOf('\nexport {'),
    cut = utils.lastIndexOf('\nexport {')
  return (
    workerWords() +
    `const THREE = (() => { ${core.slice(0, end)}\nreturn {${core.slice(end + 9)}\n})();\nconst mergeGeometries = (() => { ${utils
      .slice(0, cut)
      .replace(
        /import\s*\{([^}]*)\}\s*from\s*'three';/,
        'const {$1} = THREE;',
      )}\nreturn mergeGeometries; })();\n${maker}`
  )
}
async function locked(order, seconds) {
  program ??= assemble()
  const text = await program
  if (!frame) {
    frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.style.cssText = 'position:fixed;width:4px;height:4px;left:-99px'
    const open = new Promise((done) =>
      addEventListener('message', function on(e) {
        if (e.source === frame.contentWindow && e.data?.type === 'open') {
          removeEventListener('message', on)
          done()
        }
      }),
    )
    frame.src = 'sandbox.html'
    document.documentElement.append(frame)
    await open
  }
  return new Promise((done) => {
    const finish = (m) => {
        clearTimeout(late)
        removeEventListener('message', on)
        done(m)
      },
      on = (e) => {
        if (e.source === frame.contentWindow && ['done', 'error'].includes(e.data?.type))
          finish(e.data)
      }
    const late = setTimeout(
      () => {
        frame.remove()
        frame = null
        finish({
          type: 'error',
          message: trText('studio.theCodeStoppedRespondingIn'),
          line: 0,
          notes: [],
        })
      },
      seconds * 1000 + 3000,
    )
    addEventListener('message', on)
    frame.contentWindow.postMessage({ program: text, order, seconds }, '*')
  })
}

// Jobs from the node, processed one after the other.
let queue = Promise.resolve()
const jobs = new EventSource('studio/jobs?key=' + key)
jobs.addEventListener('job', (e) => {
  const job = JSON.parse(e.data)
  queue = queue.then(async () => {
    let answer
    problems.length = 0
    try {
      answer = { ok: true, ...(await JOBS[job.kind](job)), problems: [...problems] }
    } catch (x) {
      now = null
      answer = { ok: false, error: x.message, stack: String(x.stack).slice(0, 600) }
    }
    await fetch(`studio/done?key=${key}&id=${job.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(answer),
    }).catch(() => {})
  })
})
const end = () => {
  jobs.close()
  clear()
  parent !== window ? parent.postMessage({ type: 'studio-end' }, location.origin) : window.close()
}
let alone = 0
jobs.addEventListener('stop', end)
jobs.addEventListener('open', () => {
  clearTimeout(alone)
  alone = 0
})
jobs.addEventListener('error', () => {
  if (jobs.readyState === 2) end()
  else alone ||= setTimeout(end, 30_000)
}) // The node is gone, so the camera page is closed.
assemble().then(
  (t) => {
    program = t
  },
  () => {},
)
document.title = trText('studio.workshopCameraReady')
