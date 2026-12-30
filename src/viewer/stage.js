// Renderer, light and output pipeline. The viewer and the workshop camera share it, so a picture
// taken for the owner's AI matches what a visitor sees.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { studio, backdrop, makeDust } from './light.js'
import { Haze, onTheme } from './dawn.js'
import { PX, DPR } from './base.js'

export class Stage {
  constructor(canvas, { phone = false, dust = true, look = '' } = {}) {
    const renderer = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    }))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    const scene = (this.scene = new THREE.Scene()),
      camera = (this.camera = new THREE.PerspectiveCamera(50, 1, 1, 220000))
    this.environment = scene.environment = studio(renderer)
    scene.environmentIntensity = 0.95
    const key = new THREE.DirectionalLight('#fff1de', 1.5)
    key.position.set(0.5, 0.9, 0.6)
    scene.add(key)
    this.sky = backdrop(renderer, phone ? 512 : 1024, look === 'classic')
    this.dust = makeDust(phone ? 260 : 600)
    scene.add(this.sky)
    if (dust) scene.add(this.dust)
    this.composer = new EffectComposer(
      renderer,
      new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        samples: phone ? 2 : 4,
        depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
      }),
    )
    // Only the scene has geometric edges. Resolve it once. Haze already reads
    // resolved colour and depth, so its full-screen output needs neither MSAA
    // nor its own depth attachment. Keep the scene in the sampled target even
    // when an optional pass (a room or the workshop) changes the swap count.
    const post = this.composer.renderTarget1
    post.samples = 0
    post.depthBuffer = false
    post.depthTexture = null
    this.pass = new RenderPass(scene, camera)
    this.composer.addPass(this.pass)
    this.composer.addPass((this.haze = new Haze(camera)))
    if (phone) this.haze.fine = 0.34
    this.composer.addPass(
      (this.glow = new UnrealBloomPass(
        new THREE.Vector2(4, 4),
        0.22,
        look === 'classic' ? 0.45 : 0.28,
        look === 'classic' ? 0.92 : 1.0,
      )),
    )
    this.composer.addPass(new OutputPass())
    this.fov = 50
    this.width = this.height = 4
    this.ratio = 1
    this.shift = { x: 0, y: 0 }
    if (look !== 'classic')
      onTheme({ before: () => this.fade(), after: () => this.sky.userData.paint() })
  }
  lens() {
    // shift moves the image centre when a panel is open.
    const { width: w, height: h, camera, shift } = this
    camera.aspect = w / h
    camera.fov = Math.min(100, this.fov + (w < h ? 12 : 0))
    if (shift.x || shift.y) camera.setViewOffset(w, h, shift.x, shift.y, w, h)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    DPR.value = this.ratio
    PX.value = (h * this.ratio) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  }
  size(w, h, ratio = this.ratio) {
    Object.assign(this, { width: w, height: h, ratio })
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.composer.setPixelRatio(ratio)
    this.composer.setSize(w, h)
    this.lens()
  }
  render(scene = this.scene) {
    if (this.renderer.xr.isPresenting) return
    this.drawn = scene
    const haze = this.haze.enabled
    this.pass.scene = scene
    if (scene !== this.scene) this.haze.enabled = false
    this.composer.readBuffer = this.composer.renderTarget2
    this.composer.writeBuffer = this.composer.renderTarget1
    this.composer.render()
    this.haze.enabled = haze
  }
  // Overlays the current image on the next one and fades it out.
  fade(seconds = 0.7) {
    const c = this.renderer.domElement
    if (!c.isConnected || !this.drawn) return
    this.render(this.drawn)
    const o = document.createElement('canvas'),
      at = c.getBoundingClientRect()
    Object.assign(o, { width: c.width, height: c.height })
    o.getContext('2d').drawImage(c, 0, 0)
    o.style.cssText = `position: fixed; left: ${at.left}px; top: ${at.top}px;
      width: ${at.width}px; height: ${at.height}px;
      pointer-events: none; transition: opacity ${seconds}s ease-in-out`
    c.after(o)
    setTimeout(() => {
      o.style.opacity = 0
    }, 60)
    setTimeout(() => o.remove(), 60 + seconds * 1000 + 200)
  }
  // Distance at which an object of this radius fills the view.
  frame(radius) {
    return (
      (radius /
        Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) /
        Math.min(1, this.camera.aspect)) *
      1.12
    )
  }
}
