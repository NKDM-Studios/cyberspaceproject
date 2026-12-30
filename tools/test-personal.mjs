// Isolated file tests with synthetic files and dedicated fake Start menu, desktop and startup
// directories. Launches no EXE and visits no URL.
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path'
import { home } from '../src/node/self.mjs'
import { personalFiles, legalSite } from '../src/node/personal.mjs'
import {
  manifest,
  received,
  preferences,
  decline,
  digest,
  options,
  placeProgram,
  relocate,
  removalPlan,
  removeProgram,
} from '../src/node/personal-files.mjs'
import { makeLink } from '../src/node/personal-windows.mjs'
const {
  values: { dir: base, native },
} = parseArgs({ options: { dir: { type: 'string' }, native: { type: 'boolean' } } })
assert.ok(
  base && isAbsolute(base) && resolve(base) === base && base.split(sep).includes('_temp'),
  '--dir must be an absolute isolated folder under _temp',
)
assert.ok(!fs.lstatSync(base).isSymbolicLink())
if (native) assert.equal(process.platform, 'win32')
const root = fs.mkdtempSync(join(base, 'Personal Test Ü-'))
const safe = (path) => {
  const rel = relative(root, path)
  assert.ok(rel && !isAbsolute(rel) && !rel.startsWith('..'))
  return path
}
const folder = (path) => (fs.mkdirSync(safe(path)), path)
const write = (path, data) => (fs.writeFileSync(safe(path), data, { flag: 'wx' }), path)
const exists = (path) => fs.existsSync(safe(path))
const title = 'Cyberspace Project'
function example(name) {
  const local = folder(join(root, name)),
    dir = folder(join(local, title))
  const exe = write(join(local, 'sample.exe'), 'Non-executable fixture')
  const marker = folder(join(dir, '.n0-public'))
  write(join(marker, 'identity.pem'), 'Synthetic marker only. No private material.')
  write(join(dir, 'node.xml'), '<node name="Synthetic"/>')
  for (const own of ['operator', 'upload', 'traveller', 'presence'])
    write(join(dir, own + '.json'), '{}')
  write(join(dir, 'home-name.json.damaged-2'), '{')
  write(join(folder(join(dir, 'files')), 'Ü-42.png'), '123456789')
  write(join(folder(join(dir, 'updates')), 'previous-a.exe'), 'old version fixture')
  const pointer = join(local, 'cyberspace-home.json')
  const installedExe = join(local, 'Programs', title, 'cyberspace.exe')
  const shortcuts = Object.fromEntries(
    ['menu', 'desktop', 'startup'].map((key) => [
      key,
      join(folder(join(local, 'Fake ' + key)), title + '.lnk'),
    ]),
  )
  return {
    dir,
    exe,
    pointer,
    standardPointer: pointer,
    standard: dir,
    installedExe,
    shortcuts,
    local,
    makeLink(file, target) {
      assert.ok(Object.values(shortcuts).includes(file))
      assert.equal(target, installedExe)
      if (!native) {
        write(file, target)
        return
      }
      const original = process.env.LOCALAPPDATA
      process.env.LOCALAPPDATA = local
      try {
        makeLink(safe(file), safe(target))
      } finally {
        if (original === undefined) delete process.env.LOCALAPPDATA
        else process.env.LOCALAPPDATA = original
      }
    },
    removeOwnExecutable(file, sum) {
      assert.equal(digest(safe(file)), sum)
      assert.ok([exe, installedExe].includes(file))
      fs.unlinkSync(safe(file))
      if (file === installedExe) fs.rmdirSync(safe(dirname(file)))
    },
  }
}
{
  const c = example('A'),
    { dir, shortcuts: l } = c
  const snap = manifest(dir)
  assert.equal(snap.files.length, 9)
  assert.ok(snap.bytes > 20)
  assert.equal(preferences(dir).asked, false)
  decline(dir)
  assert.equal(preferences(dir).asked, true)
  placeProgram(c, false, false)
  assert.equal(digest(c.installedExe), digest(c.exe))
  assert.ok(exists(l.menu) && !exists(l.desktop) && !exists(l.startup))
  options(c, true, true)
  assert.ok(exists(l.desktop) && exists(l.startup))
  options(c, false, false)
  assert.ok(!exists(l.desktop) && !exists(l.startup) && exists(l.menu))
  assert.throws(() => options(c, true, 'true'))
  assert.throws(() => placeProgram(c, true, true))
  options(c, true, true)
  c.exe = c.installedExe
  const target = join(folder(join(c.local, 'Neuer Ordner ä')), title)
  const before = manifest(dir)
  relocate(c, target)
  assert.ok(!exists(dir))
  assert.equal(home({ exePath: c.exe, env: { LOCALAPPDATA: c.local }, platform: 'win32' }), target)
  assert.equal(manifest(target).bytes, before.bytes)
  assert.equal(fs.readFileSync(join(target, 'files', 'Ü-42.png'), 'utf8'), '123456789')
  c.dir = target
  const plan = removalPlan(c)
  removeProgram(c, plan)
  for (const entry of [target, ...Object.values(l), c.installedExe, c.pointer])
    assert.ok(!exists(entry))
  assert.ok(exists(join(c.local, 'sample.exe'))) // Unrelated copies are out of scope.
}
{
  const c = example('B')
  const portable = join(c.local, 'cyberspace-data')
  fs.renameSync(safe(c.dir), safe(portable))
  c.dir = portable
  c.pointer = join(portable, 'cyberspace-home.json')
  const target = join(c.local, 'Ordered')
  relocate(c, target)
  assert.deepEqual(fs.readdirSync(portable), ['cyberspace-home.json'])
  assert.equal(home({ exePath: c.exe, env: { LOCALAPPDATA: c.local }, platform: 'win32' }), target)
  c.dir = target
  removeProgram(c, removalPlan(c))
  assert.ok(!exists(target) && !exists(c.pointer) && !exists(c.exe))
}
{
  const c = example('C')
  assert.throws(() => relocate(c, join(c.dir, 'bad')))
  assert.throws(() => relocate(c, c.dir))
  const existing = folder(join(c.local, 'Unrelated'))
  assert.throws(() => relocate(c, existing))
  const foreign = write(join(c.dir, 'vacation.jpg'), 'unrelated')
  assert.throws(() => removalPlan(c))
  assert.throws(() => relocate(c, join(c.local, 'Copy')))
  assert.ok(exists(foreign) && exists(c.dir) && !exists(c.pointer))
  const link = write(c.shortcuts.menu, 'unrelated')
  assert.throws(() => placeProgram(c, true, false))
  assert.equal(fs.readFileSync(link, 'utf8'), 'unrelated')
}
{
  const c = example('D')
  const plan = removalPlan(c)
  write(join(c.dir, 'files', 'later.png'), 'new')
  assert.throws(() => removeProgram(c, plan))
  assert.ok(exists(c.exe) && exists(c.dir))
  const extra = join(c.local, 'Hard link')
  fs.linkSync(safe(join(c.dir, 'node.xml')), safe(extra))
  assert.throws(() => manifest(c.dir))
  assert.ok(exists(extra))
}
{
  const c = example('E')
  const test = personalFiles({
    dir: c.dir,
    fixed: false,
    test: true,
    saved: () => true,
    updating: () => false,
  })
  const read = async ({
    owner = true,
    method = 'GET',
    host = '127.0.0.1:17810',
    site = 'same-origin',
  } = {}) => {
    const req = {
      method,
      headers: {
        host,
        'sec-fetch-site': site,
        'x-personal-size': '1',
        origin: 'http://' + host,
        'content-type': 'application/json',
      },
    }
    let status, data
    await test.http(
      req,
      {
        writeHead(n) {
          status = n
        },
        end(text) {
          data = JSON.parse(text)
        },
      },
      {
        owner,
        port: 17810,
        body() {
          throw Error('disabled')
        },
      },
    )
    return { status, data }
  }
  const main = await read()
  assert.equal(main.data.available, false)
  assert.equal(main.data.bytes, manifest(c.dir).bytes)
  assert.equal(main.data.feedback, null)
  for (const attack of [
    { owner: false },
    { method: 'POST' },
    { method: 'DELETE' },
    { host: 'example.invalid:17810' },
    { host: 'localhost:17812' },
    { site: 'cross-site' },
  ]) {
    assert.deepEqual(await read(attack), { status: 403, data: {} })
  }
}
{
  // Messages from other people are taken along by a move and never removed unseen.
  const c = example('F')
  const inbox = folder(join(c.dir, 'feedback'))
  write(join(inbox, 'inbox.sqlite'), 'twelve bytes')
  assert.deepEqual(received(c.dir), { path: inbox, bytes: 12 })
  assert.throws(() => removalPlan(c))
  const target = join(c.local, 'Moved')
  relocate(c, target)
  c.dir = target
  assert.equal(fs.readFileSync(join(target, 'feedback', 'inbox.sqlite'), 'utf8'), 'twelve bytes')
  assert.throws(() => removalPlan(c))
  c.feedback = true
  const plan = removalPlan(c)
  c.feedback = false
  assert.throws(() => removeProgram(c, plan))
  assert.ok(exists(join(target, 'feedback', 'inbox.sqlite')) && exists(c.exe))
  c.feedback = true
  removeProgram(c, plan)
  assert.ok(!exists(target) && !exists(c.exe))
}
assert.equal(
  legalSite({ address: 'https://example.invalid/', legal: 'confirmed' }),
  'https://example.invalid',
)
for (const cfg of [
  { address: 'https://example.invalid', legal: 'draft' },
  ...[
    'http://example.invalid',
    'https://user@example.invalid',
    'https://example.invalid/a',
    'https://example.invalid?x',
    '',
  ].map((address) => ({ address, legal: 'confirmed' })),
])
  assert.equal(legalSite(cfg), null)
console.log(
  'PASS desktop',
  native ? 'Windows .lnk in fake folders' : 'simulated links',
  'move, switch, portable, undo, removal, received feedback, owner checks, legal URLs',
)
