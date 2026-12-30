// Files owned by the desktop application. Never follow links, merge data
// directories, overwrite someone else's shortcut or remove an unknown tree.
import fs from 'node:fs'
import { join, dirname, resolve, isAbsolute, relative, sep, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export function check(value) {
  if (!value) throw Error('Personal files unavailable')
}
const stat = (p) => fs.lstatSync(p, { throwIfNoEntry: false })
const plain = (p) => {
  const s = stat(p)
  check(s?.isFile() && s.nlink === 1)
  return s
}
const inside = (a, b) => {
  const rel = relative(a, b)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}
export function folder(dir) {
  check(isAbsolute(dir) && resolve(dir) === dir && !dir.startsWith('\\\\') && dirname(dir) !== dir)
  for (let p = dir; ; p = dirname(p)) {
    const s = stat(p)
    check(s?.isDirectory() && !s.isSymbolicLink())
    if (p === dirname(p)) return dir
  }
}
function create(dir) {
  folder(dirname(dir))
  if (!stat(dir)) fs.mkdirSync(dir, { mode: 0o700 })
  folder(dir)
}
export function digest(path) {
  const s = plain(path),
    h = createHash('sha256')
  const fd = fs.openSync(path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  const block = Buffer.alloc(256 * 1024)
  try {
    const f = fs.fstatSync(fd)
    check(f.dev === s.dev && s.ino === f.ino && f.nlink === 1)
    let sum = 0
    for (let n; (n = fs.readSync(fd, block, 0, block.length)) > 0;) {
      sum += n
      h.update(block.subarray(0, n))
    }
    const last = fs.fstatSync(fd)
    check(sum === s.size && last.size === s.size && last.mtimeMs === s.mtimeMs)
    return h.digest('hex')
  } finally {
    block.fill(0)
    fs.closeSync(fd)
  }
}
function read(file) {
  folder(dirname(file))
  if (!stat(file)) return null
  check(plain(file).size <= 8192)
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  check(data?.v === 1)
  return data
}
function write(file, value) {
  folder(dirname(file))
  if (stat(file)) plain(file)
  const tmp = join(dirname(file), '.' + randomUUID() + '.new')
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx', flush: true })
  fs.renameSync(tmp, file)
}
const ownedFiles = new Set(
  (
    'node.xml draft.xml log.txt log.old.txt log.txt.old personal.json settings.json ' +
    'network.json wishes.md workshop.token home-name.json talk.json points.json avatar-view.json ' +
    'operator.json upload.json traveller.json presence.json ' +
    'primary.json name-root.json name-enrol.json name-age.json name-quota.json ' +
    'settings-additions.json feedback-queue.json feedback.json presences.json'
  ).split(' '),
)
const ownedDirs = new Set([
  '.n0-public',
  'avatars',
  'files',
  'versions',
  'made',
  'references',
  'public',
  'eyes',
  'moves',
  'feedback',
  'feedback-outbox',
  'updates',
  'name-book',
  'names',
  'presences',
  'cache',
  'guests',
  'tray',
])
// Messages that other people sent to a collecting point on this computer. They are not the
// program's own data: a move takes them along, and a removal lists them first.
export function received(dir) {
  const path = join(dir, 'feedback')
  if (!stat(path)) return null
  let bytes = null
  try {
    bytes = manifest(path, false).bytes
  } catch {}
  return { path, bytes }
}
// Build a manifest with exact paths before a destructive action. A user who
// placed unrelated data here must first separate it from the application.
export function manifest(root, strict = true) {
  folder(root)
  const dirs = [''],
    files = []
  let bytes = 0
  for (const name of dirs) {
    const dir = join(root, name)
    folder(dir)
    for (const leaf of fs.readdirSync(dir).sort()) {
      check(!/[\\/:]/.test(leaf) && !/[. ]$/.test(leaf))
      const part = join(name, leaf),
        target = join(root, part),
        s = stat(target)
      check(s && !s.isSymbolicLink() && inside(root, target))
      if (strict && !name)
        check(
          s.isDirectory()
            ? ownedDirs.has(leaf)
            : ownedFiles.has(leaf) ||
                /^(?:settings-damaged-[\da-f-]+\.json|(?:avatar-view|home-name)\.json\.damaged(?:-\d{1,2})?)$/.test(
                  leaf,
                ),
        )
      if (s.isDirectory()) dirs.push(part)
      else {
        check(s.isFile() && s.nlink === 1)
        files.push({ part, size: s.size, ino: s.ino, mtime: s.mtimeMs })
        bytes += s.size
      }
      check(files.length + dirs.length <= 150000)
    }
  }
  if (strict) check(files.some((f) => f.part === join('.n0-public', 'identity.pem')))
  return { dirs, files, bytes }
}
function verify(root, snap) {
  check(JSON.stringify(manifest(root)) === JSON.stringify(snap))
}
function removeListed(root, snap, keepRoot) {
  // Each file is checked again. The identity goes last. No recursive remove.
  const sorted = [...snap.files].sort(
    (a, b) => Number(a.part.endsWith('identity.pem')) - Number(b.part.endsWith('identity.pem')),
  )
  for (const { part, size, ino, mtime } of sorted) {
    const path = join(root, part)
    folder(dirname(path))
    const s = plain(path)
    check(s.ino === ino && s.size === size && s.mtimeMs === mtime)
    fs.unlinkSync(path)
  }
  for (const name of [...snap.dirs].reverse())
    if (name || !keepRoot) fs.rmdirSync(folder(join(root, name)))
}

function copy(source, target) {
  folder(dirname(source))
  folder(dirname(target))
  const expected = digest(source)
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
  const fd = fs.openSync(target, 'r+')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  check(digest(target) === expected)
  return expected
}
function redirect(pointer, source, target) {
  const old = read(pointer)
  if (old) check(old.path === source)
  write(pointer, { ...old, v: 1, path: target })
  check(read(pointer)?.path === target)
}
export function checkMove({ dir, pointer, exe }, target) {
  check(target === resolve(target) && !stat(target))
  folder(dirname(target))
  check(!inside(dir, target) && !inside(target, dir) && !inside(target, exe) && !inside(dir, exe))
  check(!inside(target, pointer) && !stat(join(target, 'cyberspace-home.json')))
  if (stat(pointer)) check(read(pointer)?.path === dir)
}
export function relocate(ctx, target) {
  const { dir, pointer } = ctx
  checkMove(ctx, target)
  const snap = manifest(dir)
  fs.mkdirSync(target, { mode: 0o700 })
  for (const name of snap.dirs.slice(1)) fs.mkdirSync(join(target, name), { mode: 0o700 })
  const sums = new Map()
  for (const row of snap.files)
    sums.set(row.part, copy(join(dir, row.part), join(target, row.part)))
  const checkup = manifest(target)
  check(checkup.files.length === snap.files.length && checkup.dirs.length === snap.dirs.length)
  for (const [part, sum] of sums) check(digest(join(target, part)) === sum)
  verify(dir, snap)
  redirect(pointer, dir, target)
  // Portable mode keeps just the pointer beside the executable.
  removeListed(dir, snap, dirname(pointer) === dir)
  return target
}

const settingsPath = (dir) => join(dir, 'personal.json')
export function preferences(dir) {
  const doc = read(settingsPath(dir)) ?? { v: 1 }
  return {
    v: 1,
    asked: doc.asked === true,
    installed: doc.installed === true,
    links: Object.fromEntries(
      ['menu', 'desktop', 'startup']
        .filter((k) => /^[a-f0-9]{64}$/.test(doc.links?.[k]))
        .map((k) => [k, doc.links[k]]),
    ),
  }
}
export function decline(dir) {
  write(settingsPath(dir), { ...preferences(dir), asked: true })
}

const title = 'Cyberspace Project'
function shortcut(ctx, id) {
  const file = ctx.shortcuts[id]
  check(['menu', 'desktop', 'startup'].includes(id) && basename(file) === title + '.lnk')
  folder(dirname(file))
  return file
}
function current(ctx, id, prefs) {
  const f = shortcut(ctx, id)
  if (!stat(f)) return false
  check(prefs.links[id] && digest(f) === prefs.links[id])
  return true
}
function changeLink(ctx, id, want, prefs) {
  const path = shortcut(ctx, id),
    exists = current(ctx, id, prefs)
  if (exists && !want) fs.unlinkSync(path)
  if (!exists && want) {
    ctx.makeLink(path, ctx.installedExe)
    prefs.links[id] = digest(path)
  }
  if (!want) delete prefs.links[id]
  write(settingsPath(ctx.dir), prefs)
}
export function options(ctx, desktop, startup) {
  const prefs = preferences(ctx.dir)
  check(prefs.installed && typeof desktop === 'boolean' && typeof startup === 'boolean')
  plain(ctx.installedExe)
  for (const id of ['desktop', 'startup']) current(ctx, id, prefs)
  changeLink(ctx, 'desktop', desktop, prefs)
  changeLink(ctx, 'startup', startup, prefs)
  return prefs
}
export function placeProgram(ctx, desktop, startup) {
  const { dir, exe, installedExe, standard, standardPointer } = ctx
  const prefs = preferences(dir)
  check(!prefs.installed && typeof desktop === 'boolean' && typeof startup === 'boolean')
  const parent = dirname(installedExe)
  check(basename(parent) === title && basename(installedExe) === 'cyberspace.exe')
  for (const id of ['menu', ...(desktop ? ['desktop'] : []), ...(startup ? ['startup'] : [])])
    check(!stat(shortcut(ctx, id)))
  check(!stat(join(parent, 'cyberspace-data')))
  check(!stat(installedExe) || exe === installedExe)
  if (dir !== standard) {
    check(!stat(standard) || !fs.readdirSync(folder(standard)).length)
    if (stat(standardPointer)) check(read(standardPointer).path === dir)
  }
  create(dirname(parent))
  create(parent)
  if (exe !== installedExe) copy(exe, installedExe)
  if (dir !== standard) redirect(standardPointer, dir, dir)
  prefs.asked = prefs.installed = true
  write(settingsPath(dir), prefs)
  changeLink(ctx, 'menu', true, prefs)
  return options(ctx, desktop, startup)
}
export function removalPlan(ctx) {
  const { dir, exe, pointer, installedExe, standardPointer } = ctx
  check(ctx.feedback === true || !received(dir))
  const snapshot = manifest(dir)
  check(!inside(dir, exe) && !inside(dir, installedExe))
  const p = preferences(dir)
  if (p.installed) check(exe === installedExe)
  const links = Object.keys(p.links)
    .filter((k) => current(ctx, k, p))
    .map((k) => shortcut(ctx, k))
  const refs = [...new Set([pointer, ...(p.installed ? [standardPointer] : [])])].filter((file) =>
    stat(file),
  )
  for (const file of refs) check(read(file).path === dir)
  return { snapshot, links, refs, hash: digest(exe) }
}
export function removeProgram(ctx, plan) {
  const next = removalPlan(ctx)
  check(JSON.stringify(plan) === JSON.stringify(next))
  for (const f of plan.links) fs.unlinkSync(f)
  for (const f of plan.refs) fs.unlinkSync(f)
  removeListed(ctx.dir, plan.snapshot, false)
  return ctx.removeOwnExecutable(ctx.exe, plan.hash)
}
