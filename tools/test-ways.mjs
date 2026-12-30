// A room has one exit, an optional website and separate local posters for external video.
// Tests the same language, routes and hit tests as the screen and immersive clients, without a
// network or headset.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { parse, write, survey } from '../src/viewer/lang.mjs'
import { change, languages } from '../src/viewer/words.js'
import { routes, websiteOf } from '../src/viewer/ways.js'
registerHooks({
  resolve(name, context, next) {
    if (name === 'three')
      name = new URL('../src/viewer/vendor/three/three.module.js', import.meta.url).href
    return next(name, context)
  },
})
const T = await import('three')
const { xrWays } = await import('../src/viewer/xr-ways.js')
const { address } = await import('../src/viewer/room-floor.js')
const site = 'https://example.org/',
  movie = 'https://youtu.be/VERWEIS1234'
const doc = (s) => parse('<node><place id="a">' + s + '</place></node>')
for (const face of ['display', 'book', 'mono']) {
  const text = '<text value="A" face="' + face + '"/>'
  assert.equal(parse(write(doc(text))).children[0].children[0].attrs.face, face)
}
assert.throws(() => doc('<text value="A" face="remote"/>'))
const screen = '<video to="' + movie + '" width="11" file="poster.jpg"/>'
const body =
  screen +
  '<place id="b"><ball to="https://nkdm.de/"/></place><ball visible="no" to="https://nkdm.de/"/>'
assert.equal(websiteOf(doc(body).children[0]), null)
const root = doc(body + '<group to="' + site + '"><image file="view.jpg"/></group>')
const place = parse(write(root)).children[0]
assert.equal(websiteOf(place), site)
assert.equal(address(place, 80)[0].attrs.to, site)
assert.deepEqual([...survey(root).files], ['poster.jpg', 'view.jpg'])
for (const bad of [site, 'http://youtu.be/VERWEIS1234', 'https://youtu.be/short', '#a']) {
  assert.throws(() => doc(screen.replace(movie, bad)))
}
for (const bad of ['width="61"', 'width="0"', 'file="poster.gif"', '']) {
  assert.throws(() =>
    doc(screen.replace(bad.startsWith('width') ? 'width="11"' : 'file="poster.jpg"', bad)),
  )
}
for (const code of languages) {
  await change(code)
  const [out, web] = routes(place)
  assert(out.label && web.label && web.line === 'example.org')
  assert.equal(routes(doc(screen).children[0]).length, 1)
}
const context = { fillRect() {}, save() {}, translate() {}, fill() {}, restore() {}, fillText() {} }
const picked = []
globalThis.document = {
  createElement: () => ({ getContext: () => context }),
  querySelector: (name) => ({ click: () => picked.push(name) }),
}
globalThis.Path2D = class {}
const scene = new T.Scene(),
  pos = new T.Vector3(),
  quat = new T.Quaternion()
const viewer = { inside: { room: { place, scene } }, flight: { pos, quat } }
const rig = xrWays(viewer)
rig.frame()
const pick = (x) =>
  rig.pick(new T.Ray(pos.clone(), new T.Vector3(x, -0.75, -1.85).normalize().applyQuaternion(quat)))
assert(!pick(0))
assert(pick(-0.5))
pos.set(30, 8, 2)
quat.setFromAxisAngle(new T.Vector3(0, 1, 0), 1.2)
rig.frame()
assert(pick(0.5))
assert.deepEqual(picked, ['#ways .out', '#ways .web'])
viewer.inside = null
assert(!pick(0.5))
rig.frame()
assert.equal(scene.children.length, 0)
console.log(
  'PASS room routes, address, video validation, ' +
    languages.length +
    ' languages and both XR rays after movement',
)
