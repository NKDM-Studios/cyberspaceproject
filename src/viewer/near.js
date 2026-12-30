// Resolve the place from the user's actual position, never from a search selection. Office
// coordinates are in the city's frame, including on the earth view.
import { loadAvatars } from './wardrobe.js'
import { NEAR } from './live.js'
import { mountTalk } from './talk.js'

export function meeting(viewer, say) {
  const { live } = viewer
  live.authenticated = true
  loadAvatars(live)
  return mountTalk({ viewer, say, place: trackPlaces(viewer) })
}

export function trackPlaces(viewer) {
  const { live, flight, town, space, real } = viewer
  const home = live.at
  live.at = (id, door) => {
    if (id === 'central') return viewer.inside || !town.city.group.visible ? null : town.at
    if (id?.startsWith('city/')) {
      const capital = town.capitals.now
      return !viewer.inside && town.capitals.shown && id === 'city/' + capital.code
        ? capital.at
        : null
    }
    return home(id, door)
  }
  function place() {
    const out = { place: '', avatar: live.id }
    if (viewer.design.active || document.body.classList.contains('starting')) return out
    const here = flight.pos.clone()
    const { inside } = viewer
    if (inside) {
      if (!inside.n.real || !inside.n.id) return out
      out.place = 'node/' + inside.n.key + '/' + inside.id
    } else if (town.inside(here)) {
      // Town.inside includes the displayed capital as well as Cyber Central.
      // Its rooms have already been rotated into the local frame of the city.
      const capital = town.capitals.inside(here) ? town.capitals.now : null
      here.sub(capital?.at ?? town.at)
      const office = (capital?.city ?? town.city).rooms.find((r) => {
        const y = here.y - r.front.y
        if (y < 0 || y >= r.h) return false
        const x = here.x - r.front.x,
          z = here.z - r.front.z
        const depth = -x * r.normal.x - z * r.normal.z
        return (
          depth >= 0 &&
          depth <= r.d &&
          Math.abs(x * r.normal.z - z * r.normal.x) <= (r.w / 2) * (1 - (depth / r.d) * r.taper)
        )
      })
      out.place = capital
        ? 'city/' + (office?.id ?? capital.code)
        : office
          ? 'central/' + office.id
          : 'central'
    } else {
      let best = NEAR,
        at
      for (const node of real.values()) {
        if (!node.id || !node.real || (node.open === false && !node.line && !node.own)) continue
        const center = space.at(node),
          d = here.distanceTo(center)
        if (d > best) continue
        best = d
        at = center
        out.place = 'node/' + node.key
      }
      if (!at) return out
      here.sub(at)
    }
    const coords = (v) => v.toArray().map((x) => +x.toFixed(2))
    out.position = coords(here)
    out.direction = coords(here.set(0, 0, -1).applyQuaternion(flight.quat))
    return out
  }
  live.xrPlace = place
  live.social = (data) => {
    live.guest = data.settings.guest
    live.hereNow = {
      place: data.place,
      anonymous: !!live.guest,
      self: data.self,
      count:
        data.online && !live.guest ? data.visitors.filter((v) => v.key !== data.self).length : null,
    }
    viewer.holo?.refresh()
    live.xrControls?.()
    live.allowGuests = data.settings.mode === 'all' && !data.settings.ignored.length
    const allowed = new Set()
    const [kind, address, door] = data.place.split('/')
    const node =
      kind === 'central' ? 'central' : kind === 'city' ? 'city/' + address : real.get(address)?.id
    const rows = node && live.allowGuests && !live.guest ? (data.lights ?? []) : []
    live.publicLights?.(node, door, rows)
    for (const row of rows) {
      if (row.length !== 7) continue
      const id = 'room-' + row[0]
      allowed.add(id)
      live.pose({ id, node, place: door, position: row.slice(1, 4), direction: row.slice(4) })
    }
    for (const v of data.visitors) {
      if (!node || !v.position || !v.direction) continue
      allowed.add(v.avatar)
      live.pose({
        id: v.avatar,
        node,
        address: v.address,
        position: v.position,
        direction: v.direction,
        place: door,
      })
      const o = live.others.get(v.avatar)
      if (!o) continue
      o.key = v.key
      o.model = v.model
      o.color = v.color
      o.tag.dataset.avatar = v.avatar
      o.tag.textContent = v.name || v.address
      o.tag.dir = 'auto'
    }
    for (const [id, o] of live.others) if (!o.guest && !allowed.has(id)) o.seen = -Infinity
  }
  return place
}
