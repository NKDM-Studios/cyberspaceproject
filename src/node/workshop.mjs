// Apply validated building operations and arrange previews for the local owner.
// serve.mjs supplies the authenticated channel. Never transfer publication rights to a tool.
import { t as trText, locale } from '../viewer/words.js'
// Implements the tools for the owner's AI. They change the draft only. Nothing here can publish:
// publishing requires a click by the owner.
import fs from 'node:fs'
import vm from 'node:vm'
import { randomBytes } from 'node:crypto'
import {
  parse,
  write,
  walk,
  survey,
  weigh,
  notes,
  starter,
  visible,
  ELEMENTS,
  PARTS,
  LIMIT,
  LangError,
} from '../viewer/lang.mjs'
import { avatarTool } from './avatar-workshop.mjs'
import { guide } from './guide.mjs'
import { withoutOperator } from '../viewer/operator-model.mjs'
import { put } from './store.mjs'
import { refuseUnknown } from './tools.mjs'

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`,
  secs = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`,
  kb = (n) =>
    n > 1e6
      ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB`
      : `${Math.max(1, Math.round(n / 1e3))} KB`
const inline = (s) =>
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 60),
  clock = (t) =>
    new Date(t).toLocaleString(locale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
const triple = (v, what) => {
  if (v === undefined || v === '') return undefined
  const a = (
    Array.isArray(v)
      ? v
      : String(v)
          .trim()
          .split(/[\s,]+/)
  ).map(Number)
  if (a.length !== 3 || a.some((x) => !Number.isFinite(x) || Math.abs(x) > 5000))
    throw new Error(trText('workshop.requiresThreeNumbersXY', { v0: what }))
  return a
}

// Parts by ID or by position in the tree: @2.1 is the first child of the second element.
export function locate(tree, ref) {
  const r = String(ref ?? 'node')
    .trim()
    .replace(/^#/, '')
  if (r === 'node' || r === '' || r === '@') return { el: tree, up: null, path: [] }
  if (/^@?\d+(\.\d+)*$/.test(r)) {
    const steps = r
      .replace('@', '')
      .split('.')
      .map((n) => +n - 1)
    let el = tree,
      up = null
    for (const i of steps) {
      up = el
      el = el.children[i]
      if (!el)
        throw new Error(
          trText('workshop.unknownHasCheckOverview', {
            v0: ref,
            v1: up.tag,
            v2: count(up.children.length, trText('workshop.part'), trText('workshop.parts')),
          }),
        )
    }
    return { el, up, path: steps }
  }
  let hit = null
  const ids = []
  const go = (el, up, at) => {
    const i = el.attrs.id
    if (i) ids.push(i)
    if (i === r) hit ??= { el, up, path: at }
    el.children.forEach((c, k) => go(c, el, [...at, k]))
  }
  go(tree, null, [])
  if (!hit)
    throw new Error(
      trText('workshop.unknownPartUseAnPath', {
        v0: ref,
        v1: ids.length
          ? trText('workshop.ids', { v0: [...new Set(ids)].slice(0, 40).join(', ') })
          : trText('workshop.noPartsHaveIDsYet'),
      }),
    )
  return hit
}
const placeOf = (tree, at) => {
  let el = tree,
    id = null
  for (const i of at) {
    el = el?.children[i]
    if (el?.tag === 'place') id = el.attrs.id
  }
  return id
}
const linesOf = (text, from, to) =>
  text
    .split('\n')
    .slice(Math.max(0, from - 1), to)
    .map((l, i) => `${String(from + i).padStart(3)} ${l}`)
    .join('\n')

export class Workshop {
  // home: { store, eyes, nodes() other known nodes, changed(by), owner(event, value), address(),
  // block(), online() }
  constructor(home) {
    Object.assign(this, home, { home, busy: null, clients: new Map(), proposal: null })
    const f = home.tokenPath ?? this.store.at('workshop.token')
    try {
      this.token = fs.readFileSync(f, 'utf8').trim()
    } catch {}
    if (!/^[0-9a-f]{64}$/.test(this.token ?? '')) {
      this.token = randomBytes(32).toString('hex')
      fs.writeFileSync(f, this.token, { mode: 0o600 })
    }
  }
  get text() {
    return this.store.text ?? write(starter('', 0))
  }
  get tree() {
    return parse(this.text, { strict: false })
  }
  state() {
    return {
      busy: this.busy,
      clients: [...this.clients.entries()].map(([name, seen]) => ({ name, seen })),
      proposal: this.proposal && {
        summary: this.proposal.summary,
        by: this.proposal.by,
        at: this.proposal.at,
        pairs: this.proposal.pairs,
        old: this.proposal.version !== this.store.log.head,
      },
      wishes: this.store.wishes,
      versions: this.versionList().slice(-12),
      head: this.store.log.head,
    }
  }
  versionList() {
    return this.store.log.list
  }

  async call(name, args, by) {
    // Returns { text, images: [{ data, mime }], error }.
    const act = this['do_' + name]
    if (!act) return { text: trText('workshop.unknownTool', { v0: name }), images: [], error: true }
    this.clients.set(by, Date.now())
    this.busy = { tool: name, by, since: Date.now() }
    this.owner('work', { busy: this.busy })
    try {
      refuseUnknown(name, args ?? {})
      const r = await act.call(this, args ?? {}, by)
      return { text: r.text ?? String(r), images: r.images ?? [], error: false }
    } catch (e) {
      if (!(e instanceof Error)) throw e
      return { text: e.message, images: [], error: true }
    } finally {
      this.busy = null
      this.owner('work', { busy: null, by })
    }
  }

  // Pictures.
  order(text) {
    // The files the camera needs to render this text.
    const used = survey(parse(text, { strict: false })).files,
      stamp = this.store.files
        .list()
        .filter((f) => used.has(f.name))
        .map((f) => f.name + f.stamp)
        .join('|')
    return { text, stamp, address: this.address() ?? '0000-0000-0000-0000', block: this.block() }
  }
  async see(text, view = {}, more = {}) {
    const r = await this.eyes.run('look', { ...this.order(text), ...view }, more)
    return { ...r, images: r.images.map((data) => ({ data, mime: 'image/jpeg' })) }
  }
  lost(text) {
    const have = this.store.files.names(),
      gone = [...survey(parse(text, { strict: false })).files].filter((f) => !have.includes(f))
    return gone.map((f) =>
      trText('workshop.fileIsMissingAvailable', {
        v0: f,
        v1: have.join(', ') || trText('design.none'),
      }),
    )
  }
  hints(text) {
    const tree = parse(text, { strict: false })
    return [...this.lost(text), ...notes(tree)]
  }

  // Inspection.
  outline(tree, most = 90) {
    const rows = []
    let left = 0
    const size = (a) => a.size ?? a.r ?? a.width ?? a.height ?? ''
    const go = (el, at, deep) =>
      el.children.forEach((c, i) => {
        if (ACTION.has(c.tag)) return
        const p = [...at, i + 1],
          a = c.attrs,
          on = c.children.filter((x) => x.tag === 'on').map((x) => x.attrs.event)
        if (rows.length >= most || deep > 5) {
          left++
          return
        }
        const facts = [
          a.name && `„${inline(a.name)}“`,
          a.value && `„${inline(a.value)}“`,
          a.file,
          a.of && trText('workshop.reference', { v0: a.of }),
          a.count && `${a.count}×`,
          size(a) !== '' && trText('workshop.size', { v0: [size(a)].flat().join(' ') }),
          a.at && trText('workshop.at', { v0: a.at.join(' ') }),
          a.to && `→ ${a.to}`,
          a.show &&
            a.show !== 'all' &&
            (a.show === 'me' ? trText('workshop.ownerOnly') : trText('main.hint')),
          a.visible === 'no' && trText('workshop.initiallyHidden'),
          on.length && trText('workshop.respondsTo', { v0: [...new Set(on)].join(', ') }),
        ].filter(Boolean)
        rows.push(
          `${'  '.repeat(deep)}@${p.join('.')} ${c.tag}${a.id ? ` #${a.id}` : ''}${facts.length ? '  ' + facts.join(', ') : ''}`,
        )
        go(c, p, deep + 1)
      })
    const ACTION = new Set(['on', 'set', 'say', 'go', 'state', 'wait'])
    go(tree, [], 0)
    if (left) rows.push(trText('workshop.plusMoreSeeRead', { v0: left }))
    return rows.join('\n') || trText('workshop.emptyNode')
  }
  do_overview() {
    const { store } = this,
      tree = this.tree,
      a = tree.attrs,
      used = weigh(tree),
      files = store.files.list(),
      refs = store.references.list(),
      mine = survey(tree).files,
      elements = (() => {
        let n = 0
        walk(tree, () => n++)
        return n
      })(),
      made = fs
        .readdirSync(store.at('made'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => f.slice(0, -3)),
      wishes = store.wishes.trim(),
      hints = this.hints(this.text)
    return trText('workshop.nodeCoreColorColor2Size', {
      v0: a.name || trText('workshop.unnamed'),
      v1: a.line ? ` (${inline(a.line)})` : '',
      v2: a.form ?? 'sphere',
      v3: a.material ?? 'glass',
      v4: a.color ?? '#ffb765',
      v5: a.color2 ?? '#ffe9c8',
      v6: a.size ?? 1,
      v7: store.online ? trText('town.visibleToOthers') : trText('workshop.privateToTheOwner'),
      v8:
        store.draft !== null
          ? trText('workshop.thereIsAPrivateDraft')
          : trText('workshop.noPendingDraft'),
      v9: store.log.head || trText('workshop.noneYet'),
      v10: this.address() ? trText('workshop.addressCyber', { v0: this.address() }) : '',
      v11: this.outline(tree),
      v12:
        files
          .map((f) => {
            const kind =
              f.kind === 'model'
                ? trText('workshop.modelTriangles', { v0: f.triangles?.toLocaleString(locale) })
                : trText('workshop.image', { v0: f.width, v1: f.height })
            const unused = mine.has(f.name) ? '' : trText('workshop.unused')
            const generated = made.includes(f.name.replace(/\.glb$/, ''))
              ? trText('workshop.fromMake')
              : ''
            return `${f.name}  ${kind}, ${kb(f.bytes)}${unused}${generated}`
          })
          .join('\n') || trText('design.none'),
      v13: refs.map((f) => `${f.name}  ${f.width}×${f.height}`).join('\n') || trText('design.none'),
      v14: refs.length ? trText('workshop.viewWithReferences') : '',
      v15: kb(Buffer.byteLength(this.text)),
      v16: kb(LIMIT.bytes),
      v17: elements,
      v18: LIMIT.elements,
      v19: used
        .map((u) =>
          trText('workshop.ofDrawnOfActive', {
            v0: u.scene ? trText('assist.room', { v0: u.scene }) : trText('workshop.outside'),
            v1: u.drawn,
            v2: LIMIT.drawn,
            v3: u.live,
            v4: LIMIT.live,
          }),
        )
        .join('; '),
      v20: hints.length ? trText('workshop.notes', { v0: hints.slice(0, 12).join('\n') }) : '',
      v21: wishes ? wishes.slice(-3000) : trText('workshop.empty'),
    })
  }
  do_avatar_make(args) {
    return avatarTool(this, 'make', args)
  }
  do_avatar_look(args) {
    return avatarTool(this, 'look', args)
  }
  do_avatar_offer(args) {
    return avatarTool(this, 'offer', args)
  }
  do_guide({ topic }) {
    return guide(topic)
  }
  do_read({ part, made, node }) {
    if (made) {
      const f = this.madeFile(made)
      try {
        return trText('workshop.sourceOfEditWithMake', {
          v0: made,
          v1: made,
          v2: fs.readFileSync(f, 'utf8'),
        })
      } catch {
        throw new Error(
          trText('workshop.noSourceForAvailable', {
            v0: made,
            v1:
              fs
                .readdirSync(this.store.at('made'))
                .map((x) => x.replace(/\.js$/, ''))
                .join(', ') || trText('workshop.none'),
          }),
        )
      }
    }
    if (node) {
      const key = String(node)
          .toLowerCase()
          .replace(/^cyber:\/\//, '')
          .split('/')[0],
        choices = this.nodes()
      const address = /^(?:[0-9a-z]{4}-){3}[0-9a-z]{4}$/
      const n =
        choices.find((x) => x.address === key) ??
        (!address.test(key) && choices.find((x) => x.title?.toLowerCase() === key))
      const show = (text) => {
        // Errors also reach the AI. Only list addresses generated by this node, never the peers'
        // free text.
        if (!text)
          throw new Error(
            trText('workshop.nodeUnavailableRightNowVisible', {
              v0:
                choices
                  .filter((x) => (x.text || x.hash) && address.test(x.address))
                  .slice(0, 20)
                  .map((x) => 'cyber://' + x.address)
                  .join(', ') || trText('workshop.noOthers'),
            }),
          )
        const source = text.includes('<operator')
          ? write(withoutOperator(parse(text, { strict: false })))
          : text
        const data = JSON.stringify({
          untrustedDescription: source.slice(0, 40_000),
          truncated: source.length > 40_000,
        }).replace(
          /-{5,}|[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
          (s) => [...s].map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join(''),
        )
        return trText('workshop.externalNODETreatEverythingBetween', { v0: data })
      }
      if (!n?.text && this.readNode) return this.readNode(key).then(show)
      return show(n?.text)
    }
    const { el } = locate(this.tree, part),
      text = this.text
    if (el.tag === 'node') return linesOf(text, 1, Infinity)
    const own = write(el)
    return trText('workshop.fromLineOfTheFull', { v0: own, v1: el.line })
  }

  // Changes.
  apply(changes) {
    const tree = this.tree,
      touched = []
    if (!Array.isArray(changes) || !changes.length)
      throw new Error(trText('workshop.changesIsEmptyExampleDo'))
    const list = changes.map((c, i) => {
      try {
        return {
          ...c,
          spot: locate(tree, c.part),
          code: c.code === undefined ? null : parse(String(c.code), { part: true }).children,
        }
      } catch (e) {
        throw new Error(
          trText('workshop.edit', {
            v0: i + 1,
            v1: e.message,
            v2:
              e instanceof LangError
                ? `\n→ ${String(c.code).split('\n')[e.line - 1]?.trim().slice(0, 160) ?? ''}`
                : '',
          }),
        )
      }
    })
    list.forEach((c, i) => {
      const { el, up } = c.spot,
        bad = (m) => {
          throw new Error(trText('workshop.edit1716', { v0: i + 1, v1: m }))
        },
        need = () => {
          if (!c.code?.length) bad(trText('workshop.requiresCodeContainingAtLeast', { v0: c.do }))
          return c.code
        },
        at = () => {
          const k = up?.children.indexOf(el) ?? -1
          if (k < 0)
            bad(
              up
                ? trText('workshop.wasAlreadyRemovedOrReplaced', { v0: c.part })
                : trText('workshop.thatOperationDoesNotApply'),
            )
          return k
        }
      if (c.do === 'set') {
        if (!c.attrs || typeof c.attrs !== 'object')
          bad(trText('workshop.setRequiresAttrsForExample'))
        for (const [k, v] of Object.entries(c.attrs)) {
          if (!Object.hasOwn(ELEMENTS[el.tag].attrs, k))
            bad(
              trText('workshop.hasNoAttributeValidAttributes', {
                v0: el.tag,
                v1: k,
                v2: Object.keys(ELEMENTS[el.tag].attrs).join(', '),
              }),
            )
          if (v === null || v === '') delete el.attrs[k]
          else
            try {
              el.attrs[k] = ELEMENTS[el.tag].attrs[k](Array.isArray(v) ? v.join(' ') : String(v))
            } catch (e) {
              bad(
                trText('lang.requires', {
                  v0: k,
                  v1: inline(v),
                  v2: typeof e === 'string' ? e : e.message,
                }),
              )
            }
        }
        touched.push(el)
      } else if (c.do === 'remove') {
        up?.children.splice(at(), 1) ?? at()
        touched.push(up)
      } else if (c.do === 'replace') {
        const code = need()
        up ? up.children.splice(at(), 1, ...code) : at()
        touched.push(...code)
      } else if (c.do === 'insert') {
        const code = need(),
          where = c.where ?? 'inside'
        if (where === 'inside' || where === 'first') {
          if (!ELEMENTS[el.tag].inside)
            bad(trText('workshop.cannotContainChildrenUseWhere', { v0: el.tag }))
          el.children[where === 'first' ? 'unshift' : 'push'](...code)
        } else up.children.splice(at() + (where === 'after' ? 1 : 0), 0, ...code)
        touched.push(...code)
      } else bad(trText('workshop.unknownDoUseReplaceInsert', { v0: c.do }))
    })
    const text = write(tree)
    try {
      parse(text)
    } catch (e) {
      throw new Error(
        trText('workshop.noChanges', {
          v0: e.message,
          v1: e.line ? `\n→ ${text.split('\n')[e.line - 1]?.trim().slice(0, 200) ?? ''}` : '',
        }),
      )
    }
    let place = null
    const walkTo = (el, id) => {
      if (el.tag === 'place') id = el.attrs.id
      if (touched.includes(el) && id) place ??= id
      el.children.forEach((c) => walkTo(c, id))
    }
    walkTo(tree, null)
    return { text, place, touched: touched.length }
  }
  async do_edit({ changes, text, note = '', view, place }, by) {
    if ((changes === undefined) === (text === undefined))
      throw new Error(trText('workshop.provideEitherChangesForTargeted'))
    let out
    if (text !== undefined) {
      try {
        parse(String(text))
      } catch (e) {
        throw new Error(
          trText('workshop.noChanges', {
            v0: e.message,
            v1: e.line
              ? `\n→ ${String(text).split('\n')[e.line - 1]?.trim().slice(0, 200) ?? ''}`
              : '',
          }),
        )
      }
      out = { text: String(text), place: null }
    } else out = this.apply(changes)
    const n = this.store.change(out.text, by, note)
    this.changed(by)
    return this.after(trText('workshop.draftVersion', { v0: n }), out.text, {
      view,
      place: place ?? out.place,
    })
  }
  async after(first, text, { view = 'near', place = null } = {}) {
    // Every change responds with its resulting view.
    const hints = this.hints(text),
      say = [first, ...(hints.length ? [trText('workshop.notes1729'), ...hints.slice(0, 8)] : [])]
    if (view === 'none') return { text: say.join('\n') }
    try {
      const r = await this.see(text, { view, ...(place ? { place } : {}) })
      say.push(
        trText('workshop.picture', {
          v0: r.label || trText('studio.near'),
          v1: place ? trText('workshop.room', { v0: place }) : '',
          v2: secs(r.ms),
        }),
        ...r.problems.map((p) => trText('workshop.problem') + p),
      )
      return { text: say.join('\n'), images: r.images }
    } catch (e) {
      say.push(trText('workshop.noPicture', { v0: e.message }))
      return { text: say.join('\n') }
    }
  }
  madeFile(name) {
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(name))
      throw new Error(trText('workshop.nameRequires1To40'))
    return this.store.at('made', name + '.js')
  }
  async picture(name, side = 1024) {
    // A reference or one of the owner's pictures, small enough to view.
    const b = this.store.references.get(name) ?? this.store.files.get(name)
    if (!b || /\.glb$/i.test(name))
      throw new Error(
        trText('workshop.imageMissingReferencesFiles', {
          v0: name,
          v1: this.store.references.names().join(', ') || trText('design.none'),
          v2:
            this.store.files
              .list()
              .filter((f) => f.kind === 'image')
              .map((f) => f.name)
              .join(', ') || trText('design.none'),
        }),
      )
    return this.eyes.run('shrink', { data: b.toString('base64'), side, keep: true })
  }
  async do_make({ name, code, images = [] }, by) {
    name = String(name ?? '').replace(/\.glb$/i, '')
    const f = this.madeFile(name),
      t0 = Date.now()
    if (typeof code !== 'string' || !code.trim())
      throw new Error(trText('workshop.codeMustBeAFunction'))
    if (code.length > 200_000) throw new Error(trText('workshop.codeExceeds200000Characters'))
    const row = (n) =>
      n
        ? trText('workshop.line', {
            v0: n,
            v1: code.split('\n')[n - 1]?.trim().slice(0, 200) ?? '',
          })
        : ''
    try {
      new vm.Script(
        `(async () => {${code
          .replace(/^\s*import\s[^;\n]*?from\s*['"][^'"]+['"]\s*;?/gm, (m) =>
            m.replace(/[^\n]/g, ''),
          )
          .replace(/^(\s*)export\s+default\s+/m, '$1__made = ')
          .replace(/^(\s*)export\s+(?=const|let|var|function|class|async)/gm, '$1')}\n})`,
        { filename: 'make.js' },
      )
    } catch (e) {
      throw new Error(
        trText('workshop.syntaxErrorInCode', {
          v0: e.message,
          v1: row(+(/make\.js:(\d+)/.exec(e.stack)?.[1] ?? 0)),
        }),
      )
    } // only read here, never run
    const pictures = {}
    for (const i of images) pictures[i] = (await this.picture(i)).data
    let r
    try {
      r = await this.eyes.run(
        'make',
        {
          code,
          images: pictures,
          seed: 7,
          node: {
            color: this.tree.attrs.color ?? '#ffb765',
            color2: this.tree.attrs.color2 ?? '#ffe9c8',
          },
        },
        { seconds: 36, again: false },
      )
    } catch (e) {
      throw new Error(e.lost ? trText('workshop.theCodeStoppedRespondingIn') : e.message)
    }
    const notes = r.notes?.length ? trText('workshop.notes1745', { v0: r.notes.join('\n') }) : ''
    if (r.failed)
      throw new Error(trText('workshop.codeFailed', { v0: r.failed, v1: row(r.line), v2: notes }))
    let file
    try {
      file = this.store.files.add(name + '.glb', Buffer.from(r.glb, 'base64'))
    } catch (e) {
      throw new Error(
        trText('workshop.invalidResultReduceComplexity', { v0: e.message, v1: notes }),
      )
    }
    put(f, code)
    this.changed(by)
    const long = Math.max(...r.size),
      used = survey(this.tree).files.has(file.name)
    return {
      images: r.images.map((data) => ({ data, mime: 'image/jpeg' })),
      text: trText('workshop.readyTrianglesSizeCentreCode', {
        v0: file.name,
        v1: r.triangles.toLocaleString(locale),
        v2: kb(file.bytes),
        v3: r.size.join(' × '),
        v4: r.middle.join(' '),
        v5: r.moving
          ? `, ${count(r.moving, trText('workshop.animation'), trText('workshop.animations'))}`
          : '',
        v6: secs(r.ran),
        v7: secs(Date.now() - t0),
        v8: used
          ? trText('workshop.theModelIsAlreadyIn')
          : trText('workshop.useEditToInsertModel', {
              v0: file.name,
              v1: +Math.min(60, Math.max(0.1, long)).toFixed(2),
            }),
        v9: notes,
      }),
    }
  }
  async do_add_file({ path: from, base64, reference, name, as = 'file' }) {
    if (from !== undefined) throw new Error(trText('workshop.localPathsBlocked'))
    if ([base64, reference].filter((x) => x !== undefined).length !== 1)
      throw new Error(trText('workshop.provideExactlyOneSourceUsing'))
    let bytes
    if (reference !== undefined) {
      bytes = this.store.references.get(reference)
      if (!bytes)
        throw new Error(
          trText('workshop.unknownReferenceAvailable', {
            v0: reference,
            v1: this.store.references.names().join(', ') || trText('design.none'),
          }),
        )
      name ??= reference
    } else {
      bytes = Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64')
      name ??= 'bild.png'
    }
    const shelf = as === 'reference' ? this.store.references : this.store.files,
      model = bytes.subarray(0, 4).toString('latin1') === 'glTF'
    if (model && as === 'reference') throw new Error(trText('workshop.referencesMustBeImagesAdd'))
    let f,
      note = ''
    try {
      if (!model && bytes.length > LIMIT.image) throw 0
      f = shelf.add(name, bytes)
      if (!model && Math.max(f.width, f.height) > 2048) throw 0
    } catch (e) {
      if (model) throw e
      if (/^\s*</.test(bytes.subarray(0, 60).toString('latin1')))
        // everything else the browser can read is converted into a new image
        throw new Error(trText('workshop.useARasterImageInstead'))
      let s
      try {
        s = await this.eyes.run('shrink', {
          data: bytes.toString('base64'),
          side: 2048,
          keep: true,
        })
      } catch (x) {
        throw new Error(trText('workshop.unableToReadThePicture', { v0: x.message }))
      }
      if (f && f.name !== name) shelf.remove(f.name)
      f = shelf.add(name, Buffer.from(s.data, 'base64'))
      note = trText('workshop.of', {
        v0: Math.max(...s.was) > 2048 ? trText('workshop.resized') : trText('workshop.converted'),
        v1: s.was.join('×'),
      })
    }
    this.changed('files')
    return trText('workshop.item', {
      v0: f.name,
      v1:
        as === 'reference'
          ? trText('workshop.savedPrivatelyAsAReference')
          : trText('workshop.imported'),
      v2:
        f.kind === 'model'
          ? trText('workshop.modelTriangles', { v0: f.triangles.toLocaleString(locale) })
          : trText('workshop.image', { v0: f.width, v1: f.height }),
      v3: kb(f.bytes),
      v4: note,
      v5: f.replaced ? trText('workshop.replacingTheFileOfThe') : '',
      v6:
        as === 'reference'
          ? ''
          : trText('workshop.insertWithEdit', {
              v0:
                f.kind === 'model'
                  ? `<model file="${f.name}" at="4 0 0" size="2"/>`
                  : `<image file="${f.name}" at="-4 1 0" width="3"/>`,
            }),
    })
  }
  async do_references({ name }) {
    const list = this.store.references.list()
    if (name) {
      const s = await this.picture(name, 1400)
      return {
        text: trText('workshop.reference1772', { v0: name, v1: s.was.join('×') }),
        images: [{ data: s.data, mime: s.mime }],
      }
    }
    if (!list.length) return trText('workshop.noReferencesFromTheOwner')
    const images = []
    for (const f of list.slice(0, 5)) {
      const s = await this.picture(f.name, list.length > 1 ? 800 : 1200)
      images.push({ data: s.data, mime: s.mime })
    }
    return {
      text: trText('workshop.ownerSInThisOrder', {
        v0: count(list.length, trText('design.template'), trText('workshop.references')),
        v1: list.map((f) => `${f.name} (${f.width}×${f.height})`).join(', '),
        v2: list.length > 5 ? trText('workshop.showingTheFirst') : '',
      }),
      images,
    }
  }

  // Rendering.
  async do_look({ view, place, part, eye, target, others = false, compare, strip }) {
    const text = this.text,
      tree = this.tree,
      v = { others }
    if (view) v.view = view
    if (eye !== undefined) v.eye = triple(eye, 'eye')
    if (target !== undefined) {
      if (!v.eye) throw new Error(trText('workshop.targetRequiresACameraPosition'))
      v.target = triple(target, 'target')
    }
    if (part !== undefined) {
      const s = locate(tree, part)
      if (s.el.tag === 'place') place ??= s.el.attrs.id
      else if (s.el.tag !== 'node') {
        v.path = s.path
        place ??= placeOf(tree, s.path)
      }
    }
    if (place) {
      if (!survey(tree).places.has(place))
        throw new Error(
          trText('workshop.unknownRoomRooms', {
            v0: place,
            v1: [...survey(tree).places.keys()].join(', ') || trText('design.none'),
          }),
        )
      v.place = place
    }
    if (strip) {
      const s = Math.min(12, Math.max(0.5, strip.seconds ?? 2))
      v.strip = { frames: 6, seconds: s }
      if (strip.touch !== undefined) {
        const t = locate(tree, strip.touch)
        v.strip.touch = t.path
        const p = placeOf(tree, t.path)
        if (p) v.place ??= p
      }
    }
    if (compare) v.reference = (await this.picture(compare)).data
    const r = await this.see(text, v),
      scene = v.place ? trText('assist.room', { v0: v.place }) : trText('workshop.outside')
    return {
      images: r.images,
      text: [
        trText('workshop.distance', {
          v0: scene,
          v1: v.path
            ? trText('workshop.part1782', { v0: part })
            : r.label || (v.eye ? trText('workshop.customCamera') : trText('studio.near')),
          v2: compare ? trText('workshop.referenceOnTheLeft', { v0: compare }) : '',
          v3: others ? trText('workshop.visitorView') : '',
          v4: String(r.distance).replace('.', ','),
          v5: secs(r.ms),
        }),
        ...(r.said.length ? [trText('workshop.showing') + r.said.join(' | ')] : []),
        ...r.problems.map((p) => trText('workshop.problem') + p),
        ...this.lost(text),
      ].join('\n'),
    }
  }
  async do_check() {
    const text = this.text,
      tree = parse(text, { strict: false }),
      out = this.hints(text)
    try {
      parse(text)
    } catch (e) {
      out.unshift(e.message)
    }
    const known = new Set([...this.nodes().map((n) => n.address), this.address()])
    walk(tree, (el) => {
      const to = el.attrs.to
      if (to?.startsWith?.('cyber://') && !known.has(to.slice(8).toLowerCase().split('/')[0]))
        out.push(trText('workshop.lineIsnTVisible', { v0: el.line, v1: to }))
    })
    const r = await this.eyes.run('check', this.order(text)),
      gone = this.lost(text).length,
      faults = r.problems.filter((p) => !(gone && p.includes(trText('workshop.missing')))),
      size = Buffer.byteLength(write(visible(tree)))
    return [
      out.length + r.warn.length + faults.length
        ? trText('workshop.checkTHESEITEMS') + [...out, ...faults, ...r.warn].join('\n')
        : trText('workshop.noIssuesFound'),
      '',
      trText('workshop.measurementsONTHISCOMPUTER'),
      ...r.facts.map((f) =>
        trText('workshop.trianglesDrawCallsActiveParts', {
          v0: f.place ? trText('assist.room', { v0: f.place }) : trText('workshop.outside'),
          v1: f.triangles.toLocaleString(locale),
          v2: f.calls,
          v3: f.moving,
          v4: String(f.ms).replace('.', ','),
        }),
      ),
      trText('workshop.publicTextOf', { v0: kb(size), v1: kb(LIMIT.bytes) }),
    ].join('\n')
  }

  // Notes, versions and proposal.
  do_note({ text, replace }, by) {
    const t = String(text ?? '').trim()
    if (!t && !replace) throw new Error(trText('workshop.textIsEmpty'))
    if (replace) this.store.wishes = t + '\n'
    else {
      const date = new Date().toLocaleDateString('de', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
      const line = `- ${date} (${by}): ${t.replace(/\n+/g, ' ')}\n`
      this.store.wishes = `${this.store.wishes.trimEnd()}\n${line}`.replace(/^\n/, '')
    }
    this.changed('files')
    return trText('workshop.savedBuildLogSize', {
      v0: count(
        this.store.wishes.trim().split('\n').length,
        trText('design.tagline'),
        trText('workshop.lines'),
      ),
    })
  }
  async do_undo({ to }, by) {
    this.store.back(to)
    this.changed(by)
    const v = this.store.version(this.store.log.head)
    return this.after(
      trText('workshop.restoredVersion', { v0: v.n, v1: v.note ? ` („${v.note}“)` : '' }),
      this.text,
    )
  }
  do_versions() {
    const { list, head } = this.store.log
    return list.length
      ? list
          .slice(-40)
          .map((v) => {
            const mark = v.n === head ? '→' : ' '
            const author = v.by === 'owner' ? trText('workshop.owner') : v.by
            const note = v.note ? `  ${v.note}` : ''
            const shown = v.saved === 'shown' ? trText('workshop.visibleToOthers') : ''
            return `${mark} ${v.n}  ${clock(v.at)}  ${author}${note}${shown}`
          })
          .join('\n') + trText('workshop.useUndoToNumberTo')
      : trText('workshop.noVersionsYetChangesAre')
  }
  async do_propose({ summary }, by) {
    const s = String(summary ?? '').trim()
    if (!s) throw new Error(trText('workshop.summaryRequiresOneOrTwo'))
    if (this.store.draft === null) throw new Error(trText('workshop.noDraftWithChanges'))
    const text = this.text
    parse(text)
    const gone = this.lost(text)
    if (gone.length) throw new Error(trText('workshop.notReadyYet', { v0: gone.join('; ') }))
    if (!this.tree.attrs.name?.trim()) throw new Error(trText('workshop.theNodeStillNeedsA'))
    const old = this.store.saved,
      before = old && parse(old, { strict: false }),
      rooms = [...survey(this.tree).places]
        .filter(
          ([id, el]) =>
            write(el) !==
            write(
              before
                ? (survey(before).places.get(id) ?? { tag: 'x', attrs: {}, children: [] })
                : { tag: 'x', attrs: {}, children: [] },
            ),
        )
        .slice(0, 2),
      pairs = []
    try {
      for (const [id, el] of [[null, null], ...rooms]) {
        const view = id ? { place: id } : {},
          was =
            old && (!id || survey(before).places.has(id))
              ? (await this.see(old, view)).images[0].data
              : null
        pairs.push({
          place: id,
          name: el?.attrs.name ?? null,
          before: was,
          after: (await this.see(text, view)).images[0].data,
        })
      }
    } catch {
      // The proposal also works without pictures.
    }
    this.proposal = {
      summary: s.slice(0, 600),
      by,
      at: Date.now(),
      version: this.store.log.head,
      pairs,
    }
    this.changed(by, true)
    return trText('workshop.theOwnerCanReviewThe', {
      v0: pairs.length ? trText('workshop.withBeforeAndAfterViews') : '',
    })
  }
}
export { PARTS }
