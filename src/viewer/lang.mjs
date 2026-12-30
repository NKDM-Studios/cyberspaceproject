// Parse, check and serialize descriptions for both editing and visiting.
// The store and renderer rely on these rules. Never execute text from a description.
import { playerOf } from './video.mjs'
import { parseAddress } from '../node/names/address.mjs'
import { operatorLimits, operatorField } from './operator-model.mjs'
import { t as trText } from './words.js'
// The node description language: HTML-like markup that describes a place in 3D space. One strict
// parser serves both sides: the node filters what leaves the computer, the viewer draws it.
// It is data only. Nothing in it can run, load foreign code or name a path on the computer.
// This file is its only definition: guide() and docs/LANGUAGE.md are generated from it.
// Emblems are worn instead of a plain form. An older program does not know them and shows a sphere.
export const EMBLEMS = [
  'lighthouse',
  'house',
  'tree',
  'jellyfish',
  'whale',
  'boat',
  'planet',
  'balloon',
  'book',
  'harp',
  'bridge',
  'moth',
  'shell',
  'hourglass',
]
export const FORMS = ['sphere', 'cube', 'crystal', 'pillar', 'ring', 'wave', ...EMBLEMS],
  MATERIALS = ['glass', 'metal', 'matte', 'light'],
  SHOW = ['all', 'hint', 'me'],
  EVENTS = ['touch', 'near', 'away', 'start', 'every']
export const LIMIT = {
  bytes: 64000,
  elements: 1500,
  depth: 16,
  drawn: 4000,
  live: 400,
  steps: 20000,
  files: 24,
  image: 1500000,
  model: 3000000,
  triangles: 60000,
  side: 4096,
}

// Value kinds. A check returns the value or throws a description of what it requires.
const kind = (says, check, more) => Object.assign(check, { says }, more)
const num = (min, max) =>
  kind(
    trText('lang.numberFromTo', { v0: min, v1: max }),
    (v) => {
      const n = Number(v)
      if (v.trim() === '' || !Number.isFinite(n) || n < min || n > max)
        throw trText('lang.aNumberBetweenAnd', { v0: min, v1: max })
      return n
    },
    { min, max },
  )
const list = (says, sizes, max) =>
  kind(says, (v) => {
    const a = v
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (!sizes(a.length) || a.some((n) => !Number.isFinite(n) || Math.abs(n) > max))
      throw trText('lang.atMostEach', { v0: says, v1: max })
    return a
  })
const vec = (max) => list(trText('lang.threeNumbersXYZ'), (n) => n === 3, max)
const one = (...list) =>
  kind(
    list.join(' | '),
    (v) => {
      if (!list.includes(v)) throw trText('lang.oneOf', { v0: list.join(', ') })
      return v
    },
    { list },
  )
const text = (max, lines) =>
  kind(trText('lang.textUpToCharacters', { v0: max }), (v) => {
    if (v.length > max) throw trText('lang.upToCharacters', { v0: max })
    return v.replace(
      lines
        ? /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g
        : /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
      ' ',
    )
  })
const color = kind(trText('lang.colourSuchAsFfb765'), (v) => {
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw trText('lang.aColourSuchAsFfb765')
  return v.toLowerCase()
})
const web = (v) => {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password
  } catch {
    return false
  }
}
const target = kind(trText('lang.httpsCyberOrId'), (v) => {
  if (v === '') return v
  if (
    v.length <= 300 &&
    ((/^https:\/\/[^\s"'<>\\]+$/i.test(v) && web(v)) || /^#[a-z][a-z0-9-]{0,30}$/i.test(v))
  )
    return v
  const parsed = /^cyber:\/\//i.test(v) && parseAddress(v)
  if (!parsed) throw trText('lang.httpsCyberOrId535')
  return parsed.url
})
const movie = kind(trText('lang.videoLink'), (v) => {
  const link = target(v)
  if (!/^https:\/\//.test(link) || !playerOf(link)) throw trText('lang.videoLink')
  return link
})
const id = kind(trText('lang.idSuchAsGate1'), (v) => {
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(v)) throw trText('lang.anIDWithLowercaseLetters')
  return v
})
const file = (ends) =>
  kind(
    trText('lang.fileNameEndingIn', { v0: ends.map((e) => '.' + e).join(', ') }),
    (v) => {
      if (
        !/^[\p{L}\d][\p{L}\d _.-]{0,59}$/u.test(v) ||
        !ends.some((e) => v.toLowerCase().endsWith('.' + e))
      )
        throw trText('lang.aFileNameEndingIn', { v0: ends.map((e) => '.' + e).join(', ') })
      return v
    },
    { ends },
  )
const when = kind(trText('lang.nameValueOrNameValue'), (v) => {
  if (!/^[a-z][a-z0-9-]{0,30}!?=[\p{L}\d-]{1,20}$/u.test(v))
    throw trText('lang.aConditionSuchAsLight')
  return v
})
const geo = kind(trText('lang.latitudeAndLongitudeInWhole'), (v) => {
  const a = v
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (a.length !== 2 || !(Math.abs(a[0]) <= 90) || !(Math.abs(a[1]) <= 180))
    throw trText('lang.latitudeAndLongitudeSuchAs')
  return a.map((n) => Math.round(n))
}) // Whole degrees: a region, not a single house.

const office = kind(trText('lang.cyberCentralOfficeLevelAnd'), (v) => {
  if (!/^([a-z]{2}\/)?[1-9]-\d{3}$/.test(v)) throw trText('lang.anOfficeSuchAs3')
  return v
}) // de/3-042 is reserved for the national cities.

// Elements.
const show = one(...SHOW),
  place3 = { at: vec(80), turn: vec(360), scale: num(0.02, 20) }
const operatorAttrs = Object.fromEntries(
  Object.entries(operatorLimits).map(([field, max]) => [
    field,
    kind(trText('lang.textUpToCharacters', { v0: max }), (v) => {
      try {
        return operatorField(field, v)
      } catch {
        throw trText('operator.invalid')
      }
    }),
  ]),
)
const part = {
  show,
  id,
  color,
  material: one(...MATERIALS),
  ...place3,
  spin: num(-3, 3),
  visible: one('yes', 'no'),
  to: target,
}
export const PARTS = [
  'group',
  'repeat',
  'use',
  'ball',
  'box',
  'tube',
  'ring',
  'line',
  'shape',
  'swarm',
  'text',
  'image',
  'model',
  'video',
]
export const ACTIONS = ['set', 'say', 'go', 'state', 'wait']
import { readVenue, vocabulary } from './venue-language.mjs'
const coreElements = {
  node: {
    get says() {
      return trText('lang.theNodeItself')
    },
    attrs: {
      version: one('1'),
      name: text(60),
      line: text(140),
      form: one(...FORMS),
      material: one(...MATERIALS),
      color,
      color2: color,
      size: num(0.5, 2),
      detail: num(0, 1),
      spin: num(-3, 3),
      domain: text(80),
      region: geo,
      near: one('moon'),
      height: kind(trText('lang.heightInKmNegativeBelow'), num(-12, 50000), {}),
      office,
    },
    inside: ['operator', 'service', 'link', 'place', 'define', 'on', ...PARTS],
  },
  operator: {
    get says() {
      return trText('operator.guide')
    },
    attrs: { show: one('all', 'me'), ...operatorAttrs },
  },
  service: {
    get says() {
      return trText('lang.anOfferShownAsAn')
    },
    attrs: { show, name: text(40), to: target },
  },
  link: {
    get says() {
      return trText('lang.aThreadConnectingTwoNodes')
    },
    attrs: { show, name: text(40), to: target },
  },
  place: {
    get says() {
      return trText('lang.anInteriorRoomAtCyber')
    },
    attrs: {
      show,
      id,
      sky: one('space', 'cavern', 'horizon', 'sea', 'stars', 'planet'),
      name: text(40),
      at: vec(80),
      color,
      color2: color,
      size: num(10, 80),
    },
    need: ['id'],
    inside: ['service', 'link', 'place', 'on', ...PARTS],
  },
  define: {
    get says() {
      return trText('lang.anInvisibleTemplateForReuse')
    },
    attrs: { show, id },
    need: ['id'],
    inside: ['on', ...PARTS],
  },
  use: {
    get says() {
      return trText('lang.placeATemplateChildParts')
    },
    attrs: { ...part, of: id },
    need: ['of'],
    inside: ['on'],
  },
  group: {
    get says() {
      return trText('lang.groupPartsAndMoveThem')
    },
    attrs: part,
    inside: ['on', ...PARTS],
  },
  repeat: {
    get says() {
      return trText('lang.repeatInARingSpiral')
    },
    attrs: {
      ...part,
      count: num(1, 200),
      on: one('ring', 'ball', 'spiral', 'line'),
      r: num(0, 60),
      step: vec(60),
    },
    inside: ['on', ...PARTS],
  },
  ball: {
    get says() {
      return trText('design.sphere')
    },
    attrs: { ...part, r: num(0.02, 30) },
    inside: ['on'],
  },
  box: {
    get says() {
      return trText('design.box')
    },
    attrs: { ...part, size: vec(60) },
    inside: ['on'],
  },
  tube: {
    get says() {
      return trText('lang.pillarOrConeWithBase')
    },
    attrs: { ...part, r: num(0, 30), top: num(0, 30), height: num(0.02, 60) },
    inside: ['on'],
  },
  ring: {
    get says() {
      return trText('lang.ringOrArc')
    },
    attrs: { ...part, r: num(0.1, 60), width: num(0.01, 5), arc: num(1, 360) },
    inside: ['on'],
  },
  line: {
    get says() {
      return trText('lang.lineFromItsPositionTo')
    },
    attrs: { ...part, end: vec(60), bend: num(-20, 20), width: num(0.005, 2) },
    inside: ['on'],
  },
  shape: {
    get says() {
      return trText('lang.surfaceDefinedByAContour')
    },
    attrs: {
      ...part,
      points: list(trText('lang.xYPairs3To'), (n) => n >= 6 && n <= 120 && n % 2 === 0, 60),
      depth: num(0, 20),
    },
    need: ['points'],
    inside: ['on'],
  },
  swarm: {
    get says() {
      return trText('lang.swarmOfLights')
    },
    attrs: { ...part, count: num(1, 1500), r: num(0.1, 60), size: num(0.05, 2) },
    inside: ['on'],
  },
  text: {
    get says() {
      return trText('lang.textWrappingAtWidth')
    },
    attrs: {
      ...part,
      value: text(800, true),
      face: one('display', 'book', 'mono'),
      height: num(0.05, 10),
      width: num(0.5, 60),
    },
    inside: ['on'],
  },
  image: {
    get says() {
      return trText('lang.yourImage')
    },
    attrs: {
      ...part,
      file: file(['png', 'jpg', 'webp']),
      width: num(0.1, 60),
      title: text(60),
      line: text(160),
    },
    need: ['file'],
    inside: ['on'],
  },
  video: {
    get says() {
      return trText('lang.video')
    },
    attrs: { ...part, to: movie, file: file(['png', 'jpg', 'webp']), width: num(0.1, 60) },
    need: ['to', 'file'],
    inside: ['on'],
  },
  model: {
    get says() {
      return trText('lang.yourOwn3DModelE')
    },
    attrs: { ...part, file: file(['glb']), size: num(0.1, 60) },
    need: ['file'],
    inside: ['on'],
  },
  on: {
    get says() {
      return trText('lang.actionsTriggeredByAnEvent')
    },
    attrs: { event: one(...EVENTS), r: num(0.5, 60), time: num(0.5, 600), if: when },
    need: ['event'],
    inside: ACTIONS,
  },
  set: {
    get says() {
      return trText('lang.changeAPartUsingPart')
    },
    attrs: {
      part: id,
      ...place3,
      color,
      spin: num(-3, 3),
      visible: one('yes', 'no', 'toggle'),
      time: num(0, 60),
    },
  },
  say: {
    get says() {
      return trText('lang.brieflyShowASentence')
    },
    attrs: { value: text(200) },
    need: ['value'],
  },
  go: {
    get says() {
      return trText('lang.goToAnotherPlaceOnly')
    },
    attrs: { to: target },
    need: ['to'],
  },
  state: {
    get says() {
      return trText('lang.rememberAValueForIf')
    },
    attrs: { name: id, value: text(20) },
    need: ['name', 'value'],
  },
  wait: {
    get says() {
      return trText('lang.pauseBeforeTheNextAction')
    },
    attrs: { time: num(0.05, 60) },
    need: ['time'],
  },
}

// Reading.
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#10': '\n' }
const MEANT = {
  sphere: 'ball',
  cube: 'box',
  cylinder: 'tube',
  cone: 'tube',
  torus: 'ring',
  circle: 'ring',
  img: 'image',
  picture: 'image',
  mesh: 'model',
  object: 'model',
  glb: 'model',
  div: 'group',
  g: 'group',
  a: trText('lang.toOnAPart'),
  button: trText('lang.onEventTouchInA'),
  particles: 'swarm',
  points: 'swarm',
  light: trText('lang.materialLightOnAPart'),
  room: 'place',
  template: 'define',
  script: trText('lang.onOrTheMakeTool'),
  animate: trText('lang.spinOrOnEventEvery'),
  position: 'at',
  pos: 'at',
  rotation: 'turn',
  rotate: 'turn',
  radius: 'r',
  src: 'file',
  href: 'to',
  url: 'to',
  label: 'name',
  content: 'value',
  opacity: 'material="glass"',
  emissive: 'material="light"',
  x: trText('lang.atXYZ'),
  y: trText('lang.atXYZ'),
  z: trText('lang.atXYZ'),
  length: trText('lang.heightOrSize'),
  thickness: 'width',
  speed: 'spin',
  of: 'of',
}
const meant = (word, known) => {
  const w = word.toLowerCase(),
    near = known.find((k) => k === w || (w.length > 2 && (k.startsWith(w) || w.startsWith(k))))
  return MEANT[w] && !known.includes(w)
    ? trText('lang.didYouMean', { v0: MEANT[w] })
    : near
      ? trText('lang.didYouMean', { v0: near })
      : ''
}
export class LangError extends Error {
  constructor(line, message) {
    super(trText('lang.line', { v0: line, v1: message }))
    this.line = line
  }
}

// Returns a tree { tag, attrs, children, line }. strict: unknown names are errors (own text),
// otherwise they are skipped (text of a newer node). part: a fragment that is inserted into a
// description later; it is returned inside a root named "*" and checked again as a whole.
export const ELEMENTS = vocabulary(coreElements)
export function parse(source, options) {
  const root = readVenue(source, options, { readMarkup, ELEMENTS: coreElements, LangError })
  if (root?.tag === 'node' && root.attrs?.version !== undefined && root.attrs.version !== '1')
    throw new LangError(1, trText('compat.update'))
  const operators = root.children.filter((c) => c.tag === 'operator')
  if (operators.length > 1) {
    if (options?.strict !== false)
      throw new LangError(operators[1].line, trText('venue.only', { v0: 'operator', v1: 'node' }))
    root.children = root.children.filter((c) => c.tag !== 'operator')
  }
  return root
}
// A narrower vocabulary reuses the scanner, typed values, tree checks and
// repetition budgets without adding any tags to the node language.
export function readMarkup(source, { strict = true, part = false } = {}, rootTag, vocabulary) {
  if (typeof source !== 'string' || new TextEncoder().encode(source).length > LIMIT.bytes)
    throw new LangError(1, trText('lang.atMostBytes', { v0: LIMIT.bytes }))
  const token =
      /<!--[\s\S]*?-->|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[a-z0-9]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|\s+/giy,
    stack = []
  let at = 0,
    count = 0,
    root = part ? { tag: '*', attrs: {}, children: [], line: 1 } : null,
    row = 1,
    counted = 0
  if (part) stack.push(root)
  const line = () => {
      for (; counted < at; counted++) if (source.charCodeAt(counted) === 10) row++
      return row
    },
    fail = (m) => {
      throw new LangError(line(), m)
    }
  while (at < source.length) {
    token.lastIndex = at
    const m = token.exec(source)
    if (!m)
      fail(trText('lang.canTReadUseElements', { v0: source.slice(at, at + 40).split('\n')[0] }))
    const [all, close, open, attrs, single] = m
    if (close) {
      const top = part && stack.length < 2 ? null : stack.pop()
      if (!top || top.tag !== close)
        fail(
          trText('lang.closingTagCannotClose', {
            v0: close,
            v1: top ? trText('lang.item', { v0: top.tag }) : trText('lang.nothing'),
          }),
        )
    } else if (open) {
      const parent = stack.at(-1),
        spec = Object.hasOwn(vocabulary, open) ? vocabulary[open] : null
      if (root && !parent) fail(trText('lang.onlyOneNode'))
      if (!root && open !== rootTag)
        fail(rootTag === 'node' ? trText('lang.startWithNode') : '<' + rootTag + '>')
      if (part && open === 'node') fail(trText('lang.expectedOnePartNotAn'))
      if (++count > LIMIT.elements) fail(trText('lang.atMostElements', { v0: LIMIT.elements }))
      if (stack.length >= LIMIT.depth) fail(trText('lang.atMostLevels', { v0: LIMIT.depth }))
      let allowed =
        spec &&
        (!parent ||
          parent.tag === '*' ||
          (!parent.skip && vocabulary[parent.tag].inside?.includes(open)))
      if (!allowed && strict)
        fail(
          spec
            ? trText('lang.cannotGoInside', {
                v0: open,
                v1: parent.tag,
                v2: parent.tag,
                v3: vocabulary[parent.tag].inside
                  ? trText('lang.canContain') + within(vocabulary[parent.tag])
                  : trText('lang.hasNoChildrenAndEnds'),
              })
            : trText('lang.unknownElement', {
                v0: open,
                v1:
                  meant(open, Object.keys(vocabulary)) ||
                  trText('lang.availablePartsInclude') + PARTS.join(', '),
              }),
        )
      if (allowed && open === 'go' && parent.tag !== '*' && parent.attrs.event !== 'touch') {
        if (strict) fail(trText('lang.goRequiresEventTouch'))
        allowed = false
      }
      const el = { tag: open, attrs: {}, children: [], line: line() }
      if (allowed)
        for (const [, named, quoted] of attrs.matchAll(/([a-z0-9]+)\s*=\s*("[^"<]*"|'[^'<]*')/gi)) {
          const raw = quoted.slice(1, -1)
          const key =
            rootTag === 'node' && open === 'line' && named === 'to' && /^[\s\d.,+-]+$/.test(raw)
              ? 'end'
              : named // Draft 1 of the language used this name.
          const check = Object.hasOwn(spec.attrs, key) ? spec.attrs[key] : null
          if (!check) {
            if (strict)
              fail(
                trText('lang.hasNoAttributeValidAttributes', {
                  v0: open,
                  v1: key,
                  v2: meant(key, Object.keys(spec.attrs)),
                  v3: Object.keys(spec.attrs).join(', '),
                }),
              )
            if (open === 'operator') allowed = false
            continue
          }
          if (Object.hasOwn(el.attrs, key)) fail(trText('lang.duplicate', { v0: key }))
          if (open === 'node' && key === 'version' && raw !== '1')
            throw new LangError(1, trText('compat.update'))
          try {
            el.attrs[key] = check(raw.replace(/&(amp|lt|gt|quot|apos|#10);/g, (_, e) => ENTITY[e]))
          } catch (e) {
            if (typeof e !== 'string') throw e
            if (strict) fail(trText('lang.requires', { v0: key, v1: raw.slice(0, 30), v2: e }))
            if (open === 'operator') allowed = false
          }
        }
      const missing =
        allowed &&
        el.attrs.show !== 'hint' &&
        spec.need?.find((k) => el.attrs[k] === undefined || el.attrs[k] === '')
      if (missing) {
        if (strict) fail(trText('lang.needs', { v0: open, v1: missing }))
        allowed = false
      }
      el.skip = !allowed
      if (!root) root = el
      else if (allowed) parent.children.push(el)
      if (!single) stack.push(el)
    }
    at += all.length
  }
  if (!root) fail(trText('lang.empty'))
  if (stack.length > (part ? 1 : 0))
    fail(trText('lang.missingClosingTagForOn', { v0: stack.at(-1).tag, v1: stack.at(-1).line }))
  if (!part) weigh(root)
  return root
}
export function walk(el, fn, up = null) {
  fn(el, up)
  for (const c of el.children) walk(c, fn, el)
}

// Collects what drawing a scene needs: templates, places and the parts that something acts on.
export function survey(root) {
  const defs = new Map(),
    places = new Map(),
    targets = new Set(),
    files = new Set()
  walk(root, (el) => {
    const a = el.attrs
    if (el.tag === 'define') defs.set(a.id, el)
    if (el.tag === 'place' && a.id) places.set(a.id, el)
    if (el.tag === 'set' && a.part) targets.add(a.part)
    if (a.file) files.add(a.file)
  })
  return { defs, places, targets, files }
}
// A part is alive if it moves, reacts or changes. It is built as a separate object; all other parts
// are merged.
export const alive = (el, { defs, targets }) =>
  !!(
    el.attrs.spin ||
    el.attrs.to ||
    el.attrs.visible === 'no' ||
    targets.has(el.attrs.id) ||
    el.children.some((c) => c.tag === 'on') ||
    (el.tag === 'use' && defs.get(el.attrs.of)?.children.some((c) => c.tag === 'on'))
  )

export function weigh(root) {
  // The limits apply to every scene: the node seen from outside and each place.
  const s = survey(root),
    done = new Map(),
    fail = (el, m) => {
      throw new LangError(el.line ?? 1, m)
    }
  if (s.files.size > LIMIT.files) fail(root, trText('lang.atMostFiles', { v0: LIMIT.files }))
  const sum = (list) =>
    list.reduce(
      ([a, b, c], el) => {
        const [d, l, w] = one(el)
        return [a + d, b + l, c + w]
      },
      [0, 0, 0],
    )
  const one = (el) => {
    if (!PARTS.includes(el.tag)) return [0, 0, 0]
    let [d, l, w] = sum(el.children)
    if (el.tag === 'use') {
      const def = s.defs.get(el.attrs.of)
      if (def) {
        if (done.get(def) === null)
          fail(el, trText('lang.templateContainsItself', { v0: el.attrs.of }))
        if (!done.has(def)) {
          done.set(def, null)
          done.set(def, sum(def.children))
        }
        ;[d, l, w] = done.get(def)
      }
    } else if (el.tag === 'repeat') {
      const n = Math.round(el.attrs.count ?? 6)
      d *= n
      l *= n
      w *= n
    } else if (el.tag !== 'group') {
      d++
      if (['swarm', 'text', 'image', 'video', 'model'].includes(el.tag)) l++
    }
    if (alive(el, s)) l++
    return [d, l, w + 1]
  }
  for (const def of s.defs.values())
    if (!done.has(def)) {
      done.set(def, null)
      done.set(def, sum(def.children))
    }
  const used = []
  for (const scene of [root, ...s.places.values()]) {
    const [d, l, w] = sum(scene.children)
    used.push({ scene: scene === root ? null : scene.attrs.id, drawn: d, live: l })
    if (w > LIMIT.steps) fail(scene, trText('lang.templatesNestedTooDeeply'))
    if (d > LIMIT.drawn) fail(scene, trText('lang.moreThanPartsReduceThe', { v0: LIMIT.drawn }))
    if (l > LIMIT.live)
      fail(scene, trText('lang.moreThanMovingInteractiveText', { v0: LIMIT.live }))
  }
  return used
}

// Warnings for the owner's own text: constructs that are allowed but probably not intended.
export function notes(root) {
  const { defs, places } = survey(root),
    ids = new Map(),
    out = [],
    say = (el, m) => out.push(trText('lang.line', { v0: el.line ?? '?', v1: m }))
  walk(root, (el) => {
    const i = el.attrs.id
    if (!i) return
    if (ids.has(i)) say(el, trText('lang.idAlreadyExists', { v0: i }))
    ids.set(i, el)
  })
  walk(root, (el) => {
    const { to, of, part } = el.attrs
    if (to?.startsWith?.('#') && !places.has(to.slice(1)))
      say(el, trText('lang.unknownRoom', { v0: to.slice(1) }))
    if (of && !defs.has(of)) say(el, trText('lang.unknownTemplate', { v0: of }))
    if (part && !ids.has(part)) say(el, trText('lang.unknownPart', { v0: part }))
  })
  return out
}

// Writing.
const quote = (v) =>
  (Array.isArray(v) ? v.join(' ') : String(v)).replace(
    /[&<>"\n]/g,
    (c) => ({ '\n': '&#10;', '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )
export function write(el, indent = '') {
  const attrs = Object.entries(el.attrs)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => ` ${k}="${quote(v)}"`)
    .join('')
  return el.children.length
    ? `${indent}<${el.tag}${attrs}>\n${el.children.map((c) => write(c, indent + '  ')).join('\n')}\n${indent}</${el.tag}>`
    : `${indent}<${el.tag}${attrs}/>`
}

// Visibility for others. "me" never leaves the computer; of "hint" only its existence is sent.
// Whatever refers to a hidden part is removed too, because its name would reveal the part.
export function visible(root, copies) {
  const cut = (el) => {
    const children = []
    for (const c of el.children) {
      if (c.attrs.show === 'me') continue
      if (c.attrs.show === 'hint') {
        if (c.tag === 'service' || c.tag === 'place')
          children.push({ tag: c.tag, attrs: { show: 'hint' }, children: [] })
        continue
      }
      children.push(cut(c))
    }
    const copy = { tag: el.tag, attrs: { ...el.attrs }, children }
    if (copies instanceof WeakMap) copies.set(el, copy)
    return copy
  }
  const out = cut(root)
  for (let gone = 1; gone;) {
    gone = 0
    const ids = new Set(),
      { defs, places } = survey(out)
    walk(out, (el) => {
      if (el.attrs.id) ids.add(el.attrs.id)
    })
    walk(out, (el) => {
      if (typeof el.attrs.to === 'string' && parseAddress(el.attrs.to)?.area === 'home') {
        delete el.attrs.to
        gone++
      }
      if (el.attrs.to?.startsWith?.('#') && !places.has(el.attrs.to.slice(1))) {
        delete el.attrs.to
        gone++
      }
      const keep = el.children.filter(
        (c) =>
          !(c.tag === 'use' && !defs.has(c.attrs.of)) &&
          !(c.tag === 'set' && c.attrs.part && !ids.has(c.attrs.part)) &&
          !(c.tag === 'go' && !c.attrs.to) &&
          !(c.tag === 'on' && !c.children.length),
      )
      gone += el.children.length - keep.length
      el.children = keep
    })
  }
  return out
}

// The language description, for people and AI models.
export const ownAttrs = (tag) =>
  // Without the attributes that every part has.
  Object.keys(ELEMENTS[tag].attrs).filter((k) => !(PARTS.includes(tag) && k in part))
const attrsOf = (tag) => ownAttrs(tag).map((k) => `${k} (${ELEMENTS[tag].attrs[k].says})`)
export const within = (s) =>
  (PARTS.every((p) => s.inside.includes(p))
    ? [...s.inside.filter((t) => !PARTS.includes(t)), trText('lang.allParts')]
    : s.inside
  ).join(', ')
export const tell = (tag) => {
  const s = ELEMENTS[tag]
  const attrs = attrsOf(tag)
  let text = `<${tag}>  ${s.says}.`
  if (attrs.length) text += trText('lang.attributes') + attrs.join(', ')
  if (s.need) text += trText('lang.required') + s.need.join(', ')
  if (s.inside) text += trText('lang.allowedChildren') + within(s)
  return text
}
export const every = () =>
  Object.entries(part)
    .map(([k, v]) => `${k} (${v.says})`)
    .join(', ')
export const EXAMPLE = trText('lang.nodeNameMyNodeLine')
export function guide() {
  return trText('lang.theNODELANGUAGEDescribeA', {
    v0: PARTS.join(', '),
    v1: every(),
    v2: LIMIT.bytes,
    v3: LIMIT.elements,
    v4: LIMIT.drawn,
    v5: LIMIT.live,
    v6: LIMIT.files,
    v7: LIMIT.image / 1e6,
    v8: LIMIT.model / 1e6,
    v9: LIMIT.triangles,
    v10: Object.keys(ELEMENTS).map(tell).join('\n'),
    v11: EXAMPLE,
  })
}
export const order = (wish, text, files = []) =>
  trText('lang.designMyNodeUsingThe', {
    v0: wish || trText('lang.typeYourRequestHere'),
    v1: files.length
      ? trText('lang.useOnlyTheseFiles', { v0: files.join(', ') })
      : trText('lang.noFilesAreAvailableOmit'),
    v2: text,
    v3: guide(),
  })
// Extracts the description from an AI answer: only the part from <node to </node>.
export const answer = (t) =>
  /<node[\s>/][\s\S]*<\/node\s*>|<node(?:\s[^>]*)?\/>/.exec(t)?.[0] ?? null
export { part as PART }

// Starter descriptions. Everything in them can be changed.
// One row for each entry in FORMS: material, colour and light.
export const STARTERS = [
  ['glass', '#ffb765', '#ffe9c8'],
  ['metal', '#7fb8c9', '#ffb765'],
  ['glass', '#e9dcc3', '#7fb8c9'],
  ['matte', '#d9694a', '#ffd9a3'],
  ['metal', '#c9a46a', '#ff8a4a'],
  ['light', '#8fc7a8', '#ffe9c8'],
  ['glass', '#6fd0ea', '#ffc27a'],
  ['glass', '#8fc4f0', '#ffb765'],
  ['glass', '#6fe0d0', '#ffd9a0'],
  ['glass', '#7cc8ff', '#ffc9a0'],
  ['glass', '#69c4e8', '#ffcf90'],
  ['glass', '#74cfe6', '#ffc27a'],
  ['glass', '#6fc3e6', '#ffc98a'],
  ['glass', '#66b8d8', '#ffb060'],
  ...Array(6).fill(['glass', '#75d7eb', '#ffc083']),
].map(([material, color, color2], i) => ({ form: FORMS[i], material, color, color2 }))
export function starter(name, i = 0) {
  const { form, material, color, color2 } = STARTERS[i % STARTERS.length]
  return {
    tag: 'node',
    attrs: {
      name,
      line: '',
      version: '1',
      form,
      material,
      color,
      color2,
      size: 1,
      detail: 0.5,
      spin: 0.3,
    },
    children: [],
  }
}
