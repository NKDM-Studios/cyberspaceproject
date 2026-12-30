// An opt-in extension of the existing Central office card. The city owns the
// lease, its location and the E45 gate. No global scene or permanent settings.
import { Raycaster, Vector3 } from './vendor/three/three.module.js'
import { officeExhibits } from './venue.js'
import { roomContents } from './venue-language.mjs'
import { counterPanel } from './venue-counter.js'
import { readGlb, MODEL } from './glb.mjs'
import { locale, t } from './words.js'

const publicFile = /^[a-f0-9]{40}\.glb$/
const localFile = /^[\p{L}\d][\p{L}\d _.-]{0,59}\.glb$/iu
const realAddress = /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/
const realKey = /^ed25519:[A-Za-z0-9_-]{43}$/
function requireThat(ok) {
  if (!ok) throw Error('Office unavailable')
}

// The only requests are to the viewer's own server. It checks publication and
// tenant on every remote read. Verify the advertised digest again before GLB
// parsing. Local drafts have ordinary file names, usable only by their owner.
export async function officeFile(node, file, signal, request = fetch) {
  requireThat(node?.real && !node.example && typeof file === 'string' && !signal?.aborted)
  const own = node.own === true
  requireThat(
    own
      ? localFile.test(file) && file.length <= 60
      : realAddress.test(node.key) && realKey.test(node.id) && publicFile.test(file),
  )
  const path = (own ? '/mine/' : '/files/' + node.key + '/') + encodeURIComponent(file)
  const scope = AbortSignal.timeout(12000)
  const r = await request(path, {
    signal: signal ? AbortSignal.any([signal, scope]) : scope,
    mode: 'same-origin',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
  })
  requireThat(r.status === 200 && !r.redirected && r.body)
  const declared = Number(r.headers.get('content-length'))
  if (declared > MODEL.bytes) {
    await r.body.cancel()
    requireThat(false)
  }
  const reader = r.body.getReader(),
    chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MODEL.bytes || signal?.aborted) {
        await reader.cancel()
        requireThat(false)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const part of chunks) {
    bytes.set(part, at)
    at += part.length
  }
  if (!own) {
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    requireThat(
      Array.from(sum.slice(0, 20), (v) => v.toString(16).padStart(2, '0')).join('') ===
        file.slice(0, 40),
    )
  }
  requireThat(!signal?.aborted)
  return bytes
}

export function officeLease(town, place, find) {
  const room = place?.room,
    tenant = room?.tenant,
    node = tenant?.node
  if (
    !room ||
    !node ||
    place.kind !== 'office' ||
    place.path !== 'central/' + room.id ||
    !node.real ||
    node.example ||
    tenant.house ||
    tenant.example ||
    !node.doc ||
    (!node.own && (!realKey.test(node.id) || !realAddress.test(node.key)))
  )
    return null
  const { doc, key, id, own } = node
  // Town renews this gate whenever it rebuilds the list of tenants.
  // Never rebuild the city's entire occupancy set in the animation loop.
  let gate, open
  const ring = () => {
    if (town.offers !== gate) {
      gate = town.offers
      open = town.offers(room.id)
    }
    return open
  }
  const valid = () =>
    town.byId.get(room.id) === room &&
    room.tenant === tenant &&
    tenant.node === node &&
    !tenant.house &&
    !tenant.example &&
    !node.example &&
    node.real &&
    node.key === key &&
    node.id === id &&
    node.own === own &&
    node.doc === doc &&
    doc.attrs.office === room.id &&
    ring() &&
    (own ? town.on.mine() === node : find ? find(key) === node : town.on.nodes().includes(node))
  if (!valid()) return null
  const ids = new Set(),
    contents = []
  function collect(element) {
    if (element.attrs.show && element.attrs.show !== 'all') return
    if (element.tag === 'place' && element.attrs.id) ids.add(element.attrs.id)
    element.children.forEach(collect)
  }
  collect(doc)
  for (const id of ids) {
    const c = roomContents(doc, id)
    if (c && (c.stage || c.board || c.exhibits.length || c.counter)) contents.push(c)
  }
  return contents.length ? { room, tenant, node, contents, valid } : null
}

function element(tag, text = '') {
  const e = document.createElement(tag)
  e.textContent = text
  if (tag === 'button') {
    e.type = 'button'
    e.className = 'line'
  }
  Object.assign(e.style, {
    minWidth: '0',
    maxWidth: '100%',
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    unicodeBidi: 'plaintext',
  })
  return e
}
function panel() {
  const p = element('section')
  Object.assign(p.style, { display: 'grid', gap: '6px', gridTemplateColumns: 'minmax(0,1fr)' })
  return p
}

export function venueRoom(town, find) {
  let lease, block, active, language
  const caster = new Raycaster(),
    eye = new Vector3()
  function stop() {
    if (!active) return
    const a = active
    active = null
    a.abort.abort()
    a.counter?.dispose()
    a.display.dispose()
    a.body.remove()
    a.toggle.textContent = t('office.show')
    a.toggle.setAttribute('aria-expanded', 'false')
  }
  function close() {
    stop()
    block?.remove()
    block = lease = null
  }
  function show(item) {
    if (!active) return
    const { display, detail } = active
    const selected = display.select(item)
    detail.replaceChildren()
    if (selected) {
      detail.append(element('strong', selected.name))
      if (selected.board) detail.append(element('p', selected.board))
    }
    detail.hidden = !selected
    for (const [button, entry] of active.items)
      button.setAttribute('aria-pressed', String(selected === entry))
  }
  async function load(a, contents) {
    // No model survives a room change. A repeated file is fetched once.
    const cache = new Map(),
      unavailable = new Set()
    let bytes = 0,
      triangles = 0,
      meshes = 0,
      pixels = 0
    const live = () => active === a && !a.display.disposed && lease?.valid()
    const { signal } = a.abort
    for (const item of contents.exhibits) {
      if (!live()) return
      try {
        let parts = cache.get(item.file)
        if (!parts) {
          requireThat(
            !unavailable.has(item.file) && cache.size + unavailable.size < 24 && bytes < 12_000_000,
          )
          unavailable.add(item.file)
          const b = await officeFile(lease.node, item.file, signal)
          if (!live()) return
          bytes += b.length
          requireThat(bytes <= 12_000_000)
          const data = readGlb(b)
          const cost = (i) => {
            const n = data.nodes[i]
            return (
              (n.mesh === undefined ? 0 : data.meshes[n.mesh].length) +
              n.children.reduce((sum, c) => sum + cost(c), 0)
            )
          }
          parts = {
            b,
            triangles: data.triangles,
            meshes: data.roots.reduce((sum, i) => sum + cost(i), 0),
            pixels: data.images.reduce((n, i) => n + i.width * i.height, 0),
          }
          cache.set(item.file, parts)
          unavailable.delete(item.file)
        }
        requireThat(
          triangles + parts.triangles <= 180000 &&
            meshes + parts.meshes <= 1200 &&
            pixels + parts.pixels <= 8000000,
        )
        const entry = await a.display.add(parts.b, item)
        if (!live()) return
        triangles += parts.triangles
        meshes += parts.meshes
        pixels += parts.pixels
        const button = element('button', entry.name)
        button.setAttribute('aria-pressed', 'false')
        button.onclick = () => {
          if (live()) show(entry)
        }
        a.items.set(button, entry)
        a.list.append(button)
      } catch {
        if (!live()) return
        a.list.append(element('p', t('office.model', { v0: item.name })))
      }
    }
  }
  function start(c, toggle) {
    const same = active?.toggle === toggle
    stop()
    if (same || !lease?.valid()) return
    const { room, node, valid } = lease
    const display = officeExhibits(town.city.group, room, null, valid)
    if (!display) return
    const body = panel(),
      list = panel(),
      detail = element('div')
    const a = (active = {
      display,
      body,
      toggle,
      list,
      detail,
      items: new Map(),
      abort: new AbortController(),
    })
    toggle.setAttribute('aria-expanded', 'true')
    toggle.textContent = t('office.hide')
    if (c.board) body.append(element('p', c.board))
    if (c.stage) {
      body.append(element('h3', c.stage.name))
      if (c.stage.board) body.append(element('p', c.stage.board))
    }
    detail.setAttribute('role', 'status')
    detail.hidden = true
    body.append(detail, list)
    if (c.counter) {
      const desk = panel()
      body.append(desk)
      if (node.own) desk.append(element('h3', c.counter.name), element('p', t('office.self')))
      else a.counter = counterPanel(desk, { room, contents: c, isOpen: valid })
    }
    toggle.after(body)
    void load(a, c)
  }
  function card(container, place) {
    if (!container || !place?.room) {
      close()
      return
    }
    if (
      lease?.room === place.room &&
      place.path === 'central/' + place.room.id &&
      language === locale &&
      lease.valid()
    ) {
      container.append(block)
      return
    }
    close()
    lease = officeLease(town, place, find)
    if (!lease) return
    language = locale
    block = panel()
    block.id = 'office-venue'
    const expected = lease
    for (const c of lease.contents) {
      const toggle = element('button', t('office.show'))
      toggle.setAttribute('aria-expanded', 'false')
      toggle.onclick = () => {
        if (expected === lease) start(c, toggle)
      }
      block.append(element('strong', c.name || c.id), toggle)
    }
    container.append(block)
  }
  function update(camera, dt, place) {
    if (!lease) return
    if (
      place?.room !== lease.room ||
      place.path !== 'central/' + lease.room.id ||
      !block.isConnected ||
      block.closest('[hidden]') ||
      !lease.valid()
    ) {
      close()
      return
    }
    if (!active) return
    if (!town.city.group.visible) {
      stop()
      return
    }
    active.display.update(camera, dt)
  }
  function pick(ray) {
    if (!active || !lease.valid() || !town.city.group.visible) return false
    // A wall or another office in front must never let a click through.
    const local = eye.copy(ray.origin).sub(town.at),
      inside = town.city.roomAt(local)
    if (inside ? inside !== lease.room : town.city.pick(ray)?.room !== lease.room) return false
    caster.ray.copy(ray)
    const item = active.display.hit(caster)
    if (!item) return false
    show(item)
    return true
  }
  return { card, update, pick, dispose: close }
}
