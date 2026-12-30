// A single translucent surface for near scale cues and the light cast by an active screen.
// The horizon and its reflections stay inside the distant cube.
import * as T from 'three'
import { websiteOf } from './ways.js'

export function address(place, size) {
  const to = websiteOf(place)
  if (!to) return []
  const url = new URL(to),
    path = url.pathname.replace(/\/$/, '')
  const value = url.host + (path.length <= 36 ? path : '')
  const height = Math.min(0.024, 0.64 / Math.max(1, value.length)) * size
  return [
    {
      tag: 'text',
      attrs: {
        to,
        value,
        face: 'display',
        at: [0, -size * 0.108, size * 0.09],
        color: '#c7f7ff',
        height,
      },
      children: [],
    },
  ]
}

export function landing(scene, r) {
  const light = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { light },
    depthWrite: false,
    transparent: true,
    side: T.DoubleSide,
    vertexShader: `varying vec2 plane;
      void main(){
        plane=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 plane;
      uniform float light;
      void main() {
        vec2 p=plane;
        vec2 cell=p*11.;
        vec2 w=max(fwidth(cell),vec2(.0001));
        vec2 d=abs(fract(cell+.5)-.5);
        vec2 line=1.-smoothstep(vec2(0.),w,d);
        float mask=1.-smoothstep(.20,.80,length(p));
        float rails=abs(abs(p.x)-.115);
        float stripe=(1.-smoothstep(0.,max(fwidth(p.x),.001),rails))*smoothstep(-.06,.24,-p.y);
        float shine=exp(-19.*abs(p.x))*smoothstep(-.22,.19,-p.y);
        float dots=exp(-110.*length(d))*mask;
        vec3 c=vec3(.006,.026,.043)+vec3(.11,.33,.41)*(.16*max(line.x,line.y)+.79*stripe+.62*dots+.31*shine);
        c+=light*vec3(.34,.57,.72)*exp(-9.*abs(p.x)-2.*abs(p.y));
        gl_FragColor=vec4(c,mask*(.46+.33*stripe+.14*shine));
      }
    `,
  })
  const floor = new T.Mesh(new T.PlaneGeometry(1.7, 1.7), material)
  floor.scale.setScalar(r)
  floor.rotation.x = -Math.PI * 0.5
  floor.position.y = -0.146 * r
  floor.renderOrder = -5
  scene.add(floor)
  return light
}
