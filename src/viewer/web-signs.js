// Original models built in code; no textures are fetched. Six rows of vertices in one atlas and one
// instanced draw for the whole catalogue. constellation() places the sites in one spiral per domain
// ending.
const TAU = Math.PI * 2
export const centre = [-62800, 3620, 9600]
export function constellation(places, random = Math.random, inFront = () => false) {
  const groups = new Map(),
    slots = new Array(places.length),
    signs = [0, 0, 0, 0, 0, 0]
  for (const [i, p] of places.entries()) {
    if (!groups.has(p.tld)) groups.set(p.tld, [])
    groups.get(p.tld).push(i)
  }
  const ends = [...groups].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
  const labels = []
  for (const [j, [ending, indices]] of ends.entries()) {
    for (let i = indices.length - 1; i > 0; i--) {
      const k = Math.floor(random() * (i + 1))
      ;[indices[i], indices[k]] = [indices[k], indices[i]]
    }
    // Featured entries come first in a spiral. The order within each set stays random. All places
    // have the same size and light.
    const featured = new Set(indices.filter((i) => inFront(places[i].domain)))
    if (featured.size) indices.sort((a, b) => Number(featured.has(b)) - Number(featured.has(a)))
    const a = 2.39996323 * j + 0.25,
      radius = j === 0 ? 0 : 1000 + 530 * Math.sqrt(j)
    const x = centre[0] + radius * Math.cos(a),
      y = centre[1] + radius * 0.76 * Math.sin(a),
      z = centre[2] + (j ? Math.sin(j * 3.48) * 500 : 0)
    labels.push({ ending, x, y, z, n: indices.length, first: indices[0] })
    for (const [k, i] of indices.entries()) {
      // Archimedean spiral with almost constant separation along the arc.
      const turn = 4.25 * Math.sqrt(k),
        d = 64 * Math.sqrt(k),
        angle = a + turn
      const type = Math.min(5, Math.floor(random() * 6))
      signs[type]++
      slots[i] = {
        x: x + d * Math.cos(angle),
        y: y + d * Math.sin(angle) * 0.78,
        z: z + Math.sin(angle) * d * 0.36,
        type,
        turn: random() * 0.64 - 0.32,
      }
    }
  }
  return { slots, labels, signs }
}
export function silhouettes() {
  const shapes = []
  const ink = [0.105, 0.18, 0.245],
    shell = [0.46, 0.57, 0.621],
    light = [0.66, 0.758, 0.765],
    dark = [0.169, 0.276, 0.36],
    blue = [0.255, 0.5, 0.55],
    mist = [0.52, 0.68, 0.68],
    screen = [0.06, 0.17, 0.22],
    trim = [0.34, 0.425, 0.51]
  let mesh
  function triangle(a, b, c, rgb, k = 1) {
    for (const p of [a, b, c]) mesh.push([...p, 1, ...rgb.map((v) => v * k), 1])
  }
  function quad(a, b, c, d, color, k = 1) {
    triangle(a, b, c, color, k)
    triangle(a, c, d, color, k)
  }
  function box(x, y, z, w, h, d, c) {
    const corners = Array.from({ length: 8 }, (_, i) => [
      x + w * ((i & 1) - 0.5),
      y + h * (((i >> 1) & 1) - 0.5),
      z + d * ((i >> 2) - 0.5),
    ])
    const faces = [
      [4, 5, 7, 6, 1],
      [1, 0, 2, 3, 0.6],
      [5, 1, 3, 7, 0.6],
      [0, 4, 6, 2, 0.8],
      [6, 7, 3, 2, 1.18],
      [0, 1, 5, 4, 0.48],
    ]
    for (const [i, j, k, l, s] of faces) quad(corners[i], corners[j], corners[k], corners[l], c, s)
  }
  // CRT, thick rim, deep back and narrow pedestal.
  shapes.push((mesh = []))
  box(0, 0.15, -0.3, 1.12, 1, 1, dark)
  box(0, 0.16, 0.17, 1.7, 1.26, 0.55, shell)
  box(0, 0.18, 0.46, 1.48, 1.01, 0.07, ink)
  box(0, 0.2, 0.506, 1.32, 0.85, 0.04, blue)
  box(-0.28, 0.51, 0.53, 0.57, 0.033, 0.02, mist)
  box(0.6, -0.406, 0.46, 0.17, 0.065, 0.09, screen)
  box(0, -0.55, -0.03, 0.56, 0.27, 0.68, dark)
  box(0, -0.73, 0, 1.27, 0.14, 0.93, shell)
  // 3.5 inch floppy with metal shutter, ruled label and notch.
  shapes.push((mesh = []))
  box(0, 0, 0, 1.58, 1.75, 0.21, dark)
  box(0.02, 0.58, 0.11, 0.99, 0.6, 0.05, shell)
  box(0.24, 0.57, 0.14, 0.19, 0.42, 0.04, ink)
  box(0, -0.41, 0.115, 1.15, 0.84, 0.05, light)
  for (const y of [-0.26, -0.43, -0.6]) box(0, y, 0.145, 0.92, 0.038, 0.02, trim)
  box(-0.67, -0.68, 0.112, 0.12, 0.19, 0.04, screen)
  // Tower, two drives, vents.
  shapes.push((mesh = []))
  box(0, 0, -0.2, 1, 1.84, 1.1, trim)
  box(0, 0, 0.4, 1.03, 1.9, 0.26, shell)
  for (const y of [0.66, 0.4]) box(0, y, 0.54, 0.8, 0.125, 0.02, ink)
  box(0.29, 0.067, 0.56, 0.16, 0.16, 0.08, blue)
  for (const y of [-0.32, -0.48, -0.64]) box(0, y, 0.545, 0.7, 0.063, 0.04, dark)
  // Dial-up modem, a seam and a row of cold indicator lenses.
  shapes.push((mesh = []))
  box(0, 0, 0, 1.97, 0.64, 1.04, shell)
  box(0, -0.028, 0.523, 1.87, 0.37, 0.11, ink)
  for (let i = 0; i < 5; i++)
    box(-0.75 + i * 0.25, -0.026, 0.59, 0.11, 0.119, 0.052, i % 3 === 0 ? mist : blue)
  box(0.66, -0.021, 0.6, 0.24, 0.15, 0.07, trim)
  for (let i = 0; i < 3; i++) box(0.56, 0.323, 0.32 - i * 0.19, 0.39, 0.01, 0.067, dark)
  // Globe with coarse painted meridians, axis and base.
  shapes.push((mesh = []))
  const sphere = (i, j) => {
    const a = (i / 14) * TAU,
      b = (j / 8 - 0.5) * Math.PI
    return [
      0.798 * Math.cos(b) * Math.cos(a),
      0.78 * Math.sin(b) + 0.12,
      0.798 * Math.cos(b) * Math.sin(a),
    ]
  }
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 14; i++)
      quad(
        sphere(i, j),
        sphere(i, j + 1),
        sphere(i + 1, j + 1),
        sphere(i + 1, j),
        i % 4 === 0 || j === 3 ? mist : blue,
        0.78 + j * 0.051,
      )
  box(0, -0.704, 0, 0.18, 0.37, 0.23, shell)
  box(0, -0.91, 0, 0.96, 0.105, 0.63, trim)
  const rim = (a, r) => [r * Math.cos(a), 0.12 + r * Math.sin(a), 0]
  for (let i = 0; i < 17; i++) {
    const a = (i / 17) * Math.PI + 0.4,
      b = a + Math.PI / 17
    quad(rim(a, 0.857), rim(a, 0.921), rim(b, 0.921), rim(b, 0.857), shell)
  }
  // File folder with tab and paper.
  shapes.push((mesh = []))
  box(0, 0, -0.18, 1.87, 1.26, 0.14, trim)
  box(-0.51, 0.7, -0.18, 0.85, 0.2, 0.14, trim)
  box(0, 0.08, 0.008, 1.68, 1.01, 0.08, light)
  box(0, -0.15, 0.216, 1.95, 1.09, 0.18, blue)
  box(-0.4, 0.136, 0.312, 0.77, 0.13, 0.02, mist)
  return shapes
}
export function oldSigns(THREE, layout) {
  const models = silhouettes(),
    width = Math.max(...models.map((m) => m.length)) * 2
  const pixels = new Float32Array(width * models.length * 4)
  models.forEach((shape, i) => pixels.set(shape.flat(), width * i * 4))
  const atlas = new THREE.DataTexture(
    pixels,
    width,
    models.length,
    THREE.RGBAFormat,
    THREE.FloatType,
  )
  atlas.needsUpdate = true
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((width / 2) * 3), 3))
  geometry.setAttribute(
    'spot',
    new THREE.InstancedBufferAttribute(
      new Float32Array(layout.slots.flatMap((s) => [s.x, s.y, s.z, s.type])),
      4,
    ),
  )
  geometry.setAttribute(
    'turn',
    new THREE.InstancedBufferAttribute(new Float32Array(layout.slots.map((s) => s.turn)), 1),
  )
  geometry.instanceCount = layout.slots.length
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { atlas: { value: atlas }, progress: { value: 1 } },
    vertexShader: `
      uniform sampler2D atlas;
      uniform float progress;
      attribute vec4 spot;
      attribute float turn;
      varying vec3 ink;
      void main(){
        ivec2 addr=ivec2(2*gl_VertexID,int(spot.w));
        vec3 p=texelFetch(atlas,addr,0).xyz;
        ink=texelFetch(atlas,addr+ivec2(1,0),0).rgb;
        float c=cos(turn),s=sin(turn);
        p.xz=mat2(c,s,-s,c)*p.xz;
        p.yz=mat2(.981,-.194,.194,.981)*p.yz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(spot.xyz+p*16.*progress,1.);
      }`,
    fragmentShader: `
      varying vec3 ink;
      void main(){
        gl_FragColor=vec4(pow(ink,vec3(2.2)),1.);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'The Old Web'
  mesh.frustumCulled = false
  return mesh
}
