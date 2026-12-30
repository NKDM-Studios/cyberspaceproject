// Bake only the static transforms into one bounded draw. No imported
// material class, animation, light or URL is ever installed in the scene.
import * as T from 'three'
import { TYPES } from './glb.mjs'

export async function pictureFor(image) {
  if (!image) return null
  const bitmap = await createImageBitmap(new Blob([image.bytes], { type: TYPES[image.type] }), {
    premultiplyAlpha: 'none',
    imageOrientation: 'none',
  })
  if (bitmap.width !== image.width || bitmap.height !== image.height) {
    bitmap.close()
    throw Error('avatar.glb.dimensions')
  }
  const map = new T.Texture(bitmap)
  map.flipY = false
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.colorSpace = T.SRGBColorSpace
  map.needsUpdate = true
  return map
}
export function disposePicture(map) {
  map?.dispose()
  map?.image.close()
}

export function geometryFor(model) {
  const count = model.triangles * 3
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3)
  const color = new Float32Array(count * 3),
    finish = new Float32Array(count)
  const uv = new Float32Array(count * 2),
    mapped = new Float32Array(count)
  const point = new T.Vector3(),
    a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  let out = 0,
    visible = false
  function visit(id, parent) {
    const node = model.nodes[id]
    const matrix = node.matrix
      ? new T.Matrix4().fromArray(node.matrix)
      : new T.Matrix4().compose(
          new T.Vector3().fromArray(node.t),
          new T.Quaternion().fromArray(node.r).normalize(),
          new T.Vector3().fromArray(node.s),
        )
    matrix.premultiply(parent)
    const determinant = matrix.determinant(),
      normals = new T.Matrix3().getNormalMatrix(matrix)
    if (!Number.isFinite(determinant) || determinant === 0) throw Error('avatar.glb.transform')
    for (const part of model.meshes[node.mesh] ?? []) {
      const m = model.materials[part.material],
        channels = m?.color ?? [0.72, 0.87, 0.96]
      const n = part.index?.length ?? part.position.length / 3
      for (let i = 0; i < n; i += 3) {
        const start = out
        for (let j = 0; j < 3; j++, out++) {
          const index = i + (j && determinant < 0 ? 3 - j : j),
            source = part.index?.[index] ?? index
          point
            .fromArray(part.position, source * 3)
            .applyMatrix4(matrix)
            .toArray(position, out * 3)
          if (part.normal)
            point
              .fromArray(part.normal, source * 3)
              .applyNormalMatrix(normals)
              .toArray(normal, out * 3)
          for (let k = 0; k < 3; k++)
            color[out * 3 + k] = channels[k] * (part.color?.[source * 3 + k] ?? 1)
          finish[out] = m?.metal > 0.6 ? 1 : 0
          if (m?.map !== undefined) {
            uv[out * 2] = part.uv[source * 2]
            uv[out * 2 + 1] = part.uv[source * 2 + 1]
            mapped[out] = 1
          }
        }
        a.fromArray(position, start * 3)
        b.fromArray(position, start * 3 + 3).sub(a)
        c.fromArray(position, start * 3 + 6).sub(a)
        b.cross(c)
        if (b.lengthSq() > 0) {
          visible = true
          b.normalize()
          for (let j = start; j < out; j++) {
            if (!part.normal || point.fromArray(normal, j * 3).lengthSq() < 0.5)
              b.toArray(normal, j * 3)
          }
        }
      }
    }
    for (const child of node.children) visit(child, matrix)
  }
  for (const id of model.roots) visit(id, new T.Matrix4())
  if (
    !visible ||
    out !== count ||
    !position.every(Number.isFinite) ||
    !normal.every(Number.isFinite)
  )
    throw Error('avatar.glb.shape')
  const geometry = new T.BufferGeometry()
  const put = (name, data, size) => geometry.setAttribute(name, new T.BufferAttribute(data, size))
  put('position', position, 3)
  put('normal', normal, 3)
  put('color', color, 3)
  put('finish', finish, 1)
  if (model.images.length) {
    put('uv', uv, 2)
    put('mapped', mapped, 1)
  }
  return geometry
}
