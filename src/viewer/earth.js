// The earth: a glass globe with one plate per country and the current day and night. Outlines:
// Natural Earth (public domain), reduced by tools/geo.mjs. Loaded only when the user looks at the
// earth.
import * as THREE from 'three'
import { Ribbons } from './links.js'
import { DAY, DEEP } from './base.js'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  RAD = Math.PI / 180,
  clamp = THREE.MathUtils.clamp,
  smooth = THREE.MathUtils.smoothstep
const NAMES = new Intl.DisplayNames('de', { type: 'region' })
const TURN = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, -0.2, 0)),
  BACK = TURN.clone().invert()
// Radii: nodes float from RADIUS outwards, land ends at TOP, the sea surface is SEA, the sea floor
// is FLOOR. LIFT: how far a selected plate rises; it stays below the nodes.
export const RADIUS = 12000,
  TOP = 11945,
  SEA = 11850,
  FLOOR = 11370,
  LIFT = 44
export const onEarth = (lat, lon, q = RADIUS, out = V()) => {
  const a = lat * RAD,
    b = (lon - 100) * RAD
  return out
    .set(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b))
    .multiplyScalar(q)
    .applyQuaternion(TURN)
}
// Display height for a height in km. The scale is logarithmic, so that both small and very large
// values remain distinguishable beside the globe.
export const heightAt = (km) =>
  km < 0
    ? SEA - 60 - 90 * Math.log10(1 + 100 * Math.min(12, -km))
    : km < 1
      ? 0
      : RADIUS + 300 + 900 * Math.log10(1 + km / 10)
const placeOf = (v) => {
  const p = v.clone().applyQuaternion(BACK).normalize()
  return [Math.asin(p.y) / RAD, ((Math.atan2(-p.z, p.x) / RAD + 100 + 540) % 360) - 180]
}
export function sunNow(now = Date.now()) {
  // Latitude and longitude where the sun is overhead, accurate to about half a degree.
  const d = now / 86400000 - 10957.5,
    g = (357.529 + 0.98560028 * d) * RAD,
    l = 280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g),
    e = 23.439 * RAD
  const lat = Math.asin(Math.sin(e) * Math.sin(l * RAD)) / RAD,
    rise = Math.atan2(Math.cos(e) * Math.sin(l * RAD), Math.cos(l * RAD)) / RAD,
    turn = 280.46061837 + 360.98564736629 * d
  return [lat, ((((rise - turn) % 360) + 540) % 360) - 180]
}

const COMMON = `
  uniform float k;
  uniform vec3 sun;
  uniform float bright;
  uniform vec3 deep;
  varying vec3 vN;
  varying vec3 vE;
  // On a bright background the globe is drawn like a print.
  vec3 paper(vec3 c) {
    return mix(c + deep,
      mix(vec3(0.010, 0.060, 0.110), vec3(0.40, 0.60, 0.72), exp(-6.0 * max(c.g, 0.0))), bright);
  }
  // Distance between the view ray and the centre.
  float past() {
    vec3 c = cameraPosition, d = normalize(vE);
    return length(c - d * dot(c, d));
  }
  // Water opacity: clearer when seen from near and from above.
  float cover(vec3 n, vec3 e) {
    return mix(0.5, 1.0,
      max(smoothstep(500.0, 5000.0, length(e)), smoothstep(0.35, 0.08, dot(n, normalize(e)))));
  }
  float day() { return smoothstep(-0.16, 0.34, dot(vN, sun)); }
  float rim() { return pow(1.0 - max(0.0, dot(vN, normalize(vE))), 3.0); }
`
const SEA_VERT = `
    varying vec3 vN;
    varying vec3 vE;
    varying vec3 vP;
    uniform mat3 back;
    void main() {
      vN = normalize(position);
      vP = back * vN;
      vE = cameraPosition - position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `
const SEA_FRAG =
  COMMON +
  `
    varying vec3 vP;
    float grid(float v, float every) {
      float x = v / every, w = max(fwidth(x), 1e-5);
      return w > 0.4 ? 0.0 : 1.0 - smoothstep(0.0, w * 1.3, abs(fract(x + 0.5) - 0.5));
    }
    void main() {
      float d = day(), r = rim(), lat = asin(clamp(vP.y, -1.0, 1.0)) * 57.2958,
        lon = atan(-vP.z, vP.x) * 57.2958;
      // Seen from below: daylight overhead, deep water in the distance.
      if (!gl_FrontFacing) {
        float up = clamp(abs(dot(vN, normalize(vE))), 0.0, 1.0),
          far = 1.0 - exp(-length(vE) / 1500.0);
        vec3 w = mix(vec3(0.0045, 0.0200, 0.0270), vec3(0.0085, 0.0460, 0.0580), d);
        gl_FragColor =
          vec4(paper(w * (0.5 + 1.1 * up)
          + vec3(0.010, 0.036, 0.045) * (grid(lat, 1.0) + grid(lon, 1.0)) * 0.6 * (1.0 - far)),
          k * mix(0.5, 0.98, max(far, 1.0 - up)));
        return;
      }
      vec3 h = normalize(sun + normalize(vE));
      float spec = pow(max(0.0, dot(vN, h)), 420.0) * 0.10
        + pow(max(0.0, dot(vN, h)), 26.0) * 0.022;
      vec3 c = mix(vec3(0.0022, 0.0052, 0.0082), vec3(0.0065, 0.0215, 0.0300), d);
      c += vec3(0.010, 0.030, 0.038) * (grid(lat, 15.0) + grid(lon, 15.0) * step(abs(lat), 75.0))
        * (0.25 + 0.3 * d);
      c += vec3(0.82, 0.94, 1.0) * spec * d
        + mix(vec3(0.012, 0.030, 0.040), vec3(0.05, 0.14, 0.17), d) * r;
      gl_FragColor = vec4(paper(c), k * cover(vN, vE));
    }
  `
const FLOOR_FRAG =
  COMMON +
  `
    varying vec3 vP;
    float line(float v) {
      float w = max(fwidth(v), 1e-5);
      return w > 0.3 ? 0.0
        : (1.0 - smoothstep(0.0, w * 1.3, abs(fract(v + 0.5) - 0.5))) * (1.0 - w / 0.3);
    }
    // Sea floor with a grid line at every degree.
    void main() {
      float lat = asin(clamp(vP.y, -1.0, 1.0)) * 57.2958, lon = atan(-vP.z, vP.x) * 57.2958,
        d = day(), under = step(length(cameraPosition), ${SEA.toFixed(1)}),
        far = (1.0 - exp(-length(vE) / 1500.0)) * under;
      vec3 c = mix(vec3(0.0016, 0.0040, 0.0064), vec3(0.0060, 0.0195, 0.0265), d)
        + vec3(0.004, 0.012, 0.015) * rim()
        + vec3(0.012, 0.034, 0.040) * (line(lat) + line(lon) * step(abs(lat), 80.0))
        * (0.4 + 0.6 * d);
      gl_FragColor =
        vec4(paper(mix(c, mix(vec3(0.0034, 0.0150, 0.0205), vec3(0.0060, 0.0310, 0.0390), d), far)
        + vec3(0.0010, 0.0060, 0.0080) * under), k);
    }
  // Depth only: the far side must not show through the water beside the ground.
  `
const EDGE_FRAG =
  COMMON +
  `
    void main() {
      if (past() < ${(FLOOR * 0.998).toFixed(1)}) discard;
      gl_FragColor = vec4(0.0);
    }
  `
const LAND_VERT = `
  attribute vec2 place;
  attribute vec2 info;
  uniform vec4 hot;
  varying vec3 vN;
  varying vec3 vE;
  varying vec2 vL;
  varying float vUp;
  varying float vHot;
  varying float vTone;
  varying float vQ;
  void main() {
    vN = normalize(position);
    vL = place;
    vUp = info.y;
    vQ = length(position);
    vHot = max(info.x == hot.x ? hot.y : 0.0, info.x == hot.z ? hot.w : 0.0);
    vTone = fract(sin(info.x * 12.9898) * 43758.5453);
    vec3 p = position + vN * ${LIFT.toFixed(1)} * vHot * step(0.5, info.y);
    vE = cameraPosition - p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
// Cliffs continue below the water.
const LAND_FRAG =
  COMMON +
  `
    varying vec2 vL;
    varying float vUp;
    varying float vHot;
    varying float vTone;
    varying float vQ;
    // Fine lines of latitude and longitude in the glass, thinner than the borders. They fade
    // out before they come closer together than the picture can show.
    float line(float v, float every) {
      float x = v / every, w = max(fwidth(x), 1e-5);
      return (1.0 - smoothstep(0.0, w * 1.4, abs(fract(x + 0.5) - 0.5)))
        * (1.0 - smoothstep(0.05, 0.22, w));
    }
    float net(float every) {
      return max(line(vL.x, every), line(vL.y, every) * step(abs(vL.x), 80.0));
    }
    void main() {
      float d = day(), r = rim();
      vec3 night = vec3(0.0085, 0.0125, 0.0145), light = vec3(0.034, 0.047, 0.049),
        c = mix(night, light * (0.55 + 0.75 * max(0.0, dot(vN, sun))), d) * (0.78 + 0.5 * vTone);
      // A broad sheen where the glass faces the light, and the net inside it.
      float sheen = pow(max(0.0, dot(vN, normalize(sun + normalize(vE)))), 9.0);
      c += vec3(0.42, 0.72, 0.84) * (0.022 + 0.030 * net(5.0) + 0.010 * net(1.0)) * mix(0.8, 0.4, d)
        + vec3(0.050, 0.105, 0.125) * sheen * d;
      c += mix(vec3(0.02, 0.035, 0.04), vec3(0.08, 0.15, 0.17), d) * r
        + vec3(0.07, 0.17, 0.20) * vHot * (0.42 + 0.3 * r);
      if (vUp < 0.999)
        c = mix(vec3(0.004, 0.009, 0.012), vec3(0.16, 0.29, 0.33) * (0.32 + 0.5 * d + 1.6 * vHot),
        pow(clamp((vQ - ${(SEA - 30).toFixed(1)}) / ${(TOP - SEA + 30).toFixed(1)}, 0.0, 1.0),
        2.2)) ;
      gl_FragColor =
        vec4(paper(c),
        vQ < ${SEA.toFixed(1)} && length(cameraPosition) > ${SEA.toFixed(1)}
        ? k * (1.0 - cover(vN, vE)) : k);
    }
  `
const AIR_FRAG = `
  uniform float k;
  uniform vec3 sun;
  varying vec3 vP;
  // Distance between the view ray and the globe centre.
  void main() {
    vec3 e = cameraPosition, dir = normalize(vP - e);
    float t = max(0.0, -dot(e, dir));
    vec3 n = e + dir * t;
    float h = (length(n) - ${SEA.toFixed(1)}) / 900.0;
    n = normalize(n);
    float day = smoothstep(-0.35, 0.4, dot(n, sun)),
      a = h < 0.0 ? 0.0 : exp(-h * 3.2) * (1.0 - smoothstep(0.75, 1.5, h));
    gl_FragColor =
      vec4((mix(vec3(0.010, 0.022, 0.030), vec3(0.055, 0.185, 0.235), day)
      + vec3(0.10, 0.045, 0.012) * smoothstep(0.45, 0.0, abs(dot(n, sun)))) * a * k, 1.0);
  }
`

export class Earth {
  constructor(scene) {
    this.group = new THREE.Group()
    this.group.visible = false
    scene.add(this.group)
    this.k = 0
    this.countries = []
    this.over = this.chosen = null
    const u = (this.u = {
      bright: DAY,
      deep: DEEP,
      k: { value: 0 },
      sun: { value: V(0, 1, 0) },
      hot: { value: new THREE.Vector4(-1, 0, -1, 0) },
      back: {
        value: new THREE.Matrix3().setFromMatrix4(
          new THREE.Matrix4().makeRotationFromQuaternion(BACK),
        ),
      },
    })
    this.sea = new THREE.Mesh(
      new THREE.SphereGeometry(SEA, 160, 112),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: u,
        vertexShader: SEA_VERT,
        fragmentShader: SEA_FRAG,
      }),
    )
    this.sea.renderOrder = -6
    this.roof = new THREE.Mesh(
      this.sea.geometry,
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        uniforms: u,
        vertexShader: SEA_VERT,
        fragmentShader: SEA_FRAG,
      }),
    )
    // The same water seen from below, for a camera under water.
    this.roof.renderOrder = -6
    const floor = new THREE.Mesh(
      new THREE.SphereGeometry(FLOOR, 160, 112),
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: u,
        vertexShader: SEA_VERT,
        fragmentShader: FLOOR_FRAG,
      }),
    )
    floor.renderOrder = -6.5
    const edge = new THREE.Mesh(
      this.sea.geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        colorWrite: false,
        uniforms: u,
        vertexShader: SEA_VERT,
        fragmentShader: EDGE_FRAG,
      }),
    )
    edge.renderOrder = -5.9
    const air = new THREE.Mesh(
      new THREE.SphereGeometry(SEA + 1500, 96, 64),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: u,
        vertexShader: `
            varying vec3 vP;
            void main() {
              vP = position;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
        fragmentShader: AIR_FRAG,
      }),
    )
    air.renderOrder = -7
    this.group.add(this.sea, this.roof, air, floor, edge)
    this.setSun()
  }
  setSun() {
    this.sunAt = sunNow()
    onEarth(...this.sunAt, 1, this.u.sun.value)
    this.sunSet = performance.now()
  }
  load() {
    return (this.loading ??= this.build())
  }
  async build() {
    const d = await (await fetch('geo/countries.json')).json(),
      pause = () => new Promise((r) => setTimeout(r)),
      lines = d.arcs.map((a) => {
        const out = []
        for (let i = 0, x = 0, y = 0; i < a.length; i += 2)
          out.push([(x += a[i]) / d.scale, (y += a[i + 1]) / d.scale])
        return out
      })
    const ringOf = (r) =>
      r.flatMap((i) => {
        const l = i < 0 ? [...lines[~i]].reverse() : lines[i]
        return l.slice(0, -1)
      })
    this.countries = d.countries.map((c, id) => {
      const polygons = c.rings.map((p) => p.map(ringOf)),
        xs = polygons.map((p) => {
          let x0 = 999,
            x1 = -999,
            y0 = 999,
            y1 = -999
          for (const [x, y] of p[0]) {
            x0 = Math.min(x0, x)
            x1 = Math.max(x1, x)
            y0 = Math.min(y0, y)
            y1 = Math.max(y1, y)
          }
          return [x0, x1, y0, y1]
        })
      return {
        id,
        code: c.code,
        name: c.code.length === 2 ? NAMES.of(c.code) : c.name,
        lat: c.at[0],
        lon: c.at[1],
        people: c.people,
        size: c.size,
        polygons,
        boxes: xs,
        at: onEarth(...c.at, TOP),
        count: 0,
        real: 0,
      }
    })
    const pos = [],
      place = [],
      info = [],
      put = (lon, lat, q, id, up) => {
        const v = onEarth(lat, lon, q, put.v)
        pos.push(v.x, v.y, v.z)
        place.push(lat, lon)
        info.push(id, up)
      },
      LONG = 720
    put.v = V()
    const a3 = V(),
      b3 = V(),
      away = (a, b) => onEarth(a[1], a[0], TOP, a3).distanceTo(onEarth(b[1], b[0], TOP, b3))
    let work = performance.now()
    for (const c of this.countries) {
      for (const poly of c.polygons) {
        // Around the pole the plate is triangulated in a polar projection.
        const pole = c.code === 'AQ',
          flat = pole
            ? (r) =>
                r
                  .filter((p) => Math.abs(p[0]) < 179.9 && p[1] > -89.5)
                  .map((p) => [
                    (90 + p[1]) * Math.cos(p[0] * RAD),
                    (90 + p[1]) * Math.sin(p[0] * RAD),
                  ])
            : (r) => r,
          round = pole ? (p) => [Math.atan2(p[1], p[0]) / RAD, Math.hypot(...p) - 90] : (p) => p
        const far = (a, b) => away(round(a), round(b)),
          rings = poly
            .map((r) => flat(r).map((p) => new THREE.Vector2(...p)))
            .filter((r) => r.length > 2),
          all = rings.flat().map((p) => p.toArray())
        if (!rings.length) continue
        const todo = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1)).map((t) =>
          t.map((i) => all[i]),
        )
        while (todo.length) {
          // Halve long edges so that the plate follows the globe. Neighbouring triangles split at
          // the same point.
          const [p, q, r] = todo.pop(),
            e = [far(p, q), far(q, r), far(r, p)],
            m = Math.max(...e),
            half = (s, t) => [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2]
          if (m > LONG) {
            if (e[0] === m) {
              const h = half(p, q)
              todo.push([p, h, r], [h, q, r])
            } else if (e[1] === m) {
              const h = half(q, r)
              todo.push([p, q, h], [p, h, r])
            } else {
              const h = half(r, p)
              todo.push([p, q, h], [h, q, r])
            }
            continue
          }
          const turned = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) < 0
          const t = (turned ? [p, r, q] : [p, q, r]).map(round),
            wide = Math.max(...t.map((s) => s[0])) - Math.min(...t.map((s) => s[0])) > 180
          for (const s of t) put(wide && s[0] < 0 ? s[0] + 360 : s[0], s[1], TOP, c.id, 1)
        }
        for (const ring of poly)
          ring.forEach((p, i) => {
            const q = ring[(i + 1) % ring.length]
            if (
              (Math.abs(p[0]) > 179.9 && Math.abs(q[0]) > 179.9) ||
              (p[1] < -89.5 && q[1] < -89.5)
            )
              return
            const n = Math.max(1, Math.ceil(away(p, q) / LONG))
            for (let j = 0; j < n; j++) {
              const s = [p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n],
                t = [p[0] + ((q[0] - p[0]) * (j + 1)) / n, p[1] + ((q[1] - p[1]) * (j + 1)) / n]
              for (const [x, up] of [
                [s, 0],
                [t, 0],
                [s, 1],
                [t, 0],
                [t, 1],
                [s, 1],
              ])
                put(x[0], x[1], up ? TOP : FLOOR, c.id, up ? 0.998 : 0)
            }
          })
      }
      if (performance.now() - work > 9) {
        await pause()
        work = performance.now()
      }
    }
    const g = new THREE.BufferGeometry()
    for (const [n, v, s] of [
      ['position', pos, 3],
      ['place', place, 2],
      ['info', info, 2],
    ])
      g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(v), s))
    this.land = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: this.u,
        vertexShader: LAND_VERT,
        fragmentShader: LAND_FRAG,
      }),
    )
    this.land.renderOrder = -5
    this.land.frustumCulled = false
    this.group.add(this.land)
    await pause()
    const path = (l) => {
      const out = []
      l.forEach((p, i) => {
        if (i) {
          const b = l[i - 1],
            n = Math.ceil(away(b, p) / LONG)
          for (let j = 1; j < n; j++)
            out.push(
              onEarth(b[1] + ((p[1] - b[1]) * j) / n, b[0] + ((p[0] - b[0]) * j) / n, TOP + 2),
            )
        }
        out.push(onEarth(p[1], p[0], TOP + 2))
      })
      return out
    }
    this.path = path
    const above = (r) => {
      // Drawn slightly in front of the plates.
      r.material.vertexShader = r.material.vertexShader.replace(
        'gl_Position =',
        'v.xyz *= 0.9972; gl_Position =',
      )
      r.mesh.renderOrder = -4
      this.group.add(r.mesh)
      return r
    }
    this.edges = above(new Ribbons())
    this.outline = above(new Ribbons())
    lines.forEach((l, i) => {
      const seam = l.some((p) => Math.abs(p[0]) > 179.9) || l.some((p) => p[1] < -89.5),
        parts = seam
          ? l
              .reduce(
                (o, p) => {
                  Math.abs(p[0]) > 179.9 || p[1] < -89.5 ? o.push([]) : o.at(-1).push(p)
                  return o
                },
                [[]],
              )
              .filter((x) => x.length > 1)
          : [l]
      for (const p of parts)
        this.edges.add(path(p), {
          color: d.border[i] === '1' ? '#8fb4bd' : '#bfe3ea',
          width: d.border[i] === '1' ? 3 : 5,
          px: d.border[i] === '1' ? 0.5 : 0.62,
          bright: d.border[i] === '1' ? 0.3 : 0.62,
        })
    })
    this.edges.build()
    this.ready = true
    this.lit = -1
    return this
  }
  // The ground is solid: land from above, coasts from the side under water, the sea floor from
  // below.
  ground(p) {
    return (this.countryAt(...placeOf(p)) ? TOP : FLOOR) + 8
  }
  // Distance used to set the flight speed.
  reach(p) {
    return this.k < 0.5 ? 1e9 : Math.max(60, p.length() - TOP)
  }
  hold(was, p) {
    if (this.k < 0.5 || !this.ready || p.length() > TOP + 8) return
    const low = this.ground(p)
    if (p.length() >= low) return
    if (was.length() > TOP || was.length() < FLOOR + 8 || this.ground(was) > was.length())
      return void p.setLength(low)
    const slide = was.clone().setLength(Math.max(p.length(), this.ground(was)))
    p.copy(slide)
  }
  countryAt(lat, lon) {
    const inside = (r, x, y) => {
      let c = false
      for (let i = 0, j = r.length - 1; i < r.length; j = i++)
        if (
          r[i][1] > y !== r[j][1] > y &&
          x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
        )
          c = !c
      return c
    }
    return (
      this.countries.find((c) =>
        c.boxes.some(
          (b, i) =>
            lon >= b[0] &&
            lon <= b[1] &&
            lat >= b[2] &&
            lat <= b[3] &&
            inside(c.polygons[i][0], lon, lat) &&
            !c.polygons[i].slice(1).some((h) => inside(h, lon, lat)),
        ),
      ) ?? null
    )
  }
  // The country hit by a view ray, or null on the sea or beside the globe.
  pick(ray) {
    const p = this.ready && ray.intersectSphere(new THREE.Sphere(V(), TOP), V())
    return p ? this.countryAt(...placeOf(p)) : null
  }
  mark(over, chosen) {
    // The plate under the pointer rises; the chosen one stays raised.
    if (!this.ready || (over === this.over && chosen === this.chosen)) return
    const h = this.u.hot.value,
      was = (id) => (h.x === id ? h.y : h.z === id ? h.w : 0),
      a = chosen?.id ?? -1,
      b = over && over !== chosen ? over.id : -1,
      ka = was(a),
      kb = was(b)
    h.set(a, a < 0 ? 0 : ka, b, b < 0 ? 0 : kb)
    this.over = over
    this.chosen = chosen
    this.outline.clear()
    for (const [c, bright] of [
      [chosen, 1.1],
      [over !== chosen && over, 0.8],
    ])
      if (c)
        for (const p of c.polygons)
          for (const r of p) {
            const l = [...r, r[0]]
            if (r.length > 2)
              this.outline.add(
                this.path(l).map((v) => v.multiplyScalar((TOP + LIFT + 3) / v.length())),
                { color: '#9fe0ec', width: 7, px: 1, bright },
              )
          }
    this.outline.mesh.visible = this.outline.items.length > 0
    if (this.outline.items.length) this.outline.build()
  }
  update(want, dt, time, camera, height) {
    this.k += (want - this.k) * Math.min(1, dt * 5 || 1)
    this.group.visible = this.k > 0.01
    this.u.k.value = this.k
    this.roof.visible = camera.position.length() < SEA
    if (want && !this.loading) this.load()
    if (!this.group.visible) return
    if (performance.now() - this.sunSet > 60000) this.setSun()
    const h = this.u.hot.value,
      e = Math.min(1, dt * 7 || 1)
    if (h.x >= 0) h.y += (1 - h.y) * e
    if (h.z >= 0) h.w += (1 - h.w) * e
    if (!this.ready) return
    if (Math.abs(this.k - this.lit) > 0.01) {
      this.edges.light(() => this.k)
      this.lit = this.k
    }
    this.edges.update(time, camera, height)
    this.outline.update(time, camera, height)
  }
}
