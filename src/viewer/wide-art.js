// Paintings of the three skies without an edge: open sea, sea of stars, above a planet.
// Drawn once into the room cube (backdrop.js). Ground and land read the same air colour and the
// same cube, so no border shows where they end.
export const SUN = {
  sea: [-1.9, 0.03, -1],
  stars: [0.75, 0.05, -1],
  planet: [-0.62, -0.225, -1],
}
export const NOISE = `
  float h3(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float n3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    vec2 o = vec2(0., 1.);
    return mix(
      mix(mix(h3(i), h3(i + o.yxx), f.x), mix(h3(i + o.xyx), h3(i + o.yyx), f.x), f.y),
      mix(mix(h3(i + o.xxy), h3(i + o.yxy), f.x), mix(h3(i + o.xyy), h3(i + o.yyy), f.x), f.y),
      f.z);
  }
  // A uniform ceiling keeps the driver from inlining every octave at
  // every call site. The octave counts of the painting are unchanged.
  uniform int octaves;
  float fbm(vec3 p, int o) {
    float s = 0., a = .5;
    for (int i = 0; i < min(o, octaves); i++) {
      s += a * n3(p);
      p = p * 2.03 + vec3(7.1, 3.7, 5.3);
      a *= .5;
    }
    // Two octaves and the mean of the rest for the rough picture.
    return octaves == 2 ? s + .125 : s;
  }
`
// Colour of the air at the horizon.
export const AIR = `
  uniform vec3 sun;
  vec3 air(vec3 n) {
    float s = max(0., dot(normalize(vec3(n.x, 0., n.z)), normalize(vec3(sun.x, 0., sun.z))));
    #if KIND == 4
      return mix(vec3(.030, .115, .175), vec3(.22, .42, .50), pow(s, 3.))
        + vec3(.40, .25, .12) * pow(s, 20.);
    #elif KIND == 5
      return mix(vec3(.010, .050, .088), vec3(.050, .175, .235), pow(s, 2.));
    #else
      return vec3(.004, .014, .030);
    #endif
  }
`
const SEA = `
  // Thin high cloud, laid flat over the world: it narrows towards the horizon.
  vec3 veil(vec3 n, vec3 A, vec3 col, float c) {
    float y = n.y, up = max(0., y);
    if (y < .004) return col;
    vec2 p = n.xz / (y + .012);
    float k = fbm(vec3(p * vec2(.16, .42) + 4., 1.), 6);
    float w = smoothstep(.47, .80, k) * exp(-length(p) * .020) * smoothstep(.0, .03, y);
    float glow = clamp(exp(-up * 5.) * (.45 + .8 * pow(max(0., c), 3.)), 0., 1.);
    return mix(col, mix(vec3(.018, .060, .095), A * 1.15 + vec3(.05), glow), w * .8);
  }
  // Curtains of light, then hills so low that they must be very far.
  vec3 coast(vec3 n, vec3 A, vec3 col) {
    float y = n.y, a = atan(-n.x, -n.z) + .25;
    for (int j = 0; j < 3; j++) {
      float g = float(j);
      float b = .085 + .075 * g + .045 * sin(a * 2.3 + g * 2.1)
        + .05 * (fbm(vec3(a * 1.7 + g * 5., g, 0.), 3) - .5);
      float ray = .35 + .95 * pow(n3(vec3(a * 34. + g * 9., g, 0.)), 2.)
        + .5 * n3(vec3(a * 110., g, 4.));
      float body = smoothstep(b - .045, b + .040, y) * exp(-max(0., y - b) * (6. - g * 1.1));
      float where = smoothstep(.38, .70, n3(vec3(a * 1.3 + g * 3. + 2., g, 8.)));
      vec3 tint = mix(vec3(.035, .30, .27), vec3(.05, .14, .34), clamp((y - b) * 3.4, 0., 1.));
      col += tint * body * ray * where * (.52 - .11 * g);
    }
    for (int j = 0; j < 3; j++) {
      float g = float(j), wide = 5. + g * 3.;
      float rise = fbm(vec3(cos(a) * wide + g * 7., sin(a) * wide, g), 5) * 1.9;
      float h = (.030 - .008 * g) * pow(rise, 2.2) - .002;
      float m = smoothstep(h + .0009, h - .0009, y) * step(0., y + .01);
      vec3 hill = mix(A * (.52 + .10 * g), vec3(.012, .050, .080), .55 - .17 * g);
      col = mix(col, hill, m * smoothstep(-.001, .013, y));
    }
    return col;
  }
`
const GALAXY = `
  // The galaxy seen from inside: one long river of light with dark dust in it.
  vec3 galaxy(vec3 n, vec3 G, vec3 core, float clear) {
    float g = dot(n, G), along = pow(max(0., dot(n, core)) * .5 + .5, 3.);
    float wob = (fbm(n * 2.4 + 5., 4) - .5) * .22;
    float b0 = exp(-pow((g + wob) * 3.6, 2.)), b1 = exp(-pow((g + wob * .8) * 9., 2.));
    float gas = fbm(n * 5. + vec3(fbm(n * 3., 4) * 1.6), 7);
    float dust = smoothstep(.44, .66, fbm(n * 6.5 + 11., 7)) * exp(-pow((g + wob * .8) * 7., 2.));
    vec3 col = mix(vec3(.030, .085, .150), vec3(.13, .29, .37), b1 * along)
      * b0 * (.25 + 1.5 * pow(gas, 1.7)) * (.35 + 1.5 * along) * (1. - .82 * dust);
    vec3 q = n * 620., i = floor(q), f = fract(q) - .5;
    col += vec3(.62, .85, 1.) * step(.985 - .050 * b0, h3(i + 4.))
      * smoothstep(.5, .0, length(f)) * (.05 + .55 * pow(h3(i + 6.), 5.)) * (1. - .7 * dust);
    q = n * 62.; i = floor(q); f = fract(q) - .5;
    col += vec3(.80, .94, 1.) * step(.9955, h3(i + 14.))
      * (exp(-dot(f, f) * 900.) * 2.2 + exp(-dot(f, f) * 70.) * .10);
    return col * clear;
  }
`
const RINGED = `
  // A great world with rings: whatever is this big must be far away.
  vec3 ringed(vec3 n, vec3 A, vec3 col) {
    vec3 C = normalize(vec3(-.66, .215, -1.)), up = normalize(vec3(.34, .90, .27));
    vec3 L = normalize(vec3(.86, .34, .38));
    float r = .205, cd = dot(n, C), h2 = r * r - (1. - cd * cd);
    float tb = h2 > 0. ? cd - sqrt(h2) : 1e3, mist = smoothstep(-.005, .20, n.y);
    vec3 halo = vec3(.05, .16, .21) * .5 * mist;
    if (cd > 0. && h2 > 0.) {
      vec3 N = (n * tb - C) / r;
      float la = dot(N, up), band = fbm(vec3(la * 9. + fbm(N * 3., 4) * .7, 1., 2.), 5);
      float fine = fbm(vec3(la * 42., 3., N.x * .8), 3), li = smoothstep(-.16, .95, dot(N, L));
      float shade = 1. - .55 * smoothstep(.03, .0, abs(la - .17 + .05 * N.x));
      vec3 c = mix(vec3(.060, .180, .250), vec3(.34, .52, .58),
        clamp(band * .95 + fine * .30 - .18, 0., 1.)) * li * shade;
      c += vec3(.08, .26, .34) * pow(1. - max(0., dot(N, -n)), 3.5) * (.10 + li);
      col = mix(col + halo, mix(A, c + A * .10, mist), smoothstep(0., .0035, h2));
    } else if (cd > 0.) col += halo * exp(-(sqrt(max(0., 1. - cd * cd)) - r) * 34.);
    float t = dot(C, up) / dot(n, up);
    vec3 p = n * t - C;
    float rr = length(p) / r;
    if (t > 0. && t < tb && rr > 1.28 && rr < 2.35) {
      float den = smoothstep(1.28, 1.38, rr) * smoothstep(2.35, 2.24, rr)
        * (.25 + .75 * n3(vec3(rr * 34., 1., 1.))) * (.6 + .4 * n3(vec3(rr * 150., 2., 1.)))
        * (.45 + .75 * n3(vec3(rr * 9., 5., 1.))) * (1. - .92 * smoothstep(.035, .0, abs(rr - 1.93)));
      float lit = dot(p, L) < 0. ? smoothstep(.94, 1.05, length(cross(p, L)) / r) : 1.;
      col = mix(col, vec3(.40, .60, .66) * (.07 + .93 * lit) * .85, clamp(den * 1.05, 0., .94) * mist);
    }
    return col;
  }
`
const BELOW = `
  // The planet below: so large that only its edge fits into the picture.
  vec3 below(vec3 n, vec3 S, vec3 col) {
    float H = 1.030, b = H * n.y, d = b * b - H * H + 1., low = sqrt(max(0., H * H - b * b));
    float day = max(0., dot(normalize(vec3(n.x, 0., n.z)), normalize(vec3(S.x, 0., S.z))));
    vec3 glow = mix(vec3(.030, .17, .32), vec3(.20, .54, .72), pow(day, 4.))
      * (.45 + .95 * pow(day, 8.));
    if (d <= 0. || b >= 0.) {
      float h = b < 0. ? low - 1. : H - 1.;
      return col + glow * (1.25 * exp(-h * 260.) + .32 * exp(-h * 70.));
    }
    vec3 N = normalize(vec3(0., H, 0.) + n * (-b - sqrt(d))), p = N * 21.;
    float warp = fbm(p * .8, 4), lit = smoothstep(-.42, .10, dot(N, S));
    float cloud = smoothstep(.50, .80, fbm(p + vec3(warp * 2.6, 0., warp * 1.7), 8));
    float wisps = smoothstep(.5, .75, fbm(p * 3.3 + warp * 2., 6));
    vec3 c = mix(
      vec3(.0025, .012, .026) + vec3(.010, .060, .095) * lit,
      mix(vec3(.010, .032, .060), vec3(.25, .45, .55), lit),
      clamp(cloud * .80 + wisps * cloud * .35 + wisps * .12, 0., 1.) * (.35 + .65 * lit));
    c += vec3(.55, .75, .80) * pow(max(0., dot(reflect(n, N), S)), 26.) * (1. - cloud * .8) * .55;
    float edge = 1. - max(0., dot(N, -n));
    return mix(c, glow * .8, clamp(pow(edge, 11.) * 1.05, 0., 1.)) + glow * .75 * pow(edge, 40.);
  }
`
export const paintWide = `
  varying vec2 tile;
  uniform int face;
  vec3 direction(vec2 p) {
    if (face == 0) return vec3(1., -p.y, -p.x);
    if (face == 1) return vec3(-1., -p.y, p.x);
    if (face == 2) return vec3(p.x, 1., p.y);
    if (face == 3) return vec3(p.x, -1., -p.y);
    if (face == 4) return vec3(p.x, -p.y, 1.);
    return vec3(-p.x, -p.y, -1.);
  }
  ${NOISE}${AIR}
  #if KIND == 4
  ${SEA}
  #else
  ${GALAXY}
  #endif
  #if KIND == 5
  ${RINGED}
  #elif KIND == 6
  ${BELOW}
  #endif
  void main() {
    vec3 n = normalize(direction(tile)), S = normalize(sun), A = air(n), col;
    float y = n.y, up = max(0., y), c = max(0., dot(n, S));
    #if KIND == 4
      col = mix(mix(A, vec3(.010, .060, .110), smoothstep(0., .20, up)),
        vec3(.004, .016, .040), smoothstep(.12, .75, up));
      col = mix(col, A, smoothstep(.0, -.04, y));
      vec3 q = n * 330., i = floor(q);
      col += vec3(.80, .92, 1.) * step(.9925, h3(i + 2.)) * smoothstep(.36, 0., length(fract(q) - .5))
        * (.10 + 1.5 * pow(h3(i + 9.), 9.)) * smoothstep(.05, .4, up);
      col = coast(n, A, veil(n, A, col, c));
      col += vec3(1., .86, .66) * (smoothstep(.99965, .99985, c) * 2.4 + .4 * pow(c, 1200.)
        + .10 * pow(c, 60.)) * smoothstep(-.004, .004, y);
    #elif KIND == 5
      col = mix(mix(A, vec3(.004, .020, .045), smoothstep(0., .16, up)),
        vec3(.0012, .005, .016), smoothstep(.08, .55, up));
      col = mix(col, A, smoothstep(.0, -.04, y));
      col += galaxy(n, normalize(vec3(.62, .60, .50)), normalize(vec3(.34, .46, -.86)),
        smoothstep(.0, .14, y));
      col = ringed(n, A, col) + vec3(.030, .060, .068) * pow(c, 18.);
    #else
      col = vec3(.0010, .0035, .010)
        + galaxy(n, normalize(vec3(-.50, .66, .56)), normalize(vec3(.42, .52, -.74)), 1.);
      col = below(n, S, col);
      col += vec3(.95, .97, 1.) * (6. * smoothstep(.99994, .99998, c) + .9 * pow(c, 5000.)
        + .16 * pow(c, 260.) + .022 * pow(c, 24.));
    #endif
    // Eight bits are enough because the root spends them on the dark and noise hides the steps.
    float grain = h3(vec3(gl_FragCoord.xy, float(face) * 17.)) - .5;
    gl_FragColor = vec4(sqrt(clamp(col * .5, 0., 1.)) + grain / 255., 1.);
  }
`
