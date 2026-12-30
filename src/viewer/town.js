// Cyber Central within the space: position, office tenants, entry through a gate and cards.
// city.js draws it. It is labelled as part of the program. A node rents an office with
// office="3-042". If two claim one office, the smaller address wins on every computer.
import * as THREE from 'three'
import { t as trText } from './words.js'
import { City, HULL } from './city.js'
import { way, isOpen, RINGS } from './plan.js'
import { VIEWS } from './space.js'
import { visible } from './lang.mjs'
import { WORDS } from './rent.js'
import { Capitals } from './capitals.js'
import { addressOfNode } from './directory.js'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  clamp = THREE.MathUtils.clamp
const virtual = () => trText('town.aVirtualPlaceBuiltInto')
const MOON = (() => {
  const d = VIEWS.earth[0].clone().normalize(),
    right = V(0, 1, 0).cross(d).normalize()
  return d
    .clone()
    .multiplyScalar(1500)
    .addScaledVector(right, 17800)
    .addScaledVector(d.clone().cross(right), 9300)
})() // Beside the earth, placed like a moon.

export class Town {
  // Callbacks in on: { state, nodes(), examples, me(), mine(), choose, travel, visit, say, follow,
  // design, start(what) }
  constructor(scene, space, on) {
    Object.assign(this, {
      space,
      on,
      city: new City(scene, space.geometry, on.stage, on.look),
      was: V(),
      last: null,
      order: space.order,
    })
    this.byId = new Map(this.city.rooms.map((r) => [r.id.toLowerCase(), r]))
    this.at.copy(this.home(space.order))
    if (this.city.square) this.city.square.outlook = (eye, t) => this.outlook(eye, t)
    this.renew()
    this.capitals = new Capitals(scene, this, on)
  }
  get at() {
    return this.city.group.position
  }
  arrived() {
    this.order = this.space.order
    this.from = null
    this.at.copy(this.home(this.order))
  } // A flight started while the space still moves targets the final city position.
  home(order) {
    return order === 'earth' ? MOON : V()
  }
  inside(p) {
    return (this.city.group.visible && p.distanceTo(this.at) < HULL) || this.capitals.inside(p)
  }
  light() {
    this.city.light()
  }

  // Office tenants.
  house() {
    // Offices of the program. Each offers a function, on every computer.
    const [a, b, c] = this.city.program,
      real = this.on.nodes().length,
      go = (name, note, what) => ({ name, note, go: () => this.on.start(what) })
    return [
      {
        id: a,
        name: trText('town.information'),
        color: '#ffb765',
        line: trText('town.whatSHereAndWho'),
        offers: [
          trText('town.hereNow', { v0: '', v1: trText('page.nodes', { count: real }) }).replace(
            / +/g,
            ' ',
          ),
          trText('town.takeATourOfThe'),
          trText('town.flyThroughTheRingsIn'),
          trText('town.earthRightNow'),
        ],
        rows: [
          go(trText('town.tour'), trText('town.oneMinute'), 'tour'),
          go(trText('town.ringFlight'), trText('town.timeTrial'), 'race'),
          go(trText('space.earth'), trText('town.dayAndNightNow'), 'earth'),
        ],
      },
      {
        id: b,
        name: trText('space.workshop'),
        color: '#ff8a4a',
        line: trText('town.buildYourNodeWithYour'),
        offers: [
          trText('town.describeItAndLetYour'),
          trText('town.useReferenceImages'),
          trText('town.watchAndApprove'),
        ],
        rows: [
          go(trText('town.buildWithMyAI'), '', 'ai'),
          go(trText('town.designItMyself'), '', 'look'),
        ],
      },
      {
        id: c,
        name: trText('town.observatory'),
        color: '#7fb8c9',
        line: trText('town.fourWaysToExploreThe'),
        offers: [trText('space.free'), trText('space.address'), 'Domain', trText('space.earth')],
        rows: [
          go(trText('space.free'), trText('town.openNetwork'), 'free'),
          go(trText('space.address'), trText('town.byNetworkConnection'), 'address'),
          go('Domain', trText('town.byDomainEnding'), 'domain'),
          go(trText('space.earth'), trText('town.byCountry'), 'earth'),
        ],
      },
    ].map((t) => ({ ...t, house: true, note: trText('town.partOfTheProgram') }))
  }
  tenant(n, id, more) {
    // The office content is read from the node, so nothing is stored twice.
    const doc = n.own ? visible(n.doc) : (n.doc ?? { attrs: {}, children: [] }),
      of = (tag) =>
        doc.children.filter((c) => c.tag === tag && c.attrs.show !== 'hint' && c.attrs.name),
      web =
        doc.children.map((c) => c.attrs.to).find((t) => /^https:/.test(t ?? '')) ??
        (doc.attrs.domain?.includes('.') ? 'https://' + doc.attrs.domain : null)
    let host = null
    try {
      host = web && new URL(web).host
    } catch {}
    return {
      id,
      node: n,
      name: n.name,
      color: n.color,
      line: doc.attrs.line,
      offers: of('service').map((c) => c.attrs.name),
      web: host,
      href: host && web,
      services: of('service'),
      ...more,
    }
  }
  renew() {
    const taken = new Map()
    for (const t of this.house()) taken.set(t.id, t)
    for (const n of [...this.on.nodes()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const id = n.doc?.attrs.office
      if (id && this.byId.has(id.toLowerCase()) && !taken.has(id)) taken.set(id, this.tenant(n, id))
    }
    const rented = [...taken.values()].filter((t) => !t.house).map((t) => t.id)
    this.offers = (id) => isOpen(id, rented) // No example tenants. Dark offices are not open yet.
    const list = [...taken.values()],
      stamp = JSON.stringify(list.map((t) => [t.id, t.name, t.color, t.line, t.offers, t.web]))
    this.rented = list.filter((t) => !t.house).length
    if (stamp !== this.stamp) {
      this.stamp = stamp
      this.city.fill(list, this.offers)
    }
    this.city.square?.tell({
      here: this.on.nodes().length,
      free: this.city.rooms.filter((r) => this.offers(r.id) && !r.tenant).length,
      shown: this.presences(list),
    })
  }
  // Entries on the square's frames: only existing nodes, the own node first, then other tenants.
  presences(list) {
    const shop = this.city.program[1],
      mine = this.on.mine(),
      guest = (n) => ({
        name: n.name,
        line: (n.own ? visible(n.doc) : n.doc)?.attrs?.line ?? '',
        at: addressOfNode(n),
        go: () => this.on.visit(n),
      })
    return [
      {
        get name() {
          return trText('space.workshop')
        },
        get line() {
          return trText('central.buildNote')
        },
        at: 'cyber://central/' + shop.toLowerCase(),
        go: () => this.go(this.byId.get(shop.toLowerCase())),
      },
      {
        name: 'The Old Web',
        get line() {
          return trText('central.domainNote')
        },
        at: '',
        go: () => this.gate({ what: 'domain' }),
      },
      {
        name: 'Cyber Central',
        get line() {
          return trText('central.whatNote')
        },
        at: 'cyber://central',
        go: () => this.on.choose(this.main()),
      },
      ...[
        ...(mine?.name ? [mine] : []),
        ...list.filter((t) => t.node && t.node !== mine && !t.node.example).map((t) => t.node),
      ].map(guest),
    ]
  }
  // The square. Gates lead to program features. The wall window shows the current space order.
  // openSpace(id) comes from the spaces beside the earth. Without it, the current order opens.
  gate(g) {
    if (!this.on.free()) return // Not during a race or a shared flight.
    this.on.passage(
      g.what === 'square'
        ? 'Cyber Central'
        : g.what === 'net'
          ? trText('central.net')
          : this.tipOf(g).split(' · ')[0],
    )
    const open = this.on.openSpace ?? globalThis.viewer?.openSpace,
      id = { earth: 'earth', domain: 'web' }[g.what]
    if (id && typeof open === 'function') return open.call(this.on, id)
    const n = g.what === 'mine' && this.on.mine()
    if (n) this.on.visit(n)
    else this.on.start(g.what === 'mine' ? 'net' : g.what)
    this.on.hurry()
    if (n || g.what !== 'mine') return
    this.on.choose({
      kind: 'spot',
      name: trText('central.mine'),
      facts: () => [trText('central.noNode')],
    })
  }
  walkIn() {
    // From a ring gate along the avenue to the square.
    const v = this.on.eye().clone().sub(this.at),
      a = [...this.city.gates].sort((x, y) => y.dot(v) - x.dot(v))[0]
    const on = (r, y) => a.clone().multiplyScalar(r).setY(y).add(this.at)
    this.on.travel(on(1000, 120), on(0, 90), [on(1700, 95)])
  }
  tipOf(g) {
    const [name, note] = {
      earth: [trText('central.earth'), trText('central.earthNote')],
      domain: ['The Old Web', trText('central.domainNote')],
      address: [trText('central.address'), trText('central.addressNote')],
      mine: [trText('central.mine'), trText('central.mineNote')],
    }[g.what]
    return `${name} · ${note}`
  }
  outlook(eye, t) {
    // A slow flight past the largest clusters, or around the earth.
    const s = this.space
    if (s.T < 1) return false
    if (s.order === 'earth') {
      const a = t * 0.02
      eye.position.set(Math.sin(a) * 17500, 5200 + 2600 * Math.sin(t * 0.013), Math.cos(a) * 17500)
      eye.lookAt(0, 0, 0)
      return true
    }
    const all = [...(s.clusters[s.order]?.values() ?? [])]
      .filter((c) => c.at && c.r > 0 && c.at.distanceTo(this.at) > HULL * 2.2)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 9)
    if (all.length < 3) return false
    const key = s.order + all.length + (all[0].id ?? '')
    if (this.pathKey !== key) {
      this.pathKey = key
      const left = [...all],
        line = [left.shift()]
      while (left.length)
        line.push(
          left.splice(
            left.reduce(
              (b, c, i) =>
                c.at.distanceTo(line.at(-1).at) < left[b].at.distanceTo(line.at(-1).at) ? i : b,
              0,
            ),
            1,
          )[0],
        )
      this.path = new THREE.CatmullRomCurve3(
        line.map((c, i) =>
          c.at
            .clone()
            .add(
              V(Math.sin(i * 2.1), 0.45, Math.cos(i * 2.1)).multiplyScalar(
                Math.max(c.r * 1.5, 900),
              ),
            ),
        ),
        true,
        'centripetal',
      )
      this.aim = new THREE.CatmullRomCurve3(
        line.map((c) => c.at.clone()),
        true,
        'centripetal',
      )
      this.path.arcLengthDivisions = 300
    }
    const u = (t / 210) % 1
    this.path.getPointAt(u, eye.position)
    eye.lookAt(this.aim.getPoint((this.path.getUtoTmapping(u) + 0.05) % 1))
    return true
  }
  mineAt() {
    const id = this.on.mine()?.doc?.attrs.office
    return id && this.byId.get(id.toLowerCase())?.tenant?.node === this.on.mine()
      ? this.byId.get(id.toLowerCase())
      : null
  }

  // Cards.
  main() {
    const open = this.city.rooms.filter((r) => this.offers(r.id)),
      free = open.filter((r) => !r.tenant).length,
      own = this.mineAt()
    return {
      kind: 'city',
      path: 'central',
      name: 'Cyber Central',
      facts: () => [
        virtual(),
        open.length > RINGS[0].length
          ? trText('town.placesFree', { v0: free, v1: open.length })
          : WORDS.ring(free, open.length),
        ...(this.rented ? [trText('town.placesTaken', { v0: this.rented })] : []),
      ],
      rows: () => [
        trText('town.hereYouLlFind'),
        ...this.city.program.map((id) => {
          const r = this.byId.get(id.toLowerCase())
          return { name: r.tenant?.name ?? id, note: id, go: () => this.go(r) }
        }),
        ...(own
          ? [
              {
                name: own.tenant.name,
                note: trText('town.yourOffice') + own.id,
                go: () => this.go(own),
              },
            ]
          : []),
      ],
      actions: () => [
        { name: trText('town.throughTheGate'), go: () => this.enter() },
        { name: trText('town.outside'), go: () => this.visit() },
        ...(free ? [{ name: trText('town.freePlace'), go: () => this.go(this.free()) }] : []),
      ],
    }
  }
  card(r) {
    const t = r.tenant,
      mine = this.on.mine(),
      near = () => this.within === r || this.city.middle(r).distanceTo(this.on.eye()) < 90,
      base = { kind: 'office', room: r, path: 'central/' + r.id.toLowerCase() }
    if (!t && !r.offer)
      return {
        ...base,
        name: trText('town.office') + r.id,
        facts: () => [WORDS.closed + '.', virtual()],
        actions: () => (near() ? [] : [{ name: trText('main.flyThere'), go: () => this.go(r) }]),
      }
    if (!t)
      return {
        ...base,
        name: trText('town.office') + r.id,
        facts: () => [
          trText('town.vacant') + virtual(),
          ...(r.hall ? [`${WORDS.part(r.hall.rooms.length)}. ${WORDS.hallNote}`] : []),
        ],
        actions: () => [
          ...(mine
            ? [
                {
                  name: mine.doc?.attrs.office
                    ? trText('town.moveHere')
                    : trText('town.takeThisOffice'),
                  main: true,
                  go: () => this.take(r),
                },
              ]
            : []),
          ...(near() ? [] : [{ name: trText('main.flyThere'), go: () => this.go(r) }]),
        ],
      }
    const own = t.node && t.node === mine,
      live = own && this.on.design()?.me.online && !this.on.design().dirty
    return {
      ...base,
      name: t.name,
      facts: () =>
        [
          t.line,
          t.house
            ? trText('town.officePartOfTheProgram', { v0: r.id })
            : t.example
              ? trText('town.officeFictionalTenantFromThe', { v0: r.id })
              : own
                ? trText('town.yourOffice1315', {
                    v0: r.id,
                    v1: trText(live ? 'town.visibleToOthers' : 'town.onlyYouCanSeeIt'),
                  })
                : trText('town.officeTenantHereNow', { v0: r.id }),
        ].filter(Boolean),
      rows: () => [
        ...(t.rows?.length ? [trText('program.next'), ...t.rows] : []),
        ...(t.href
          ? [trText('town.website'), { name: t.web, note: trText('town.open'), href: t.href }]
          : []),
        ...(t.services?.length
          ? [
              trText('main.offers'),
              ...t.services.map((c) => ({
                name: c.attrs.name,
                note: c.attrs.to?.startsWith('cyber:') ? trText('main.flyThere766') : '',
                go: c.attrs.to?.startsWith('cyber:')
                  ? () => this.on.follow(t.node, c.attrs.to)
                  : undefined,
              })),
            ]
          : []),
      ],
      actions: () => [
        ...(own && !live
          ? [
              {
                name: trText('town.showToOthers'),
                main: true,
                go: () =>
                  this.on
                    .design()
                    .save(true)
                    .then((ok) => ok && this.on.choose(this.card(r))),
              },
            ]
          : []),
        ...(near() ? [] : [{ name: trText('town.enter'), go: () => this.go(r) }]),
        ...(t.node ? [{ name: trText('town.visitNode'), go: () => this.on.visit(t.node) }] : []),
        ...(own ? [{ name: trText('town.giveUpOffice'), go: () => this.leave(r) }] : []),
      ],
    }
  }
  take(r) {
    // Set it in the draft of the own node. Others see it once the owner publishes the draft.
    const d = this.on.design()
    d.doc.attrs.office = r.id
    d.change(true)
    this.renew()
    this.on.choose(this.card(r))
    this.on.say(trText('town.officeReserved', { v0: r.id }))
  }
  leave(r) {
    const d = this.on.design()
    delete d.doc.attrs.office
    d.change(true)
    this.renew()
    this.on.choose(this.card(r))
    this.on.say(
      trText('town.officeIsVacantAgain', {
        v0: r.id,
        v1: d.me.online ? trText('town.visibleToOthersAfterShow') : '',
      }),
    )
  }
  free() {
    const p = this.on.eye().clone().sub(this.at),
      list = this.city.rooms.filter((r) => r.offer)
    return list.sort((a, b) => a.front.distanceTo(p) - b.front.distanceTo(p))[0]
  }

  // Route from outside through the nearest gate, an avenue and the ring street to the office
  // (plan.js).
  way(from, r) {
    return way(from.clone().sub(this.at), r).map((v) => v.add(this.at))
  }
  go(r, push = true) {
    // Fly to the front of the window below the sign, then inside.
    if (!r) return
    this.arrived()
    const eye = this.on.eye(),
      near = this.city.middle(r).distanceTo(eye) < 260,
      open = r.tenant || r.hall
    this.within = near && open ? r : null
    this.on.choose(this.card(r), push)
    this.within = null
    if (near && open)
      return this.on.travel(
        this.city.before(r, -26).add(V(0, 4, 0)),
        this.city
          .middle(r)
          .addScaledVector(r.normal, -60)
          .add(V(0, 0, 0)),
        [],
      )
    this.on.travel(
      this.city.before(r, 112).add(V(0, 8, 0)),
      this.city.middle(r).add(V(0, 5, 0)),
      near ? [] : this.way(eye, r),
    )
  }
  travelIn(to, target) {
    // Flight into a street from any position, along the same routes that lead to offices.
    const p = to.clone().sub(this.at),
      r = [...this.city.rooms].sort(
        (a, b) => a.front.distanceToSquared(p) - b.front.distanceToSquared(p),
      )[0],
      eye = this.on.eye()
    this.on.travel(to, target, eye.distanceTo(to) < 200 ? [] : this.way(eye, r))
  }
  visit(push = true) {
    this.arrived()
    this.on.choose(this.main(), push)
    const d = this.on.eye().clone().sub(this.at).setY(0),
      dir = (d.length() > 1 ? d.normalize() : V(0, 0, 1)).add(V(0, 0.36, 0)).normalize()
    this.on.travel(
      this.at.clone().addScaledVector(dir, this.on.frame(HULL) * 0.92),
      this.at.clone(),
    )
  }
  enter(push = true) {
    this.arrived()
    this.on.choose(this.main(), push)
    const p = this.on.eye().clone().sub(this.at),
      a = [...this.city.gates].sort((x, y) => y.dot(p) - x.dot(p))[0]
    const on = (r, y) => a.clone().multiplyScalar(r).setY(y).add(this.at)
    this.on.travel(
      on(1000, 120),
      on(0, 90),
      p.length() < HULL ? [] : [on(HULL * 1.35, 130), on(HULL * 0.9, 110), on(1700, 95)],
    )
    this.on.hurry()
  }
  open(id, push) {
    const r = id && this.byId.get(id.toLowerCase())
    return r ? this.go(r, push) : this.visit(push)
  }

  // Picking along a line of sight: an office, or from outside the whole city.
  pick(ray) {
    const c = this.capitals.pick(ray)
    if (c || !this.city.group.visible) return c
    const o = ray.origin.distanceTo(this.at),
      here = this.on.state.place,
      h = o < HULL * 2.2 ? this.city.pick(ray) : null,
      w = o < HULL ? this.city.square?.pick(ray, this.at) : null
    if (w && !(h && h.at < w.at))
      return w.gate
        ? {
            place: { path: here?.path },
            go: () => this.gate(w.gate),
            distance: w.at,
            room: w,
            tip: this.tipOf(w.gate),
          }
        : {
            place: here ?? this.main(),
            go: w.intro?.go ?? (() => {}),
            distance: w.at,
            room: w.free || w.closed || w.intro ? w : null,
            tip: w.closed
              ? `${w.closed} · ${trText('central.closed')}`
              : w.intro
                ? w.intro.name + (w.intro.at ? ' · ' + w.intro.at : '')
                : w.free
                  ? trText('central.free')
                  : '',
          }
    if (o < HULL * 2.2) {
      if (h)
        return {
          place: this.card(h.room),
          distance: h.at,
          room: h.room,
          tip: h.room.tenant
            ? `${h.room.tenant.name} · ${h.room.id}`
            : h.room.offer
              ? trText('main.vacant', { v0: h.room.id })
              : `${WORDS.closed} · ${h.room.id}`,
        }
    }
    if (o < HULL) return null
    const p = ray.intersectSphere(new THREE.Sphere(this.at, HULL * 0.96), V())
    return p ? { place: this.main(), distance: p.distanceTo(ray.origin) } : null
  }
  covers(eye, at) {
    // True if a city lies between the eye and the position, so that its name is hidden.
    const list = []
    if (this.city.group.visible) list.push(this.at)
    if (this.capitals.shown) list.push(this.capitals.now.at)
    const v = at.clone().sub(eye),
      len = v.length()
    v.divideScalar(len || 1)
    return list.some((c) => {
      const o = c.clone().sub(eye),
        t = o.dot(v)
      return t > 0 && t < len && at.distanceTo(c) > HULL && o.addScaledVector(v, -t).length() < HULL
    })
  }
  reach(p) {
    return Math.min(this.city.group.visible ? this.city.reach(p) : 1e9, this.capitals.reach(p))
  }
  hold(p) {
    if (this.was.distanceToSquared(p) > 6e5) return void this.was.copy(p)
    if (this.city.group.visible) {
      const g = this.city.square?.through(this.was.clone().sub(this.at), p.clone().sub(this.at))
      if (g) {
        this.was.copy(p)
        return void this.gate(g)
      }
      this.city.hold(this.was, p)
    }
    this.capitals.hold(this.was, p)
    this.was.copy(p)
  } // Walls apply only to manual flight. A much longer step in one frame is a jump.
  sights() {
    return [...this.capitals.sights(), ...(this.city.group.visible ? this.central() : [])]
  }
  central() {
    return [
      {
        id: 'central',
        name: 'Cyber Central',
        at: this.at,
        r: HULL,
        town: true,
        go: () => this.visit(),
      },
    ]
  }
  update(dt, clock, camera, T, order) {
    if (order !== this.order) {
      this.from = this.at.clone()
      this.order = order
    }
    const goal = this.home(order)
    if (this.from && T < 1) {
      const t = clamp(T, 0, 1)
      this.at.copy(this.from).lerp(goal, t * t * (3 - 2 * t))
    } else {
      this.at.copy(goal)
      this.from = null
    }
    this.city.group.visible = !this.capitals.hides
    this.city.T = T
    if (this.city.group.visible) this.city.update(dt, clock, camera)
    this.capitals.update(dt, clock, camera)
  }
}
