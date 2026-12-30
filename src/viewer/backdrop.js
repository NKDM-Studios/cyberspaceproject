// Renders a room into a cube map, six faces in small passes. A rough cube comes first and is shown
// until the fine one is complete. The last cubes are kept for a return and can be prepared before
// the door. A lease belongs to one scene, and only released leases can be evicted.
import * as T from 'three'
import { paint } from './backdrop-art.js'
import { paintWide, SUN } from './wide-art.js'
import { swell, WIDE } from './wide.js'

const KINDS = ['', 'space', 'cavern', 'horizon', ...WIDE]

// Colours at the horizon and overhead until the first picture exists.
export const FIRST = {
  sea: [0.02, 0.075, 0.115, 0.004, 0.016, 0.04],
  stars: [0.01, 0.05, 0.088, 0.0012, 0.005, 0.016],
  planet: [0.012, 0.06, 0.11, 0.001, 0.0035, 0.01],
}
const ROUGH = 256
const kept = new WeakMap()
const isWeak = (renderer, few) =>
  few ||
  renderer.getPixelRatio() < 0.9 ||
  renderer.capabilities.maxCubemapSize < 672 ||
  renderer.capabilities.maxTextures < 16
// The cube of a sky, from the kept ones or new. A strong computer keeps three, a weak one the last.
function claim(renderer, kind, few) {
  const weak = isWeak(renderer, few),
    side = kind > 3 ? (weak ? 768 : 1536) : weak ? 384 : 672
  let list = kept.get(renderer)
  if (!list) kept.set(renderer, (list = []))
  list.most = weak ? 1 : 3
  const i = list.findIndex((c) => c.kind === kind && c.side === side),
    cube = i < 0 ? job(renderer, kind, side) : list.splice(i, 1)[0]
  list.push(cube)
  trim(list, cube)
  return cube
}
function trim(list, but) {
  for (let i = 0; i < list.length && list.length > list.most;)
    if (list[i].busy || list[i] === but) i++
    else list.splice(i, 1)[0].drop()
}
// The picture of a kept sky for a look through its door, or null.
export function glimpse(renderer, name) {
  const cube = kept.get(renderer)?.find((c) => KINDS[c.kind] === name && (c.seen || c.ready))
  return (cube?.ready ? cube.target : cube?.rough)?.texture ?? null
}
// Draws the skies behind the doors of a node ahead of the visit, one small pass per call.
export function prepare(renderer, names, few) {
  const kinds = names.map((name) => KINDS.indexOf(name)),
    others = (kept.get(renderer) ?? []).filter((c) => c.busy && !kinds.includes(c.kind)).length
  for (const name of names.slice(0, (isWeak(renderer, few) ? 1 : 3) - others)) {
    const kind = KINDS.indexOf(name)
    if (kind < 1) continue
    const cube = claim(renderer, kind, few)
    if (cube.ready) continue
    if (kind > 3) swell(renderer)
    cube.draw()
    return true
  }
  return false
}
const vertexShader =
  'varying vec2 tile; void main(){tile=position.xy;gl_Position=vec4(tile,0.,1.);}'
function grain() {
  let seed = 221
  const pixels = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const t = new T.DataTexture(pixels, 256, 256)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = t.magFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}
function job(renderer, kind, side) {
  // Water and land also read softer steps of a wide sky.
  const wide = kind > 3
  const target = new T.WebGLCubeRenderTarget(side, {
    depthBuffer: false,
    generateMipmaps: false,
    ...(wide && { minFilter: T.LinearMipmapLinearFilter }),
  })
  const rough = wide ? new T.WebGLCubeRenderTarget(ROUGH, { depthBuffer: false }) : null
  const camera = new T.Camera(),
    deck = new T.Scene(),
    ink = grain()
  const uniforms = { face: { value: 0 }, ink: { value: ink } }
  if (wide) {
    uniforms.sun = { value: new T.Vector3(...SUN[KINDS[kind]]) }
    uniforms.octaves = { value: 8 }
  }
  // The rough and fine pictures use the very same program. Changing the
  // octave count avoids another long driver stall halfway through arrival.
  const shader = new T.ShaderMaterial({
      vertexShader,
      fragmentShader: wide ? paintWide : paint,
      defines: { KIND: kind },
      uniforms,
      depthTest: false,
      depthWrite: false,
    }),
    quad = new T.Mesh(new T.PlaneGeometry(2, 2), shader)
  quad.frustumCulled = false
  deck.add(quad)
  let step = 0,
    ended = false,
    waiting = false
  if (renderer.compileAsync) {
    // Match the cube's colour space and program key, not the screen's.
    const saved = renderer.getRenderTarget(),
      index = renderer.getActiveCubeFace(),
      level = renderer.getActiveMipmapLevel(),
      done = () => {
        waiting = false
      }
    try {
      waiting = true
      renderer.setRenderTarget(rough ?? target)
      renderer.compileAsync(deck, camera).then(done, done)
    } finally {
      renderer.setRenderTarget(saved, index, level)
    }
  }
  const slices = wide ? 8 : 3
  const result = {
    kind,
    side,
    target,
    rough,
    seen: false,
    ready: false,
    busy: 0,
    draw,
    release,
    drop,
  }
  function finish() {
    if (ended) return
    ended = true
    quad.geometry.dispose()
    shader.dispose()
    ink.dispose()
  }
  function draw(passes = 1) {
    if (ended || waiting) return
    const sketch = wide && !result.seen
    const saved = renderer.getRenderTarget(),
      index = renderer.getActiveCubeFace(),
      level = renderer.getActiveMipmapLevel()
    const xr = renderer.xr.enabled
    try {
      renderer.xr.enabled = false
      if (sketch) {
        uniforms.octaves.value = 2
        for (let face = 0; face < 6; face++) {
          uniforms.face.value = face
          renderer.setRenderTarget(rough, face)
          renderer.render(deck, camera)
        }
        result.seen = true
      }
      if (wide) {
        uniforms.octaves.value = 8
        if (renderer.compileAsync) passes = sketch ? 0 : Math.min(passes, 3)
      }
      target.scissorTest = true
      for (; passes > 0 && step < 6 * slices; passes--, step++) {
        const face = (uniforms.face.value = Math.floor(step / slices))
        target.scissor.set(0, ((step % slices) * side) / slices, side, side / slices)
        if (wide && step === 6 * slices - 1) target.texture.generateMipmaps = true
        renderer.setRenderTarget(target, face)
        renderer.render(deck, camera)
      }
    } finally {
      renderer.setRenderTarget(saved, index, level)
      renderer.xr.enabled = xr
    }
    if (step === 6 * slices) {
      result.ready = true
      finish()
    }
  }
  function release() {
    result.busy--
    trim(kept.get(renderer))
  }
  function drop() {
    finish()
    target.dispose()
    rough?.dispose()
  }
  return result
}
export function backdrop(scene, name, few) {
  const kind = KINDS.indexOf(name),
    wide = kind > 3
  const uniforms = { art: { value: null }, done: { value: false }, hills: { value: null } },
    first = FIRST[name] ?? [0.0067, 0.0184, 0.0415, 0.0067, 0.0184, 0.0415],
    rough = { value: null },
    clear = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: {
      art: uniforms.art,
      done: uniforms.done,
      rough,
      clear,
      low: { value: new T.Vector3(...first) },
      high: { value: new T.Vector3(...first.slice(3)) },
    },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 dir;void main(){
      dir=position;
      gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
    }`,
    fragmentShader: `
      uniform samplerCube art;
      uniform samplerCube rough;
      uniform bool done;
      uniform float clear;
      uniform vec3 low;
      uniform vec3 high;
      varying vec3 dir;
      void main() {
        vec3 a=textureCube(art,dir).rgb;
        if (clear<1.) a=mix(textureCube(rough,dir).rgb,a,clear);
        a*=a*2.;
        gl_FragColor=vec4(done?a:mix(low,high,smoothstep(0.,.45,abs(normalize(dir).y))),1.);
      }
    `,
  })
  const hull = new T.Mesh(new T.BoxGeometry(2, 2, 2), material)
  hull.renderOrder = -15
  hull.frustumCulled = false
  scene.add(hull)
  let cube,
    passes = 1,
    before = 0
  scene.onBeforeRender = (renderer) => {
    if (!cube) {
      cube = claim(renderer, kind, few)
      cube.busy++
      if (wide) uniforms.hills.value = swell(renderer)
      if (cube.ready) clear.value = 1
    }
    if (!cube.ready) {
      // More passes per picture as long as the computer keeps up.
      const now = performance.now(),
        gap = now - before
      before = now
      passes = gap < 21 ? Math.min(8, passes + 1) : gap > 30 ? 1 : passes
      cube.draw(passes)
    }
    if (cube.ready) {
      uniforms.art.value = cube.target.texture
      clear.value = cube.rough ? Math.min(1, clear.value + 0.05) : 1
    } else if (cube.seen && cube.rough) uniforms.art.value = cube.rough.texture
    if (cube.rough) rough.value = cube.rough.texture
    uniforms.done.value = !!uniforms.art.value
    if (clear.value === 1) scene.onBeforeRender = () => {}
  }
  return {
    uniforms,
    get ready() {
      return !!cube?.ready
    },
    // Something of the sky is on the screen, at least roughly.
    get shown() {
      return uniforms.done.value
    },
    get side() {
      return cube?.side
    },
    dispose() {
      scene.onBeforeRender = () => {}
      uniforms.art.value = rough.value = null
      cube?.release()
      cube = null
    },
  }
}
