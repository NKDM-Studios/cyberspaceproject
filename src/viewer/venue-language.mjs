// Validate room extensions and select the contents of a rented space.
// The language parser and venue room share these rules. Do not run instructions from tenants.
import { t } from './words.js'

// Optional vocabulary on top of the shared node reader. The global grammar is unchanged. Older
// readers in tolerant mode skip the new subtrees.
const label = (says, fn) => Object.defineProperty(fn, 'says', { get: says, enumerable: true })
const scalar = (lo, hi) =>
  label(
    () => t('lang.numberFromTo', { v0: lo, v1: hi }),
    (value) => {
      const n = Number(value)
      if (!value.trim() || !Number.isFinite(n) || n < lo || n > hi)
        throw t('lang.aNumberBetweenAnd', { v0: lo, v1: hi })
      return n
    },
  )
const next = label(
  () => t('venue.utc'),
  (value) => {
    const n = Date.parse(value)
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(value) ||
      !Number.isFinite(n) ||
      new Date(n).toISOString().slice(0, 16) + 'Z' !== value
    )
      throw t('venue.utcSample', { v0: '2030-01-02T18:00Z' })
    return value
  },
)
const wording = (max) =>
  label(
    () => t('lang.textUpToCharacters', { v0: max }),
    (value) => {
      if (
        !value.trim() ||
        value.length > max ||
        /[\p{Cf}\p{Cc}\p{Cs}]/u.test(value.replaceAll('\n', ''))
      )
        throw t('venue.readable', { v0: max })
      return value
    },
  )
const vocabularyCache = new WeakMap()
export function vocabulary(base) {
  if (vocabularyCache.has(base)) return vocabularyCache.get(base)
  const { show, at, turn, file } = base.model.attrs
  const name = wording(40)
  const rules = {
    ...base,
    place: {
      ...base.place,
      inside: [...base.place.inside, 'exhibit', 'board', 'stage', 'counter'],
    },
    exhibit: {
      get says() {
        return t('venue.exhibit')
      },
      attrs: { show, name, file, at, turn, size: scalar(0.1, 6), spin: scalar(-0.6, 0.6) },
      need: ['name', 'file'],
      inside: ['board'],
    },
    board: {
      get says() {
        return t('venue.board')
      },
      attrs: { show, value: wording(800) },
      need: ['value'],
    },
    stage: {
      get says() {
        return t('venue.stage')
      },
      attrs: { show, name, at },
      need: ['name'],
      inside: ['board', 'exhibit'],
    },
    counter: {
      get says() {
        return t('venue.counter')
      },
      attrs: { show, name, next, ai: wording(280) },
      need: ['name'],
    },
  }
  vocabularyCache.set(base, rules)
  return rules
}

const plus = (a, b) => a.map((v, i) => v + b[i]),
  origin = [0, 0, 0]
const bounds = [12.5, 10, 10]
const allowed = (child) => !child.attrs.show || child.attrs.show === 'all'
const board = (parent) =>
  parent.children.find((n) => n.tag === 'board' && allowed(n))?.attrs.value ?? ''
const offset = (stage) => stage.attrs.at ?? origin
const matches = (list, tag) => list.filter((n) => n.tag === tag)
function checkRoom(place, LangError) {
  let count = 0
  function fail(e, msg) {
    throw new LangError(e.line ?? 1, msg)
  }
  function atMostOne(parent, tag) {
    const list = matches(parent.children, tag)
    if (list.length > 1) fail(list[1], t('venue.only', { v0: tag, v1: parent.tag }))
  }
  function visit(parent, base) {
    atMostOne(parent, 'board')
    for (const n of parent.children) {
      if (n.tag !== 'exhibit' && n.tag !== 'stage') continue
      const at = plus(base, offset(n))
      if (at.some((v, i) => Math.abs(v) > bounds[i])) fail(n, t('venue.outside'))
      if (n.tag === 'stage') {
        visit(n, at)
        continue
      }
      if (++count > 40) fail(n, t('venue.count', { v0: 40 }))
      atMostOne(n, 'board')
      const size = n.attrs.size ?? 2
      if (at.some((v, i) => Math.abs(v + (i === 1 ? 0.79 * size : 0)) + size * 1.24 > bounds[i]))
        fail(n, t('venue.fit'))
    }
  }
  atMostOne(place, 'stage')
  atMostOne(place, 'counter')
  visit(place, origin)
}

// For the built-in parser, call this from parse() and pass { readMarkup, ELEMENTS, LangError }.
// readMarkup keeps the original scanner, size and file limits, visibility filtering and visitor
// compatibility.
export function readVenue(source, options, language) {
  const { readMarkup, ELEMENTS, LangError } = language
  if (typeof readMarkup !== 'function') throw Error(t('venue.reader'))
  const root = readMarkup(source, options, 'node', vocabulary(ELEMENTS))
  function visit(element) {
    if (element.tag === 'place') {
      try {
        checkRoom(element, LangError)
      } catch (e) {
        if (options?.strict !== false || !(e instanceof LangError)) throw e
        element.children = element.children.filter(
          (n) => !['exhibit', 'stage', 'board', 'counter'].includes(n.tag),
        )
      }
    }
    element.children.forEach(visit)
  }
  visit(root)
  return root
}

// Uses the filtered public place only. A private parent hides its whole subtree. A duplicate room
// ID never selects by accident.
export function roomContents(root, id) {
  if (!id || root.tag !== 'node') return null
  let chosen,
    duplicate = false
  function find(e) {
    if (!allowed(e)) return
    if (e.tag === 'place' && e.attrs.id === id) {
      duplicate = !!chosen
      chosen = e
    }
    e.children.forEach(find)
  }
  find(root)
  if (!chosen || duplicate) return null
  const active = chosen.children.filter(allowed)
  const stage = matches(active, 'stage')[0],
    counter = matches(active, 'counter')[0]
  const exhibits = []
  function append(children, base) {
    for (const n of matches(children, 'exhibit')) {
      const { file, name, size = 2, turn = origin, spin = 0.21 } = n.attrs
      exhibits.push({
        file,
        name,
        size,
        turn: [...turn],
        spin,
        at: plus(base, offset(n)),
        board: board(n),
      })
    }
  }
  append(active, origin)
  if (stage) append(stage.children.filter(allowed), offset(stage))
  return {
    id,
    office: root.attrs.office,
    name: chosen.attrs.name,
    board: board(chosen),
    exhibits,
    stage: stage ? { name: stage.attrs.name, board: board(stage), at: [...offset(stage)] } : null,
    counter: counter
      ? { name: counter.attrs.name, next: counter.attrs.next, ai: counter.attrs.ai }
      : null,
  }
}

// fetchFile is the owner's file reader, limited to this tenant. Markup and exhibits cannot supply a
// model URL.
export async function fillExhibits(display, contents, fetchFile) {
  if (
    !display ||
    !contents ||
    display.address !== 'central/' + contents.office ||
    !display.lease() ||
    display.disposed
  )
    return []
  const added = []
  for (const item of contents.exhibits) {
    if (!display.lease() || display.disposed) return []
    if (!/^[a-f0-9]{40}\.glb$/.test(item.file)) throw Error(t('venue.unpublished'))
    const bytes = await fetchFile(item.file)
    if (!display.lease() || display.disposed) return []
    added.push(await display.add(bytes, item))
  }
  return added
}
