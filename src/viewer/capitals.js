// Virtual capitals: one per country, one at a time. During the flight a sphere of clouds grows out
// of the country while the city is built step by step inside it (capital.js). Leaving closes the
// clouds and disposes the city. Cyber Central is hidden meanwhile, because both share the light
// maps.
import * as THREE from 'three'
import { V } from './base.js'
import { HULL } from './plan.js'
import { Capital } from './capital.js'
import { t as trText, locale, country } from './words.js'

const clamp = THREE.MathUtils.clamp,
  ease = (t) => t * t * (3 - 2 * t),
  GLOBE = 12000,
  STEP = 5
// Names of the capitals in German; every other language takes the English ones. Where the capital is disputed, moving or split between towns, there
// is no entry and the gate shows the country.
const names = (text) => Object.fromEntries(text.split('|').map((s) => [s.slice(0, 2), s.slice(3)]))
const NAMES = names(
  `de Berlin|at Wien|ch Bern|li Vaduz|fr Paris|it Rom|es Madrid|pt Lissabon|gb London|ie Dublin|nl Amsterdam|be Brüssel|lu Luxemburg|dk Kopenhagen|se Stockholm|no Oslo|fi Helsinki|is Reykjavík|pl Warschau|cz Prag|sk Bratislava|hu Budapest|ro Bukarest|bg Sofia|gr Athen|hr Zagreb|si Ljubljana|rs Belgrad|ba Sarajevo|me Podgorica|mk Skopje|al Tirana|ee Tallinn|lv Riga|lt Vilnius|ua Kiew|by Minsk|md Chișinău|ru Moskau|tr Ankara|mt Valletta|cy Nikosia|mc Monaco|ad Andorra la Vella|sm San Marino|ge Tiflis|am Eriwan|az Baku|us Washington|ca Ottawa|mx Mexiko-Stadt|cu Havanna|gt Guatemala-Stadt|hn Tegucigalpa|sv San Salvador|ni Managua|cr San José|pa Panama-Stadt|do Santo Domingo|ht Port-au-Prince|jm Kingston|bs Nassau|br Brasília|ar Buenos Aires|cl Santiago de Chile|pe Lima|co Bogotá|ve Caracas|ec Quito|uy Montevideo|py Asunción|jp Tokio|cn Peking|kr Seoul|kp Pjöngjang|mn Ulaanbaatar|in Neu-Delhi|pk Islamabad|bd Dhaka|np Kathmandu|bt Thimphu|th Bangkok|vn Hanoi|la Vientiane|kh Phnom Penh|my Kuala Lumpur|sg Singapur|ph Manila|au Canberra|nz Wellington|fj Suva|eg Kairo|ma Rabat|dz Algier|tn Tunis|ly Tripolis|sd Khartum|et Addis Abeba|ke Nairobi|tz Dodoma|ug Kampala|rw Kigali|gh Accra|ng Abuja|sn Dakar|ml Bamako|cd Kinshasa|cg Brazzaville|ao Luanda|zm Lusaka|zw Harare|mz Maputo|na Windhoek|bw Gaborone|mg Antananarivo|ir Teheran|iq Bagdad|sa Riad|ae Abu Dhabi|qa Doha|kw Kuwait-Stadt|om Maskat|jo Amman|lb Beirut|sy Damaskus|kz Astana|uz Taschkent|tm Aschgabat|kg Bischkek|tj Duschanbe|af Kabul|gl Nuuk`,
)
const ENGLISH = {
  ...NAMES,
  ...names(
    'at Vienna|it Rome|pt Lisbon|be Brussels|lu Luxembourg|dk Copenhagen|pl Warsaw|cz Prague|ro Bucharest|gr Athens|rs Belgrade|ua Kyiv|ru Moscow|cy Nicosia|ge Tbilisi|am Yerevan|us Washington, D.C.|mx Mexico City|cu Havana|gt Guatemala City|pa Panama City|cl Santiago|jp Tokyo|cn Beijing|kp Pyongyang|in New Delhi|sg Singapore|eg Cairo|dz Algiers|ly Tripoli|sd Khartoum|et Addis Ababa|ir Tehran|iq Baghdad|sa Riyadh|kw Kuwait City|om Muscat|sy Damascus|uz Tashkent|tm Ashgabat|kg Bishkek|tj Dushanbe',
  ),
}
const cityName = (code) => (locale === 'de' ? NAMES : ENGLISH)[code]
const FIRST = ['de', 'fr', 'cz']

export class Capitals {
  constructor(scene, town, on) {
    Object.assign(this, { scene, town, on, now: null })
  }
  has(code) {
    return /^[a-z]{2}$/i.test(code)
  }
  name(code, country) {
    return cityName(code.toLowerCase()) ?? country
  }
  hints(typed) {
    // Suggestions for the address field: matches for the typed text, otherwise three defaults.
    const land = country,
      list = typed
        ? Object.keys(NAMES).filter(
            (c) =>
              cityName(c).toLowerCase().startsWith(typed) ||
              land(c).toLowerCase().startsWith(typed),
          )
        : FIRST
    return list.slice(0, 3).map((c) => ({
      name: cityName(c),
      color: '#9fd8ee',
      note: trText('capital.of', { v0: land(c) }),
      place: () => this.on.open('city', c),
    }))
  }
  get shown() {
    return !!this.now?.city?.group.visible
  }
  // Cyber Central is hidden while a capital uses the light maps.
  get hides() {
    return !!this.now?.alone
  }
  inside(p) {
    return this.shown && p.distanceTo(this.now.at) < HULL
  }
  card(n = this.now) {
    const { city, s } = n
    return {
      kind: 'capital',
      path: 'city/' + n.code,
      name: city.name,
      country: s.country,
      facts: () => [
        trText('capital.of', { v0: s.name }),
        trText('capital.place'),
        `${trText('capital.built')}. ${trText('capital.size', { v0: city.rooms.length, v1: city.plan.levels.length })}`,
      ],
      actions: () => [
        { name: trText('town.throughTheGate'), main: true, go: () => this.back(n) && this.enter() },
        { name: trText('town.outside'), go: () => this.back(n) && this.outside() },
        { name: trText('capital.land'), go: () => this.on.open('land', n.code) },
      ],
    }
  }
  office(r) {
    const n = this.now,
      { city, s } = n
    return {
      kind: 'office',
      path: 'city/' + r.id,
      name: trText('capital.room', { v0: r.id.split('/')[1] }),
      room: r,
      country: s.country,
      facts: () => [trText('capital.empty', { v0: city.name }), trText('capital.place')],
      actions: () => [
        { name: trText('main.flyThere'), go: () => this.back(n) && this.go(r) },
        { name: trText('capital.gate'), go: () => this.back(n) && this.outside() },
      ],
    }
  }
  // A card of a removed city reopens that city.
  back(n) {
    if (this.now === n && !n.closing) return true
    this.on.open('city', n.code)
    return false
  }
  sights() {
    const n = this.now
    return n && !n.closing
      ? [
          {
            id: 'capital',
            name: n.city.name,
            at: n.at,
            r: HULL,
            town: true,
            go: () => this.outside(),
          },
        ]
      : []
  }
  // s: the country as an entry of the earth arrangement: { id, name, at, r, country }.
  visit(s, push = true, room = null) {
    const code = s.id.toLowerCase(),
      arrive = () => {
        const r = room && this.now.city.rooms.find((r) => r.id === code + '/' + room)
        r ? this.go(r, push) : this.outside(push)
      }
    if (this.now?.code === code && !this.now.closing) return arrive()
    if (this.now && this.on.eye().distanceTo(this.now.at) < HULL * 1.6)
      return this.on.dark(() => {
        this.drop()
        this.visit(s, push, room)
      })
    this.drop()
    const up = s.at.clone().normalize(),
      away = V(up.x, 0, up.z)
    if (away.length() < 0.05) away.set(0, 0, 1)
    away.normalize()
    const at = s.at.clone().addScaledVector(up, HULL + Math.max(700, s.r * 1.9) + 1500),
      name = this.name(code, s.name),
      real = !!NAMES[code]
    const city = new Capital(
      this.town.city,
      this.on.stage,
      { code, polygons: s.country.polygons },
      name,
      `${name.toUpperCase()}     ·     ${trText('capital.band')}`,
      `${real ? s.name + '   ·   ' : ''}${trText('capital.built')}`,
      Math.atan2(away.x, away.z),
    )
    city.group.position.copy(at)
    this.scene.add(city.group)
    this.now = {
      code,
      s,
      city,
      at,
      from: s.at.clone(),
      t: 0,
      open: 0,
      seen: false,
      alone: at.distanceTo(this.town.at) < HULL * 2.6,
      pearl: this.pearl(),
    }
    this.scene.add(this.now.pearl)
    arrive()
  }
  // Fly to a point outside, in front of the gate, around the earth and the city rather than through
  // them.
  outside(push = true) {
    const n = this.now,
      d = n.city.axis
        .clone()
        .add(V(0, 0.36, 0))
        .normalize(),
      to = n.at.clone().addScaledVector(d, this.on.frame(HULL) * 0.92)
    this.on.choose(this.card(), push)
    this.fly(to, n.at.clone())
  }
  fly(to, target) {
    const n = this.now,
      eye = this.on.eye().clone(),
      pts = [eye, to],
      walls = [
        [V(), GLOBE + 900],
        [n.at, HULL * 1.3],
      ],
      leave = this.inside(eye),
      on = (r, y) =>
        n.at
          .clone()
          .addScaledVector(n.city.axis, r)
          .add(V(0, y, 0))
    if (leave) {
      const near = eye.clone().sub(n.at).dot(n.city.axis) > HULL * 0.9
      pts.splice(1, 0, ...(near ? [] : [on(900, 130)]), on(HULL * 1.3, 95))
    }
    const first = leave ? pts.length - 2 : 0
    for (let k = 0; k < 8; k++) {
      let more = false
      for (let i = first; i < pts.length - 1 && !more; i++)
        for (const [c, r] of walls) {
          const a = pts[i],
            v = pts[i + 1].clone().sub(a),
            t = clamp(c.clone().sub(a).dot(v) / Math.max(1, v.lengthSq()), 0.08, 0.92),
            p = a.clone().addScaledVector(v, t),
            o = p.sub(c)
          if (o.length() > r || pts.length > 9) continue
          if (o.length() < 1) o.copy(n.city.axis).cross(V(0, 1, 0))
          pts.splice(i + 1, 0, c.clone().addScaledVector(o.normalize(), r * 1.18))
          more = true
          break
        }
      if (!more) break
    }
    const d = pts.reduce((s, p, i) => s + (i ? p.distanceTo(pts[i - 1]) : 0), 0)
    this.on.travel(
      to,
      target,
      pts.slice(1, -1),
      d < 9000 && n.lit ? undefined : clamp(3.6 + d / 9000, 4.2, 7.5),
    )
  }
  enter(push = true) {
    const n = this.now,
      on = (r, y) =>
        n.at
          .clone()
          .addScaledVector(n.city.axis, r)
          .add(V(0, y, 0))
    this.on.choose(this.card(), push)
    this.on.travel(
      on(1500, 250),
      on(0, 40),
      this.inside(this.on.eye()) ? [] : [on(HULL * 1.35, 120), on(HULL * 0.93, 95)],
    )
    this.on.hurry()
  }
  go(r, push = true) {
    const n = this.now,
      c = n.city,
      eye = this.on.eye()
    this.on.choose(this.office(r), push)
    const to = c.before(r, 104).add(V(0, 8, 0))
    this.on.travel(
      to,
      c.middle(r).add(V(0, 5, 0)),
      eye.distanceTo(to) < 200 ? [] : c.way(eye.clone().sub(n.at), r).map((v) => v.add(n.at)),
    )
  }
  pick(ray) {
    if (!this.shown) return null
    const o = ray.origin.distanceTo(this.now.at)
    if (o < HULL * 2.2) {
      const h = this.now.city.pick(ray)
      if (h)
        return {
          place: this.office(h.room),
          distance: h.at,
          room: h.room,
          tip: trText('capital.room', { v0: h.room.id.split('/')[1] }),
          go: () => this.go(h.room),
        }
    }
    if (o < HULL) return null
    const p = ray.intersectSphere(new THREE.Sphere(this.now.at, HULL * 0.96), V())
    return p
      ? { place: this.card(), distance: p.distanceTo(ray.origin), go: () => this.outside() }
      : null
  }
  reach(p) {
    return this.shown ? this.now.city.reach(p) : 1e9
  }
  // Returns true when the step leads through the ring gate; the flight then goes on by itself,
  // inwards along the avenue or outwards to the view of the city.
  hold(was, p) {
    if (!this.shown) return false
    const n = this.now,
      { at, n: axis, r } = n.city.doors[0],
      a = was.clone().sub(n.at).sub(at),
      b = p.clone().sub(n.at).sub(at),
      from = a.dot(axis),
      to = b.dot(axis)
    if (from * to < 0 && a.lerp(b, from / (from - to)).length() < r - 4 && this.town.on.free()) {
      this.town.on.passage(to < 0 ? n.city.name : trText('central.net'))
      if (to < 0) this.enter()
      else this.outside()
      this.on.hurry()
      return true
    }
    n.city.hold(was, p)
    return false
  }
  // A sphere of clouds that hides the city until it is ready.
  pearl() {
    const d = this.town.city.dawn.u,
      o = new THREE.Mesh(
        (this.ball ??= new THREE.SphereGeometry(HULL * 1.004, 96, 64)),
        new THREE.ShaderMaterial({
          transparent: true,
          uniforms: {
            a: { value: 1 },
            time: { value: 0 },
            domeMap: d.domeMap,
            noiseMap: d.noiseMap,
          },
          vertexShader: `
              varying vec3 vP;
              varying vec3 vE;
              void main() {
                vP = normalize(position);
                vE = cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
          fragmentShader: `
            uniform float a;
            uniform float time;
            uniform samplerCube domeMap;
            uniform sampler2D noiseMap;
            varying vec3 vP;
            varying vec3 vE;
            void main() {
              vec3 n = normalize(vP), e = normalize(vE);
              float f = pow(clamp(1.0 - abs(dot(n, e)), 0.0, 1.0), 2.4),
                w = texture2D(noiseMap,
                vec2(atan(n.x, n.z) * 0.6366, n.y * 1.3) + vec2(time * 0.006, 0.0)).r * 0.6
                + texture2D(noiseMap,
                vec2(atan(n.x, n.z) * 1.9099, n.y * 3.1) - vec2(time * 0.011, 0.0)).g * 0.4;
              vec3 c = textureCube(domeMap, reflect(-e, n)).rgb * 0.34
                + textureCube(domeMap, n).rgb * (0.30 + 0.55 * w)
                + textureCube(domeMap, vec3(n.x, 0.3, n.z)).rgb * f * 0.9;
              float open = smoothstep(a * 1.25 - 0.25, a * 1.25, w);
              gl_FragColor =
                vec4(min(c, vec3(3.0)), a > 0.999 ? 1.0 : (1.0 - open) * smoothstep(0.0, 0.25, a));
            }
          `,
        }),
      )
    o.renderOrder = 9
    o.scale.setScalar(0.001)
    return o
  }
  drop() {
    const n = this.now
    if (!n) return
    this.now = null
    n.pearl.removeFromParent()
    n.pearl.material.dispose()
    n.city?.dispose()
    if (n.lit) this.town.light()
  }
  update(dt, time, camera) {
    const n = this.now
    if (!n) return
    const p = n.pearl,
      far = camera.position.distanceTo(n.at),
      still = this.on.still
    p.material.uniforms.time.value = time
    if (n.closing) {
      // Close the clouds, dispose the city, then shrink the sphere back into its country.
      if (n.city) {
        n.open = Math.max(0, n.open - dt / 0.6)
        p.visible = true
        if (!n.open || far < HULL) {
          n.city.dispose()
          n.city = null
          if (n.lit) this.town.light()
          n.alone = false
        }
      } else {
        n.t = Math.max(0, n.t - dt / 1.2)
        if (!n.t) {
          this.now = null
          p.removeFromParent()
          p.material.dispose()
          return
        }
      }
    } else {
      n.t = Math.min(1, n.t + dt / 2.4)
      if (still) n.t = 1
      if (!n.city.ready) n.city.step(still ? 200 : STEP)
      else if (!n.lit) {
        if (n.t === 1) {
          n.alone = true
          n.light ??= n.city.light()
          if (n.light.next().done) {
            n.lit = true
            n.city.group.visible = true
          }
        }
      } else {
        n.open = Math.min(1, n.open + (still ? 1 : dt / 1.3))
        p.visible = n.open < 1
      }
      const near = this.on.frame(HULL) * 1.1
      if (far < near) n.seen = true
      if (n.lit && far > near * 1.45 && (n.seen || !this.on.travelling())) n.closing = true
      // The user has moved to another place.
      if (
        n.lit &&
        far > HULL &&
        !this.on.travelling() &&
        !this.on.state.place?.path.startsWith('city/') &&
        this.on.state.place
      ) {
        n.closing = true
        if (camera.position.distanceTo(n.from) < far) n.from.copy(n.at)
      }
    }
    const t = ease(n.t)
    p.position.copy(n.from).lerp(n.at, t)
    p.scale.setScalar(Math.max(0.001, t))
    p.material.uniforms.a.value = 1 - n.open
    if (n.city && n.lit) n.city.update(dt, time, camera)
  }
}
