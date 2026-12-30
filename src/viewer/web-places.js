// Resolve the catalogue of existing websites as places in the viewer.
// The main view and company checks read this metadata. A listing is no proof of ownership.
export function publicHost(host) {
  return (
    typeof host === 'string' &&
    host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host) &&
    !/\.(?:local|localdomain|internal|onion|localhost|home|invalid|test|example|arpa|lan|alt)$/.test(
      host,
    )
  )
}
export function publicAddress(ip) {
  if (typeof ip !== 'string' || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) return false
  const bytes = ip.split('.').map(Number),
    [a, b, c] = bytes
  return (
    bytes.every((v) => v <= 255) &&
    bytes.join('.') === ip &&
    a > 0 &&
    a < 224 &&
    ![10, 127].includes(a) &&
    !(
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    )
  )
}

// Binding comes exclusively from the local proof verifier. Network-provided
// names and domain attributes are never proof, and a running node is not a visitor.
export const proofDomain = 'web-proof.test'
export function level(place) {
  const b = place.binding
  if (
    !b ||
    b.domain !== place.domain ||
    !/^ed25519:[A-Za-z0-9_-]{43}$/.test(b.key) ||
    !Number.isFinite(b.expires) ||
    b.expires <= Date.now()
  )
    return 0
  return place.presentKey === b.key ? 2 : 1
}

const topics = {
  university: 'web.university',
  museum: 'web.museum',
  nature: 'web.nature',
  airport: 'web.airport',
  airline: 'web.airline',
  stadium: 'web.stadium',
  library: 'web.library',
}
export function webRecord(p) {
  if (
    !p ||
    !publicHost(p.domain) ||
    !publicAddress(p.address) ||
    !Object.hasOwn(topics, p.topic) ||
    !/^[A-Z]{2}$/.test(p.country) ||
    !/^[a-z]{2,3}$/.test(p.language) ||
    !Array.isArray(p.region) ||
    p.region.length !== 2 ||
    !p.region.every((x, i) => Number.isFinite(x) && Math.abs(x) <= [90, 180][i]) ||
    typeof p.name !== 'string' ||
    !p.name ||
    p.name.length > 90 ||
    /[<>\p{Cc}\p{Cf}]/u.test(p.name) ||
    !/^Q\d+$/.test(p.source)
  )
    throw Error('Invalid web place')
  return {
    key: 'web/' + p.domain,
    name: p.name,
    domain: p.domain,
    country: p.country,
    language: p.language,
    source: p.source,
    topic: p.topic,
    region: p.region.slice(),
    block: p.address.split('.').slice(0, 3).map(Number),
    tld: p.domain.slice(p.domain.lastIndexOf('.')),
  }
}

const status = (place, t) => [t('web.unlinked'), t('web.linked'), t('web.present')][level(place)]
const element = (tag, value) => {
  const e = document.createElement(tag)
  if (value) e.textContent = value
  return e
}

async function proofDialog(place, onChange, t) {
  const box = element('dialog'),
    title = element('h2', place.domain)
  box.id = 'web-proof'
  box.className = 'panel'
  box.setAttribute('aria-label', place.domain)
  const field = element('textarea'),
    message = element('p'),
    row = element('footer')
  field.dir = 'ltr'
  field.readOnly = true
  field.rows = 3
  field.setAttribute('aria-label', 'DNS TXT')
  message.setAttribute('role', 'status')
  const button = (label, fn) => {
    const b = element('button', label)
    b.type = 'button'
    b.className = 'line'
    b.onclick = fn
    return b
  }
  const close = button(t('web.close'), () => box.close())
  const copy = button(t('web.copy'), async () => {
    field.select()
    try {
      await navigator.clipboard.writeText(field.value)
      message.textContent = t('web.copied')
    } catch {
      message.textContent = t('web.copyManually')
    }
  })
  const denied = () => {
    message.textContent = t('web.denied')
  }
  async function ask(action, extra = {}) {
    const response = await fetch('/web-proof', {
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, domain: place.domain, ...extra }),
    })
    if (!response.ok) throw Error('Proof unavailable')
    return response.json()
  }
  const check = button(t('web.check'), async () => {
    check.disabled = true
    try {
      const result = await ask('verify')
      onChange(result.bindings)
      if (level(place) > 0) message.textContent = t('web.confirmed')
      else denied()
    } catch {
      denied()
    } finally {
      check.disabled = false
    }
  })
  copy.disabled = check.disabled = true
  const intro = element('p', t('web.addTxt'))
  row.append(copy, check, close)
  box.append(title, intro, field, message, row)
  document.body.append(box)
  box.onclose = () => box.remove()
  box.showModal()
  try {
    const result = await ask('prepare')
    if (!box.open) return
    if (!result.available) {
      field.hidden = copy.hidden = check.hidden = true
      intro.textContent = t('web.explain')
      message.textContent = t('web.preview')
      return
    }
    field.value = result.record
    copy.disabled = false
    check.disabled = false
    if (place.test) {
      intro.textContent = t('web.localDns')
      const input = element('textarea')
      input.placeholder = 'TXT'
      input.dir = 'ltr'
      input.rows = 3
      input.id = 'web-test-txt'
      const set = button(t('web.setTxt'), async () => {
        try {
          await ask('test', { record: input.value })
          message.textContent = t('web.localSet')
        } catch {
          denied()
        }
      })
      set.id = 'web-test-set'
      field.after(input, set)
    }
  } catch {
    message.textContent = t('web.startNode')
  }
}

// One point buffer for all domains. Positions are computed on layout changes,
// brightness only on proof/presence changes. No per-frame loop over websites.
export function webLayer({ THREE, space, catalogue, travel, t, historyOf, favourite }) {
  const places = catalogue.places.map(webRecord)
  if (catalogue.test === true)
    places.push({
      domain: proofDomain,
      key: 'web/' + proofDomain,
      name: 'DNS · Loopback',
      test: true,
      tld: '.test',
      block: [127, 0, 0],
      region: null,
    })
  const byDomain = new Map(places.map((p) => [p.domain, p]))
  if (places.length !== byDomain.size) throw Error('Duplicate host')
  const V = () => new THREE.Vector3()
  // Reuses the layout math of the program and its cluster centers. Web places are kept out of
  // space.examples, the office allocator, the network and the AI tools.
  const geo = new THREE.BufferGeometry(),
    count = places.length
  const from = new THREE.BufferAttribute(new Float32Array(count * 3), 3),
    goal = new THREE.BufferAttribute(new Float32Array(count * 3), 3)
  const brightness = new THREE.BufferAttribute(new Float32Array(count), 1)
  geo.setAttribute('position', from)
  geo.setAttribute('targetPos', goal)
  geo.setAttribute('presence', brightness)
  const uniforms = { phase: { value: 1 }, ratio: { value: 1 } }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float phase, ratio;
      attribute vec3 targetPos;
      attribute float presence;
      varying float state;
      void main(){
        vec4 v=modelViewMatrix*vec4(mix(position,targetPos,phase),1.);
        gl_Position=projectionMatrix*v;
        float nearSize=clamp(2400./max(100.,-v.z),0.,16.);
        gl_PointSize=ratio*(3.25+3.1*presence+step(1.5,presence)*12.+nearSize);
        state=presence;
      }`,
    fragmentShader: `
      varying float state;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float d=dot(p,p);
        if(d>1.) discard;
        vec3 ice=vec3(.32,.68,.86);
        vec3 light=ice*exp(-d*3.5)*.49;
        if(state>.5) light=vec3(.48,.91,1.)*(1.9*exp(-d*6.)+.24*exp(-d*2.));
        if(state>1.5){
          float ray=exp(-min(p.x,p.y)*25.)*pow(max(0.,1.-max(p.x,p.y)),1.6);
          light=vec3(1.,.88,.70)*(3.1*exp(-d*22.)+.72*ray+.24*exp(-d*4.));
        }
        gl_FragColor=vec4(light,1.);
      }`,
  })
  const cloud = new THREE.Points(geo, material)
  cloud.frustumCulled = false
  cloud.name = 'Web places'
  space.scene.add(cloud)
  let order,
    viewer,
    enabled = true,
    ready = false,
    timer,
    present = new Set(),
    hover,
    old = null
  const marks = [],
    pos = V(),
    end = V()
  function labels() {
    if (!viewer) return
    const show =
      enabled &&
      !viewer.inside &&
      !viewer.design.active &&
      !viewer.settings.active &&
      !viewer.town?.inside?.(viewer.stage.camera.position)
    const focus = hover ?? viewer.state.place?.web
    const drawn = [],
      eye = viewer.stage.camera
    const max = innerWidth < 600 ? 3 : 6
    if (show)
      for (let i = -1; i < Math.min(24, count) && drawn.length < max; i++) {
        // On the globe the country labels take priority. Hover and selection
        // still show the exact domain without changing the map's point cloud.
        if (i >= 0 && space.order === 'earth') break
        const ending = old?.labels[i]
        const index = i < 0 ? places.indexOf(focus) : (ending?.first ?? i)
        const p = i < 0 ? focus : places[index]
        if (!p || (i >= 0 && (!viewer.state.names || p === focus || p.test))) continue
        pos
          .fromBufferAttribute(from, index)
          .lerp(end.fromBufferAttribute(goal, index), uniforms.phase.value)
        if (viewer.town?.covers?.(eye.position, pos)) continue
        if (space.order === 'earth' && pos.dot(eye.position) < pos.lengthSq() * 0.95) continue
        pos.project(eye)
        const x = Math.round(((1 + pos.x) * innerWidth) / 2),
          y = Math.round(((1 - pos.y) * innerHeight) / 2)
        if (
          pos.z > 1 ||
          pos.z < -1 ||
          x < 75 ||
          x > innerWidth - 75 ||
          y < 86 ||
          y > innerHeight - 126 ||
          drawn.some((a) => Math.abs(a.x - x) < 170 && Math.abs(a.y - y) < 44)
        )
          continue
        const tag = marks[drawn.length]
        tag.hidden = false
        tag.classList.toggle('web-focus', i < 0)
        const label = ending?.ending ?? p.domain
        if (tag.textContent !== label) tag.textContent = label
        const close = old && i < 0 && eye.position.distanceTo(point(index)) < 220
        tag.style.transform =
          'translate(' +
          x +
          'px,' +
          (close ? y + Math.min(innerHeight * 0.245, innerWidth * 0.22) : y - 18) +
          'px)'
        drawn.push({ x, y })
      }
    for (let i = drawn.length; i < marks.length; i++) marks[i].hidden = true
  }
  function point(index, out = V()) {
    return out
      .fromBufferAttribute(from, index)
      .lerp(new THREE.Vector3().fromBufferAttribute(goal, index), uniforms.phase.value)
  }
  function displayOld(layout) {
    if (old) old.mesh.visible = false
    old = layout
    hover = null
    order = null
    ready = false
    material.visible = !old
    if (old) old.mesh.visible = enabled
    update()
  }
  function update() {
    if (order !== space.order) {
      for (let i = 0; i < places.length; i++) {
        const p = places[i],
          target = old?.slots[i] ?? space.spot(p, space.order),
          start = ready ? point(i) : target
        from.setXYZ(i, start.x, start.y, start.z)
        goal.setXYZ(i, target.x, target.y, target.z)
      }
      from.needsUpdate = goal.needsUpdate = true
      ready = true
      order = space.order
    }
    const t = space.T
    uniforms.phase.value = t * t * (3 - 2 * t)
    uniforms.ratio.value = viewer?.stage.ratio ?? 1
    labels()
  }
  function drawLevels() {
    let next = Infinity
    for (let i = 0; i < places.length; i++) {
      const p = places[i],
        b = p.binding
      if (b && b.expires <= Date.now()) delete p.binding
      p.presentKey = p.binding && present.has(p.binding.key) ? p.binding.key : null
      brightness.setX(i, level(p))
      if (p.binding) next = Math.min(next, p.binding.expires)
    }
    brightness.needsUpdate = true
    clearTimeout(timer)
    if (Number.isFinite(next)) timer = setTimeout(drawLevels, Math.max(1, next - Date.now() + 1))
    const selected = viewer?.state.place?.web
    if (selected) open(selected)
  }
  // The verifier emits a full replacement, including an empty list on revocation.
  function bindings(list = []) {
    for (const p of places) delete p.binding
    for (const b of list) {
      const p = byDomain.get(b.domain)
      if (p && b.expires <= Date.now() + 300000) p.binding = b
    }
    drawLevels()
  }
  function presence(keys) {
    const now = new Set(keys)
    if (now.size === present.size && [...now].every((k) => present.has(k))) return
    present = now
    drawLevels()
  }
  function open(p) {
    if (!enabled || !p || viewer.inside) return
    const note = p.test ? null : historyOf?.(p.domain, document.documentElement.lang || 'en')
    const extra = p.test ? null : favourite?.(p.domain)
    let source = null
    if (note?.source && note?.url)
      try {
        const link = new URL(note.url)
        if (link.protocol === 'https:' && !link.username && !link.password)
          source = { name: note.source, href: link.href, note: '↗' }
      } catch {}
    const label = () =>
      p.test
        ? 'DNS · Loopback'
        : t(topics[p.topic]) +
          ' · ' +
          new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'region' }).of(
            p.country,
          )
    viewer.choose({
      name: p.name,
      kind: 'web',
      web: p,
      facts: () => [
        label(),
        status(p, t),
        ...(p.test
          ? [t('web.localOnly')]
          : [
              ...(source && note.text ? [note.text] : []),
              t('web.location'),
              'Wikidata · CC0 · ' + p.source + ' · ' + catalogue.read.slice(0, 10),
            ]),
      ],
      rows: () =>
        p.test
          ? []
          : [
              { name: p.domain, href: 'https://' + p.domain + '/', note: '↗' },
              ...(source ? [source] : []),
            ],
      actions: () => [
        {
          name: t('web.fly'),
          go: () => {
            const d = 84 / Math.min(1, viewer.stage.camera.aspect + 0.16)
            const at = V().fromBufferAttribute(goal, places.indexOf(p)),
              to = old
                ? at.clone().add(V().set(0, 5, d))
                : at.clone().addScaledVector(at.clone().normalize(), 85)
            travel(to, at)
          },
        },
        { name: t('web.mySite'), go: () => proofDialog(p, bindings, t) },
        ...(extra?.name && typeof extra.go === 'function' ? [extra] : []),
      ],
    })
    const header = document.querySelector('#card header')
    if (header) header.className = 'web-heading web-' + level(p)
  }
  function search(query) {
    if (!enabled || !query) return []
    const q = query
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '')
    return places
      .filter((p) => p.domain.includes(q) || p.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((p) => ({ name: p.domain, color: '#72b4ce', place: () => open(p), web: true }))
  }
  function pick(x, y) {
    if (!enabled || viewer.town?.inside?.(viewer.stage.camera.position)) return
    const camera = viewer.stage.camera,
      pos = V(),
      end = V()
    let result,
      best = matchMedia('(pointer:coarse)').matches ? 19 : 10
    for (let i = 0; i < places.length; i++) {
      pos.fromBufferAttribute(from, i).lerp(end.fromBufferAttribute(goal, i), uniforms.phase.value)
      if (space.order === 'earth' && pos.dot(camera.position) < pos.lengthSq() * 0.95) continue
      pos.project(camera)
      if (pos.z > 1 || pos.z < -1) continue
      const d = Math.hypot(((pos.x + 1) * innerWidth) / 2 - x, ((1 - pos.y) * innerHeight) / 2 - y)
      if (d < best) {
        pos
          .fromBufferAttribute(from, i)
          .lerp(end.fromBufferAttribute(goal, i), uniforms.phase.value)
        if (viewer.town?.covers?.(camera.position, pos)) continue
        best = d
        result = places[i]
      }
    }
    return result
  }
  function show(value) {
    enabled = cloud.visible = !!value
    if (old) old.mesh.visible = enabled
    if (!enabled && viewer.state.place?.web) viewer.choose(null)
    const b = document.getElementById('web-toggle')
    b?.setAttribute('aria-checked', String(enabled))
  }
  function attach(v) {
    viewer = v
    for (let i = 0; i < 6; i++) {
      const tag = element('div')
      tag.className = 'tag web-label'
      tag.hidden = true
      document.getElementById('tags').append(tag)
      marks.push(tag)
    }
    const canvas = viewer.stage.renderer.domElement
    let last = 0
    canvas.addEventListener('pointermove', (e) => {
      if (!enabled || e.buttons || e.pointerType === 'touch') {
        hover = null
        return
      }
      if (performance.now() - last < 75) return
      last = performance.now()
      hover = pick(e.clientX, e.clientY)
    })
    canvas.addEventListener('pointerleave', () => {
      hover = null
    })
    const b = element('button')
    b.type = 'button'
    b.className = 'switch'
    b.id = 'web-toggle'
    b.setAttribute('role', 'switch')
    const label = () => {
      b.textContent =
        t('web.sites') +
        ' · ' +
        catalogue.places.length.toLocaleString(document.documentElement.lang || 'en')
      if (viewer.state.place?.web) open(viewer.state.place.web)
    }
    addEventListener('wordschange', label)
    label()
    const old =
      document.querySelector('#menu .choice.crowd') ??
      document.querySelector('#menu [data-key=example]')
    if (old) old.after(b)
    else document.querySelector('#menu').append(b)
    b.onclick = () => {
      show(!enabled)
      try {
        localStorage.setItem('web-sites', enabled ? '1' : '0')
      } catch {}
    }
    try {
      show(localStorage.getItem('web-sites') !== '0')
    } catch {
      show(true)
    }
    const prior = viewer.flight.onPick
    viewer.flight.onPick = (x, y) => {
      if (
        enabled &&
        !viewer.inside &&
        !viewer.design.active &&
        !viewer.settings.active &&
        !space.pick(x, y, viewer.stage.camera, innerWidth, innerHeight) &&
        !viewer.touched(x, y)
      ) {
        const p = pick(x, y)
        if (p) {
          open(p)
          return
        }
      }
      prior(x, y)
    }
  }
  update()
  return {
    cloud,
    places,
    byDomain,
    attach,
    bindings,
    presence,
    update,
    pick,
    open,
    search,
    show,
    displayOld,
  }
}
