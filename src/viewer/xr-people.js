// Small cool-colored wrist lights in one draw call. Only the wrist transform is sent.
// The fixed fingers indicate the palm direction, with no inferred gestures.
import * as T from './vendor/three/three.module.js'

export class WristLights {
  constructor(scene) {
    const geometry = new T.OctahedronGeometry(1)
    const material = new T.MeshBasicMaterial({ color: 0x83ddf4 })
    this.mesh = new T.InstancedMesh(geometry, material, 8 * 2 * 7)
    this.mesh.name = 'Wrist lights'
    this.mesh.frustumCulled = false
    this.mesh.raycast = () => {}
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.at = new T.Vector3()
    this.rotation = new T.Quaternion()
    this.scale = new T.Vector3()
    this.matrix = new T.Matrix4()
    this.into(scene)
  }
  into(scene) {
    this.begin()
    scene.add(this.mesh)
  }
  begin() {
    this.mesh.count = 0
    this.mesh.visible = false
  }
  draw(body, pose, dt) {
    for (const side of ['left', 'right']) {
      const value = pose[side]
      if (!value) continue
      const history = (body.userData.xrHands ??= {})
      const hand = (history[side] ??= {
        at: new T.Vector3(),
        q: new T.Quaternion(),
        time: -Infinity,
      })
      const speed = pose.at - hand.time > 600 ? 1 : 1 - Math.exp(-dt * 17)
      hand.at.lerp(this.at.fromArray(value.position), speed)
      hand.q.slerp(this.rotation.fromArray(value.orientation), speed)
      hand.time = pose.at
      const part = (x, y, z, rx, ry, rz) => {
        if (this.mesh.count >= this.mesh.instanceMatrix.count) return
        this.at
          .set(side === 'left' ? -x : x, y, z)
          .applyQuaternion(hand.q)
          .add(hand.at)
          .add(body.position)
        this.matrix.compose(this.at, hand.q, this.scale.set(rx, ry, rz))
        this.mesh.setMatrixAt(this.mesh.count++, this.matrix)
      }
      part(0, 0, 0.03, 0.067, 0.041, 0.045)
      part(0, 0, -0.045, 0.086, 0.038, 0.091)
      part(-0.071, 0, -0.059, 0.024, 0.022, 0.054)
      for (let i = 0; i < 4; i++)
        part((i - 1.5) * 0.032, 0, -0.15 + Math.abs(i - 1) * 0.012, 0.017, 0.017, 0.066)
    }
  }
  end() {
    if (this.mesh.count) {
      const attr = this.mesh.instanceMatrix
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.mesh.count * 16)
      attr.needsUpdate = true
      this.mesh.visible = true
    }
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
