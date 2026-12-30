// Connect the network core to its selected meeting points and combine their live rosters.
// net/node.mjs owns the connections. A point cannot authorize a change to the owner's draft.
import { verified, proofEnd, retirement } from '../net/retirement.mjs'
import {
  authentic,
  validSignature,
  inspect,
  join,
  keyId,
  keyPattern,
  locator,
  remember,
  signed,
} from './cards.mjs'
import { wireRange, notice, range } from '../net/versions.mjs'
import { dial, endpoint } from './wire.mjs'
import { guestHost } from './guest-host.mjs'
import { transfers } from './transfer.mjs'

const limits = {
  frame: 128 * 1024,
  fragments: 32,
  backlog: 512 * 1024,
  handshake: 8000,
  clock: 120_000,
  control: 20,
}
async function read(point, path) {
  const res = await fetch(point.url + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  })
  if (!res.ok) {
    await res.body?.cancel()
    return null
  }
  const parts = []
  let total = 0
  for await (const part of res.body) {
    total += part.length
    if (total > limits.frame) throw Error('Oversized reply')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString())
}

// current() is N0's publication object, including visible, beacon and public space. Optional
// adapters provide the public files and the local snapshot. visit(pose) receives a traveller and
// returns the others present. A point can also hibernate and answer the ping after 15 s idle. After
// a longer silence the line is dead, even if the operating system still reports it open (router
// restarted, network changed).
export function connect({
  points,
  privateKey,
  current,
  versions = wireRange,
  notify = () => {},
  home = () => [],
  publicFile,
  receiveTalk,
  guests,
  upload,
  memory = () => {},
  visit = (pose) => {
    notify('pose', pose)
  },
  silence = 40_000,
}) {
  const key = keyId(privateKey),
    high = new Map(),
    visible = new Map()
  const pool = points.map(({ url, key }) => {
    if (!keyPattern.test(key)) throw Error('Expected a pinned meeting point')
    return { url: endpoint(url), key, cards: new Map(), failures: 0, next: 0 }
  })
  if (new Set(pool.map((p) => p.key)).size !== pool.length) throw Error('Duplicate point')
  const active = () => pool.filter((p) => p.live && !p.line.ended)
  let stopped = false,
    asleep = true
  const retired = new Map()
  function depart(proof, via) {
    if (!verified(proof) || proof.key === key || retired.get(proof.key)?.seq >= proof.seq) return
    if (high.get(proof.key)?.seq >= proof.seq || visible.get(proof.key)?.beacon.seq >= proof.seq)
      return
    // When full, the oldest entry is dropped. An error here would cut the line repeatedly.
    if (retired.size >= 25000 && !retired.has(proof.key))
      retired.delete(retired.keys().next().value)
    retired.set(proof.key, proof)
    for (const point of pool)
      if (point.cards.get(proof.key)?.seq < proof.seq) point.cards.delete(proof.key)
    memory('retired', { proof, via })
    merge()
  }
  function merge(hidden) {
    const next = new Map()
    for (const point of active())
      for (const [k, beacon] of point.cards) {
        if (
          k === key ||
          Date.parse(beacon.expires) <= Date.now() ||
          high.get(k)?.seq !== beacon.seq
        )
          continue
        if (!next.has(k)) next.set(k, { beacon, address: '', port: 0, open: false, via: point.key })
      }
    const lan = home()
    for (const peer of lan.peers ?? lan)
      if (peer.beacon.key !== key) next.set(peer.beacon.key, peer)
    for (const [k, p] of next) if (retired.get(k)?.seq >= p.beacon.seq) next.delete(k)
    for (const [k, old] of visible)
      if (!next.has(k)) {
        visible.delete(k)
        // Only a withdrawal of this card counts. A withdrawal from an earlier absence says nothing
        // about a node that has just fallen silent.
        const proof = retired.get(k)?.seq >= old.beacon.seq ? retired.get(k) : undefined
        if (proof || k === hidden) stream.forget(k)
        notify(
          'go',
          proof
            ? { ...old, withdrawn: true, proof }
            : k === hidden
              ? { ...old, withdrawn: true }
              : old,
        )
      }
    for (const [k, p] of next) {
      const was = visible.get(k)
      visible.set(k, p)
      if (!was) notify('come', p)
      else if (
        p.beacon.seq !== was.beacon.seq ||
        p.via !== was.via ||
        p.address !== was.address ||
        p.port !== was.port ||
        p.open !== was.open ||
        p.line !== was.line ||
        !!p.here !== !!was.here
      )
        notify('change', p)
    }
  }
  // When full, a sequence floor that nothing on screen or on a point card needs is dropped first.
  // An error would cut the line permanently.
  function makeRoom() {
    for (const k of high.keys())
      if (!visible.has(k) && !pool.some((p) => p.cards.has(k))) return high.delete(k)
    high.delete(high.keys().next().value)
  }
  function keep(point, card, q) {
    if (retired.get(card?.key)?.seq >= card?.seq) return false
    const why = inspect(card, high, q)
    if (why) {
      if (why === 'sequence' && high.get(card?.key)?.seq > card.seq) return false
      throw Error('Rejected card: ' + why)
    }
    if (card.key !== key) {
      if (point.cards.size >= 256 && !point.cards.has(card.key))
        point.cards.delete(point.cards.keys().next().value)
      if (!high.has(card.key) && high.size >= 4096) makeRoom()
      high.set(card.key, remember(card))
      // Anonymous HTTP requests must never seed the next live snapshot.
      if (point.live || point.accepting) point.cards.set(card.key, card)
    }
    return true
  }
  function route(to, body, preferred, attempt = 0, turn) {
    if (stopped || !current().visible) throw Error('Stopped')
    const ways = active().sort((a, b) => Number(b.cards.has(to)) - Number(a.cards.has(to)))
    const line = ways.find((p) => p.line === preferred)?.line ?? ways[attempt % ways.length]?.line
    if (!line || !line.send({ type: 'relay', to, body, turn })) throw Error('No relay')
    return line
  }
  // A socket outage briefly takes the card out of the roster. Wait for the pinned line and check
  // the card again.
  const reconnecting = new Map()
  async function recover(remote, signal) {
    const end = Date.now() + 10000
    let next = 0
    while (
      Date.now() < end &&
      !stopped &&
      !signal?.aborted &&
      current().visible &&
      !retired.has(remote) &&
      !visible.has(remote)
    ) {
      if (active().length && Date.now() >= next) {
        if (!reconnecting.has(remote)) {
          reconnecting.set(
            remote,
            lookup(remote)
              .catch(() => null)
              .finally(() => reconnecting.delete(remote)),
          )
        }
        await reconnecting.get(remote)
        next = Date.now() + 2500
      }
      if (!visible.has(remote)) await new Promise((done) => setTimeout(done, 150))
    }
  }
  const stream = transfers({
    key,
    privateKey,
    current,
    visit,
    publicFile,
    route,
    receiveTalk,
    upload,
    recover,
    cardOf: (k) => visible.get(k)?.beacon,
  })
  const browser = guestHost({ key, privateKey, current, guests, upload })
  function disconnected(p) {
    if (p.line) browser.lost(p.line)
    stream.lost(p.line)
    p.line = null
    p.live = false
    p.connecting = false
    p.cards.clear()
    const base = Math.min(60_000, 300 * 2 ** Math.min(8, p.failures++))
    p.next = Date.now() + base * (0.6 + Math.random() * 0.8)
    if (!stopped) merge()
  }
  function past(p, line, msg) {
    const { rows, kind, more } = msg
    const proofs = kind === 'proofs'
    if (
      kind !== line.kind ||
      !Array.isArray(rows) ||
      rows.length > (proofs ? 128 : 16) ||
      (more && !rows.length)
    )
      return line.close(1008)
    line.offset += rows.length
    if (proofs) {
      for (const item of rows) depart(item, p.key)
    } else {
      memory('past', { via: p.key, rows })
    }
    // Read all withdrawals first, then at most the program's 64 hearsay slots.
    if (more && line.offset < (proofs ? 25000 : 64)) {
      const next = () => {
        if (p.line === line && p.live) line.send({ type: 'past', kind, offset: line.offset })
      }
      if (proofs && line.offset % 2048 === 0) setTimeout(next, 1050).unref()
      else next()
    } else if (proofs) {
      line.offset = 0
      line.kind = 'cards'
      line.send({ type: 'past', kind: 'cards', offset: 0 })
    } else line.kind = null
  }
  function queueWithdrawal(proof, targets, delay = 0) {
    if (!verified(proof) || proof.key !== key || current().visible) return
    for (const p of pool)
      if (targets.includes(p.key) && (!p.pending || proof.seq > p.pending.seq)) {
        p.pending = proof
        p.retryAt = Date.now() + delay
        p.attempts = 0
      }
  }
  function sendProof(p, line, proof) {
    line.send(signed({ type: 'bye', key, nonce: line.nonce, point: p.key, proof }, privateKey))
    setTimeout(() => line.close(), limits.handshake).unref()
  }
  function receipt(p, line, msg) {
    if (
      p.pending &&
      msg?.type === 'retired' &&
      msg.key === p.key &&
      msg.nonce === line.nonce &&
      msg.to === key &&
      msg.seq === p.pending.seq &&
      validSignature(msg)
    ) {
      p.pending = null
      memory('receipt', { via: p.key, key, seq: msg.seq })
    }
    line.close()
  }
  async function retry(p) {
    p.sending = true
    p.retryAt = Date.now() + Math.min(300_000, 1000 * 2 ** Math.min(9, p.attempts++))
    try {
      const line = await dial(p.url, limits)
      if (!p.pending || stopped || current().visible) return line.close()
      const timer = setTimeout(() => line.close(), limits.handshake)
      line.once('close', () => clearTimeout(timer))
      line.on('message', (msg) => {
        if (!p.pending || stopped || current().visible) return line.close()
        if (line.nonce) return receipt(p, line, msg)
        if (!authentic(msg, p.key, limits.clock) || msg.memory !== 1) return line.close()
        line.nonce = msg.nonce
        sendProof(p, line, p.pending)
      })
      await new Promise((resolve) => line.once('close', resolve))
    } catch {
      // Wait for the next local retry.
    } finally {
      p.sending = false
    }
  }
  async function open(p) {
    p.connecting = true
    try {
      const line = await dial(p.url, limits)
      if (stopped || !current().visible) {
        line.close()
        disconnected(p)
        return
      }
      p.line = line
      const timer = setTimeout(() => {
        if (!p.live) line.close()
      }, limits.handshake)
      line.once('close', () => {
        clearTimeout(timer)
        disconnected(p)
      })
      line.on('message', (msg) => {
        if (stopped) return line.close()
        if (!current().visible) return receipt(p, line, msg)
        if (typeof msg?.type !== 'string') return line.close(1008)
        if (msg?.type === 'turn' && p.live) return stream.turn(msg, line)
        if (
          !['challenge', 'welcome', 'guest', 'relay', 'seen', 'gone', 'version', 'past'].includes(
            msg.type,
          )
        )
          return
        if (msg.type === 'version') {
          if (
            msg.nonce === line.nonce &&
            msg.key === p.key &&
            msg.to === key &&
            notice(versions, msg) &&
            validSignature(msg)
          )
            notify('compatibility', notice(versions, msg))
          return
        }
        if (msg.type === 'challenge' && !line.nonce) {
          if (!authentic(msg, p.key, limits.clock)) return line.close(1008)
          if (!range(msg)) return line.close(1008)
          const why = notice(versions, msg)
          if (why) {
            notify('compatibility', why)
            return line.close(1008)
          }
          line.nonce = msg.nonce
          return publish(p)
        }
        if (msg.type === 'welcome' && line.nonce && !p.live) {
          if (!Array.isArray(msg.cards) || msg.cards.length > 16) return line.close(1008)
          p.cards.clear()
          p.accepting = true
          try {
            for (const card of msg.cards) keep(p, card)
          } finally {
            p.accepting = false
          }
          // A capability hint only. The local program owns the site URL.
          p.guestOrigin =
            typeof msg.guestOrigin === 'string' && msg.guestOrigin.length <= 512
              ? msg.guestOrigin
              : null
          p.live = true
          p.since = Date.now()
          if (msg.memory === 1) {
            line.kind = 'proofs'
            line.offset = 0
            line.send({ type: 'past', kind: 'proofs', offset: 0 })
          }
          return merge()
        }
        if (!p.live) return line.close(1008)
        if (msg.type === 'guest' && msg.to === key) return browser.receive(msg, line)
        if (msg.type === 'relay' && msg.to === key) return stream.receive(msg.from, msg.body, line)
        if (msg.type === 'seen') keep(p, msg.beacon)
        else if (msg.type === 'past') return past(p, line, msg)
        else if (msg.type === 'gone') {
          if (msg.proof) {
            if (msg.reason !== 'withdrawn' || msg.proof.key !== msg.key) return line.close(1008)
            return depart(msg.proof, p.key)
          }
          p.cards.delete(msg.key)
          // Older points never identified a disconnect. Fail closed locally.
          if (msg.reason !== 'left') {
            if (!visible.has(msg.key)) memory('forgotten', { key: msg.key, via: p.key })
            return merge(msg.key)
          }
        } else return line.close(1008)
        merge()
      })
    } catch {
      disconnected(p)
    }
  }
  function publish(p) {
    const pub = current(),
      line = p.line
    if (!line?.nonce || !pub.visible || line.ended || pub.beacon.seq === line.seq) return
    line.send(join(privateKey, pub.beacon, p.key, line.nonce, undefined, !!guests, versions))
    line.seq = pub.beacon.seq
  }
  function hide() {
    browser.lost()
    stream.stop()
    if (!stopped && current().proof)
      queueWithdrawal(
        current().proof,
        pool.map((p) => p.key),
        1500,
      )
    for (const p of pool) {
      const l = p.line
      if (!l || l.ended) continue
      if (l.nonce && !current().visible) {
        const proof = current().proof ?? retirement(privateKey, current().beacon.seq)
        sendProof(p, l, proof)
      } else l.close()
      p.live = false
      p.cards.clear()
    }
    asleep = true
    merge()
  }
  function prompt() {
    if (stopped) return
    const now = Date.now()
    for (const [k, proof] of retired) if (proofEnd(proof) <= now) retired.delete(k)
    for (const [k, h] of high) if (h.until <= now) high.delete(k)
    browser.sweep()
    stream.sweep()
    if (!current().visible) {
      if (!asleep) return hide()
      for (const p of pool)
        if (p.pending) {
          if (proofEnd(p.pending) <= now) p.pending = null
          else if (!p.sending && now >= p.retryAt) void retry(p)
        }
      return merge()
    }
    for (const p of pool) p.pending = null
    asleep = false
    let need = 2 - pool.filter((p) => p.connecting).length
    for (const p of pool) {
      if (p.live && now - p.since > 15_000) p.failures = 0
      if (p.line && !p.line.ended && performance.now() - p.line.heard > silence)
        p.line.socket.destroy()
      // A ping of the protocol is answered without work in the meeting point.
      if (
        p.live &&
        !p.line.ended &&
        performance.now() - p.line.heard >= 15000 &&
        now >= (p.pingAfter ?? 0)
      ) {
        p.line.ping()
        p.pingAfter = now + 15000
      }
      if (need > 0 && !p.connecting && p.next <= now) {
        need--
        open(p)
      }
      if (p.live) publish(p)
    }
    merge()
  }
  const sources = () => [...new Set([...active(), ...pool])].slice(0, 2)
  async function lookup(query) {
    if (stopped) throw Error('Stopped')
    const q = locator(query)
    const result = await Promise.allSettled(
      sources().map(async (p) => {
        const card = await read(p, '/lookup?q=' + encodeURIComponent(q))
        if (stopped || !card || !keep(p, card, q)) return null
        if (p.live) p.line.send({ type: 'watch', keys: [card.key] })
        return card
      }),
    )
    merge()
    return (
      result
        .map((r) => r.value)
        .filter(Boolean)
        .sort((a, b) => b.seq - a.seq)[0] ?? null
    )
  }
  async function browse(options = {}, which = 0) {
    if (stopped) throw Error('Stopped')
    const p = sources()[which]
    const page = await read(p, '/cards?' + new URLSearchParams(options))
    if (stopped || !Array.isArray(page?.cards) || page.cards.length > 16)
      throw Error('Invalid page')
    page.cards = page.cards.filter((b) => keep(p, b))
    if (p.live) p.line.send({ type: 'watch', keys: page.cards.map((b) => b.key) })
    merge()
    return page
  }
  const tick = setInterval(prompt, 200)
  prompt()
  return {
    prompt,
    lookup,
    browse,
    depart,
    queueWithdrawal,
    targets: () => pool.map((p) => p.key),
    request: stream.request,
    talk: stream.talk,
    clearDownloads: stream.forget,
    acceptsGuests: (origin, line) =>
      !!origin && active().some((p) => p.guestOrigin === origin && (!line || line === p.line)),
    snapshot: () => ({ peers: [...visible.values()], via: active().map((p) => p.key) }),
    stop() {
      stopped = true
      clearInterval(tick)
      hide()
    },
  }
}
