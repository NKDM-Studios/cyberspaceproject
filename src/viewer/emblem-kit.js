// Tools for the emblems a node can wear. Each emblem is one merged mesh with light from its own
// lamps, drawn by code alone. Emblem builders use these parts; nothing here knows who is present.
// Colour, glow, roughness, metal and grain are kept per corner, so one material serves all.
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
export const V = (x, y, z) => new THREE.Vector3(x, y, z)
export const TAU = Math.PI * 2
export function random(seed) {
  let s = 0
  for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}
export function noise(x, y, z) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z)
  let u = x - i,
    v = y - j,
    w = z - k
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  w = w * w * (3 - 2 * w)
  const m = (a, b, t) => a + (b - a) * t
  return m(
    m(m(hash(i, j, k), hash(i + 1, j, k), u), m(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    m(
      m(hash(i, j, k + 1), hash(i + 1, j, k + 1), u),
      m(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u),
      v,
    ),
    w,
  )
}
export const fbm = (x, y, z, n = 4) => {
  let s = 0,
    a = 0.5
  for (let i = 0; i < n; i++) {
    s += a * noise(x, y, z)
    x = x * 2.03 + 7.1
    y = y * 2.03 + 3.7
    z = z * 2.03 + 5.3
    a *= 0.5
  }
  return s
}
export const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(
    V(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    Array.isArray(s) ? V(...s) : V(s, s, s),
  )

// Collects parts: colour, own light, roughness, metal and grain are kept per corner.
export class Parts {
  constructor(level = 0) {
    this.list = []
    this.level = level
  }
  add(geo, look = {}, m) {
    const g = geo.index ? geo.clone() : mergeVertices(geo.clone(), 1e-5)
    for (const k of Object.keys(g.attributes))
      if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
    if (m) g.applyMatrix4(m)
    const n = g.attributes.position.count,
      col = new Float32Array(n * 3),
      fx = new Float32Array(n * 4),
      c = new THREE.Color(look.color ?? '#223038'),
      t = new THREE.Color()
    for (let i = 0; i < n; i++) {
      const p = [
        g.attributes.position.getX(i),
        g.attributes.position.getY(i),
        g.attributes.position.getZ(i),
      ]
      const q = look.paint ? (look.paint(t.copy(c), ...p) ?? t) : c
      col.set([q.r, q.g, q.b], i * 3)
      fx.set(
        [
          look.home ? -look.glow : (look.glow ?? 0),
          look.rough ?? 0.6,
          look.metal ?? 0,
          look.grain ?? 0,
        ],
        i * 4,
      )
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('fx', new THREE.BufferAttribute(fx, 4))
    this.list.push(g)
    return this
  }
  mesh(options) {
    const m = new THREE.Mesh(mergeGeometries(this.list), solid(options))
    return m
  }
}
const NOISE = `
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec2 o=vec2(0.,1.);
return mix(mix(mix(h3(i),h3(i+o.yxx),f.x),mix(h3(i+o.xyx),h3(i+o.yyx),f.x),f.y),
  mix(mix(h3(i+o.xxy),h3(i+o.yxy),f.x),mix(h3(i+o.xyy),h3(i+o.yyy),f.x),f.y),f.z);}
`
// One material for every shape. lamps: [x, y, z, power] in shape space, up to four.
export function solid({
  lamps = [],
  lamp = '#ffc07a',
  rim = '#7fd8ee',
  rimPower = 0.5,
  side = THREE.FrontSide,
} = {}) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
    envMapIntensity: 0.55,
    side,
  })
  const occupancy = (m.occupancy = { value: 0 })
  const four = Array.from({ length: 4 }, (_, i) => new THREE.Vector4(...(lamps[i] ?? [0, 0, 0, 0])))
  // away.js dims this colour.
  const edge = (m.userData.ink = new THREE.Color(rim).multiplyScalar(rimPower))
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uHome: occupancy,
      uLamps: { value: four },
      uLamp: { value: new THREE.Color(lamp) },
      uSea: { value: new THREE.Color(rim) },
      uRim: { value: edge },
    })
    s.vertexShader =
      'attribute vec4 fx;varying vec4 vFx;varying vec3 vObj,vObjN,vEye;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vFx=fx;vObj=position;vObjN=normal;vEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;`,
      )
    s.fragmentShader =
      'varying vec4 vFx;varying vec3 vObj,vObjN,vEye;uniform float uHome;uniform vec4 uLamps[4];uniform vec3 uLamp,uRim,uSea;\n' +
      NOISE +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        if(vFx.x<0.) diffuseColor.rgb*=mix(vec3(.016,.052,.09),vec3(1.),uHome);
        float gFade=1.-smoothstep(.25,1.2,length(fwidth(vObj))*46.);
        float gr=n3(vObj*23.)*.55+n3(vObj*61.)*.3+n3(vObj*140.)*.15;
        float grain=max(0.,vFx.w);diffuseColor.rgb*=mix(1.,.45+1.1*gr,grain);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor=clamp(vFx.y+(gr-.5)*.4*grain,.04,1.);',
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vFx.z;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
        { vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition);float hx=dFdx(gr),hy=dFdy(gr);
          vec3 r1=cross(sy,normal),r2=cross(normal,sx);float det=dot(sx,r1);
          vec3 grd=sign(det)*(hx*r1+hy*r2);
          vec3 bent=normalize(abs(det)*normal-grd*grain*length(sx)*1.6*gFade);
          normal=normalize(mix(normal,bent,step(.01,grain)));}`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
        if(vFx.w<-.5){float k=dot(reflectedLight.indirectSpecular,vec3(.33));
          reflectedLight.indirectSpecular=k*uSea*.55;reflectedLight.directSpecular*=.25;}`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        float emission=vFx.x<0.?-vFx.x*uHome:vFx.x;
        totalEmissiveRadiance+=diffuse*vColor.rgb*emission;
        { vec3 N=normalize(vObjN),E=normalize(vEye-vObj);
          #ifdef DOUBLE_SIDED
          if(dot(N,E)<0.)N=-N;
          #endif
          vec3 warm=vec3(0.),shine=vec3(0.);float pw=mix(260.,6.,sqrt(vFx.y));
          for(int i=0;i<4;i++){vec3 d=uLamps[i].xyz-vObj;float r2=dot(d,d)+.004;vec3 L=d/sqrt(r2);
            float a=uHome*uLamps[i].w/(r2*18.+.12);
            warm+=max(0.,dot(N,L)*.82+.18)*a*uLamp;
            shine+=pow(max(0.,dot(N,normalize(L+E))),pw)*a*uLamp*(1.-vFx.y)*1.4;}
          totalEmissiveRadiance+=(diffuseColor.rgb*warm+shine)*(1.-min(1.,emission));
          float f=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.2);
          totalEmissiveRadiance+=uRim*f*(1.-min(1.,emission));}`,
        )
  }
  m.customProgramCacheKey = () => 'emblem' + side
  return m
}
let haloMap
export const shared = (map) => map && map === haloMap
export function halo() {
  if (haloMap) return haloMap
  const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }),
    g = c.getContext('2d'),
    r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (let i = 0; i <= 14; i++) {
    const t = i / 14
    r.addColorStop(t, `rgba(255,255,255,${(Math.exp(-t * t * 7) * (1 - t)).toFixed(3)})`)
  }
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  return (haloMap = new THREE.CanvasTexture(c))
}
export function glow(color, power, size, ...p) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: halo(),
      color: new THREE.Color(color).multiplyScalar(power),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  s.scale.setScalar(size)
  s.position.set(...p)
  s.renderOrder = 6
  return s
}
// Soft round lights; each point is [x, y, z, size, brightness, 0..1 between the two colours].
export function lights(points, color, color2, px, motion = '') {
  const g = new THREE.BufferGeometry(),
    a = new THREE.Color(color),
    b = new THREE.Color(color2),
    c = new THREE.Color()
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      points.flatMap((p) => p.slice(0, 3)),
      3,
    ),
  )
  g.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      points.flatMap((p) =>
        c
          .copy(a)
          .lerp(b, p[5] ?? 0)
          .multiplyScalar(p[4])
          .toArray(),
      ),
      3,
    ),
  )
  g.setAttribute(
    'big',
    new THREE.Float32BufferAttribute(
      points.map((p) => p[3]),
      1,
    ),
  )
  const clock = { value: 0 }
  const m = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: halo() }, px, clock, strength: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute float big;attribute vec3 color;varying vec3 c;uniform float px,clock,strength;
      void main(){
        vec3 local=position;float gain=1.;
        ${
          motion === 'snow'
            ? `
          float ceiling=sqrt(max(.0,.94-dot(local.xz,local.xz)));
          float floorY=-min(.35,ceiling);
          float height=max(.001,ceiling-floorY);
          float phase=fract((local.y-floorY-clock*(.05+big*3.))/height);
          local.y=floorY+phase*height;
          gain=smoothstep(.0,.08,min(phase,1.-phase));`
            : ''
        }
        ${motion === 'sand' ? 'local.y=-.485*fract(-local.y/.485+clock*(.42+.3*color.g));' : ''}
        ${motion === 'leaves' ? 'gain=.92+.18*sin(clock*1.35+local.x*17.+local.z*15.);' : ''}
        vec4 p=modelViewMatrix*vec4(local,1.);
        float s=big*length(modelMatrix[0].xyz)*px*2./-p.z;
        c=color*strength*gain*min(1.,s*s/4.);gl_PointSize=max(2.,s);gl_Position=projectionMatrix*p;
      }`,
      fragmentShader:
        'uniform sampler2D map;varying vec3 c;void main(){gl_FragColor=vec4(c*texture2D(map,gl_PointCoord).a,1.);}',
    }),
  )
  if (motion) m.clock = clock
  m.renderOrder = 5
  return m
}
// Thin skin of light: strong at the edge, clear in the middle, with optional fine lines.
export function skin(
  geo,
  color,
  { power = 1, sharp = 3, base = 0.03, lines = 0, side = THREE.DoubleSide, fade = '1.' } = {},
) {
  const m = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: {
        c: { value: new THREE.Color(color).multiplyScalar(power) },
        q: { value: sharp },
        b: { value: base },
        ln: { value: lines },
      },
      side,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 n,e,o;varying vec2 u;void main(){vec4 p=modelViewMatrix*vec4(position,1.);o=position;u=uv;
          n=normalize(normalMatrix*normal);e=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform vec3 c;uniform float q,b,ln;varying vec3 n,e,o;varying vec2 u;
      void main(){float r=1.-abs(dot(normalize(n),normalize(e)));float k=b+pow(r,q);
      if(ln>0.){float y=u.x*ln,w=fwidth(y),l=abs(fract(y)-.5);
          k+=(1.-smoothstep(.0,w*1.3,.5-l))*.35*clamp(.16/max(w,.001),0.,1.);}
      gl_FragColor=vec4(c*k*(${fade}),1.);}`,
    }),
  )
  m.renderOrder = 4
  return m
}
// The glass ball around a small world: reflections in front, a bright edge.
export function globe(r, color, level = 0) {
  const g = new THREE.Group(),
    geo = new THREE.SphereGeometry(r, [96, 32, 16][level], [64, 18, 10][level])
  const front = new THREE.Mesh(
    geo,
    new THREE.MeshPhysicalMaterial({
      color: '#05090c',
      roughness: 0.02,
      metalness: 0,
      ior: 1.6,
      clearcoat: 1,
      clearcoatRoughness: 0.01,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      envMapIntensity: 1.1,
    }),
  )
  front.renderOrder = 8
  g.add(front, skin(geo, color, { power: 0.75, sharp: 5, base: 0.004, side: THREE.FrontSide }))
  return g
}
// A beam in misty air.
export function beam(length, near, far, color, power) {
  const g = new THREE.CylinderGeometry(far, near, length, 40, 1, true)
    .translate(0, length / 2, 0)
    .rotateZ(-Math.PI / 2)
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: {
        c: { value: new THREE.Color(color).multiplyScalar(power) },
        l: { value: length },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 n,e;varying float x;void main(){vec4 p=modelViewMatrix*vec4(position,1.);x=position.x;
          n=normalize(normalMatrix*normal);e=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform vec3 c;uniform float l;varying vec3 n,e;varying float x;void main(){float t=clamp(x/l,0.,1.);
          float a=pow(abs(dot(normalize(n),normalize(e))),2.2);gl_FragColor=vec4(c*a*pow(1.-t,1.6)*smoothstep(0.,.03,t),1.);}`,
    }),
  )
  m.renderOrder = 7
  return m
}
export function tube(points, r0, r1, parts, look, sides = 7, steps = 14) {
  const curve = Object.assign(new THREE.CatmullRomCurve3(points), {
      arcLengthDivisions: steps * 4,
    }),
    g = new THREE.TubeGeometry(curve, steps, 1, sides),
    p = g.attributes.position,
    c = V()
  for (let i = 0; i <= steps; i++) {
    curve.getPointAt(i / steps, c)
    const r = r0 + (r1 - r0) * (i / steps)
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j
      p.setXYZ(
        k,
        c.x + (p.getX(k) - c.x) * r,
        c.y + (p.getY(k) - c.y) * r,
        c.z + (p.getZ(k) - c.z) * r,
      )
    }
  }
  parts.add(g, look)
}
const rocks = new Map() // The same few stones return for every node and level.
export function rock(seed, detail = 14, rough = 0.42) {
  const id = seed + '/' + detail + '/' + rough
  if (!rocks.has(id)) rocks.set(id, stone(seed, detail, rough))
  return rocks.get(id)
}
function stone(seed, detail, rough) {
  const g = mergeVertices(
      new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal'),
    ),
    p = g.attributes.position,
    o = seed * 13.7
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const ridge = 1 - Math.abs(2 * noise(x * 2.6 + o, y * 1.7 + o, z * 2.6) - 1),
      k = 0.72 + rough * (ridge * 0.6 + fbm(x * 3.1 + o, y * 5.4, z * 3.1 + o) * 0.95)
    const step = Math.round(y * k * 9) / 9
    p.setXYZ(i, x * k, y * k * 0.55 + step * 0.45, z * k)
  }
  g.computeVertexNormals()
  return g
}

// Builders own the inner transform. The caller can place and scale the returned root freely.
// Only the application knows who is home. Mark a whole additive pass or a set of lit vertices.
export const windowLight = (color, glow = 2.2) => ({ color, glow, rough: 1, home: true })
export const lamp = (object) => {
  object.presence = true
  return object
}
export const dim = (level, close, middle, far) => (level === 2 ? far : level === 1 ? middle : close)
const systemMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
// Complementary screen coverage avoids doubled halos and depth fights during handover.
// The material is compiled only once, including for the endpoints. All passes share the mask.
function cover(material, range) {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => 'emblem-cover-' + key
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer)
    shader.uniforms.uSignRange = range
    shader.fragmentShader =
      'uniform vec2 uSignRange;\n' +
      shader.fragmentShader.replace(
        /void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/,
        `void main() {
      if(uSignRange.x>0. || uSignRange.y<1.){
        float v=fract(52.982 * fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
        if(v<uSignRange.x || v>=uSignRange.y) discard;
      }`,
      )
  }
}

export function sign(build) {
  return ({
    color = '#74cfe6',
    color2 = '#ffc27a',
    px = { value: 900 },
    level = 0,
    bare = false,
    reducedMotion = false,
  } = {}) => {
    const model = build({ color, color2, px, bare, level: level === 2 ? 2 : level === 1 ? 1 : 0 })
    const root = new THREE.Group(),
      clocks = [],
      lamps = [],
      fades = []
    root.add(model)
    const range = { value: new THREE.Vector2(0, 1) }
    root.userData.cover = (a, b) => {
      range.value.set(a, b)
      model.visible = b > a
    }
    model.traverse((o) => {
      if (o.material) cover(o.material, range)
      if (o.clock) clocks.push(o.clock)
      if (o.material?.occupancy) lamps.push(o.material.occupancy)
      if (o.presence) {
        const mat = o.material,
          rgb = mat.uniforms?.c?.value
        if (mat.uniforms?.strength) {
          fades.push((k) => {
            o.visible = k > 0
            mat.uniforms.strength.value = k
          })
        } else if (rgb) {
          const start = rgb.clone()
          fades.push((k) => {
            o.visible = k > 0
            rgb.copy(start).multiplyScalar(k)
          })
        } else {
          const start = mat.opacity
          fades.push((k) => {
            o.visible = k > 0
            mat.opacity = start * k
          })
        }
      }
    })
    let last = -1
    root.userData.home = (k) => {
      k = Number.isFinite(k) ? Math.min(1, Math.max(0, k)) : 0
      if (k === last) return
      last = k
      for (const u of lamps) u.value = k
      for (const f of fades) f(k)
    }
    const move = model.motion
    root.userData.reducedMotion = reducedMotion
    root.userData.animate = (t) => {
      if (root.userData.reducedMotion || systemMotion?.matches || !Number.isFinite(t)) return
      if (move) move(t)
      for (let i = 0; i < clocks.length; i++) clocks[i].value = t
    }
    root.userData.home(0)
    return root
  }
}
