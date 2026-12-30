// Tests the instanced light figures of visitors: geometry, capacity and per-figure identity,
// without a graphics context.
import assert from 'node:assert/strict'
import * as T from '../src/viewer/vendor/three/three.module.js'
import { Travellers } from '../src/viewer/avatar.js'

const a = new T.Scene(),
  b = new T.Scene(),
  person = new T.Object3D()
const avatars = new Travellers(a)
assert.equal(a.children.length, 1)
const mesh = a.children[0],
  geo = mesh.geometry
assert.ok(mesh.isInstancedMesh)
assert.equal(geo.attributes.position.count, 2178)
assert.equal(mesh.visible, false)
const position = geo.attributes.position
for (let i = 0; i < position.count; i += 3) {
  const [a, b, c] = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(position, i + j))
  assert.ok(new T.Triangle(a, b, c).getArea() > 0)
}
person.position.set(1, 2, 3)
person.rotation.set(0.43, 2.1, -0.82)
person.scale.setScalar(1.23)
person.updateMatrix()
avatars.begin()
for (let i = 0; i < 500; i++) assert.equal(avatars.put(person, 'sample-' + i, 3.8, 0.4), true)
assert.equal(avatars.put(person, 'overflow', 4), false)
assert.equal(avatars.end(), 500)
assert.equal(mesh.visible, true)
const matrix = new T.Matrix4()
mesh.getMatrixAt(499, matrix)
assert.ok(matrix.elements.every((x, i) => Math.abs(x - person.matrix.elements[i]) < 0.000001))
const attr = geo.attributes.identity,
  mark = (i) => [attr.getX(i), attr.getY(i)]
assert.equal(new Set(Array.from({ length: 500 }, (_, i) => mark(i).join())).size, 500)
const old = mark(314)
avatars.into(b)
assert.equal(a.children.length, 0)
assert.equal(b.children[0], mesh)
assert.equal(mesh.visible, false)
avatars.begin()
avatars.put(person, 'sample-314', 7.9, 3)
avatars.put(person, '', 5)
avatars.put(person, undefined, 6)
assert.equal(avatars.end(), 3)
assert.deepEqual(old, mark(0))
assert.deepEqual(mark(1), mark(2))
// The wave eases in over several frames.
assert.ok(attr.getW(0) > 0.8 && attr.getW(0) <= 1)
avatars.begin()
assert.equal(avatars.end(), 0)
assert.equal(mesh.visible, false)
avatars.dispose()
avatars.dispose()
assert.equal(b.children.length, 0)
console.log(
  'PASS 1 instanced mesh, 726 nondegenerate triangles, 500 variations, transform, guest, cap, scene switch, dispose',
)
