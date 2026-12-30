// Direct XR rendering. Both eyes see the same world, with depth tested light surfaces and
// material haze. No composer, bloom pass or screen texture is used.
import * as T from 'three'
import { MOOD } from './dawn.js'
import { HULL } from './plan.js'
import { PX, DPR } from './base.js'

const clamp = T.MathUtils.clamp
const resolve = (value) => (typeof value === 'function' ? value() : value)
// Three.js caches shader programs across XR sessions, so the uniform references must stay the same
// while the stage exists, including across theme changes.
const hazeUniforms = new WeakMap()

// The flat screen sky and city write linear values into the composer. For direct output their
// shaders are patched in place, including early returns. The original program is kept for the next
// desktop frame.
function direct(material, city, air) {
  if (
    !material.isShaderMaterial ||
    material.isRawShaderMaterial ||
    material.fragmentShader.includes('<colorspace_fragment>') ||
    !/void\s+main\s*\(/.test(material.fragmentShader)
  )
    return
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey
  const base = key.call(material),
    add = material.blending === T.AdditiveBlending
  const haze = city && !add && material.depthTest
  material.customProgramCacheKey = () => base + '|stereo:' + haze + ':' + add
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    if (haze) shader.uniforms = { ...shader.uniforms, ...air }
    const source = shader.fragmentShader.replace(/void\s+main\s*\(/, 'void drawLinear(')
    shader.fragmentShader =
      source +
      '\n' +
      [
        haze ? 'uniform vec3 xrLow,xrHigh; uniform float xrDensity,xrStart;' : '',
        'void main(){',
        '  drawLinear();',
        haze ? '  float d=max(0.,1./max(gl_FragCoord.w,1.e-7)-xrStart);' : '',
        haze ? '  vec3 air=mix(xrLow,xrHigh,smoothstep(350.,3100.,d));' : '',
        haze ? '  gl_FragColor.rgb=mix(gl_FragColor.rgb,air,1.-exp(-xrDensity*d));' : '',
        // Additive light lands on an already encoded surface. The dim outer edges are attenuated so
        // that fine marks stay distinct in stereo.
        add
          ? `
            gl_FragColor.rgb*=smoothstep(.0,.13,max(max(gl_FragColor.r,gl_FragColor.g),gl_FragColor.b))*.72+.04;
          `
          : '',
        '#include <tonemapping_fragment>',
        '#include <colorspace_fragment>',
        '}',
      ].join('\n')
  }
  material.needsUpdate = true
  return () => {
    material.onBeforeCompile = compile
    material.customProgramCacheKey = key
    material.needsUpdate = true
  }
}

// A soft vertical falloff, baked once. Its narrow core lies on the existing shaft and faces the
// head, not each eye separately.
function shaftSurface() {
  const w = 128,
    h = 64,
    bytes = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = Math.abs((2 * x) / (w - 1) - 1),
        v = Math.abs((2 * y) / (h - 1) - 1)
      const a = (0.6 * Math.exp(-u * 6) + 0.4 * Math.exp(-u * u * 110)) * (1 - v ** 6) * (1 - u)
      bytes.set([255, 255, 255, Math.round(a * 255)], 4 * (y * w + x))
    }
  const map = new T.DataTexture(bytes, w, h)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const m = new T.MeshBasicMaterial({
    map,
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    toneMapped: false,
    blending: T.AdditiveBlending,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(780, HULL * 1.94), m)
  mesh.name = 'XR shaft'
  mesh.renderOrder = 2
  mesh.raycast = () => {}
  return mesh
}

// Translucent mask at the edge of each eye. It does not sample the screen.
function comfortEdge() {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { amount: { value: 0 } },
    toneMapped: false,
    vertexShader: 'varying vec2 p; void main(){p=position.xy;gl_Position=vec4(p,0.,1.);}',
    fragmentShader: `
        varying vec2 p;
        uniform float amount;
        void main() {
          gl_FragColor=vec4(0.,0.,0.,amount*.68*smoothstep(.33,1.05,dot(p,p)));
        }
      `,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  mesh.name = 'XR comfort'
  mesh.renderOrder = 1e6
  mesh.frustumCulled = mesh.visible = false
  mesh.raycast = () => {}
  return mesh
}

export function createXRDraw(
  stage,
  { scene = () => stage.scene, camera = () => stage.camera } = {},
) {
  const renderer = stage.renderer,
    changed = new Map(),
    muted = new Set()
  const air = hazeUniforms.get(stage) ?? {
    xrLow: { value: new T.Color() },
    xrHigh: { value: new T.Color() },
    xrDensity: { value: 0 },
    xrStart: { value: 0 },
  }
  hazeUniforms.set(stage, air)
  const head = new T.Vector3(),
    center = new T.Vector3()
  let active = false,
    glow,
    edge,
    old,
    target = 0,
    last
  function start(session) {
    if (active) return
    old = {
      px: PX.value,
      dpr: DPR.value,
      shadow: renderer.shadowMap?.enabled,
      foveation: session ? renderer.xr?.getFoveation?.() : undefined,
    }
    glow = shaftSurface()
    edge = comfortEdge()
    active = true
    if (renderer.shadowMap) renderer.shadowMap.enabled = false
    // Fixed foveation is only a request to the headset compositor. An ordinary WebGL stereo test
    // does not measure its effect.
    if (session)
      try {
        renderer.xr?.setFoveation?.(0.65)
      } catch {}
  }
  // The shared shell and signs stay. The rest is drawn only at nearby doorways. The original
  // instances are never reordered, because picking and leases use their indices.
  const batches = new Map(),
    matrix = new T.Matrix4(),
    local = new T.Vector3(),
    point = new T.Vector3()
  function interiors(o, view, restore) {
    const g = o.geometry,
      a = g.attributes
    if (!a.taper || !a.part || !a.walls || !a.look || !a.seed || g.index || g.drawRange.start)
      return
    const cut = a.part.array.indexOf(7)
    if (cut <= 0 || cut % 3 || g.drawRange.count <= cut) return
    let extra = batches.get(o)
    if (!extra) {
      const detail = g.clone()
      detail.setDrawRange(cut, a.position.count - cut)
      extra = new T.InstancedMesh(detail, o.material, o.instanceMatrix.count)
      extra.frustumCulled = false
      extra.raycast = () => {}
      batches.set(o, extra)
    }
    const inv = matrix.copy(o.matrixWorld).invert()
    view.getWorldPosition(local).applyMatrix4(inv)
    extra.count = 0
    const attributes = ['taper', 'look', 'walls', 'seed']
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix)
      point.setFromMatrixPosition(matrix)
      if (local.distanceToSquared(point) > 460 * 460) continue
      const slot = extra.count++
      extra.setMatrixAt(slot, matrix)
      for (const name of attributes) extra.geometry.attributes[name].copyAt(slot, a[name], i)
    }
    if (extra.count) {
      extra.instanceMatrix.needsUpdate = true
      for (const name of attributes) extra.geometry.attributes[name].needsUpdate = true
      o.add(extra)
    }
    const old = g.drawRange.count
    g.setDrawRange(0, cut)
    restore.push(() => {
      extra.removeFromParent()
      g.setDrawRange(0, old)
    })
  }
  function frame(time) {
    if (!active) return
    const world = resolve(scene),
      view = resolve(camera)
    if (!world || !view) return
    const city = world === stage.scene ? stage.haze?.group : null
    const eye = view.isArrayCamera ? view.cameras[0] : renderer.xr?.getCamera?.()?.cameras?.[0]
    if (eye?.viewport?.w) {
      PX.value = eye.viewport.w * eye.projectionMatrix.elements[5] * 0.5
      DPR.value = 1
    }
    const dt = clamp((time - last) / 1000 || 1 / 90, 0, 0.1)
    last = time
    const amount = edge.material.uniforms.amount
    amount.value += (target - amount.value) * (1 - Math.exp(-dt * 9))
    edge.visible = amount.value > 0.002
    if (edge.parent !== world) world.add(edge)
    glow.visible = !!city && !!stage.haze.enabled
    if (city) {
      if (glow.parent !== city) city.add(glow)
      city.getWorldPosition(center)
      view.getWorldPosition(head).sub(center)
      glow.rotation.y = Math.atan2(head.x, head.z)
      glow.material.color.fromArray(MOOD.breath)
      glow.material.opacity = MOOD.haze.glow * 1.35
      const { low, high, thin, wisps, level } = MOOD.haze
      air.xrLow.value.fromArray(low)
      air.xrHigh.value.fromArray(high)
      air.xrDensity.value =
        thin + wisps * (0.45 + 0.65 * T.MathUtils.smoothstep(level + 550 - head.y, 0, 1000))
      air.xrStart.value = Math.max(60, head.length() - HULL)
    }
    const offices = []
    let lights = 0
    world.traverseVisible((o) => {
      if (o === edge || o === glow) return
      if (o.isLight && ++lights > 2) {
        muted.add(o)
        o.visible = false
      }
      if (!o.material) return
      if (city && o.isInstancedMesh && o.geometry?.attributes?.taper) offices.push(o)
      function prepare(m) {
        if (changed.has(m) || !m?.isShaderMaterial) return
        let p = o
        while (p && p !== city) p = p.parent
        changed.set(m, direct(m, !!p, air))
      }
      if (Array.isArray(o.material)) o.material.forEach(prepare)
      else prepare(o.material)
    })
    const restore = []
    try {
      for (const mesh of offices) interiors(mesh, view, restore)
      renderer.render(world, view)
    } finally {
      for (const undo of restore) undo()
    }
  }
  function end() {
    if (!active) return
    active = false
    for (const undo of changed.values()) undo?.()
    changed.clear()
    for (const mesh of batches.values()) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
    }
    batches.clear()
    for (const o of muted) o.visible = true
    muted.clear()
    for (const mesh of [edge, glow]) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
    }
    if (renderer.shadowMap) renderer.shadowMap.enabled = old.shadow
    if (old.foveation !== undefined)
      try {
        renderer.xr?.setFoveation?.(old.foveation)
      } catch {}
    PX.value = old.px
    DPR.value = old.dpr
    target = 0
    last = undefined
  }
  return {
    start,
    frame,
    end,
    setComfort(value) {
      target = Number.isFinite(value) ? clamp(value, 0, 1) : 0
    },
  }
}

// Test helper. Renders both eyes with the same Three.js ArrayCamera path and colour space as WebXR,
// and captures all three images before the scene advances.
export function measureXR(
  stage,
  {
    scene = stage.scene,
    camera = stage.camera,
    frames = 12,
    warmup = 3,
    width = 2064,
    height = 2208,
    ipd = 0.064,
    fov = camera.fov,
  } = {},
) {
  const renderer = stage.renderer
  if (renderer.xr?.isPresenting) throw Error('Leave XR before measuring')
  if (
    ![width, height, frames, warmup].every(Number.isInteger) ||
    width < 1 ||
    height < 1 ||
    frames < 1 ||
    frames > 300 ||
    warmup < 0 ||
    warmup > 30 ||
    Math.max(width * 2, height) > renderer.capabilities.maxTextureSize
  )
    throw RangeError('Stereo test size')
  const old = renderer.getRenderTarget(),
    reset = renderer.info.autoReset
  const buffer = new T.WebGLRenderTarget(2 * width, height, {
    colorSpace: renderer.outputColorSpace,
  })
  buffer.isXRRenderTarget = true
  const eyes = [0, 1].map((side) => {
    const eye = new T.PerspectiveCamera(fov, width / height, camera.near, camera.far)
    camera.getWorldPosition(eye.position)
    camera.getWorldQuaternion(eye.quaternion)
    eye.translateX((side - 0.5) * ipd)
    eye.viewport = new T.Vector4(side * width, 0, width, height)
    eye.updateMatrixWorld(true)
    return eye
  })
  const pair = new T.ArrayCamera(eyes)
  camera.getWorldPosition(pair.position)
  camera.getWorldQuaternion(pair.quaternion)
  pair.near = camera.near
  pair.far = camera.far
  pair.updateProjectionMatrix()
  pair.updateMatrixWorld(true)
  const draw = createXRDraw(stage, { scene, camera: pair })
  const pixel = new Uint8Array(4)
  const image = (x) => {
    const data = new Uint8Array(width * height * 4),
      canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    renderer.readRenderTargetPixels(buffer, x, 0, width, height, data)
    const context = canvas.getContext('2d'),
      picture = context.createImageData(width, height)
    for (let i = 0; i < height; i++)
      picture.data.set(
        data.subarray(i * width * 4, (i + 1) * width * 4),
        (height - i - 1) * width * 4,
      )
    context.putImageData(picture, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.91)
  }
  try {
    stage.render(scene)
    const screen = renderer.domElement.toDataURL('image/jpeg', 0.91)
    renderer.info.autoReset = true
    renderer.setRenderTarget(buffer)
    draw.start(null)
    const samples = []
    for (let i = -warmup; i < frames; i++) {
      const start = performance.now()
      draw.frame(start)
      // One synchronous pixel read per pair includes GPU completion as well as JS submission. Full
      // image transfers are outside the timer.
      renderer.readRenderTargetPixels(buffer, 0, 0, 1, 1, pixel)
      if (i >= 0) samples.push(performance.now() - start)
    }
    const { calls, triangles, points, lines } = renderer.info.render
    const ms = samples.reduce((a, b) => a + b) / frames
    const p95 = samples.sort((a, b) => a - b)[Math.ceil(0.95 * frames) - 1]
    return {
      screen,
      left: image(0),
      right: image(width),
      calls,
      triangles,
      points,
      lines,
      ms,
      p95,
      width,
      height,
      frames,
      warmup,
      fov,
      ipd,
      theme: MOOD.name,
    }
  } finally {
    draw.end()
    renderer.info.autoReset = reset
    renderer.setRenderTarget(old)
    buffer.dispose()
  }
}
