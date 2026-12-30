// The skin of Cyber Central and the capitals. At full detail the existing haze pass
// can see the scene colour and depth. Direct output and XR use the old shell mesh.
// Neither path needs another view of the world or its own render target.
import * as THREE from 'three'
import { HULL } from './plan.js'
import { MOON_R } from './moon.js'
import { RADIUS } from './earth.js'

export const CRYSTAL = true
const skins = new WeakMap()
const radius = (HULL * 0.994).toFixed(2)
const optics = `
  uniform samplerCube outerSky;
  uniform samplerCube envMap;
  uniform vec3 lightDir;
  uniform vec4 globeBody;
  uniform vec4 moonBody;
  uniform vec3 gateAxis;
  // Central has four cardinal gates. A capital has one, rotated with its plan.
  float pane(vec3 p) {
    vec3 a = gateAxis;
    if (dot(a, a) < 0.5) a = abs(p.x) > abs(p.z) ? vec3(sign(p.x),0.,0.) : vec3(0.,0.,sign(p.z));
    if (dot(a, p) < 0.) return 1.;
    return smoothstep(343., 417., length(cross(p - vec3(0.,95.,0.), a)));
  }
  // Silhouettes subtend the actual angular diameters at the reflection point.
  vec3 bodyLight(vec3 r, vec3 centre, float size, vec3 tint_) {
    float dist = dot(centre, r);
    if (dist <= 0.) return vec3(0.);
    vec3 side = (dist * r - centre) / size;
    float q = dot(side, side);
    if (q >= 1.17) return vec3(0.);
    vec3 n = side - r * sqrt(max(0., 1. - q));
    float day = smoothstep(-.4,.74,dot(n,lightDir));
    return tint_ * (.16 + .57 * day + .48 * smoothstep(.60,1.,q)) * (1. - smoothstep(.82,1.17,q));
  }
  vec3 worldLight(vec3 p, vec3 r) {
    vec3 sky = textureCube(outerSky, vec3(-r.x, r.yz)).rgb;
    float sun = max(dot(r, lightDir), 0.);
    vec3 light = sky * 2.4 + vec3(.67,.91,1.) * (2.4 * pow(sun, 680.) + .23 * pow(sun, 24.));
    if (globeBody.w > .001)
      light += globeBody.w * bodyLight(r, globeBody.xyz - p, ${RADIUS.toFixed(1)}, vec3(.14,.53,.83));
    if (moonBody.w > .001)
      light += moonBody.w * bodyLight(r, moonBody.xyz - p, ${MOON_R.toFixed(1)}, vec3(.66,.83,.94));
    return light;
  }
`

// A triangular grid on the eight octants. The slope changes at a cut,
// while the silhouette and the underlying collision sphere stay round.
const cuts = CRYSTAL
  ? `
  vec3 facet(vec3 n) {
    vec3 a = abs(n);
    vec2 g = 6. * a.xz / (a.x + a.y + a.z);
    vec2 centre = (floor(g) + (fract(g.x) + fract(g.y) < 1. ? .333333 : .666667)) / 6.;
    vec3 flatN = normalize(vec3(centre.x, 1. - centre.x - centre.y, centre.y)) * sign(n);
    return normalize(mix(n, flatN, .68));
  }
`
  : 'vec3 facet(vec3 n) { return n; }'

export const lens = `
  ${optics}
  ${cuts}
  uniform bool coated;
  vec3 throughGlass(inout vec3 colour, vec3 d, float b, float q, float depth) {
    float chord = sqrt(q), nearHit = -b - chord;
    bool inside = nearHit <= 0.;
    float t = inside ? -b + chord : nearHit;
    if (depth + (inside ? 3. : 0.) < t) return vec3(0.);
    vec3 p = eye + d * t;
    float seal = pane(p);
    if (seal <= 0.) return vec3(0.);
    vec3 n = p / ${radius}, m = facet(n), r = reflect(d, m);
    float mu = clamp(chord / ${radius}, 0., 1.), edge = 1. - mu;
    if (inside) {
      vec3 city = textureLod(envMap, r, 1.45).rgb;
      return min(city, vec3(.9)) * (.16 + .22 * edge) * seal;
    }
    // A longer optical path near the limb. Offset along the surface
    // normal projected into the camera plane, also for off-centre views.
    float thickness = smoothstep(.23, .95, edge);
    if (thickness > .001) {
      vec2 slope = ((m - d * dot(m, d)) * mat3(turn)).xy;
      vec2 offset = slope * vec2(half_.x / half_.y, 1.) * thickness * seal
        * min(.028, ${radius} * .032 / max(t, 1.));
      vec2 uv = vU + offset;
      vec2 fringe = offset * .027;
      if (deep(uv) >= t * .80) {
        vec3 bent = vec3(texture2D(colorMap, uv - fringe).r, texture2D(colorMap, uv).g,
          texture2D(colorMap, uv + fringe).b);
        colour = mix(colour, bent, thickness * .88 * seal);
      }
    }
    float grazing = 1. - clamp(-dot(m,d),0.,1.);
    float f = .006 + .070 * grazing + .62 * grazing * grazing * grazing;
    float band = edge * edge;
    float seam = exp(-abs(mu * mu - .008) * 220.);
    float bounce = exp(-abs(mu * mu - .081) * 57.);
    vec3 line = vec3(.18,.70,1.) * (.061 * band + .039 * bounce)
      + vec3(.60,.91,1.) * (.46 * seam + .073 * band * band);
    // Smooth the analytic silhouette over roughly one pixel.
    float pixel = length(eye) * half_.y * back[1][1] / ${radius};
    return smoothstep(0., pixel, mu * mu) * seal * (line + f * worldLight(p, r));
  }
`

// For the two lower levels, use a single additive draw on the existing mesh.
const thinVertex = `
  varying vec3 vE, vO, vN;
  void main() {
    vec4 p = modelMatrix * vec4(position * .991, 1.);
    vO = normalize(position);
    vN = normal;
    vE = cameraPosition - p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`
const thin = `
  ${optics}
  varying vec3 vE, vO, vN;
  void main() {
    vec3 n = normalize(vO), e = normalize(vE), p = n * ${radius};
    float seal = pane(p);
    vec3 m = ${CRYSTAL ? 'normalize(mix(n, vN, .48))' : 'n'};
    vec3 r = reflect(-e, m);
    float a = 1. - abs(dot(n, e));
    vec3 c = gl_FrontFacing
      ? worldLight(p,r) * (.02 + .55 * a * a) + vec3(.095,.28,.4) * a * a * a
      : min(textureLod(envMap, r, 1.5).rgb, vec3(.9)) * .16;
    gl_FragColor = vec4(c * seal, 1.);
  }
`

export function glassView(group) {
  return skins.get(group) ?? { coated: { value: false } }
}
export function glass(city, mesh, axis = new THREE.Vector3()) {
  const { stage, group } = city,
    moon = stage.scene.getObjectByName('Moon'),
    uniforms = {
      coated: { value: true },
      outerSky: stage.sky.material.uniforms.sky,
      envMap: city.u.envMap,
      lightDir: { value: new THREE.Vector3(0, 1, 0) },
      globeBody: { value: new THREE.Vector4() },
      moonBody: { value: new THREE.Vector4() },
      gateAxis: { value: axis },
    }
  skins.set(group, uniforms)
  mesh.material.vertexShader = thinVertex
  mesh.material.fragmentShader = thin
  mesh.material.uniforms = uniforms
  mesh.material.forceSinglePass = true
  mesh.visible = false
  return (close = true) => {
    const earth = (city.central ?? city).earth,
      p = group.position,
      cheap = !stage.glow.enabled || stage.renderer.xr.isPresenting
    mesh.visible = cheap || !close
    uniforms.coated.value = !cheap && close && group.visible
    if (earth) uniforms.lightDir.value.copy(earth.u.sun.value)
    uniforms.globeBody.value.set(-p.x, -p.y, -p.z, earth?.k ?? 0)
    if (moon?.visible) {
      const m = moon.position
      const strength = moon.children[0]?.material?.uniforms?.k?.value ?? 1
      uniforms.moonBody.value.set(m.x - p.x, m.y - p.y, m.z - p.z, strength)
    } else uniforms.moonBody.value.w = 0
  }
}
