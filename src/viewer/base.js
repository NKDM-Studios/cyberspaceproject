// Share scene units and small geometry helpers across the viewer.
// Body and building modules use these definitions. Keep navigation and network state elsewhere.
import * as THREE from 'three'

export const UNIT = 10,
  TAU = Math.PI * 2
export const PX = { value: 900 },
  DPR = { value: 1 } // Pixels per unit at distance one, set by the viewer every frame.
// On a dark sky marks are added as light, on a bright sky they are drawn like ink. DAY: 0 dark, 1
// bright (theme.js). A material uses INK and writes lit(colour).
// Tint of the dark areas, so that shadows are blue instead of black.
export const DEEP = { value: new THREE.Vector3() }
export const DAY = { value: 0 },
  INK = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  }
export const LIT = `
  uniform float day;
  vec4 lit(vec3 light) {
    vec3 c = max(light, vec3(0.0));
    float m = max(max(c.r, max(c.g, c.b)), 1e-4), a = min(m * 4.5, 1.0);
    vec3 hue = c / m;
    return vec4(mix(c, hue * hue * hue * 0.10 * a, day), a * day);
  }
`
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  rad = THREE.MathUtils.degToRad
export function seeded(text) {
  let h = 2166136261
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let s = ((h >>> 0) % 2147483646) + 1
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
