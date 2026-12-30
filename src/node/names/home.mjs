// A home name is a preference of the owner, not a public name-book entry.
// Only the effective name travels in signed, direct LAN discovery replies.
// No name or lookup is ever added to a beacon, meeting-point card or HTTP peer list.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { nameKey, normalizeName } from './address.mjs'
import { setAside } from '../damaged.mjs'

const wish = (value) =>
  value === '' ? '' : typeof value === 'string' ? normalizeName(value) : null
const first = (a, b) => a.since < b.since || (a.since === b.since && a.key < b.key)

function available(wanted, claims) {
  const taken = new Set(Array.from(claims.values(), (p) => nameKey(p.name)))
  if (!taken.has(nameKey(wanted))) return wanted
  for (let n = 2; n <= taken.size + 1; n++) {
    const suffix = '-' + n
    const name = wanted.slice(0, 32 - suffix.length).replace(/[.-]+$/, '') + suffix
    if (!taken.has(nameKey(name))) return name
  }
}

// The discovery layer owns liveness, source checks and signature verification.
// Known incumbents win. Concurrent claims converge by start time, then key.
// A suffix stays stable until an explicit new choice or a new online session.
export function homeClaims({ key, online, prompt, changed, now = Date.now }) {
  const peers = new Map()
  let wanted = '',
    mine,
    visible = !!online()
  function state() {
    // Don't report two destinations for the same name while peers converge.
    const winners = new Map()
    for (const p of peers.values()) {
      const id = nameKey(p.name)
      if (id === nameKey(mine?.name)) continue
      const old = winners.get(id)
      if (!old || first(p, old)) winners.set(id, p)
    }
    const name = mine?.name ?? ''
    return {
      wanted,
      name,
      conflict: !!name && name !== wanted,
      online: visible,
      peers: Array.from(winners.values(), ({ key, name }) => ({ key, name })),
    }
  }
  function choose() {
    const name = visible && wanted ? available(wanted, peers) : ''
    if ((mine?.name ?? '') === name) return
    mine = name ? { key, name, since: now() } : undefined
    if (visible) prompt()
  }
  function peer(id, claim) {
    if (id === key) return
    const old = peers.get(id)
    if (
      claim &&
      typeof claim.name === 'string' &&
      claim.name &&
      wish(claim.name) === claim.name &&
      Number.isSafeInteger(claim.since) &&
      claim.since > 0 &&
      claim.since <= now() + 30000
    ) {
      const row = { key: id, name: claim.name, since: claim.since }
      if (old?.name === row.name && old.since === row.since) return
      peers.set(id, row)
      if (mine && nameKey(row.name) === nameKey(mine.name) && first(row, mine)) choose()
    } else if (!peers.delete(id)) return
    changed(state())
  }
  function select(value) {
    const name = wish(value)
    if (name === null) return false
    wanted = name
    choose()
    changed(state())
    return true
  }
  function visibility() {
    const next = !!online()
    if (visible === next) return
    visible = next
    choose()
    changed(state())
  }
  return {
    state,
    select,
    visibility,
    peer,
    claim: () => mine && { name: mine.name, since: mine.since },
  }
}

// Network process. The viewer's very first command can arrive before discovery
// is ready. Start the exchange explicitly once its isolated sockets exist.
export function bindHome(options, ipc = process) {
  function send(message) {
    if (ipc.connected) ipc.send(message, () => {})
  }
  const claims = homeClaims({ ...options, changed: (state) => send({ type: 'home-state', state }) })
  function ready() {
    ipc.on('message', (message) => {
      if (message?.type !== 'home-select' || !Number.isSafeInteger(message.id)) return
      if (!claims.select(message.wanted)) return
      // Allow the local call and its reciprocal reply to arrive before the
      // first UI confirmation. Later changes are pushed through the same IPC.
      const reply = () => send({ type: 'home-state', id: message.id, state: claims.state() })
      if (message.wanted && options.online()) setTimeout(reply, 450).unref()
      else reply()
    })
    send({ type: 'home-ready' })
  }
  return { ...claims, ready }
}

// Owner process. Only this process knows the preference file. An address
// selected in the UI is durable even before the network process says ready.
export function attachHome(core, { dir }) {
  const file = join(dir, 'home-name.json')
  let wanted = '',
    ready = false,
    serial = 0,
    failed = false,
    damaged = false,
    original = {}
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat) {
      if (!stat.isFile() || stat.nlink !== 1) throw Error('Bad preference')
      let data
      try {
        if (stat.size <= 65536) data = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
      }
      if (Number.isInteger(data?.v) && data.v !== 1) throw Error('Written by a newer program')
      if (
        stat.size > 512 ||
        data?.v !== 1 ||
        (Object.hasOwn(data, 'wanted') && wish(data.wanted) === null)
      )
        damaged = true
      else {
        original = data
        wanted = wish(data.wanted ?? '')
      }
    }
  } catch {
    failed = true
  }
  const empty = () => ({ wanted, name: '', conflict: false, online: false, peers: [] })
  let current = empty()
  const pending = new Map()
  const state = () => (failed ? { ...current, error: 'unavailable' } : current)
  function acknowledge(id, ok) {
    const request = pending.get(id)
    if (!request) return
    pending.delete(id)
    request.done(ok && request.wanted === wanted ? state() : { ...state(), error: 'unavailable' })
  }
  function sync() {
    if (!ready || !core.connected) return
    const id = serial
    core.send({ type: 'home-select', wanted, id }, (err) => {
      if (err) acknowledge(id, false)
    })
  }
  core.on('message', (msg) => {
    if (msg?.type === 'home-ready') {
      ready = true
      sync()
    } else if (msg?.type === 'home-state') {
      if (msg.state.wanted === wanted) current = msg.state
      // Startup coalesces pending selections into the most recent wish.
      // An obsolete request must never receive success for a different name.
      if (msg.id !== undefined)
        for (const id of pending.keys()) {
          if (id <= msg.id) acknowledge(id, msg.state.wanted === wanted)
        }
    }
  })
  core.on('disconnect', () => {
    ready = false
    current = empty()
    for (const id of pending.keys()) acknowledge(id, false)
  })
  async function set(value) {
    const name = wish(value)
    if (name === null) return { ...current, error: 'invalid' }
    if (failed || !core.connected || pending.size >= 8) return { ...current, error: 'unavailable' }
    try {
      if (wanted !== name || !Object.hasOwn(original, 'wanted')) {
        const temp = join(dir, 'home-name-' + randomUUID() + '.new')
        // Keep unknown owner fields private and preserve them when this name changes.
        const next = { ...original, v: 1, wanted: name },
          text = JSON.stringify(next) + '\n'
        if (Buffer.byteLength(text) > 512) return { ...current, error: 'unavailable' }
        fs.writeFileSync(temp, text, { flag: 'wx', mode: 0o600, flush: true })
        if (damaged) setAside(file)
        fs.renameSync(temp, file)
        damaged = false
        original = next
        wanted = name
        current = { ...current, wanted, name: '', conflict: false }
      }
    } catch {
      return { ...current, error: 'unavailable' }
    }
    const id = ++serial
    return new Promise((done) => {
      const timer = setTimeout(() => acknowledge(id, false), 4000)
      pending.set(id, {
        wanted,
        done: (result) => {
          clearTimeout(timer)
          done(result)
        },
      })
      sync()
    })
  }
  return { state, set }
}
