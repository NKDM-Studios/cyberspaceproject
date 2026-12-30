// Gate transition: light streaks pass on all sides and the destination name is shown in the
// centre. It covers only the trip the gate started. With reduced motion only the name is shown.
import * as THREE from 'three'

const SECONDS = 1,
  LONG = 90
const tunnel = {
  vertexShader: `
      varying vec2 vU;
      void main() {
        vU = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
  fragmentShader: `
    uniform float time, k;
    varying vec2 vU;
    float hash(float n) { return fract(sin(n * 91.7) * 43758.5); }
    void main() {
      float lane = floor(vU.x * 90.0), side = fract(vU.x * 90.0) - 0.5;
      float seed = hash(lane), deep = vU.y;
      float run = fract(deep * (1.0 + seed) + seed * 7.0 + time * (0.7 + 1.1 * seed));
      float streak = pow(run, 7.0) * smoothstep(0.42, 0.05, abs(side));
      streak *= step(0.45, hash(lane + 40.0));
      float ring = pow(0.5 + 0.5 * sin((deep * 7.0 + time * 2.4) * 6.283), 24.0);
      float open = smoothstep(0.86, 0.30, deep), glow = pow(deep, 5.0);
      vec3 c = vec3(0.004, 0.022, 0.055)
        + vec3(0.42, 0.86, 1.0) * open * (streak * 1.3 + ring * 0.16);
      c += vec3(0.10, 0.34, 0.55) * glow;
      gl_FragColor = vec4(c, k * (0.90 - 0.25 * glow));
    }
  `,
}

export class Passage {
  constructor(scene, quiet) {
    this.quiet = quiet
    this.t = SECONDS
    this.uniforms = { time: { value: 0 }, k: { value: 0 } }
    const form = new THREE.CylinderGeometry(2.2, 9, LONG, 72, 1, true)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, -LONG / 2 + 6)
    this.mesh = new THREE.Mesh(
      form,
      new THREE.ShaderMaterial({
        ...tunnel,
        uniforms: this.uniforms,
        side: THREE.BackSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 999
    this.mesh.visible = false
    scene.add(this.mesh)
    this.title = Object.assign(document.createElement('div'), { id: 'passage', role: 'status' })
    document.body.append(this.title)
  }
  go(name) {
    this.t = 0
    this.title.textContent = name
    this.title.classList.add('on')
  }
  update(dt, camera, flat) {
    if (this.t >= SECONDS) return
    this.t = Math.min(SECONDS, this.t + dt)
    const k = Math.min(1, this.t / 0.11, (SECONDS - this.t) / 0.4)
    this.mesh.visible = k > 0 && flat && !this.quiet()
    this.uniforms.k.value = k * k * (3 - 2 * k)
    this.uniforms.time.value += dt
    this.mesh.position.copy(camera.position)
    this.mesh.quaternion.copy(camera.quaternion)
    if (this.t > SECONDS - 0.35) this.title.classList.remove('on')
  }
}
