// XR drawing with real three.js objects, theme data and a renderer stand-in. Checks state
// changes, shader preparation and eye geometry. It makes no frame rate claims.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
const vendor = new URL('../src/viewer/vendor/three/', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name === 'three') name = new URL('three.module.js', vendor).href
    if (name.startsWith('three/addons/'))
      name = new URL('jsm/' + name.slice('three/addons/'.length), vendor).href
    return next(name, context)
  },
})
const T = await import('three')
const { createXRDraw, measureXR } = await import('../src/viewer/xr-draw.js')
const { MOOD, setTheme, shaft } = await import('../src/viewer/dawn.js')
const { PX, DPR } = await import('../src/viewer/base.js')

const world = new T.Scene(),
  room = new T.Scene(),
  city = new T.Group()
const camera = new T.PerspectiveCamera(54, 16 / 9, 0.05, 220000)
camera.position.set(13, 50, 1800)
camera.updateMatrixWorld()
world.add(city)
const original = shaft({}, PX, DPR)
city.add(original)
const shader = new T.ShaderMaterial({
  fragmentShader:
    'void main(){if(gl_FrontFacing){gl_FragColor=vec4(0.);return;}gl_FragColor=vec4(1.);}',
})
const surface = new T.Mesh(new T.PlaneGeometry(), shader)
city.add(surface)
const originalCompile = shader.onBeforeCompile,
  originalKey = shader.customProgramCacheKey
const lamps = Array.from({ length: 4 }, () => new T.DirectionalLight())
world.add(...lamps)
let foveation = 0.23,
  target = null,
  direct = 0,
  flat = 0,
  active = world,
  pair,
  reads = 0
const renderer = {
  shadowMap: { enabled: true },
  xr: {
    getFoveation: () => foveation,
    setFoveation: (value) => {
      foveation = value
    },
  },
  info: { autoReset: false, render: {} },
  capabilities: { maxTextureSize: 8192 },
  outputColorSpace: T.SRGBColorSpace,
  domElement: { toDataURL: () => 'screen' },
  render(scene, view) {
    assert.equal(scene, active)
    direct++
    if (view.isArrayCamera) pair = view
  },
  getRenderTarget: () => target,
  setRenderTarget: (value) => {
    target = value
  },
  readRenderTargetPixels(buffer, x, y, width, height, bytes) {
    assert.equal(buffer, target)
    assert.equal(buffer.width, 16)
    assert.equal(buffer.height, 6)
    assert.ok(buffer.isXRRenderTarget)
    assert.equal(bytes.length, width * height * 4)
    bytes.fill(x)
    reads++
  },
}
const stage = {
  renderer,
  camera,
  scene: world,
  haze: { enabled: true, group: city },
  render: () => flat++,
}
const draw = createXRDraw(stage, { scene: () => active })
draw.frame(0)
assert.equal(direct, 0)
draw.start({})
draw.start({})
draw.setComfort(1)
draw.frame(10)
assert.equal(direct, 1)
assert.equal(flat, 0)
assert.equal(foveation, 0.65)
assert.equal(lamps.filter((l) => l.visible).length, 2)
assert.equal(renderer.shadowMap.enabled, false)
const glow = city.getObjectByName('XR shaft'),
  edge = world.getObjectByName('XR comfort')
assert.ok(edge.visible && glow.visible && glow.material.map.isDataTexture)
assert.equal(glow.material.depthTest, true)
assert.equal(glow.material.depthWrite, false)
assert.equal(city.children.filter((m) => m.name === 'XR shaft').length, 1)
const compiled = { fragmentShader: shader.fragmentShader, uniforms: shader.uniforms }
shader.onBeforeCompile(compiled, renderer)
assert.match(compiled.fragmentShader, /void drawLinear/)
assert.match(compiled.fragmentShader, /xrDensity/)
assert.match(compiled.fragmentShader, /<tonemapping_fragment>/)
assert.match(compiled.fragmentShader, /<colorspace_fragment>/)
assert.notEqual(
  shader.customProgramCacheKey(),
  originalKey.call({ onBeforeCompile: originalCompile }),
)
const beam = original.children[0].material
const lit = { fragmentShader: beam.fragmentShader, uniforms: beam.uniforms }
beam.onBeforeCompile(lit, renderer)
assert.match(lit.fragmentShader, /drawLinear/)
assert.doesNotMatch(lit.fragmentShader, /xrDensity/)
for (const name of ['day', 'night', 'blue']) {
  setTheme(name)
  draw.frame(20)
  assert.deepEqual(compiled.uniforms.xrLow.value.toArray(), MOOD.haze.low)
  assert.deepEqual(compiled.uniforms.xrHigh.value.toArray(), MOOD.haze.high)
  assert.deepEqual(glow.material.color.toArray(), MOOD.breath)
}
active = room
draw.frame(28)
assert.equal(edge.parent, room)
assert.equal(glow.visible, false)
draw.end()
draw.end()
assert.equal(foveation, 0.23)
assert.equal(renderer.shadowMap.enabled, true)
assert.ok(lamps.every((l) => l.visible))
assert.equal(shader.onBeforeCompile, originalCompile)
assert.equal(shader.customProgramCacheKey, originalKey)
assert.equal(glow.parent, null)
assert.equal(edge.parent, null)
assert.equal(flat, 0)
console.log(
  'PASS direct drawing, no composer, three themes, two lights, prepared glow, edge, foveation request and restoration',
)

active = world
const oldPx = PX.value,
  oldDpr = DPR.value
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas')
    let image
    return {
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8Array(w * h * 4) }),
        putImageData: (pic) => {
          image = pic
        },
      }),
      toDataURL: () => image.data[0],
    }
  },
}
try {
  const result = measureXR(stage, { width: 8, height: 6, frames: 2, warmup: 1 })
  assert.equal(result.screen, 'screen')
  assert.equal(result.left, 0)
  assert.equal(result.right, 8)
  assert.equal(flat, 1)
  assert.equal(reads, 5)
  assert.equal(pair.cameras.length, 2)
  const [left, right] = pair.cameras
  assert.ok(Math.abs(left.position.distanceTo(right.position) - 0.064) < 1e-8)
  assert.deepEqual(left.viewport.toArray(), [0, 0, 8, 6])
  assert.deepEqual(right.viewport.toArray(), [8, 0, 8, 6])
  assert.ok(camera.position.distanceTo(left.position.clone().lerp(right.position, 0.5)) < 1e-8)
  assert.equal(renderer.info.autoReset, false)
  assert.equal(target, null)
  assert.equal(PX.value, oldPx)
  assert.equal(DPR.value, oldDpr)
  assert.equal(foveation, 0.23)
  assert.throws(() => measureXR(stage, { width: 5000 }))
  renderer.readRenderTargetPixels = () => {
    throw Error('interrupted')
  }
  assert.throws(() => measureXR(stage, { width: 8, height: 6 }), /interrupted/)
  assert.equal(shader.onBeforeCompile, originalCompile)
  assert.equal(target, null)
  assert.equal(renderer.shadowMap.enabled, true)
} finally {
  delete globalThis.document
}
console.log(
  'PASS stereo array, 64 mm nominal eye separation at unit scale, viewport split, timing boundaries and interruption cleanup',
)
