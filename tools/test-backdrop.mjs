// Tests the life cycle of the backdrop (language, workshop and cube map) without creating a
// graphics context.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { Workshop } from '../src/node/workshop.mjs'
import { parse, write, guide } from '../src/viewer/lang.mjs'
registerHooks({
  resolve(name, context, next) {
    if (name === 'three')
      name = new URL('../src/viewer/vendor/three/three.module.js', import.meta.url).href
    return next(name, context)
  },
})
const { backdrop, prepare } = await import('../src/viewer/backdrop.js')
const { Scene } = await import('three')
const node = '<node><place id="a"/></node>'
const sky = (v) => node.replace('id="a"', 'id="a" sky="' + v + '"')
assert.throws(() => parse(sky('other')))
assert(!write(parse(sky('other'), { strict: false })).includes('sky'))
for (const name of ['space', 'cavern', 'horizon', 'sea', 'stars', 'planet']) {
  const doc = parse(sky(name))
  assert.equal(doc.children[0].attrs.sky, name)
  assert(guide().includes(name))
  const edit = (v) =>
    Workshop.prototype.apply.call({ tree: parse(node) }, [
      { do: 'set', part: 'a', attrs: { sky: v } },
    ])
  assert.equal(parse(edit(name).text).children[0].attrs.sky, name)
  assert.throws(() => edit('unknown'))
}
let calls = 0,
  released = 0,
  ratio = 1
const old = {},
  seen = new Set()
const renderer = {
  capabilities: { maxCubemapSize: 2048, maxTextures: 16 },
  xr: { enabled: true },
  getPixelRatio: () => ratio,
  getRenderTarget: () => old,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  setRenderTarget(r) {
    if (r === old || seen.has(r)) return
    seen.add(r)
    r.addEventListener('dispose', () => released++)
  },
  render() {
    calls++
  },
}
// The clock stands still unless a test moves it: 40 ms per picture means one pass each.
let clock = 0
performance.now = () => clock
const picture = (scene, ms = 40) => {
  clock += ms
  scene.onBeforeRender(renderer)
}
function show(name, few = false, n = 18) {
  const scene = new Scene(),
    b = backdrop(scene, name, few)
  for (let i = 0; i < n; i++) picture(scene)
  assert.equal(b.ready, n === 18)
  assert.equal(b.side, few || ratio < 0.9 ? 384 : 672)
  b.dispose()
  assert(renderer.xr.enabled)
}
show('space')
show('space')
assert.equal(calls, 18)
show('cavern', true, 1)
assert.equal(released, 1)
ratio = 0.7
show('horizon')
for (let i = 0; i < 20; i++) show(i % 2 ? 'cavern' : 'space')
assert.equal(seen.size - released, 1)
// A wide sky: 48 small passes, one more for the swell, softer steps only at the end.
ratio = 1
for (const [few, side] of [
  [false, 1536],
  [true, 768],
]) {
  const scene = new Scene(),
    b = backdrop(scene, 'stars', few)
  picture(scene)
  assert(b.shown && !b.ready, 'the rough sky is there with the first picture')
  for (let i = 0; i < 46; i++) picture(scene)
  assert(!b.ready)
  picture(scene)
  assert(b.ready && b.uniforms.hills.value && b.uniforms.art.value.generateMipmaps)
  assert.equal(b.side, side)
  b.dispose()
}
// A strong computer that keeps up needs few pictures; a prepared sky is ready at the door.
{
  const scene = new Scene(),
    b = backdrop(scene, 'planet')
  let n = 0
  while (!b.ready) (picture(scene, 16), n++)
  assert(n < 12, n + ' pictures')
  b.dispose()
  const names = ['sea', 'stars', 'planet']
  let steps = 0
  while (prepare(renderer, names)) steps++
  assert(steps > 40 && steps < 100, steps + ' steps')
  for (const name of names) {
    const s = new Scene(),
      r = backdrop(s, name),
      was = calls
    picture(s)
    assert(r.ready && calls === was, name + ' was prepared')
    r.dispose()
  }
}
console.log(
  'PASS 6 workshop skies, 18 slices, cache hit, cancelled pass, 20 changes, wide skies, prepared skies',
)
