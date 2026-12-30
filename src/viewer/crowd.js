// Preview of the space with different numbers of users: the example network in five sizes, chosen
// in the view menu. A corner line shows how many nodes are real and how many generated, with
// the same marks as in the space.
import { Ribbons } from './links.js'
import { UNIT } from './base.js'
import { t as trText, number } from './words.js'

const make = (tag, props = {}, ...children) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...children)
    return e
  },
  count = (n) => number(n)
const FEW = 100 // Up to this size every node has a name and a link to each contact.

export class Crowd {
  // on: { state, real(), stars(), docOf(n), find(to), changed(), menu() }
  constructor(space, on) {
    Object.assign(this, {
      space,
      on,
      sizes: [0, 10, 100, 1000, space.all.length],
      web: new Ribbons(),
      key: '',
    })
    this.web.mesh.renderOrder = 4
    space.scene.add(this.web.mesh)
    this.web.k = 0
    const row = document.querySelector('#menu [data-key="example"]')
    this.says = document.querySelector('#count')
    this.choice = make(
      'div',
      { className: 'choice crowd', role: 'group' },
      ...this.sizes.map((n) =>
        make('button', { type: 'button', value: n, onclick: () => this.set(n) }),
      ),
    )
    row.after(this.choice)
    this.line = make(
      'button',
      { type: 'button', id: 'crowd', onclick: () => on.menu() },
      make('span', { className: 'here' }),
      make('span', { className: 'real' }),
      make('span', { className: 'made' }),
    )
    document.querySelector('#tags').after(this.line)
    this.settle(on.state.crowd)
    this.mark()
  }
  get size() {
    return this.on.state.example ? this.space.examples.length : 0
  }
  settle(n) {
    const want = this.sizes.includes(n) && n ? n : this.space.all.length
    this.on.state.crowd = want
    return this.space.populate(want)
  }
  set(n) {
    if (n) this.settle(n)
    this.on.state.example = n > 0
    this.on.changed()
    this.mark()
  }
  mark() {
    // Update texts and buttons.
    const n = this.size,
      real = this.on.real(),
      stars = this.on.stars(),
      [s, a, b] = this.line.children
    s.textContent = stars ? trText('crowd.here', { v0: count(stars) }) : ''
    s.hidden = !stars
    this.choice.setAttribute('aria-label', trText('crowd.howMany'))
    this.line.title = trText('crowd.title')
    for (const x of this.choice.children) {
      x.setAttribute('aria-pressed', +x.value === n)
      x.textContent = +x.value ? count(+x.value) : trText('crowd.nobody')
    }
    this.says.textContent = trText('main.sampleNodes', { v0: count(this.on.state.crowd) })
    a.textContent = real ? trText('crowd.real', { v0: count(real) }) : trText('crowd.noneReal')
    b.textContent = n ? trText('crowd.made', { v0: count(n) }) : ''
    b.hidden = !n
  }
  // Always the same nodes, so names stay stable.
  names() {
    const n = this.size
    return n && n <= FEW ? this.space.examples.slice(0, 24) : []
  }
  weave() {
    // A small network draws the links of all nodes; the bundles of the large one would be empty.
    this.web.clear()
    if (this.size && this.size <= FEW)
      for (const n of this.space.examples)
        for (const c of this.on.docOf(n).children) {
          const m = c.tag === 'link' && this.on.find(c.attrs.to)
          if (!m || m === n) continue
          const way = m.goal.clone().sub(n.goal).normalize(),
            door = (x, k) => x.goal.clone().addScaledVector(way, k * UNIT * x.size * 2.6)
          this.web.add(this.space.way(door(n, 1), door(m, -1), n.goal, m.goal, 72), {
            id: n.key,
            color: n.color,
            width: 0.1,
            px: 0.75,
            bright: 0.42,
          })
        }
    this.web.mesh.visible = this.web.items.length > 0
    if (this.web.items.length) {
      this.web.build()
      this.web.was = -1
    }
  }
  update(dt, time, camera, height) {
    const key = [this.size, this.space.order].join(),
      calm = this.space.T >= 1,
      w = this.web
    if (key !== this.key && (w.k < 0.02 || !w.items.length) && calm) {
      this.key = key
      this.weave()
    }
    if (!w.items.length) return
    const want = key === this.key && calm && this.on.state.links ? this.space.shown : 0
    w.k += (want - w.k) * Math.min(1, dt * 5)
    w.mesh.visible = w.k > 0.01
    // The selected node draws its own links.
    const own = this.on.state.links && this.on.state.selected?.key
    if (w.mesh.visible) {
      if (Math.abs(w.k - (w.was ?? -1)) > 0.004 || own !== w.own) {
        w.light((id) => (id === own ? 0 : w.k))
        w.was = w.k
        w.own = own
      }
      w.update(time, camera, height)
    }
  }
}
