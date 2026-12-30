// The inbox belongs to the owner. Room traffic and positions live only in RAM.
// The network core authenticates both peers before this module sees a packet.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { avatarWire } from './avatar-wire.mjs'
import { cityPath } from '../viewer/prefs.js'
import { motion } from './xr-wire.mjs'

const key = (s) => typeof s === 'string' && /^ed25519:[A-Za-z0-9_-]{43}$/.test(s)
const uuid = (s) => typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s)
const tag = (s) => createHash('sha256').update(s).digest('base64url')
const sameFields = (b, names) =>
  b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).every((k) => names.includes(k))
const vector = (a) =>
  Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 1000000)
const pose = (b) =>
  !('position' in b || 'direction' in b) ||
  (vector(b.position) && vector(b.direction) && Math.abs(Math.hypot(...b.direction) - 1) < 0.05)
const room = (s) =>
  typeof s === 'string' &&
  (cityPath(s) ||
    /^node\/[0-9a-hjkmnp-tv-z]{4}(?:-[0-9a-hjkmnp-tv-z]{4}){3}(?:\/[a-z][a-z0-9-]{0,30})?$/.test(s))
const avatar = (s) => typeof s === 'string' && /^v[a-z0-9]{3,48}$/.test(s)
const modes = ['all', 'known', 'quiet']
const day = 86400000,
  ttl = 8500
const hidden =
  /[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\p{Cs}]/u
const validText = (s, max) =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.length <= max * 2 &&
  !hidden.test(s) &&
  [...s].length <= max &&
  s.split('\n').length <= 16
const fail = (error) => ({ error })
const yes = { ok: true }
const unavailable = fail('unavailable'),
  invalid = fail('invalid'),
  limit = fail('limit')

function local(file) {
  try {
    const x = JSON.parse(readFileSync(file, 'utf8'))
    if (
      x.version !== 1 ||
      !modes.includes(x.mode) ||
      typeof x.notes !== 'boolean' ||
      !['known', 'ignored', 'inbox', 'ledger'].every((k) => Array.isArray(x[k]))
    )
      throw Error()
    return x
  } catch (e) {
    if (e.code !== 'ENOENT') return null // never discard an unreadable block list
    return { version: 1, mode: 'all', notes: true, known: [], ignored: [], inbox: [], ledger: [] }
  }
}

// The claims are covered by the signed envelope. Neither a name nor an
// address supplied by the traveller may override the verified public card.
const tint = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)
function visitorCard(card, peer) {
  if (card && Object.hasOwn(card, 'color') && !tint(card.color)) return false
  if (
    !sameFields(card, ['address', 'name', 'hash', 'size', 'color']) ||
    !peer ||
    card.address !== peer.address ||
    card.name !== peer.title ||
    typeof card.name !== 'string' ||
    !card.name.trim() ||
    !Number.isInteger(card.size) ||
    card.size < 0 ||
    card.size > 1048576
  )
    return false
  return card.size === 0
    ? card.hash === null
    : typeof card.hash === 'string' && /^[a-f0-9]{64}$/.test(card.hash)
}
export function talk({
  dir,
  nodes,
  self,
  visible,
  verify,
  send,
  now = Date.now,
  model = () => ({ hash: null, size: 0 }),
  activeAvatar = () => null,
  avatarLimit,
  color = () => null,
  roomPulse = () => {},
}) {
  const file = join(dir, 'talk.json'),
    people = new Map(),
    buckets = new Map(),
    pending = new Set()
  const introduced = new Map(),
    refresh = new Set()
  let cursor = 0,
    latest
  let saved = local(file),
    place = '',
    code = '',
    last = 0,
    events = [],
    lastPulse = -Infinity
  let bundled = null
  const allowed = () => active() && saved.mode === 'all' && !saved.ignored.length
  const label = (k) =>
    createHash('sha256')
      .update(code + k)
      .digest('hex')
      .slice(0, 16)
  function stopRoom() {
    bundled = null
    roomPulse(null)
  }
  function lights(at, rows) {
    if (at !== code) return
    bundled = allowed() && rows ? new Map(rows.map((row) => [row[0], row])) : null
  }
  const name = (k) =>
    String(nodes.get(k)?.title ?? '')
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .slice(0, 60)
  const person = (k) => ({ key: k, name: name(k), address: nodes.get(k)?.address })
  const has = (list, k) => saved[list].some((p) => p.key === k)
  const peer = (k) => key(k) && k !== self() && nodes.has(k) && !has('ignored', k)
  const accepts = (k) =>
    peer(k) && saved.mode !== 'quiet' && (saved.mode === 'all' || has('known', k))
  const online = () => !!saved && !saved.guest && visible() && !!self() && nodes.has(self())
  const active = () => online() && saved.mode !== 'quiet' && place && now() - last < ttl
  const near = (k) =>
    !!active() &&
    accepts(k) &&
    people.has(k) &&
    people.get(k).code === code &&
    now() - people.get(k).seen < ttl
  const nearby = () => [...people.keys()].filter(near)
  const hands = motion({
    now,
    send,
    allow,
    nearby,
    local: () => active() && latest,
    verify: (proof, body, from) => verify(proof, body, from, self()),
    person: (k) =>
      near(k) && visitorCard(people.get(k).card, nodes.get(k)) ? people.get(k) : null,
  })
  const wire = avatarWire({
    send,
    model,
    activeAvatar,
    limit: avatarLimit,
    now,
    allow,
    room: () => code,
    verify: (proof, body, from) => verify(proof, body, from, self()),
    remote: (k) =>
      near(k) && visitorCard(people.get(k).card, nodes.get(k)) ? people.get(k).card : null,
  })
  function change(fn) {
    const x = structuredClone(saved)
    x.ledger = x.ledger.filter((v) => v.time > now() - day)
    fn(x)
    writeFileSync(file + '.new', JSON.stringify(x), { mode: 0o600, flush: true })
    renameSync(file + '.new', file)
    saved = x
    return yes
  }
  function clean() {
    if (!active()) {
      place = code = ''
      events = []
    }
    for (const [k, v] of people)
      if (!accepts(k) || now() - v.seen >= ttl || !online()) people.delete(k)
    for (const [k, v] of introduced)
      if (!accepts(k) || now() - v.time >= ttl || !active()) introduced.delete(k)
    for (const [k, v] of buckets) if (now() - v.at >= v.ms) buckets.delete(k)
    wire.prune()
    hands.prune()
    events = events.filter((e) => now() - e.time < 600000 && (e.from === self() || accepts(e.from)))
  }
  // Sliding windows, including our own messages. Changing rooms cannot reset a sender's limit.
  function allow(id, max, ms) {
    const t = now(),
      values = (buckets.get(id)?.values ?? []).filter((n) => t - n < ms)
    if (values.length >= max || (!buckets.has(id) && buckets.size >= 4096)) return false
    buckets.set(id, { values: [...values, t], at: t, ms })
    return true
  }
  function quota(k, direction) {
    const live = saved.ledger.filter((v) => now() - v.time < day)
    return (
      live.length < 2000 && live.filter((v) => v.key === k && v.direction === direction).length < 5
    )
  }
  const record = (k, b) => {
    events.push({
      id: randomUUID(),
      kind: b.kind,
      from: k,
      name: name(k),
      text: b.text ?? '',
      time: now(),
    })
    events = events.slice(-80)
  }
  function admitted(k, kind) {
    return (
      (kind === 'hello' ? allow('h' + k, 1, 3000) : allow('c' + k, 5, 10000)) &&
      allow('room' + code, 30, 10000)
    )
  }
  function receive(from, b, proof) {
    if (!saved || !online() || !accepts(from) || !b || typeof b !== 'object') return false
    clean()
    if (b.kind === 'xr6') return hands.receive(from, b, proof)
    // Binary parts have an independent, bounded window. A model cannot
    // consume the visitor's chat or presence budget.
    if (b.kind === 'avatar-chunk')
      return (
        allow('parts' + from, 100, 10000) &&
        allow('parts', 320, 10000) &&
        wire.receive(from, b, proof)
      )
    if (!allow('any' + from, 36, 10000) || !allow('total', 480, 10000)) return false
    switch (b.kind) {
      case 'avatar-get':
        return wire.receive(from, b, proof)
      case 'presence': {
        if (
          !sameFields(b, ['kind', 'code', 'avatar', 'position', 'direction', 'card']) ||
          !avatar(b.avatar) ||
          !pose(b) ||
          typeof b.code !== 'string' ||
          (b.code !== '' && !/^[A-Za-z0-9_-]{43}$/.test(b.code)) ||
          !allow('presence' + from, 14, 10000)
        )
          return false
        if (!b.code) {
          people.delete(from)
          wire.prune()
          return true
        }
        if (!people.has(from) && people.size >= 128) return false
        const previous = people.get(from)
        const arrival = !previous || previous.code !== b.code || previous.avatar !== b.avatar
        const card = Object.hasOwn(b, 'card') ? b.card : arrival ? null : previous.card
        if (
          !visitorCard(card, nodes.get(from)) ||
          (Object.hasOwn(b, 'card') && !verify(proof, b, from, self()))
        )
          return false
        people.set(from, {
          code: b.code,
          seen: now(),
          avatar: b.avatar,
          position: b.position,
          direction: b.direction,
          card,
        })
        if (arrival || previous.card.hash !== card.hash || previous.card.size !== card.size)
          wire.prune()
        return true
      }
      case 'hello':
      case 'chat': {
        if (
          !near(from) ||
          b.code !== code ||
          !sameFields(b, b.kind === 'hello' ? ['kind', 'code'] : ['kind', 'code', 'text']) ||
          (b.kind === 'chat' && !validText(b.text, 280)) ||
          !admitted(from, b.kind)
        )
          return false
        record(from, b)
        return true
      }
      case 'note': {
        if (
          !saved.notes ||
          !sameFields(b, ['kind', 'text']) ||
          !validText(b.text, 1000) ||
          !uuid(proof?.id) ||
          !verify(proof, b, from, self()) ||
          saved.inbox.length >= 250 ||
          saved.ledger.some((v) => v.id === proof.id) ||
          !quota(from, 'in') ||
          !allow('inbox', 20, 60000)
        )
          return false
        change((x) => {
          x.inbox.unshift({ proof, body: b, name: name(from) })
          x.ledger.push({ id: proof.id, key: from, direction: 'in', time: now() })
        })
        return true
      }
      default:
        return false
    }
  }
  function state() {
    if (!saved) return unavailable
    clean()
    const { mode, notes, known, ignored } = saved
    const peers = [...nodes.keys()].filter(peer)
    const shown = new Set(
      bundled
        ? nearby()
            .filter((k) => people.get(k).position)
            .map(label)
        : [],
    )
    return {
      online: online(),
      self: self(),
      place,
      settings: { mode, notes, known, ignored, guest: !!saved.guest },
      nodes: peers.map(person),
      lights: allowed() && bundled ? [...bundled.values()].filter((row) => !shown.has(row[0])) : [],
      visitors: nearby().map((k) => {
        const p = people.get(k)
        // Identity is bound to the peer's signed key, never a claimed avatar id.
        return {
          ...person(k),
          model: { hash: p.card.hash, size: p.card.size },
          color: p.card.color,
          avatar: 'v' + tag(k).slice(0, 32),
          position: p.position,
          direction: p.direction,
        }
      }),
      events,
      notes: saved.inbox
        .filter((n) => !has('ignored', n.proof.key) && verify(n.proof, n.body, n.proof.key, self()))
        .map((n) => ({
          id: n.proof.id,
          from: n.proof.key,
          name: n.name,
          text: n.body.text,
          time: n.proof.time,
        })),
    }
  }
  async function announce(to, force = false, offer) {
    if (pending.has(to)) {
      if (force) refresh.add(to)
      return
    }
    if (!online() || !accepts(to) || !latest) return
    const own = nodes.get(self()),
      card = { name: own.title, address: own.address, ...(offer ?? wire.offer()) }
    if (tint(color())) card.color = color()
    const avatar = hands.offer(to, latest.avatar)
    const mark = JSON.stringify([code, avatar, card])
    const packet = { kind: 'presence', code, avatar }
    if (code && (force || introduced.get(to)?.mark !== mark)) packet.card = card
    if (near(to) && latest.position)
      Object.assign(packet, { position: latest.position, direction: latest.direction })
    pending.add(to)
    try {
      const ok = await send(to, packet)
      if (ok && online() && packet.code && packet.code === code)
        introduced.set(to, { mark, time: now() })
      else introduced.delete(to)
    } catch {
      introduced.delete(to)
    } finally {
      pending.delete(to)
      if (refresh.delete(to) && (!code || active())) void announce(to, true)
    }
  }
  // A change of traveller ends this visit. The next actor has another
  // signed transport, inbox, model, room, local lists and XR state.
  function leave() {
    stopRoom()
    const audience = [...new Set([...introduced.keys(), ...pending])].slice(0, 128)
    const previous = latest
    latest = null
    place = code = ''
    lastPulse = -Infinity
    events = []
    people.clear()
    introduced.clear()
    refresh.clear()
    wire.stop()
    hands.reset()
    if (previous)
      for (const to of audience)
        if (accepts(to))
          void send(to, { kind: 'presence', code: '', avatar: previous.avatar }).catch(() => {})
  }
  function modelChanged() {
    if (!active()) return wire.prune()
    const offer = wire.offer()
    wire.prune(offer)
    if (!allow('model-changed', 4, 10000)) return
    // Do not wait for the next pose or extend an expired presence. A
    // pending pulse sends the newest offer immediately after its receipt.
    for (const to of nearby().slice(0, 48)) void announce(to, true, offer)
  }
  function presence(b) {
    if (
      !sameFields(b, ['action', 'place', 'avatar', 'position', 'direction']) ||
      !avatar(b.avatar) ||
      !pose(b) ||
      (b.place !== '' && !room(b.place))
    )
      return invalid
    const next = online() && saved.mode !== 'quiet' ? b.place : ''
    if (
      next.startsWith('node/') &&
      ![...nodes.values()].some((n) => n.address === next.split('/')[1])
    )
      return invalid
    if (!allow('pulse', 15, 10000)) return limit
    const changed = next !== place
    if (changed) events = []
    place = next
    code = place ? tag('near/1/' + place) : ''
    latest = b
    if (changed) {
      stopRoom()
      wire.prune()
      hands.reset()
    }
    last = now()
    // repeated frames do not broadcast
    if (!online() || (!changed && (!place || now() - lastPulse < 1000))) return state()
    lastPulse = now()
    if (allowed() && b.position) roomPulse({ code, position: b.position, direction: b.direction })
    else stopRoom()
    const candidates = [...nodes.keys()].filter(accepts)
    // Keep active visitors first and bound the cost of announcements on large networks.
    const ring = [...candidates.slice(cursor), ...candidates.slice(0, cursor)]
    let audience = [...new Set([...nearby().slice(0, 32), ...ring])].slice(0, 48)
    // Leave direct introductions and chat unchanged. Refresh cards periodically, not on every
    // bundled pose.
    if (bundled)
      audience = audience.filter(
        (k) => !bundled.has(label(k)) || !near(k) || now() - (introduced.get(k)?.time || 0) > 3000,
      )
    cursor = (cursor + 16) % Math.max(candidates.length, 1)
    const offer = wire.offer()
    for (const to of audience) void announce(to, changed, offer)
    return state()
  }
  async function act(b) {
    if (!saved) return unavailable
    clean()
    if (!b || typeof b.action !== 'string') return invalid
    const { action, to, value, text, id } = b
    switch (action) {
      case 'presence':
        return presence(b)
      case 'hands':
        return hands.share(b, announce)
      case 'guest':
      case 'mode':
      case 'notes': {
        if (action === 'mode' ? !modes.includes(value) : typeof value !== 'boolean') return invalid
        change((x) => {
          x[action] = value
        })
        clean()
        if (!allowed()) stopRoom()
        return yes
      }
      case 'known':
      case 'ignore': {
        if (!key(to) || to === self() || typeof value !== 'boolean') return invalid
        const list = action === 'known' ? 'known' : 'ignored'
        const who = nodes.has(to)
          ? person(to)
          : ([...saved.known, ...saved.ignored].find((p) => p.key === to) ?? {
              key: to,
              name: saved.inbox.find((n) => n.proof.key === to)?.name,
            })
        if (value && who.name === undefined) return invalid
        if (value && saved[list].length >= 2048) return limit
        change((x) => {
          x[list] = x[list].filter((p) => p.key !== to)
          if (value) x[list].push({ key: to, name: who.name })
          if (value && list === 'ignored') x.known = x.known.filter((p) => p.key !== to)
        })
        clean()
        if (!allowed()) stopRoom()
        return yes
      }
      case 'delete':
        if (!uuid(id)) return invalid
        return change((x) => {
          x.inbox = x.inbox.filter((n) => n.proof.id !== id)
        })
      case 'note': {
        if (!online() || !accepts(to)) return unavailable
        if (!validText(text, 1000)) return invalid
        if (!quota(to, 'out')) return limit
        const reservation = randomUUID()
        change((x) => x.ledger.push({ key: to, id: reservation, direction: 'out', time: now() }))
        if (await send(to, { kind: 'note', text })) return yes
        change((x) => {
          x.ledger = x.ledger.filter((v) => v.id !== reservation)
        })
        return unavailable
      }
      case 'hello':
      case 'chat': {
        if (action === 'chat' && !validText(text, 280)) return invalid
        const targets = action === 'hello' ? (near(to) ? [to] : []) : nearby()
        if (!targets.length) return unavailable
        if (!admitted(self(), action)) return limit
        const packet = { kind: action, code }
        if (action === 'chat') packet.text = text
        const accepted = await Promise.all(targets.map((to) => send(to, packet)))
        if (!accepted.some(Boolean)) return unavailable
        if (action === 'chat' && code === packet.code && active()) record(self(), packet)
        return yes
      }
      default:
        return invalid
    }
  }
  return {
    act,
    state,
    lights,
    receive,
    leave,
    modelChanged,
    mayFetch: wire.mayFetch,
    fetchAvatar: wire.fetchAvatar,
    stop: wire.stop,
  }
}

// No route on the public core can submit a message on the owner's behalf.
export function attachTalk(core, options) {
  const replies = new Map()
  function post(message) {
    if (!core.connected) return false
    try {
      core.send(message, () => {})
      return true
    } catch {
      return false
    }
  }
  const send = (to, body) =>
    new Promise((resolve) => {
      if (replies.size >= 128) return resolve(false)
      const id = randomUUID()
      const done = (ok) => {
        clearTimeout(timer)
        replies.delete(id)
        resolve(ok)
      }
      const timer = setTimeout(() => done(false), 12000)
      timer.unref()
      replies.set(id, done)
      if (!post({ type: 'talk-send', id, to, body })) done(false)
    })
  const roomPulse = (pose) => {
    if (process.env.N0_ROOMS === '1') post({ type: 'room-pose', pose })
  }
  const api = talk({ ...options, send, roomPulse })
  core.on('message', async (m) => {
    if (m?.type === 'room-lights') api.lights(m.code, m.rows)
    if (m?.type === 'talk-sent') replies.get(m.id)?.(m.ok === true)
    if (m?.type !== 'talk-receive') return
    // A reverse lookup publishes the sender on a different pipe first.
    if (m.via === 'point')
      for (let i = 0; i < 15 && !options.nodes.has(m.from); i++)
        await new Promise((r) => setTimeout(r, 20))
    let ok = false
    try {
      ok = api.receive(m.from, m.body, m.proof)
    } catch {}
    post({ type: 'talk-ack', id: m.id, ok })
  })
  core.on('exit', () => {
    api.stop()
    for (const done of replies.values()) done(false)
  })
  return api
}
