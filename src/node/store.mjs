// Manage the owner's drafts, snapshots and public node files.
// The workshop and local server use Store. Keep unapproved edits out of the public copy.
import { t as trText } from '../viewer/words.js'
// Everything that belongs to the owner: the description, the draft, files, references for the AI,
// notes and every version.
//   <dir>/node.xml      last saved state
//   <dir>/draft.xml     work in progress of the owner or the AI, visible only to the owner
//   <dir>/files/        pictures and models
//   <dir>/references/   references for the AI, they never leave this computer
//   <dir>/made/         code written by the AI
//   <dir>/versions/     every change, so that everything can be reverted
//   <dir>/wishes.md     the owner's preferences
//   <dir>/public/       the only data others get: space.xml and files/ named by content
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { parse, write, visible, walk, LIMIT } from '../viewer/lang.mjs'
import { exterior } from '../viewer/allowance.mjs'
import { readGlb, cleanGlb, cleanImage, imageInfo } from '../viewer/glb.mjs'
import { operatorProfile, save as put } from './operator.mjs'

const read = (f) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    return null
  }
}
export { put }
const NAME = /^[\p{L}\d][\p{L}\d _.-]{0,59}$/u,
  RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,
  KEEP = 200
const mega = (n) => `${(n / 1e6).toFixed(1).replace('.', ',')} MB`

// Inspects a file as untrusted input: only data the strict readers understand is kept, everything
// else is dropped.
export function inspect(name, bytes) {
  const end = path.extname(name).toLowerCase()
  if (end === '.glb') {
    if (bytes.length > LIMIT.model)
      throw new Error(
        trText('store.modelSizeLimit', { v0: mega(bytes.length), v1: mega(LIMIT.model) }),
      )
    const clean = cleanGlb(bytes),
      m = readGlb(clean)
    return { bytes: clean, kind: 'model', triangles: m.triangles }
  }
  if (bytes.length > LIMIT.image)
    throw new Error(
      trText('store.imageSizeLimit', { v0: mega(bytes.length), v1: mega(LIMIT.image) }),
    )
  const clean = cleanImage(bytes),
    { type, width, height } = imageInfo(clean)
  return { bytes: clean, kind: 'image', type, width, height }
}
const ENDS = { png: '.png', jpg: '.jpg', jpeg: '.jpg', webp: '.webp' }
export const TYPE = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
}

class Shelf {
  // A folder of files addressed by name.
  constructor(dir) {
    this.dir = dir
    this.known = new Map()
    fs.mkdirSync(dir, { recursive: true })
  }
  names() {
    return fs
      .readdirSync(this.dir, { withFileTypes: true })
      .filter((f) => f.isFile() && NAME.test(f.name) && TYPE[path.extname(f.name).toLowerCase()])
      .map((f) => f.name)
      .sort((a, b) => a.localeCompare(b))
  }
  list() {
    return this.names().map((name) => {
      const st = fs.statSync(path.join(this.dir, name)),
        stamp = `${st.mtimeMs}/${st.size}`
      let k = this.known.get(name)
      if (k?.stamp !== stamp) {
        try {
          const { bytes, ...facts } = inspect(name, fs.readFileSync(path.join(this.dir, name)))
          k = { stamp, facts }
        } catch (e) {
          k = { stamp, facts: { problem: e.message } }
        }
        this.known.set(name, k)
      }
      return { name, bytes: st.size, stamp: Math.round(st.mtimeMs).toString(36), ...k.facts }
    })
  }
  get(name) {
    return this.names().includes(name) ? fs.readFileSync(path.join(this.dir, name)) : null
  }
  add(wanted, given) {
    // Returns the assigned name. The file extension always matches the content.
    const r = inspect(
        /\.glb$/i.test(wanted) || Buffer.from(given.subarray(0, 4)).toString('latin1') === 'glTF'
          ? 'x.glb'
          : 'x.png',
        given,
      ),
      end = r.kind === 'model' ? '.glb' : ENDS[r.type]
    let stem =
      path
        .basename(String(wanted))
        .replace(/\.[^.]*$/, '')
        .normalize('NFC')
        .replace(/[^\p{L}\d _-]+/gu, '-')
        .replace(/^[^\p{L}\d]+/u, '')
        .trim()
        .slice(0, 50) || 'datei'
    if (RESERVED.test(stem)) stem = 'datei-' + stem
    const same = this.names().find((n) => n.toLowerCase() === (stem + end).toLowerCase()),
      name = same ?? stem + end
    put(path.join(this.dir, name), r.bytes)
    return { ...r, name, bytes: r.bytes.length, replaced: !!same }
  }
  remove(name) {
    if (!this.names().includes(name)) return false
    fs.rmSync(path.join(this.dir, name))
    return true
  }
}

// The numbers become file names. The list may come from a file written by someone else.
function versionLog(text) {
  const empty = { head: 0, list: [] }
  let log
  try {
    log = JSON.parse(text)
  } catch {
    return empty
  }
  if (!Array.isArray(log?.list)) return empty
  let last = 0
  for (const item of log.list) {
    if (!Number.isSafeInteger(item?.n) || item.n <= last) return empty
    last = item.n
  }
  const known = log.head === 0 || log.list.some((item) => item.n === log.head)
  return known ? { head: log.head, list: log.list } : empty
}

export class Store {
  constructor(dir) {
    this.dir = dir
    this.public = path.join(dir, 'public')
    fs.mkdirSync(path.join(this.public, 'files'), { recursive: true })
    for (const d of ['versions', 'made']) fs.mkdirSync(path.join(dir, d), { recursive: true })
    this.files = new Shelf(path.join(dir, 'files'))
    this.references = new Shelf(path.join(dir, 'references'))
    this.saved = read(this.at('node.xml'))
    this.draft = read(this.at('draft.xml'))
    if (this.draft === this.saved) this.setDraft(null)
    this.operator = operatorProfile(this)
    this.log = versionLog(read(this.at('versions/index.json')))
  }
  at(...p) {
    return path.join(this.dir, ...p)
  }
  get text() {
    return this.draft ?? this.saved
  }
  get shown() {
    return read(path.join(this.public, 'space.xml'))
  }
  get online() {
    return fs.existsSync(path.join(this.public, 'space.xml'))
  }
  setDraft(text) {
    this.draft = text
    if (text === null) fs.rmSync(this.at('draft.xml'), { force: true })
    else put(this.at('draft.xml'), text)
  }

  // Versions: a chain in which every version records its parent.
  version(n) {
    return this.log.list.find((v) => v.n === n)
  }
  versionText(n) {
    return this.version(n) ? read(this.at('versions', `${n}.xml`)) : null
  }
  remember(text, by, note) {
    const { list, head } = this.log,
      last = this.version(head),
      now = Date.now()
    if (this.versionText(head) === text) return head
    if (
      by === 'owner' &&
      last?.by === 'owner' &&
      now - last.at < 60_000 &&
      last.n === list.at(-1).n &&
      !last.saved
    ) {
      put(this.at('versions', `${head}.xml`), text)
      last.at = now
    } // a slider drag is one change, not a hundred
    else {
      if (!list.length && this.text && this.text !== text)
        this.push(this.text, 'owner', trText('store.previousState'))
      this.push(text, by, note)
    }
    this.keep()
    return this.log.head
  }
  push(text, by, note) {
    const n = (this.log.list.at(-1)?.n ?? 0) + 1
    put(this.at('versions', `${n}.xml`), text)
    this.log.list.push({
      n,
      from: this.log.head,
      by,
      at: Date.now(),
      note: String(note ?? '').slice(0, 200),
    })
    this.log.head = n
  }
  keep() {
    while (this.log.list.length > KEEP) {
      const old = this.log.list.shift()
      fs.rmSync(this.at('versions', `${old.n}.xml`), { force: true })
    }
    put(this.at('versions/index.json'), JSON.stringify(this.log))
  }

  // Editing and publishing.
  change(text, by = 'owner', note = '') {
    parse(text)
    this.remember(text, by, note)
    this.setDraft(text === this.saved ? null : text)
    return this.log.head
  }
  back(to) {
    // to: a version number, or nothing for one step back.
    const here = this.version(this.log.head),
      n = to ?? here?.from,
      text = n ? this.versionText(n) : null
    if (text === null)
      throw new Error(
        to ? trText('store.versionDoesnTExist', { v0: to }) : trText('store.noEarlierVersion'),
      )
    this.log.head = n
    this.keep()
    this.setDraft(text === this.saved ? null : text)
    return text
  }
  save(text, online) {
    const tree = parse(text),
      out = online ? this.pack(tree) : null
    if (online && !tree.attrs.name?.trim()) throw new Error(trText('store.pleaseAddAName'))
    this.remember(text, 'owner', online ? 'gezeigt' : 'gesichert')
    const v = this.version(this.log.head)
    if (v) v.saved = online ? 'shown' : 'saved'
    this.keep()
    put(this.at('node.xml'), (this.saved = text))
    this.setDraft(null)
    const dir = path.join(this.public, 'files'),
      page = path.join(this.public, 'space.xml')
    if (!online) fs.rmSync(page, { force: true })
    else {
      for (const [name, bytes] of out.files)
        if (!fs.existsSync(path.join(dir, name))) put(path.join(dir, name), bytes)
      put(page, out.text)
    }
    for (const f of fs.readdirSync(dir))
      if (!out?.files.has(f)) fs.rmSync(path.join(dir, f), { force: true })
  }
  // The data others receive: the visible part, with files named by their content. Names can be
  // verified, and no file name chosen by the owner is exposed.
  pack(tree) {
    const v = this.operator.merge(visible(tree)),
      files = new Map()
    walk(v, (el) => {
      if (!el.attrs.file) return
      const bytes = this.files.get(el.attrs.file)
      if (!bytes) throw new Error(trText('build.fileIsMissing', { v0: el.attrs.file }))
      const r = inspect(el.attrs.file, bytes),
        name =
          createHash('sha256').update(r.bytes).digest('hex').slice(0, 40) +
          (r.kind === 'model' ? '.glb' : ENDS[r.type])
      files.set(name, r.bytes)
      el.attrs.file = name
    })
    if (!exterior(v, files).ok) throw new Error(trText('store.outside'))
    const text = write(v)
    parse(text)
    return { text, files }
  }

  // Notes on the owner's preferences, for every later AI session.
  get wishes() {
    return read(this.at('wishes.md')) ?? ''
  }
  set wishes(text) {
    put(this.at('wishes.md'), String(text).slice(0, 60_000))
  }
}
