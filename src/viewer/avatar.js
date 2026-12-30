// A person drawn as light: few triangles with glowing edges, one draw call for all. The pose is
// computed on the GPU from speed, turn, time and greeting. Local forward is -Z, up is +Y, and the
// hips are the origin.
import * as T from './vendor/three/three.module.js'

const TAU = 2 * Math.PI
// limb: 0 trunk, 1 head, 2 left arm, 3 right arm, 4 left leg, 5 right leg, 6 trailing light, 7 glow
function body() {
  const place = [],
    mark = [],
    corner = []
  const tri = (a, b, c) => {
    for (const [v, k] of [
      [a, 0],
      [b, 1],
      [c, 2],
    ]) {
      place.push(v[1], v[2], v[3])
      mark.push(v[0], v[4] ?? 0)
      corner.push(+(k === 0), +(k === 1), +(k === 2))
    }
  }
  const tube = (limb, rows, sides, tag = 0) => {
    const ring = ([s, x, z = x], n) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (TAU * (i + (n % 2) / 2)) / sides
        return [limb, s, x * Math.cos(a), z * Math.sin(a), tag]
      })
    const all = rows.map(ring)
    for (let n = 1; n < all.length; n++)
      for (let i = 0; i < sides; i++) {
        const a = all[n - 1],
          b = all[n],
          j = (i + 1) % sides
        if (n % 2) {
          tri(a[i], a[j], b[i])
          tri(a[j], b[j], b[i])
        } else {
          tri(a[i], b[j], b[i])
          tri(a[i], a[j], b[j])
        }
      }
  }
  tube(
    0,
    [
      [-0.2, 0.06, 0.05],
      [-0.07, 0.27, 0.17],
      [0.1, 0.3, 0.19],
      [0.36, 0.235, 0.155],
      [0.62, 0.27, 0.17],
      [0.9, 0.36, 0.2],
      [1.12, 0.4, 0.18],
      [1.27, 0.2, 0.13],
      [1.38, 0.095, 0.1],
      [1.52, 0.085, 0.09],
    ],
    8,
  )
  tube(
    1,
    [
      [-0.27, 0.05, 0.06],
      [-0.19, 0.125, 0.15],
      [-0.05, 0.18, 0.205],
      [0.1, 0.195, 0.225],
      [0.22, 0.145, 0.17],
      [0.29, 0.01, 0.01],
    ],
    8,
  )
  for (const limb of [2, 3])
    tube(
      limb,
      [
        [0, 0.06],
        [0.08, 0.125],
        [0.3, 0.108],
        [0.5, 0.076],
        [0.64, 0.088],
        [0.86, 0.048],
        [0.94, 0.03, 0.07],
        [1.08, 0.006],
      ],
      5,
    )
  for (const limb of [4, 5])
    tube(
      limb,
      [
        [0, 0.12],
        [0.08, 0.172],
        [0.28, 0.15],
        [0.5, 0.095],
        [0.64, 0.112],
        [0.87, 0.05],
        [0.95, 0.06, 0.075],
        [1.1, 0.006],
      ],
      6,
    )
  for (let n = 0; n < 4; n++)
    tube(
      6,
      Array.from({ length: 9 }, (_, i) => [i / 8, 0.017 * (1 - i / 8) + 0.002]),
      3,
      n,
    )
  const c = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => [7, 0, x, y])
  tri(c[0], c[1], c[2])
  tri(c[0], c[2], c[3])
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(place, 3))
  g.setAttribute('mark', new T.Float32BufferAttribute(mark, 2))
  g.setAttribute('corner', new T.Float32BufferAttribute(corner, 3))
  return g
}

const share = 'varying vec3 edge, sight, look, pigment; varying vec4 tone; varying float farAway;\n'
const vertexShader =
  share +
  `
    attribute vec2 mark;
    attribute vec3 corner;
    attribute vec4 identity;
    attribute vec2 motion;
    attribute vec3 tint;
    mat2 turn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
    vec3 along(vec3 a,vec3 b,vec3 c,float s) {
      // Two straight bones with a rounded joint.
      float k=clamp((s-.5)/.09*.5+.5,0.,1.);
      vec3 one=a+(b-a)*s*2., two=b+(c-b)*(s-.5)*2.;
      return mix(one,two,k);
    }
    struct Limb {
      vec3 a,b,c;
    };
    Limb arm(float x,vec3 spine,float breath,float slow,float beat,float t,float f,float w) {
      vec3 a=vec3(x*.37,1.1,0.)+spine*.7;
      vec3 b=mix(vec3(x*(.25+.03*breath),-.57,.06),vec3(x*.45,-.42,.12),f);
      vec3 c=mix(vec3(x*(.10+.05*slow),-.52,-.27),vec3(x*(.24+.04*beat),-.55,.10+.05*beat),f);
      if(x>0.) {
        float up=smoothstep(0.,.35,w);
        b=mix(b,vec3(.47,.30,-.10),up);
        c=mix(c,vec3(.10+.28*sin(t*8.),.56,-.12),up);
      }
      return Limb(a,a+b,a+b+c);
    }
    Limb leg(float x,float breath,float slow,float t,float own,float f) {
      vec3 a=vec3(x*.165,-.03,0.);
      float lift=x>0.?1.:.35, kick=x*sin(t*2.6+own);
      vec3 b=mix(vec3(x*.07,-.80+.10*lift,-.12-.30*lift+.03*slow),vec3(x*.05,-.86,.05+.06*kick),f);
      vec3 c=mix(vec3(x*.01,-.80,.22+.26*lift+.04*breath),vec3(-x*.01,-.86,.10-.09*kick),f);
      return Limb(a,a+b,a+b+c);
    }
    void main() {
      float limb=mark.x, s=position.x, t=identity.z, own=identity.y*6.283, f=motion.x, w=identity.w;
      float breath=sin(t*1.5+own), slow=sin(t*.83+own*1.7), beat=sin(t*3.1+own);
      vec2 off=position.yz;
      vec3 p, side=vec3(1.,0.,0.), front=vec3(0.,0.,1.);
      float height=0.;
      float x=(limb==2.||limb==4.)?-1.:1.;
      // Trunk and shoulders sway slightly against each other while hovering.
      vec3 spine=vec3(.05*slow*(1.-f),0.,.05*(1.-f)-.10*f);
      if(limb==0.) {
        float k=clamp(s/1.4,0.,1.);
        p=vec3(0.,s,0.)+spine*k*k;
        p.xz+=off*(1.+.035*breath*smoothstep(.5,1.,s)*(1.-smoothstep(1.1,1.3,s)));
        height=.45+s*.3;
      } else if(limb==1.) {
        p=vec3(off.x,s,off.y-.03);
        // The eyes keep looking ahead.
        p.yz=turn(-f*1.02+.06*slow)*p.yz;
        p.xz=turn(.22*slow*(1.-f))*p.xz;
        p+=vec3(0.,1.73-.03*f,-.13*f)+spine;
        height=1.;
      } else if(limb<5.5) {
        Limb l;
        if(limb<3.5)l=arm(x,spine,breath,slow,beat,t,f,w);
        else l=leg(x,breath,slow,t,own,f);
        p=along(l.a,l.b,l.c,s);
        vec3 way=normalize(mix(l.b-l.a,l.c-l.b,smoothstep(.42,.58,s)));
        front=normalize(cross(way,vec3(1.,0.,.01)));
        side=cross(front,way);
        p+=side*off.x+front*off.y;
        height=limb<3.5?.8-s*.4:.42-s*.42;
      } else if(limb<6.5) {
        float n=mark.y, u=s, y=mod(n,2.)<.5?-1.:1.;
        Limb l;
        if(n>1.5)l=arm(y,spine,breath,slow,beat,t,f,w);
        else l=leg(y,breath,slow,t,own,f);
        vec3 way=normalize(l.c-l.b);
        p=l.c+way*(.06+u*mix(.42,n>1.5?1.5:2.5,f))+vec3(off.x,0.,off.y);
        p.xz+=u*(.05+.17*u)*vec2(sin(t*2.-u*5.+n*2.),cos(t*1.7-u*4.+n));
        height=-u;
      }
      float lean=-f*1.23;
      // Head forward, feet behind.
      p.yz=turn(lean)*p.yz;
      // Lean into the curve.
      p.xy=turn(-motion.y)*p.xy;
      p.y+=.07*breath*(1.-f);
      mat4 mv=modelViewMatrix*instanceMatrix;
      farAway=smoothstep(280.,820.,-mv[3].z);
      vec4 view;
      if(limb>6.5) {
        vec3 heart=vec3(0.,.86,-.05);
        heart.yz=turn(lean)*heart.yz;
        heart.xy=turn(-motion.y)*heart.xy;
        view=mv*vec4(heart,1.);
        float size=length(mv[0].xyz);
        view.xy+=off*size*(1.55+5.*farAway);
        look=vec3(limb,off);
      } else {
        view=mv*vec4(p*(1.-farAway),1.);
        look=vec3(limb,s,height);
      }
      edge=corner;
      tone=identity;
      sight=view.xyz;
      pigment=tint;
      gl_Position=projectionMatrix*view;
    }
  `
const fragmentShader =
  share +
  `
    uniform float day;
    void main() {
      vec3 white=mix(vec3(1.),pigment,.12);
      float limb=look.x, pulse=pow(.5+.5*cos(6.283*(look.z*.9-.32*tone.z-tone.y)),7.);
      vec3 c;
      float a;
      if(limb>6.5) {
        float r=length(look.yz);
        if(r>1.)discard;
        float soft=(1.-r)*(1.-r), core=exp(-r*r*(farAway>.5?26.:110.));
        c=pigment*soft*.11+white*core*(.30+.6*farAway);
        a=core*.35;
      } else if(limb>5.5) {
        float k=pow(1.-look.y,1.5);
        c=mix(pigment,white,.45*k)*k*.95;
        a=k*.35;
      } else {
        vec3 n=normalize(cross(dFdx(sight),dFdy(sight)));
        float face=abs(dot(n,normalize(sight))), rim=pow(1.-clamp(face,0.,1.),2.2);
        vec3 px=max(fwidth(edge),vec3(.0004)), d=edge/px;
        float near=min(min(d.x,d.y),d.z);
        // At a distance the lattice blends into a smooth body.
        float fine=1.-smoothstep(.10,.42,max(max(px.x,px.y),px.z));
        float line=(1.-smoothstep(.25,1.2,near))*mix(.30,1.,fine);
        float halo=exp(-near*.22)*fine;
        vec3 far3=step(vec3(.93),edge);
        float knot=max(max(far3.x,far3.y),far3.z)*smoothstep(.93,1.,max(max(edge.x,edge.y),edge.z));
        float front=gl_FrontFacing?1.:.26;
        c=pigment*(.035+.42*rim+.15*pulse);
        c+=front*(mix(pigment,white,.22+.55*pulse+.2*tone.w)*line*(.50+.55*pulse)
          +pigment*halo*.15+white*knot*.55*fine);
        a=front*(.24+.35*rim+.25*line);
      }
      a*=1.-farAway*(limb>6.5?0.:1.);
      // On a bright background the light turns dark, so the figure stays visible.
      a=clamp(a*(1.+1.4*day),0.,1.);
      c*=1.-.38*day;
      gl_FragColor=vec4(c,clamp(a,0.,1.));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `

export class Travellers {
  constructor(scene, limit = 500) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new RangeError('1…500')
    this.limit = limit
    const geometry = body(),
      own = (name, size) => {
        const a = new T.InstancedBufferAttribute(new Float32Array(limit * size), size)
        a.setUsage(T.DynamicDrawUsage)
        geometry.setAttribute(name, a)
        return a
      }
    this.identity = own('identity', 4)
    this.motion = own('motion', 2)
    this.tint = own('tint', 3)
    this.color = new T.Color()
    const material = new T.ShaderMaterial({
      uniforms: { day: { value: 0 } },
      vertexShader,
      fragmentShader,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
    })
    const mesh = (this.mesh = new T.InstancedMesh(geometry, material, limit))
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.name = 'Travellers'
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    this.matrix = new T.Matrix4()
    this.past = new WeakMap()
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
  // Speed and turn are derived from past positions; no further data is sent.
  move(object, time, wave = 0) {
    let m = this.past.get(object)
    const ahead = new T.Vector3(0, 0, -1).applyQuaternion(object.quaternion),
      yaw = Math.atan2(-ahead.x, -ahead.z)
    if (!m)
      this.past.set(
        object,
        (m = { at: object.position.clone(), time, yaw, fly: 0, bank: 0, wave: 0 }),
      )
    const dt = time - m.time
    if (dt > 0.004) {
      const step = Math.min(dt, 0.25),
        speed = object.position.distanceTo(m.at) / dt / object.scale.x
      const curve = Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw)) / dt
      m.fly += (T.MathUtils.smoothstep(speed, 1.2, 9) - m.fly) * (1 - Math.exp(-step * 3.2))
      m.bank +=
        (T.MathUtils.clamp(curve * 0.55, -0.8, 0.8) * m.fly - m.bank) * (1 - Math.exp(-step * 3))
      m.wave += (wave - m.wave) * (1 - Math.exp(-step * 7))
      m.at.copy(object.position)
      m.time = time
      m.yaw = yaw
    }
    return m
  }
  // color: '#rrggbb' chosen by the user. Without it the address selects a colour between blue and
  // teal.
  put(object, address, timeSeconds, wave = 0, color = '') {
    const n = this.mesh.count
    if (n >= this.limit || this.disposed) return false
    let x = 2166136261
    if (typeof address === 'string')
      for (let i = 0; i < address.length; i++) x = Math.imul(x ^ address.charCodeAt(i), 16777619)
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
    const m = this.move(object, timeSeconds, T.MathUtils.clamp(wave, 0, 1)),
      c = this.color
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      c.set(color)
      const top = Math.max(c.r, c.g, c.b)
      if (top < 0.02) c.setRGB(0.7, 0.7, 0.7)
      else c.multiplyScalar(Math.max(1, 0.8 / top)) // The colour is never black.
    } else {
      const k = (x & 65535) / 65535
      c.setRGB(0.05 - 0.03 * k, 0.38 + 0.48 * k, 1 - 0.2 * k)
    }
    this.tint.setXYZ(n, c.r, c.g, c.b)
    this.identity.setXYZW(n, (x & 65535) / 65535, (x >>> 16) / 65535, timeSeconds, m.wave)
    this.motion.setXY(n, m.fly, -m.bank)
    this.mesh.setMatrixAt(n, this.matrix.compose(object.position, object.quaternion, object.scale))
    this.mesh.count++
    return true
  }
  end() {
    const n = this.mesh.count
    if (n && !this.disposed) {
      for (const a of [this.mesh.instanceMatrix, this.identity, this.motion, this.tint]) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, n * a.itemSize)
        a.needsUpdate = true
      }
      this.mesh.material.uniforms.day.value =
        +!!globalThis.document?.documentElement.classList.contains('day')
      this.mesh.visible = true
    }
    return n
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.begin()
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
