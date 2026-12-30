// Near offices share three indexed sets of furniture; the others keep the plain set. Of the
// rooms without a tenant, three in four are furnished. All rooms, including the capitals, share the light.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { formOf, nameOf, screenOf } from './office-screen.js'

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const blend = `
  float coverage() {
    return fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715))));
  }
`

// Lamp wash, soft projected reflections and contact in the actual floor plane.
// The distances for furniture are in the same local coordinates as the kit below.
export const roomLight = `
  ${blend}
  varying float vSlope;
  float foot(vec2 p, vec2 extent, float spread) {
    vec2 d = max(abs(p) - extent, 0.);
    return 1. / (1. + dot(d, d) * spread);
  }
  vec3 settle(vec3 base, vec3 e, float part, float on, float corner) {
    if (part > 4.5) return base;
    float nearby = 1. - smoothstep(400., 800., dot(vE,vE) / 800.);
    if (nearby <= 0.) return base;
    bool taken = vState > 1.5;
    vec3 glow = vec3(.54,.84,1.);
    vec3 p = vP;
    vec2 h = vec2(p.x * 128. / vD.x, p.z * 120. / vD.z);
    if (part == 3.) h.x /= 1. + vSlope * p.z / vD.z;
    const vec2 lamps = vec2(-38.,-84.);
    float dz = min(abs(h.y - lamps.x), abs(h.y - lamps.y));
    float l = max(0., abs(h.x) - 37.);
    float scale = clamp(on, .08, 1.);
    float shade = .47 + .53 * corner;
    vec3 wash = vec3(0.);
    if (taken && part < 2.5) {
      // Dark glass behind the screen, with a different cut for each suite.
      float style = mod(floor(vSeed * 4096.), 3.);
      base *= vec3(.24,.34,.39);
      if (part < 1.5) {
        float a = abs(h.x);
        float seam = abs(a - (style < 1. ? 46. : 53.));
        float bar = style > 1.5 ? abs(p.y-23.) : seam;
        float width = max(.26, fwidth(bar));
        base = mix(base,vec3(.014,.041,.059),style < .5 ? .31 : .66);
        base += glow * .25 * (1.-smoothstep(.0,width,bar)) * (1.-smoothstep(80.,101.,p.y));
      }
    }
    if (part < 2.5) {
      bool back = part < 1.5;
      float y = vD.y - p.y, w = back ? l : dz;
      float fade = 1. / (1. + .0013 * w*w + .0007 * y*y);
      wash = glow * (.122 * fade * fade + .026 * (1.-smoothstep(0., 8., y)));
      if (taken) {
        if (back) {
          shade *= 1. - .81 * foot(p.xy - vec2(0.,56.), vec2(.312 * vD.x,23.), .096);
          wash += vLook * .13 * foot(p.xy - vec2(0.,58.), vec2(.32 * vD.x,24.), .022);
          shade *= 1. - .43 * foot(vec2(h.x-50.,p.y), vec2(6.,10.), .01);
        } else if (p.x < 0.) {
          shade *= 1. - .73 * foot(vec2(h.y+56.,p.y-53.), vec2(31.,20.), .17);
        } else {
          float d = length(vec2(h.y+58., p.y-58.));
          wash += vLook * .13 / (1. + .084 * (d-11.) * (d-11.));
          shade *= 1. - .53 * foot(vec2(d,0.), vec2(14.,0.), .16);
          shade *= 1. - .46 * foot(vec2(h.y+51.,p.y), vec2(24.,5.), .022);
        }
      }
    } else if (part < 3.5) {
      // The floor uses physical x, so its grout runs straight across a tapered bay.
      vec3 r = vec3(-e.x, e.y, -e.z);
      vec2 a = p.xz + r.xz * (vD.y - 6. - p.y) / max(.05, r.y);
      float scatter = .25 + .75 * pow(1. - clamp(e.y, 0., 1.), 3.);
      vec2 lamp = vec2(a.x * 128. / vD.x, a.y * 120. / vD.z);
      float mirror = foot(lamp - vec2(0.,-38.),vec2(35.,1.),.008)
        + foot(lamp - vec2(0.,-84.),vec2(35.,1.),.008);
      wash = glow * mirror * scatter * .22;
      if (taken) {
        float t = (-107.6 - p.z) / min(-.01, r.z);
        vec2 s = (p.xy + t * r.xy) - vec2(0.,57.5);
        if (r.z < 0. && t > 0.) wash += mix(glow,vLook,.39) * foot(s,vec2(.27*vD.x,16.),.004)*scatter*.32;
        vec2 d = h + vec2(18.,62.), seat = vec2(h.x-44.,abs(h.y+51.)-15.);
        float ao = .51 * foot(d,vec2(24.,9.),.039)
          + .70 * foot(vec2(abs(d.x)-23.,d.y),vec2(1.4,8.),.44)
          + .72 * foot(h+vec2(18.,84.),vec2(7.),.16)
          + .96 * foot(seat,vec2(8.2,8.7),.20)
          + .70 * foot(h-vec2(24.,-51.),vec2(5.),.20)
          + .87 / (1. + .095*max(0.,dot(h-vec2(50.,-98.),h-vec2(50.,-98.))-22.));
        shade *= 1. - min(.91, ao);
        wash += vec3(.125,.075,.026) * foot(h+vec2(34.,50.),vec2(2.,2.),.008);
      }
    } else if (vOpen.w < .5) {
      float d = l*l + dz*dz;
      wash = glow * (.22 / (1. + .014*d) + .11 / (1. + .0018*d));
      shade *= 1. - .62 / (1. + d*.42);
    }
    return mix(base, (base + wash * scale) * shade, nearby);
  }
`

// A rounded panel has a flat centre, a true bevel and weighted normals, including
// the corners. The thin bands do not require a separate material or a draw call.
function panel(w, h, d, radius) {
  const size = V(w, h, d).multiplyScalar(0.5)
  const r = Math.min(radius, size.x, size.y, size.z)
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3)
  const { position: p, normal: n } = g.attributes
  const b = V(),
    v = V()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const k of ['x', 'y', 'z']) {
      b[k] = Math.sign(v[k]) * (size[k] - r)
      v[k] = Math.abs(v[k]) > 0.4 ? Math.sign(v[k]) : 0
    }
    v.normalize()
    b.addScaledVector(v, r)
    p.setXYZ(i, b.x, b.y, b.z)
    n.setXYZ(i, v.x, v.y, v.z)
  }
  return g
}

const steel = 0,
  glass = 1,
  rim = 2,
  fabric = 3,
  trim = 4,
  leaf = 5,
  print = 6,
  display = 7,
  dark = 8,
  warm = 9
function kit(style) {
  const parts = []
  function add(g, kind, x, y, z, ax = 0, ay = 0, az = 0) {
    g.rotateX(ax).rotateY(ay).rotateZ(az).translate(x, y, z)
    const a = new Float32Array(g.attributes.position.count).fill(kind)
    g.setAttribute('kind', new THREE.BufferAttribute(a, 1))
    parts.push(g)
  }
  const box = (kind, x, y, z, w, h, d, r, ...turn) => add(panel(w, h, d, r), kind, x, y, z, ...turn)
  const round = (kind, x, y, z, top, bottom, h, ...turn) =>
    add(new THREE.CylinderGeometry(top, bottom, h, 32), kind, x, y, z, ...turn)
  const hoop = (kind, x, y, z, r, tube, ax, ay) =>
    add(new THREE.TorusGeometry(r, tube, 8, 64), kind, x, y, z, ax, ay)

  // Work surface and the two supports. Bent runners, flat end legs or a floating cabinet.
  const skew = [0, 0.13, 0][style]
  for (const sign of [-1, 1]) {
    const x = -18 + sign * 23
    box(steel, x, 2.64, -62, 3.5, 1, 19, 0.45)
    if (style === 0) {
      for (const z of [-70, -54]) box(steel, x, 10, z, 1.5, 15, 1.6, 0.48, 0.11)
    } else {
      box(style === 2 ? dark : steel, x, 10, -62, 2.2, 15, 17, 0.7, 0, 0, sign * skew)
    }
  }
  if (style === 2) {
    box(steel, -36, 10.5, -62, 11, 12, 17, 0.9)
    for (const y of [8, 13]) box(dark, -36, y, -53.43, 9.5, 0.47, 0.24, 0.1)
  }
  box(dark, -18, 15.1, -69, 45, 5, 1, 0.32)
  box(steel, -18, 17, -62, 49, 1, 19, 0.4)
  box(glass, -18, 18.3, -62, 53, 1.65, 22, 0.71)
  box(rim, -18, 18.35, -51.04, 49, 0.16, 0.15, 0.06)
  // Monitor on its stand, the real wall content repeated on the desk.
  box(steel, -18, 19.5, -67, 10, 0.78, 5, 0.33)
  box(steel, -18, 22, -68, 3.3, 5.2, 1.1, 0.32, -0.1)
  box(dark, -18, 27.1, -66, 22.4, 12.5, 1.4, 0.55)
  add(new THREE.PlaneGeometry(21.3, 11.6), display, -18, 27.1, -65.23)
  box(dark, -18, 19.36, -56.5, 15, 0.46, 4.8, 0.21)
  for (let j = 0; j < 3; j++) box(steel, -18, 19.64, -55.4 - j * 1.1, j ? 13 : 7, 0.14, 0.64, 0.06)
  // A small task lamp marks the occupied desk. The two overhead lamps stay cool.
  round(dark, -37, 19.65, -62, 2.9, 3.1, 1)
  round(steel, -37, 24.9, -62, 0.41, 0.47, 10.1)
  box(steel, -35.2, 31.7, -62, 0.81, 5.8, 0.83, 0.4, 0, 0, -0.77)
  box(dark, -31.1, 33.65, -62, 6.4, 0.94, 2, 0.44)
  box(warm, -31.1, 33.08, -62, 6.1, 0.31, 1.72, 0.14)
  // Swivel chair. A shaped back, separate headrest, arms, column and five feet.
  round(steel, -18, 7.1, -84, 1.1, 1.55, 7.7)
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4
    box(steel, -18 + 3.1 * Math.sin(a), 3.35, -84 + 3.1 * Math.cos(a), 1.3, 1.1, 7.6, 0.5, 0.18, a)
  }
  const swivel = parts.length
  box(fabric, -18, 11.6, -84, 14, 3.7, 14, 1.75)
  box(steel, -18, 21.2, -91, 14, 21.5, 2.6, 1.2, -0.13)
  box(fabric, -18, 22.1, -89.8, 13.4, 18.8, 3, 1.45, -0.13)
  if (style !== 1) {
    box(steel, -18, 31, -92, 3, 5, 1.1, 0.48)
    box(trim, -18, 34, -92, 12, 5, 3.1, 1.48)
  }
  for (const x of [-25, -11]) {
    box(steel, x, 14, -85, 0.91, 7, 1.4, 0.43)
    box(dark, x, 17.4, -84, 2, 1.4, 9, 0.68)
  }

  for (const g of parts.slice(swivel)) {
    g.translate(18, 0, 84).rotateY([-0.45, 0.65, 0.76][style]).translate(-18, 0, -84)
  }
  // Two lounge chairs face the low table. Their silhouettes differ in each set.
  for (const z of [-36, -66]) {
    const high = [17, 20, 15][style]
    if (style === 1) {
      round(steel, 44, 3, z, 6, 7.8, 1.6)
      round(dark, 44, 5, z, 3, 2, 3)
    } else box(dark, 44, 4.3, z, 15.7, 4.3, 16.9, 1.3)
    box(steel, 44, 6.55, z, 17.6, 1.5, 18, 0.72)
    box(fabric, 43.1, 9, z, 16.2, 4.3, 16.6, 2.1)
    box(fabric, 51, high - 3.1, z, 5.8, high - 5, 18.8, 2.7, 0, 0, -0.16)
    box(trim, 48, high - 1.6, z, 3.8, high - 9, 14.6, 1.86, 0, 0, -0.16)
    for (const sign of [-1, 1]) {
      const arm = style === 2 ? 14 : 11
      box(fabric, 44, arm, z + sign * 8.4, 16.8, arm - 5, 3.8, 1.85, 0, 0, 0.076)
      box(steel, 44, 6.5, z + sign * 9, 14.5, 0.56, 0.5, 0.21)
    }
  }
  round(steel, 24, 2.65, -51, 4.9, 5.8, 1)
  round(dark, 24, 5.65, -51, 1.65, 1.35, 5.8)
  if (style === 2) box(glass, 24, 9, -51, 15, 1.6, 15, 0.72)
  else {
    round(glass, 24, 9, -51, 8.5, 8.5, 1.4)
    hoop(rim, 24, 9.45, -51, 8.42, 0.16, Math.PI / 2, 0)
  }

  // Frames, recessed backing and a raised sign. The wall display is a separate tenant canvas.
  box(steel, 0, 57.5, -115.8, 80, 47, 3.6, 1.5)
  box(dark, 0, 57.5, -113.85, 78.9, 46, 0.95, 0.45)
  box(steel, -62, 54, -56, 2.4, 40, 62, 1.05)
  box(dark, -60.85, 54, -56, 0.7, 38.8, 60.8, 0.3)
  add(new THREE.PlaneGeometry(58, 36), print, -60.4, 54, -56, 0, Math.PI / 2)
  round(dark, 62.1, 58, -58, 15.8, 15.8, 1.8, 0, 0, Math.PI / 2)
  hoop(steel, 61.2, 58, -58, 15, 0.65, 0, Math.PI / 2)
  hoop(rim, 60.3, 58, -58, 12.3, 0.61, 0, Math.PI / 2)
  hoop(rim, 60.1, 58, -58, 8.1, 0.42, 0, Math.PI / 2)

  // A folded blade with a raised midrib, curved stem and a taper to a fine point.
  round(steel, 50, 8.1, -98, 7.1, 5.2, 11.9)
  round(dark, 50, 14.15, -98, 6.7, 6.7, 0.5)
  hoop(steel, 50, 14.34, -98, 7, 0.47, Math.PI / 2, 0)
  for (let i = 0; i < 21; i++) {
    const a = i * 2.4 + style,
      spread = (i % 7) / 6
    const g = new THREE.PlaneGeometry(1, 1, 4, 9)
    const { position: p, uv } = g.attributes
    for (let j = 0; j < p.count; j++) {
      const t = uv.getY(j),
        u = uv.getX(j) * 2 - 1
      const w =
        0.13 +
        (3.15 + spread) *
          Math.pow(Math.max(0, Math.sin((Math.PI * Math.max(0, t - 0.16)) / 0.84)), 0.82)
      const reach = (6 + spread * 10) * (1 - 0.38 * Math.max(0, Math.sin(a)))
      const lift = t * (36 + 3 * Math.sin(a)) - spread * 22 * t * t * t
      p.setXYZ(
        j,
        u * w + t * t * 1.8,
        lift - Math.abs(u) * w * 0.36,
        t * t * reach + t * 1.3 + u * t,
      )
    }
    g.computeVertexNormals()
    add(g, leaf, 50, 14, -98, 0, a)
  }
  return mergeGeometries(parts)
}

const vertex = `
  attribute float kind;
  uniform float taper;
  varying float type;
  varying vec2 st;
  varying vec3 n, ray, local;
  void main() {
    type = kind;
    st = uv;
    vec3 p = position;
    if (p.z > -111.) p.x *= 1. + taper * p.z / 120.;
    vec4 v = modelViewMatrix * vec4(p,1.);
    n = normal;
    local = position;
    ray = inverse(mat3(modelViewMatrix)) * -v.xyz;
    gl_Position = projectionMatrix * v;
  }
`
const fragment = `
  uniform vec3 tint;
  uniform float amount;
  uniform float style;
  uniform sampler2D screen;
  varying float type;
  varying vec2 st;
  varying vec3 n, ray, local;
  ${blend}
  float ink(float d) {
    float w = max(fwidth(d), .0005);
    return 1. - smoothstep(-w*.54, w*.54, d);
  }
  vec3 art(vec2 uv) {
    vec2 p = (uv - .5) * vec2(1.61,1.);
    float d = length(p - vec2(.31 - style*.28, .12));
    vec3 c = mix(vec3(.006,.029,.047),tint*.38, .5-.5*p.y);
    c += vec3(.52,.77,.91) * ink(d-.192) * .67;
    c += tint * (.74*ink(abs(d-.25)-.004) + .31*ink(abs(d-.305)-.003));
    for (int i=0; i<4; i++) {
      float k = float(i);
      float y = p.y+.035+k*.091 + .095*sin(p.x*4.+style+k*1.6)+.025*cos(p.x*9.-k*2.);
      c = mix(c, mix(tint, vec3(.01,.03,.046), .46+k*.17), ink(y));
      c += vec3(.43,.64,.73)*ink(abs(y)-.002)*.45;
    }
    return c;
  }
  void main() {
    if (amount < 1. && coverage() >= amount) discard;
    vec3 v = normalize(ray), b = normalize(n);
    if (dot(v,b) < 0.) b = -b;
    vec3 w = b;
    vec3 r = reflect(-v,b);
    float edge = pow(clamp(1. - dot(b,v),0.,1.), 3.);
    float diff = .48 + .36*w.y + .16*abs(w.x);
    float highlight = .65*pow(max(r.y,0.),8.) + .42*pow(1. - abs(r.y-.28)*.65, 24.);
    vec3 ice = vec3(.56,.83,1.);
    vec3 c = ice*(.012 + .079*diff + .20*highlight + .18*edge);
    if (type > 8.5) c = vec3(1.7,.96,.46);
    else if (type > 7.5) c *= .21;
    else if (type > 6.5) c = texture2D(screen,st).rgb;
    else if (type > 5.5) c = art(st) + ice*(.042*highlight+.079*edge);
    else if (type > 4.5) {
      float vein = abs(st.x-.5);
      float sheen = dot(w,normalize(vec3(.6,1.,.4)));
      c = mix(vec3(.006,.054,.062),vec3(.07,.38,.32),.47+.43*sheen);
      c *= .37+.50*st.y + .31*abs(w.y) + .40*ink(vein-.027);
      c += ice*(.059*highlight+.081*edge);
    } else if (type > 2.5) {
      vec3 cloth = mix(vec3(.023,.081,.109), tint, .067);
      if (type > 3.5) cloth = mix(cloth, ice, .12);
      float shade = smoothstep(5., 19., local.y);
      c = cloth*(.42+.86*diff)*(.58+.48*shade) + ice*(.067*edge+.022*highlight);
      c *= .71+.29*smoothstep(.03,.24,min(st.y,1.-st.y));
    } else if (type > 1.5) c = mix(ice,tint,.67) * (.62+.43*diff);
    else if (type > .5) {
      // Broad reflection of the real wall screen and two ceiling strips in the tinted top.
      vec2 p = local.xz + r.xz * (101.-local.y) / max(.06,r.y);
      float lamp = min(abs(p.y+38.),abs(p.y+84.));
      float bands = (1.-smoothstep(0.,14.,lamp))*(1.-smoothstep(28.,53.,abs(p.x)));
      vec2 uv = (local.xy + r.xy * (-113.-local.z)/min(-.02,r.z)-vec2(0.,57.5))/vec2(76.,43.)+.5;
      vec2 spot = local.xz - vec2(-32.,-61.);
      float desk = 1. / (1. + dot(spot,spot)*.032);
      float frame = 1.-smoothstep(.42,.54,max(abs(uv.x-.5),abs(uv.y-.5)));
      c = vec3(.004,.016,.026) + ice*(.24*edge + .052*highlight + bands*.16) + tint*.018;
      c += vec3(.32,.155,.05) * desk * max(0.,w.y);
      if (frame > 0. && r.z < 0.) c += frame*(.018*ice + .18*textureLod(screen,uv,4.).rgb);
    }
    gl_FragColor = vec4(c,1.);
  }
`

// The original mesh remains the source of the outside view. Split at the first
// furnishing, before the screen frame.
export function shellCount(g) {
  const part = g.attributes.part
  return g.index ? g.index.array.findIndex((i) => part.getX(i) === 12) : part.array.indexOf(12)
}
// The depth pass follows the same vertex expression and the same open hall
// boundaries as the coloured walls. It writes no colour and samples no light.
function wallsFirst(city) {
  const mesh = city.rooms_
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    colorWrite: false,
    vertexShader: `
      attribute float part, taper, walls;
      void main() {
        vec3 p = position;
        float b = floor(walls + .5);
        if (b > .5 && ((part == 2. && mod(floor(b / (p.x < 0. ? 1. : 2.)), 2.) > .5)
          || (part == 3. && mod(floor(b / 4.), 2.) > .5)
          || ((part == 4. || part == 6.) && b >= 8.))) p = vec3(0.,0.,-.5);
        p.x *= 1. + taper * p.z;
        vec4 w = modelMatrix * instanceMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.); }',
  })
  const depth = new THREE.InstancedMesh(mesh.geometry, material, mesh.count)
  depth.instanceMatrix = mesh.instanceMatrix
  depth.renderOrder = -2
  depth.frustumCulled = false
  city.near.add(depth)
  return depth
}

// Rooms without a tenant: three in four hold a desk, chairs, a dark screen and a plant. The
// picture and the sign belong to a tenant, so their triangles are not sent at all.
export const furnished = (room) => (room.seed * 17.3) % 1 >= 0.25
const PLAIN = [7, 8, 9, 11, 12, 13],
  KEYS = ['look', 'seed', 'taper', 'walls']
export function vacant(source, material, size) {
  const g = new THREE.BufferGeometry(),
    { part } = source.attributes
  for (const name of ['position', 'normal', 'part']) g.setAttribute(name, source.attributes[name])
  if (!source.userData.plain) {
    const all = [...source.index.array],
      small = source.userData.limits[0],
      index = all.filter((i) => PLAIN.includes(part.getX(i)))
    // From far away the pot and the plant, last in the list, are left out.
    source.userData.plain = {
      index: new THREE.Uint16BufferAttribute(index, 1),
      far: all.slice(0, small).filter((i) => PLAIN.includes(part.getX(i))).length,
    }
  }
  g.setIndex(source.userData.plain.index)
  for (const key of KEYS) {
    const n = source.attributes[key].itemSize
    g.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(n * size), n))
  }
  const mesh = new THREE.InstancedMesh(g, material, size)
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.userData = { shared: ['position', 'normal', 'part'], far: source.userData.plain.far }
  return mesh
}
const PLACE = new THREE.Matrix4()
// Copies the rooms at the given positions of the full list of rooms.
export function settleIn(mesh, all, list) {
  const a = mesh.geometry.attributes
  mesh.count = list.length
  list.forEach((i, j) => {
    all.getMatrixAt(i, PLACE)
    mesh.setMatrixAt(j, PLACE)
    for (const key of KEYS) a[key].copyAt(j, all.geometry.attributes[key], i)
  })
  for (const key of KEYS) a[key].needsUpdate = true
  mesh.instanceMatrix.needsUpdate = true
}

function distant(city) {
  const { geometry: g, material } = city.rooms_
  const count = shellCount(g)
  const furniture = new THREE.BufferGeometry()
  for (const name of ['position', 'normal', 'part'])
    furniture.setAttribute(name, g.attributes[name])
  furniture.setIndex(g.index)
  const n = city.rooms.length
  for (const key of ['look', 'seed', 'taper', 'walls']) {
    const size = g.attributes[key].itemSize
    furniture.setAttribute(
      key,
      new THREE.InstancedBufferAttribute(new Float32Array(size * n), size),
    )
  }
  g.setDrawRange(0, count)
  furniture.setDrawRange(count, Infinity)
  // The cutout belongs only on the two furniture passes. A discard on the
  // shared walls would disable early depth rejection for the entire city.
  const distantMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: material.uniforms,
    vertexShader: material.vertexShader,
    fragmentShader: '#define FITTINGS\n' + material.fragmentShader,
  })
  const far = new THREE.InstancedMesh(furniture, distantMaterial, n)
  far.count = 0
  far.frustumCulled = false
  city.near.add(far)
  return far
}

// A direct canvas upload can stall ANGLE when a screen first appears.
// Keep one scratch canvas for all four screens and one pixel buffer per map.
export function displayMap(canvas) {
  const { width, height } = canvas
  const map = new THREE.DataTexture(new Uint8Array(width * height * 4), width, height)
  map.flipY = map.generateMipmaps = true
  map.colorSpace = THREE.SRGBColorSpace
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

function paint(s, t) {
  screenOf(t, s.c)
  const { width, height } = s.c
  const context = s.c.getContext('2d')
  s.t.image.data.set(context.getImageData(0, 0, width, height).data)
  s.t.needsUpdate = true
}

function slot(city, screen, kits) {
  const uniforms = {
    tint: { value: new THREE.Color() },
    style: { value: 0 },
    amount: { value: 0 },
    taper: { value: 0 },
    screen: { value: screen.t },
  }
  const furniture = new THREE.Mesh(
    kits[0],
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
    }),
  )
  const name = document.createElement('canvas')
  name.width = 2048
  name.height = 352
  const map = new THREE.CanvasTexture(name)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
    }),
  )
  const back = plate.clone()
  back.rotation.y = Math.PI
  plate.add(back)
  plate.renderOrder = back.renderOrder = 3
  screen.o.renderOrder = furniture.renderOrder = -1
  city.near.add(furniture, plate)
  furniture.visible = plate.visible = false
  Object.assign(screen, { furniture, uniforms, plate, name })
}

// Four persistent screen slots. A relocation or a new tenant reuses their maps and
// geometry. Upload at most one screen or name per frame, well before full detail.
export class Offices {
  constructor(city) {
    this.city = city
    this.far = distant(city)
    this.depth = wallsFirst(city)
    this.idle = vacant(city.rooms_.geometry, city.rooms_.material, city.rooms.length)
    city.near.add(this.idle)
    this.kits = [0, 1, 2].map(kit)
    this.rows = new Map()
    this.point = V()
    for (const [i, s] of city.screens.entries()) {
      slot(city, s, this.kits)
      s.furniture.geometry = this.kits[i % 3]
    }
  }

  fill() {
    const { city, far, rows } = this
    const a = far.geometry.attributes
    far.count = 0
    rows.clear()
    const m = new THREE.Matrix4()
    for (const room of city.tenants.values()) {
      const i = room.index,
        j = far.count++
      rows.set(room, j)
      city.rooms_.getMatrixAt(i, m)
      far.setMatrixAt(j, m)
      for (const key of ['look', 'seed', 'taper', 'walls'])
        a[key].copyAt(j, city.rooms_.geometry.attributes[key], i)
    }
    for (const key of ['look', 'seed', 'taper', 'walls']) a[key].needsUpdate = true
    far.instanceMatrix.needsUpdate = true
    settleIn(
      this.idle,
      city.rooms_,
      city.rooms.filter((r) => city.look.getW(r.index) < 0.5 && furnished(r)).map((r) => r.index),
    )
    for (const s of city.screens) {
      s.room = null
      s.o.visible = s.plate.visible = s.furniture.visible = false
    }
    this.tick = 0
  }

  show(s, k) {
    const { city, far, rows } = this
    const r = s.room
    if (!r || k === s.amount) return
    const a = far.geometry.attributes.look
    a.setW(rows.get(r), 2 + k)
    city.look.setW(r.index, 2 + k)
    a.needsUpdate = city.look.needsUpdate = true
    s.furniture.visible = s.plate.visible = k > 0
    s.uniforms.amount.value = s.plate.material.opacity = s.amount = k
  }

  attach(s, r) {
    const t = r.tenant
    const type = Math.floor(r.seed * 4096) % 3
    const u = s.uniforms
    s.room = r
    s.amount = 0
    s.form = formOf(t)
    paint(s, t)
    s.o.position.copy(r.front).addScaledVector(r.normal, -107.6)
    s.o.position.y += 57.5
    s.o.quaternion.copy(r.q)
    s.o.scale.x = r.w / 128
    s.o.visible = true
    s.furniture.geometry = this.kits[type]
    s.furniture.position.copy(r.front)
    s.furniture.scale.set(r.w / 128, 1, r.d / 120)
    s.furniture.quaternion.copy(r.q)
    u.tint.value.fromBufferAttribute(this.city.look, r.index)
    u.taper.value = r.taper
    u.style.value = type
    const w = r.w * 0.94
    s.plate.position.copy(r.front).addScaledVector(r.normal, 13)
    s.plate.position.y += r.h - 12
    s.plate.scale.set(w, (w * 44) / 256, 1)
    s.plate.quaternion.copy(r.q)
  }

  update(eye, active, full) {
    const { city, point } = this
    const slots = city.screens
    this.depth.visible = active && full
    if (!active) {
      if (this.tick)
        for (const s of slots) {
          this.show(s, 0)
          s.room = null
          s.o.visible = false
        }
      this.tick = 0
      return
    }
    let busy = false
    if (this.tick++ % 6 === 0 || this.more) {
      const nearest = []
      for (const r of city.tenants.values()) {
        const d = city.middle(r, point).distanceToSquared(eye)
        if (d < 900 * 900) nearest.push({ r, d })
      }
      const list = nearest
        .sort((a, b) => a.d - b.d)
        .slice(0, slots.length)
        .map((x) => x.r)
      for (const s of slots)
        if (s.room && !list.includes(s.room)) {
          this.show(s, 0)
          s.room = null
          s.o.visible = false
        }
      const waiting = list.filter((r) => !slots.some((s) => s.room === r))
      this.more = waiting.length > 1
      if (waiting.length) {
        this.attach(
          slots.find((s) => !s.room),
          waiting[0],
        )
        busy = true
      }
    }
    for (const s of slots) {
      const r = s.room
      if (!r) continue
      const d = city.middle(r, point).distanceTo(eye)
      if (!busy && formOf(r.tenant) !== s.form) {
        s.form = formOf(r.tenant)
        paint(s, r.tenant)
        busy = true
      }
      if (full && !busy && d < 630 && s.label !== r.tenant.name) {
        s.label = r.tenant.name
        nameOf(s.label, s.name)
        s.plate.material.map.needsUpdate = busy = true
      }
      const near = full && s.label === r.tenant.name
      this.show(s, near ? 1 - THREE.MathUtils.smoothstep(d, 310, 490) : 0)
    }
  }
}
