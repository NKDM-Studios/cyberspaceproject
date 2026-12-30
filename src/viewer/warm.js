// Prepares shaders and geometry before first use, to avoid a stall of up to half a second when
// the city or a new material first comes into view. Compilation runs in the driver; nothing waits
// for it.
import * as THREE from 'three'
import { buildNode } from './body.js'
import { parse, FORMS, MATERIALS } from './lang.mjs'

const kept = new Set() // A shader program lives as long as a material uses it.
const sample = (material, i) =>
  parse(`<node form="${FORMS[i]}" material="${material}">
  <service name="a"/><service show="hint"/><link name="a" to="cyber://central"/>
  <repeat count="2" on="ring" r="3"><ball r="0.1"/></repeat>
  <repeat count="2" on="ring" r="3" spin="0.1"><box size="0.1 0.1 0.5"/></repeat>
  <repeat count="2" on="ball" r="3" spin="0.1"><line end="1 0 0"/></repeat>
  <swarm count="4" r="3"/><group spin="0.1"><ring r="3"/></group><text value="a"/></node>`)
const frame = () => new Promise((r) => requestAnimationFrame(r))

// Compiles what a body needs before it is shown for the first time. Emblems are not part of warm():
// most visits meet only a few of them.
let screen
export async function prepare({ renderer, scene, camera, composer }, body) {
  screen ??= new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples: composer.readBuffer.samples,
  })
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(screen)
  let job
  try {
    job = renderer.compileAsync(body, camera, scene)
  } finally {
    renderer.setRenderTarget(was)
  }
  await job
}

export async function warm({ renderer, scene, camera, composer }, all = true) {
  const samples = new THREE.Group(),
    // Compiled for the composer render target, not for the screen.
    small = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: composer.readBuffer.samples,
    })
  const into = (act) => {
    const was = renderer.getRenderTarget()
    renderer.setRenderTarget(small)
    try {
      return act()
    } finally {
      renderer.setRenderTarget(was)
    }
  }
  for (const [i, material] of MATERIALS.entries()) {
    await frame()
    samples.add(buildNode(sample(material, i), 'warm', all))
  }
  samples.traverse((o) => {
    for (const m of [o.material].flat()) if (m) kept.add(m)
  })
  await Promise.all(
    [scene, samples].map((what) => into(() => renderer.compileAsync(what, camera, scene))),
  )
  if (all) {
    // Once, off screen: uploads the geometry of everything hidden or behind the camera now, not
    // during a flight.
    const was = []
    scene.traverse((o) => {
      was.push([o, o.visible, o.frustumCulled])
      o.visible = true
      o.frustumCulled = false
      if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere()
    })
    try {
      into(() => renderer.render(scene, camera))
    } finally {
      for (const [o, visible, culled] of was) {
        o.visible = visible
        o.frustumCulled = culled
      }
    }
  }
  samples.traverse((o) => o.geometry?.dispose())
  small.dispose()
}
