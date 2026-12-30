// Public, append-only grants. The issuer and user sign a commitment only.
// Each attached opening has its own random salt and can be dropped on return.
import { randomBytes, randomInt } from 'node:crypto'
import { keyId, signed, validSignature } from '../net/protocol.mjs'
import { nameKey, normalizeName, parseAddress } from './address.mjs'
import {
  History,
  checkHistory,
  checkWitness,
  digest,
  isHash,
  replace,
  remove,
  route,
  witness,
  EMPTY,
  requireThat as check,
} from './proof.mjs'

export const FULL_LIMIT = 50_000
const DAY = 86_400_000,
  SKEW = 300_000,
  WAIT = 90 * DAY,
  REDEEM = 30 * DAY
const CHANGE = 'name-change/2',
  ENTRY = 'name-entry/2'
const initial = Object.freeze({ seq: 0, hash: '' })
const time = (t) => Number.isSafeInteger(t) && t > 0 && t <= 8_640_000_000_000_000
const publicId = (s) =>
  typeof s === 'string' &&
  /^ed25519:[A-Za-z0-9_-]{43}$/.test(s) &&
  Buffer.from(s.slice(8), 'base64url').toString('base64url') === s.slice(8)
const signature = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{86}$/.test(s)
const random = () => randomBytes(24).toString('base64url')
const nonce = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{32}$/.test(s)
export const KEY_WAIT = 7 * DAY
// The operator certifies when a key first presented a valid signed request.
// The receipt goes only to that owner. It binds neither a name nor a machine.
export function validAge(receipt, owner, issuer, now = Date.now()) {
  return (
    receipt &&
    Object.keys(receipt).sort().join(' ') === 'at key owner sig type' &&
    receipt.type === 'name-age/1' &&
    receipt.key === issuer &&
    receipt.owner === owner &&
    publicId(owner) &&
    publicId(issuer) &&
    time(receipt.at) &&
    time(receipt.at + KEY_WAIT) &&
    receipt.at <= now + SKEW &&
    signature(receipt.sig) &&
    validSignature(receipt)
  )
}
function requireAge(receipt, owner, issuer, key, at) {
  if (receipt != null) check(validAge(receipt, owner, issuer, at), 'age')
  if (receipt && at >= receipt.at + KEY_WAIT) return
  const age = receipt ?? signed({ type: 'name-age/1', owner, at, key: issuer }, key)
  throw Object.assign(Error('young'), { code: 'young', age })
}
const id = (area, name) => area + '/' + nameKey(name)
const fields = (object, keys) =>
  check(
    object &&
      Object.getPrototypeOf(object) === Object.prototype &&
      Object.keys(object).length === keys.length &&
      keys.every((k) => Object.hasOwn(object, k)),
    'schema',
  )
const actionKeys = 'type op area slot commitment issuer at prev owner spare key sig accept'.split(
  ' ',
)
const bodyKeys = 'request at since until reason round'.split(' ')
const stampKeys = 'type seq prev history root binding at key sig'.split(' ')
const entryKeys = ['body', 'stamp', 'opening']
const commitment = (opening) => digest({ type: 'name-opening/2', ...opening })
// A historical index root must not provide a second, unsalted comparison
// against the public binding. Gone names leave no branches in the live trie.
const leafValue = (binding, opening) => digest({ binding, salt: opening.salt })
const roundTag = (area, name, slot, issuer) =>
  digest(
    signed(
      {
        type: 'private-return/2',
        area,
        slot,
        alias: nameKey(name),
      },
      issuer,
    ).sig,
  ) // local deterministic signature never leaves the operator

function cursor(head) {
  check(
    head &&
      Number.isSafeInteger(head.seq) &&
      head.seq >= 0 &&
      (head.seq ? isHash(head.hash) : head.hash === ''),
    'cursor',
  )
  return { seq: head.seq, hash: head.hash }
}
function receipt(action) {
  return { type: 'name-accept/2', key: action.owner, change: digest(action) }
}
export function change(
  { op, area, name, domain, slot, issuer, prev, owner, spare },
  privateKey,
  at = Date.now(),
) {
  const opening = { name, domain, salt: random() }
  const action = signed(
    {
      type: CHANGE,
      op,
      area,
      slot: slot || random(),
      commitment: commitment(opening),
      issuer,
      at,
      prev,
      owner,
      spare,
      key: keyId(privateKey),
    },
    privateKey,
  )
  return { ...action, accept: '', opening }
}
export function accept(request, nextPrivate) {
  const { accept: ignored, opening, ...action } = request
  check(
    action.op === 'move' &&
      action.owner === keyId(nextPrivate) &&
      commitment(opening) === action.commitment &&
      validSignature(action),
    'offer',
  )
  return { ...action, accept: signed(receipt(action), nextPrivate).sig, opening }
}
function view(area, name, row, now) {
  if (!row) return { area, name, status: 'free' }
  const { body, opening } = row
  if (!opening) return { area, name, status: 'unknown' }
  const { request, at, since, until, reason } = body
  const { owner, spare, slot } = request
  const warnAt = until - at > 30 * DAY ? until - 30 * DAY : until
  const status = reason ? 'frozen' : now >= until ? 'expired' : now >= warnAt ? 'warning' : 'active'
  return {
    area,
    name: opening.name,
    status,
    owner,
    spare,
    domain: opening.domain,
    since,
    until,
    reason,
    warnAt,
    at,
    slot,
    binding: digest(body),
  }
}
function checkStamp(stamp, key, now) {
  fields(stamp, stampKeys)
  check(
    stamp.type === ENTRY &&
      stamp.key === key &&
      Number.isSafeInteger(stamp.seq) &&
      stamp.seq > 0 &&
      (stamp.seq === 1
        ? stamp.history === '' && stamp.prev === ''
        : isHash(stamp.history) && isHash(stamp.prev)) &&
      isHash(stamp.root) &&
      isHash(stamp.binding),
    'header',
  )
  check(time(stamp.at) && time(now) && stamp.at <= now + SKEW, 'clock')
  check(validSignature(stamp), 'issuer-signature')
}
function checkOpening(opening, request, rule) {
  fields(opening, ['name', 'domain', 'salt'])
  const { name, domain, salt } = opening
  check(
    typeof name === 'string' &&
      normalizeName(name) === name &&
      nonce(salt) &&
      commitment(opening) === request.commitment,
    'opening',
  )
  if (rule.proof === 'domain') {
    const host = parseAddress(domain)
    check(host?.kind === 'domain' && !host.room && host.name === domain, 'domain')
  } else check(rule.proof === 'none' && domain === '', 'proof-required')
}
function set(map, k, value, undo) {
  if (undo) {
    const old = map.get(k)
    undo.push(() => set(map, k, old))
  }
  if (value === undefined) map.delete(k)
  else map.set(k, value)
}

export class Book {
  #areas = new Map()
  #entries = []
  #log = new History()
  #states = new Map() // issuer -> live index and latest signed header
  #records = new Map() // random slot -> latest grant
  #names = new Map() // folded name -> slot, live attachments only
  #owners = new Map()
  #draws = new Map() // no plain spelling or opening, even for applications
  #retired = new Map()
  #missing = new Map() // opening already erased ahead of a later release page
  #light = new Map()
  conflicts = []

  constructor(areaRows) {
    for (const { id, open, key, days, proof } of areaRows) {
      if (!open) continue
      check(
        !this.#areas.has(id) &&
          !['home', 'central', 'city', 'land'].includes(id) &&
          publicId(key) &&
          Number.isSafeInteger(days) &&
          days > 0 &&
          days <= 36500,
        'area',
      )
      this.#areas.set(id, { key, days, proof })
    }
  }
  get size() {
    return this.#entries.length
  }
  get complete() {
    return !this.#missing.size
  }
  get partial() {
    return !!this.#light.size
  }
  head(area) {
    let pinned = this.#light.get(this.#areas.get(area)?.key)?.head
    if (area === undefined)
      for (const { head } of this.#light.values()) {
        if (!pinned || head.seq > pinned.seq) pinned = head
      }
    if (pinned?.seq > this.size) return { ...pinned }
    return { seq: this.size, hash: this.#log.at(this.size) }
  }
  dump() {
    return this.#entries.slice()
  }
  #rule(area, name) {
    const row = this.#areas.get(area)
    check(row, 'area')
    check(typeof name === 'string' && normalizeName(name) === name, 'name')
    return row
  }
  lookup(area, name, now = Date.now()) {
    const { key } = this.#rule(area, name)
    const cache = this.#light.get(key),
      ref = id(area, name)
    if (cache?.head.seq > this.size) {
      if (!cache.rows.has(ref)) return { area, name, status: 'unknown' }
      return view(area, name, cache.rows.get(ref), now)
    }
    if (!this.complete || this.partial) return { area, name, status: 'unknown' }
    return view(area, name, this.#records.get(this.#names.get(ref)), now)
  }
  owned(owner, now = Date.now(), includeExpired = false) {
    const out = []
    const add = (entry) => {
      const r = entry?.body.request
      if (!entry?.opening || r.owner !== owner) return
      const row = view(r.area, entry.opening.name, entry, now)
      if (
        ['active', 'warning'].includes(row.status) ||
        (includeExpired && ['expired', 'frozen'].includes(row.status))
      )
        out.push(row)
    }
    if (this.complete && !this.partial)
      for (const slot of this.#owners.get(owner)?.values() ?? []) add(this.#records.get(slot))
    for (const { rows } of this.#light.values()) for (const row of rows.values()) add(row)
    return out
  }

  request({ op, area, name, spare, domain }, ownerPrivate, now = Date.now(), next) {
    const { key: issuer } = this.#rule(area, name)
    const old = this.lookup(area, name, now)
    check(old.status !== 'unknown', 'lookup')
    const key = keyId(ownerPrivate),
      owner = typeof next === 'string' ? next : next ? keyId(next) : key
    const fresh = op === 'claim' || op === 'apply',
      move = op === 'move' || op === 'recover'
    const request = change(
      {
        op,
        area,
        name: fresh ? name : old.name,
        issuer,
        prev: old.binding ?? '',
        slot: old.slot,
        owner,
        spare: spare ?? (move ? old.owner : old.spare) ?? '',
        domain: domain ?? old.domain ?? '',
      },
      ownerPrivate,
      now,
    )
    return next && typeof next !== 'string' ? accept(request, next) : request
  }

  #inspect(body, opening, now) {
    fields(body, bodyKeys)
    const { request, at, since, until, reason, round } = body
    fields(request, actionKeys)
    const { area, slot, issuer, op, prev, owner, spare, key, accept, ...rest } = request
    const rule = this.#areas.get(area)
    check(
      rule &&
        issuer === rule.key &&
        rest.type === CHANGE &&
        nonce(slot) &&
        isHash(request.commitment) &&
        ['claim', 'renew', 'move', 'recover', 'release', 'apply'].includes(op) &&
        ((prev === '' && ['claim', 'apply'].includes(op)) || isHash(prev)) &&
        publicId(owner) &&
        publicId(spare) &&
        owner !== spare,
      'request',
    )
    check(
      time(at) && time(since) && time(until) && time(request.at) && at <= now + SKEW && since <= at,
      'clock',
    )
    const draw = op === 'apply' && until > at
    check(draw ? request.at <= at + SKEW : Math.abs(at - request.at) <= SKEW, 'clock')
    if (op === 'release' || op === 'apply') {
      check(
        opening === null &&
          !reason &&
          isHash(round) &&
          since === at &&
          until === at + (draw ? REDEEM : 0),
        'round',
      )
    } else {
      check(round === '' && (op !== 'renew' || area !== 'play'), 'request')
      check((op === 'renew' || since === at) && until === at + rule.days * DAY, 'clock')
      if (opening !== null) checkOpening(opening, request, rule)
    }
    check(
      typeof reason === 'string' &&
        reason.length <= 240 &&
        reason === reason.trim() &&
        !/[\p{Cc}\p{Cf}]/u.test(reason),
      'reason',
    )
    const { accept: ignored, ...action } = request
    check(validSignature(action), 'owner-signature')
    if (op === 'move') {
      check(
        key !== owner &&
          key === spare &&
          signature(accept) &&
          validSignature({ ...receipt(action), sig: accept }),
        'acceptance',
      )
    } else check(key === owner && accept === '', 'owner')
    return rule
  }
  #limit(owner, area, slot, at) {
    for (const [otherArea, other] of this.#owners.get(owner) ?? []) {
      const grant = this.#records.get(other).body
      if (other === slot || (!grant.reason && at >= grant.until)) continue
      if (otherArea === area) return 'area-limit'
    }
  }
  #eligible(draw, at) {
    return [...draw.applications.values()].filter((r) => !this.#limit(r.owner, r.area, r.slot, at))
  }
  #transition(body, opening, now) {
    const { key } = this.#inspect(body, opening, now)
    const { request: r, at, since, reason, round } = body,
      { slot, op, area } = r
    const previous = this.#records.get(slot),
      old = previous?.body
    const ref = opening ? id(area, opening.name) : undefined
    const released = op === 'release',
      application = op === 'apply'
    if (reason) {
      check(
        old && !old.reason && now < old.until && digest({ ...body, reason: '' }) === digest(old),
        'freeze',
      )
    } else {
      check(at === now, 'clock')
      if (application) {
        const draw = this.#draws.get(round)
        check(
          draw && !draw.frozen && draw.area === area && !draw.winner && !old && r.prev === '',
          'round',
        )
        const prior = draw.applications.get(r.owner)
        if (body.until === at) {
          check(at < draw.deadline, 'deadline')
          check(!prior, 'duplicate')
        } else {
          check(at >= draw.deadline, 'deadline')
          check(prior && digest(prior) === digest(r), 'application')
        }
      } else if (op === 'claim') {
        const used = ref && this.#names.get(ref)
        check(!this.#retired.has(slot), 'retired')
        check(!used || used === slot, r.prev ? 'taken' : 'stale')
        check(r.prev === (old ? digest(old) : ''), 'stale')
        if (old) {
          check(!old.reason, 'frozen')
          check(old.request.area === area && at >= old.until, 'taken')
          check(
            !opening ||
              (previous.opening && nameKey(previous.opening.name) === nameKey(opening.name)),
            'identity',
          )
        }
      } else {
        check(old && r.prev === digest(old) && old.request.area === area, 'stale')
        check(!old.reason || released, 'frozen')
        check(released || at < old.until, 'expired')
        check(r.key === (op === 'recover' ? old.request.spare : old.request.owner), 'owner')
        if (op === 'move' || op === 'recover') {
          check(r.owner === old.request.spare && r.spare === old.request.owner, 'spare')
        } else check(r.spare === old.request.spare, 'spare')
        if (!released) {
          check(!opening || previous.opening, 'opening')
          if (opening)
            check(
              opening.name === previous.opening.name && opening.domain === previous.opening.domain,
              'identity',
            )
        }
        check(since === (op === 'renew' ? old.since : at), 'since')
        if (released) check(!this.#draws.has(round) && time(at + WAIT), 'round')
      }
      if (!released) {
        const limit = this.#limit(r.owner, area, slot, at)
        check(!limit, limit)
      }
    }
    const binding = digest(body)
    let tree = this.#states.get(key)?.tree
    if (ref) tree = replace(tree, route(ref), leafValue(binding, opening))
    else if (!application && previous?.opening)
      tree = remove(tree, route(id(area, previous.opening.name)))
    return { tree, binding, key, ref }
  }

  // This question requires the private issuer. Public copies cannot recover
  // a retired spelling, nor can they promise that a missing name is available.
  #reservation(area, name, areaPrivate, now) {
    for (const [round, draw] of [...this.#draws].reverse()) {
      if (draw.area !== area || (draw.winner && now >= draw.until)) continue
      if (roundTag(area, name, draw.slot, areaPrivate) === round) return { round, draw }
    }
  }
  draw(area, name, areaPrivate, now = Date.now()) {
    check(this.#rule(area, name).key === keyId(areaPrivate), 'issuer')
    const found = this.#reservation(area, name, areaPrivate, now)
    check(found && !found.draw.winner && now >= found.draw.deadline, 'deadline')
    return this.#pick(found.round, found.draw, areaPrivate, now)
  }
  // An operator's scheduled pass needs neither the old spelling nor any
  // applicant's opening. Repeated passes cannot re-draw a winner.
  drawDue(areaPrivate, now = Date.now()) {
    const key = keyId(areaPrivate),
      awards = []
    for (const [round, draw] of this.#draws) {
      if (
        draw.frozen ||
        draw.winner ||
        now < draw.deadline ||
        this.#areas.get(draw.area)?.key !== key
      )
        continue
      const award = this.#pick(round, draw, areaPrivate, now)
      if (award) awards.push(award)
    }
    return awards
  }
  #pick(round, draw, areaPrivate, now) {
    const eligible = this.#eligible(draw, now)
    if (!eligible.length) return null
    const request = eligible[randomInt(eligible.length)]
    return this.#seal(
      { request, at: now, since: now, until: now + REDEEM, reason: '', round },
      null,
      areaPrivate,
      now,
    )
  }
  issue(input, areaPrivate, now = Date.now(), { domainVerified = false, age } = {}) {
    const { opening, ...request } = input
    const { area, op, slot } = request,
      rule = this.#rule(area, opening?.name)
    check(rule.key === keyId(areaPrivate), 'issuer')
    checkOpening(opening, request, rule)
    check(rule.proof !== 'domain' || domainVerified === true, 'domain')
    const old = this.#records.get(slot)
    let round = ''
    if (op === 'release') {
      check(
        old?.opening?.name === opening.name && old.opening.domain === opening.domain,
        'identity',
      )
      round = roundTag(area, opening.name, slot, areaPrivate)
    } else if (op === 'claim' || op === 'apply') {
      const found = this.#reservation(area, opening.name, areaPrivate, now)
      check(!found?.draw.frozen, 'frozen')
      if (op === 'apply') {
        check(found && now < found.draw.deadline, 'deadline')
        round = found.round
      } else if (found) {
        const { draw } = found
        check(now >= draw.deadline, 'lottery')
        if (draw.winner) check(draw.winner === request.owner, 'lottery')
        else check(!this.#eligible(draw, now).length, 'lottery')
      }
    }
    const since = op === 'renew' ? (old?.body.since ?? now) : now
    const until = round ? now : now + rule.days * DAY
    return this.#seal(
      { request, at: now, since, until, reason: '', round },
      round ? null : opening,
      areaPrivate,
      now,
      age,
    )
  }
  freeze(area, name, reason, areaPrivate, now = Date.now()) {
    this.#rule(area, name)
    const old = this.#records.get(this.#names.get(id(area, name)))
    check(old && reason, 'reason')
    return this.#seal({ ...old.body, reason }, old.opening, areaPrivate, now)
  }
  #seal(body, opening, areaPrivate, now, age) {
    check(time(now) && now >= (this.#entries.at(-1)?.stamp.at ?? 0), 'clock')
    check(!this.partial && this.complete, 'partial')
    const change = this.#transition(body, opening, now)
    check(change.key === keyId(areaPrivate), 'issuer')
    // Check eligibility only for new grants and applications. Existing signed
    // entries, returns, confirmations, recovery and the draw remain replayable.
    const r = body.request
    if (!body.reason && (r.op === 'claim' || (r.op === 'apply' && body.at === body.until)))
      requireAge(age, r.owner, change.key, areaPrivate, now)
    const stamp = signed(
      {
        type: ENTRY,
        key: change.key,
        seq: this.size + 1,
        prev: this.head().hash,
        at: now,
        history: this.#log.root(this.size),
        binding: change.binding,
        root: change.tree?.hash ?? EMPTY,
      },
      areaPrivate,
    )
    return this.#commit(body, opening, stamp, change)
  }
  #commit(body, opening, stamp, { tree, key, ref }, undo) {
    const grant = Object.freeze({ ...body, request: Object.freeze({ ...body.request }) })
    const entry = Object.freeze({
      stamp: Object.freeze({ ...stamp }),
      body: grant,
      opening: opening && Object.freeze({ ...opening }),
    })
    const r = grant.request,
      { owner, area, slot, op } = r,
      write = (map, k, v) => set(map, k, v, undo)
    if (op === 'apply') {
      const draw = this.#draws.get(body.round)
      if (body.until === body.at) write(draw.applications, owner, r)
      else write(this.#draws, body.round, { ...draw, winner: owner, until: body.until })
    } else {
      const prior = this.#records.get(slot)
      const old = prior?.body.request.owner
      for (const k of new Set(old ? [old, owner] : [owner])) {
        const byArea = new Map(this.#owners.get(k))
        if (k === owner && op !== 'release') byArea.set(area, slot)
        else if (byArea.get(area) === slot) byArea.delete(area)
        write(this.#owners, k, byArea.size ? byArea : undefined)
      }
      if (!opening && prior?.opening) write(this.#names, id(area, prior.opening.name), undefined)
      if (op === 'release') {
        write(this.#records, slot, undefined)
        write(this.#missing, slot, undefined)
        write(this.#retired, slot, true)
        write(this.#draws, body.round, {
          slot,
          area,
          frozen: !!prior.body.reason,
          deadline: body.at + WAIT,
          applications: new Map(),
        })
        // Replace our own immutable entries. Neither the signed body nor
        // any header changes. A rejected page also rolls back the erasure.
        for (let i = 0; i < this.size; i++) {
          const oldEntry = this.#entries[i]
          if (oldEntry.body.request.slot !== slot || !oldEntry.opening) continue
          if (undo)
            undo.push(() => {
              this.#entries[i] = oldEntry
            })
          this.#entries[i] = Object.freeze({ ...oldEntry, opening: null })
        }
      } else {
        write(this.#records, slot, entry)
        if (ref) write(this.#names, ref, slot)
        else write(this.#missing, slot, key)
      }
    }
    this.#entries.push(entry)
    this.#log.append(digest(entry.stamp))
    write(this.#states, key, { tree, stamp: entry.stamp })
    return entry
  }
  #authenticate(entry, now) {
    fields(entry, entryKeys)
    const { body, opening, stamp } = entry
    const rule = this.#inspect(body, opening, now)
    checkStamp(stamp, rule.key, now)
    check(stamp.binding === digest(body), 'binding')
    return digest(stamp)
  }
  #conflict(local, remote) {
    if (this.conflicts.length < 8) this.conflicts.push({ local, remote })
    check(false, 'conflict')
  }
  #append(entry, now, undo) {
    fields(entry, entryKeys)
    const { stamp, body, opening } = entry
    const key = this.#areas.get(body?.request?.area)?.key
    checkStamp(stamp, key, now)
    check(
      stamp.seq === this.size + 1 &&
        stamp.prev === this.#log.at(this.size) &&
        stamp.history === this.#log.root(this.size),
      'chain',
    )
    check(stamp.at >= (this.#entries.at(-1)?.stamp.at ?? 0), 'clock')
    const change = this.#transition(body, opening, stamp.at)
    check(stamp.binding === change.binding, 'binding')
    this.#commit(body, opening, stamp, change, undo)
    // Historical live roots cannot be rebuilt after their openings vanish.
    // Once the last missing attachment is accounted for by a signed return,
    // the current issuer root must match the reconstructed live index.
    if (![...this.#missing.values()].includes(key))
      check(stamp.root === (change.tree?.hash ?? EMPTY), 'binding')
  }
  load(entries, now = Date.now()) {
    check(!this.size && !this.partial, 'load')
    try {
      if (!Array.isArray(entries)) {
        fields(entries, ['pins'])
        check(
          Array.isArray(entries.pins) &&
            entries.pins.length &&
            entries.pins.length <= this.#areas.size,
          'pins',
        )
        for (const stamp of entries.pins) {
          check(
            [...this.#areas.values()].some((a) => a.key === stamp.key) &&
              !this.#light.has(stamp.key),
            'issuer',
          )
          checkStamp(stamp, stamp.key, now)
          this.#light.set(stamp.key, {
            stamp: { ...stamp },
            head: { seq: stamp.seq, hash: digest(stamp) },
            at: stamp.at,
            rows: new Map(),
          })
        }
      } else {
        for (const entry of entries) this.#append(entry, now)
        check(this.complete, 'missing-opening')
      }
    } catch (error) {
      this.#entries.length = 0
      this.#log.truncate(0)
      for (const map of [
        this.#states,
        this.#records,
        this.#owners,
        this.#names,
        this.#draws,
        this.#retired,
        this.#missing,
        this.#light,
      ])
        map.clear()
      throw error
    }
    return this.head()
  }
  snapshot() {
    check(this.complete, 'missing-opening')
    return this.partial
      ? { pins: [...this.#light.values()].map((cache) => ({ ...cache.stamp })) }
      : this.dump()
  }
  delta(after = initial, area, name, limit = 32) {
    const base = cursor(after),
      head = this.head()
    check(Number.isInteger(limit) && limit > 0 && limit <= 128, 'limit')
    check(this.complete && !this.partial, 'partial')
    if (base.seq > this.size) return { type: 'behind', head, entry: this.#entries.at(-1) }
    if (base.hash !== this.#log.at(base.seq))
      return { type: 'conflict', head, entry: this.#entries[base.seq - 1] }
    if (this.size > FULL_LIMIT) {
      if (!area || !name) return this.checkpoint(base)
      return this.proof(area, name, base)
    }
    return {
      type: 'delta',
      base,
      entries: this.#entries.slice(base.seq, base.seq + limit),
      more: base.seq + limit < this.size,
    }
  }
  checkpoint(after = initial) {
    const base = cursor(after),
      stamp = this.#entries.at(-1)?.stamp
    check(
      this.complete &&
        !this.partial &&
        stamp &&
        base.seq <= this.size &&
        this.#log.at(base.seq) === base.hash,
      'resync',
    )
    return {
      type: 'lookup',
      base,
      stamp,
      head: this.head(),
      anchor: base.seq < stamp.seq ? this.#log.path(base.seq, stamp.seq - 1) : [],
    }
  }
  #forgetPrefix() {
    if (this.partial) return
    this.#entries = this.#entries.map((e) => Object.freeze({ ...e, opening: null }))
    for (const map of [
      this.#records,
      this.#names,
      this.#owners,
      this.#draws,
      this.#retired,
      this.#missing,
    ])
      map.clear()
    for (const state of this.#states.values()) state.tree = undefined
  }
  // Proof-only copies learn that their previous results are stale even if
  // the user never asks for an erased name again. No search terms are sent.
  observe(packet, now = Date.now()) {
    const { stamp, anchor } = packet,
      base = cursor(packet.base),
      before = this.head()
    check(
      packet.type === 'lookup' && [...this.#areas.values()].some((a) => a.key === stamp?.key),
      'issuer',
    )
    checkStamp(stamp, stamp.key, now)
    check(base.seq === before.seq && base.hash === before.hash, 'resync')
    const head = { seq: stamp.seq, hash: digest(stamp) }
    check(head.seq >= base.seq, 'behind')
    if (head.seq === base.seq) {
      if (head.hash !== base.hash) this.#conflict(before, head)
      return false
    }
    if (head.seq === base.seq + 1) check(stamp.prev === base.hash, 'chain')
    checkHistory(stamp, base, anchor)
    this.#forgetPrefix()
    for (const cache of this.#light.values()) cache.rows.clear()
    this.#light.set(stamp.key, { head, stamp: { ...stamp }, at: stamp.at, rows: new Map() })
    return true
  }
  apply(packet, now = Date.now(), area, name) {
    if (packet?.type === 'proof') return this.#readProof(packet, now, area, name)
    if (packet?.type === 'conflict' || (packet?.type === 'behind' && packet.entry)) {
      const hash = this.#authenticate(packet.entry, now)
      const seq = packet.entry.stamp.seq
      const local =
        seq <= this.size
          ? this.#log.at(seq)
          : [...this.#light.values()].find((c) => c.head.seq === seq)?.head.hash
      if (local && local !== hash) this.#conflict({ seq, hash: local }, { seq, hash })
      check(false, packet.type === 'behind' ? 'behind' : 'resync')
    }
    if (packet?.type === 'behind' || packet?.type === 'lookup') check(false, packet.type)
    check(
      packet?.type === 'delta' &&
        Array.isArray(packet.entries) &&
        packet.entries.length <= 128 &&
        typeof packet.more === 'boolean' &&
        (!packet.more || packet.entries.length),
      'delta',
    )
    const base = cursor(packet.base)
    check(base.seq <= this.size && base.hash === this.#log.at(base.seq), 'resync')
    const length = this.size,
      undo = []
    try {
      for (const [i, entry] of packet.entries.entries()) {
        const seq = base.seq + 1 + i
        check(entry?.stamp?.seq === seq, 'chain')
        if (seq <= this.size) {
          const hash = this.#authenticate(entry, now)
          if (hash !== this.#log.at(seq))
            this.#conflict({ seq, hash: this.#log.at(seq) }, { seq, hash })
        } else {
          check(!this.partial, 'partial')
          this.#append(entry, now, undo)
        }
      }
      check(base.seq + packet.entries.length >= length || packet.more, 'behind')
      check(packet.more || this.complete, 'missing-opening')
      return this.head()
    } catch (error) {
      for (const restore of undo.reverse()) restore()
      this.#entries.length = length
      this.#log.truncate(length)
      throw error
    }
  }

  proof(area, name, after = initial) {
    const { key } = this.#rule(area, name),
      base = cursor(after),
      ref = id(area, name)
    check(this.complete && !this.partial, 'partial')
    check(base.seq <= this.size && this.#log.at(base.seq) === base.hash, 'resync')
    const state = this.#states.get(key)
    check(state, 'no-checkpoint')
    const { tree, stamp } = state,
      entry = this.#records.get(this.#names.get(ref))
    const recent = this.#entries[stamp.seq - 1].body
    return {
      type: 'proof',
      area,
      name,
      base,
      stamp,
      body: entry?.body ?? null,
      opening: entry?.opening ?? null,
      ...(!entry && recent.round && recent.request.area === area ? { receipt: recent } : {}),
      anchor: base.seq < stamp.seq ? this.#log.path(base.seq, stamp.seq - 1) : [],
      ...witness(tree, route(ref)),
    }
  }
  #readProof(packet, now, area, name) {
    const { key } = this.#rule(area, name),
      ref = id(area, name)
    const { stamp, body, opening, anchor, path, neighbor } = packet
    check(area === packet.area && name === packet.name, 'target')
    checkStamp(stamp, key, now)
    if (packet.receipt !== undefined) {
      this.#inspect(packet.receipt, null, stamp.at)
      check(
        body === null &&
          packet.receipt.round &&
          packet.receipt.request.area === area &&
          stamp.binding === digest(packet.receipt),
        'receipt',
      )
    }
    if (body !== null) {
      this.#inspect(body, opening, stamp.at)
      check(
        opening &&
          body.request.area === area &&
          id(area, opening.name) === ref &&
          body.at <= stamp.at,
        'target',
      )
    } else check(opening === null, 'proof')
    checkWitness(stamp.root, route(ref), body && leafValue(digest(body), opening), path, neighbor)
    const base = cursor(packet.base),
      before = this.head(area)
    const head = { seq: stamp.seq, hash: digest(stamp) }
    const known =
      head.seq <= this.size
        ? this.#log.at(head.seq)
        : [...this.#light.values()].find((c) => c.head.seq === head.seq)?.head.hash
    if (known && known !== head.hash) this.#conflict({ seq: head.seq, hash: known }, head)
    const last = this.#light.get(key)
    check(!last || head.seq >= last.head.seq, 'behind')
    const entry = body && {
      body: { ...body, request: { ...body.request } },
      opening: { ...opening },
    }
    if (head.seq <= this.size) {
      check(this.#states.get(key)?.stamp.seq === head.seq, 'behind')
      return view(area, name, entry, now)
    }
    check(base.seq === before.seq && base.hash === before.hash, 'resync')
    check(stamp.at >= (last?.at ?? this.#entries.at(-1)?.stamp.at ?? 0), 'clock')
    if (head.seq === base.seq + 1) check(stamp.prev === base.hash, 'chain')
    checkHistory(stamp, base, anchor)
    // A verified, newer root supersedes the whole cached root. Never leave
    // old openings in a full prefix when switching to individual proofs.
    this.#forgetPrefix()
    const rows = head.seq === last?.head.seq ? last.rows : new Map()
    if (rows.size >= 256) rows.delete(rows.keys().next().value)
    rows.set(ref, entry)
    this.#light.set(key, { head, stamp: { ...stamp }, at: stamp.at, rows })
    return view(area, name, entry, now)
  }
}
