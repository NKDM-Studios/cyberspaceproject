// Local publishing commands only. See docs/UPDATES.md.
// The offline signer never needs a working secret.
//   keys   --env WORK --request PUBLIC
//   root   --root-env OFFLINE --request PUBLIC --mirror https://... [--source SOURCE]
//   rotate --root-env OFFLINE --next-root-env NEW --request PUBLIC --out MIRROR [--source SOURCE]
//   make   --env WORK --exe FILE --out MIRROR [--notes TEXT] [--percent 5] [--trial stdout-v1]
//          [--system linux-x64 --told FILE]: a program for another system; FILE holds what it
//          prints there with --version
//          [--needs-program NUMBER] [--needs-system 10.0.17763]
//   fresh  --env WORK --out MIRROR [--percent 100]
//   stop   --env WORK --out MIRROR
import fs from 'node:fs'
import path from 'node:path'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import {
  announce,
  atomic,
  check,
  DAY,
  DEFAULT_LIFE,
  hash,
  LIFE,
  makePack,
  positive,
  pub,
  rootRecord,
  rotate,
  sha,
  validRequires,
  validRoot,
  validTrial,
  validVersions,
} from '../src/update/pack.mjs'
import { origin } from '../src/update/client.mjs'

const template = path.join(import.meta.dirname, '..', 'src', 'update', 'source.json')
const commands = {
  keys: 'env request',
  root: 'root-env request mirror source',
  rotate: 'root-env next-root-env request out source',
  make: 'env out source exe percent notes trial days needs-program needs-system system told',
  fresh: 'env out source percent days system',
  stop: 'env out source days system',
}
class Usage extends Error {}
function insist(ok, message) {
  if (!ok) throw new Usage(message)
}
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const freshKey = () => generateKeyPairSync('ed25519').privateKey
const keyName = (role) => 'CYBERSPACE_UPDATE_' + role.toUpperCase()
const sameRoot = (a, b) =>
  ['root', 'release', 'time', 'n', 'expires'].every((k) => a?.[k] === b?.[k])
const labels = ['program', 'protocol', 'language', 'world']
const versionsOnly = (v) => Object.fromEntries(labels.map((k) => [k, v[k]]))

// The signer creates dedicated files exclusively and never edits a shared credentials file.
function signingFile(file, publication) {
  const full = path.resolve(file),
    name = path.basename(full),
    parent = fs.realpathSync(path.dirname(full))
  const testRoot = process.env.N0_TEST_ROOT
  const test =
    name.endsWith('.test-signing') &&
    process.env.N0_ONLY === 'loopback' &&
    parent.split(path.sep).includes('_temp') &&
    testRoot &&
    path.isAbsolute(testRoot) &&
    (parent + path.sep).startsWith(fs.realpathSync(testRoot) + path.sep)
  insist(
    test || /^\.env(?:[._-][a-zA-Z0-9._-]+)?$/.test(name),
    'Choose a separate .env file outside the repository',
  )
  for (let dir = parent; !test; dir = path.dirname(dir)) {
    insist(!fs.existsSync(path.join(dir, '.git')), 'Keep private signing files outside Git')
    if (path.dirname(dir) === dir) break
  }
  if (publication) {
    const rel = path.relative(path.resolve(publication), path.join(parent, name))
    insist(
      rel.startsWith('..' + path.sep) || path.isAbsolute(rel),
      'Keep private files outside the mirror',
    )
  }
  if (fs.existsSync(full)) {
    const st = fs.lstatSync(full)
    insist(
      st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size < 4096,
      'Unsafe signing file',
    )
  }
  return full
}
function saveKeys(file, keys) {
  const lines = Object.entries(keys).map(
    ([role, key]) =>
      keyName(role) + '=' + key.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600, flag: 'wx', flush: true })
}
function readKeys(file, roles) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/)
  insist(lines.length === roles.length, 'A signing file must contain only the required roles')
  return Object.fromEntries(
    roles.map((role) => {
      const prefix = keyName(role) + '=',
        line = lines.find((s) => s.startsWith(prefix))
      insist(line, 'Missing signing role')
      const key = createPrivateKey({
        key: Buffer.from(line.slice(prefix.length), 'base64'),
        format: 'der',
        type: 'pkcs8',
      })
      insist(key.asymmetricKeyType === 'ed25519', 'Expected an Ed25519 key')
      return [role, key]
    }),
  )
}

// A bridge is signed by both roots. Its public predecessor also lets the publisher verify the
// last list without keeping old private working keys after a rotation.
function previousRelease(out, current) {
  const file = path.join(out, 'head.json')
  if (!fs.existsSync(file)) return {}
  const raw = fs.readFileSync(file),
    hint = JSON.parse(Buffer.from(JSON.parse(raw).payload, 'base64url')).root
  insist(positive(hint) && hint <= current.n, 'Unknown root on the last list')
  let anchor = current
  while (anchor.n > hint) {
    const bridge = fs.readFileSync(path.join(out, 'roots', anchor.n + '.json'))
    const next = check(bridge, 'root', anchor.root)
    insist(
      sameRoot(next, anchor) && validRoot(next.previous) && next.previous.n === anchor.n - 1,
      'Incomplete root history',
    )
    check(bridge, 'root', next.previous.root)
    anchor = next.previous
  }
  const last = check(raw, 'time', anchor.time)
  insist(positive(last.n) && last.root === anchor.n && hash(last.id), 'Invalid last list')
  const manifest = fs.readFileSync(path.join(out, 'manifests', last.id))
  insist(sha(manifest) === last.id, 'Wrong manifest')
  const before = check(manifest, 'release', anchor.release)
  insist(before.root === anchor.n && validVersions(before.versions), 'Invalid last release')
  return { last, before }
}

function main() {
  const options = Object.fromEntries(
    Object.values(commands)
      .join(' ')
      .split(' ')
      .map((k) => [k, { type: 'string' }]),
  )
  const { positionals, values: opt } = parseArgs({ allowPositionals: true, options })
  const [what] = positionals
  insist(
    positionals.length === 1 && Object.hasOwn(commands, what),
    'Use keys, root, rotate, make, fresh or stop',
  )
  const allowed = commands[what].split(' ')
  insist(
    Object.keys(opt).every((k) => allowed.includes(k)),
    'This option does not belong to this signing step',
  )
  for (const name of allowed)
    if (!/^(source|notes|trial|percent|days|system|told|needs-.*)$/.test(name))
      insist(opt[name], 'Missing --' + name)
  const here = process.platform + '-' + process.arch,
    system = opt.system ?? here
  insist(/^(win32|darwin|linux)-(x64|arm64)$/.test(system), 'Unknown system')
  insist(
    what !== 'make' || (system === here) === !opt.told,
    'Use --told with the program of another system only',
  )
  const source = path.resolve(opt.source ?? template),
    out = opt.out && path.join(path.resolve(opt.out), system)
  const work = opt.env && signingFile(opt.env, opt.out)
  if (what === 'keys') {
    insist(
      !fs.existsSync(work) && !fs.existsSync(opt.request) && path.resolve(opt.request) !== work,
      'Use two new, separate files',
    )
    const release = freshKey(),
      time = freshKey()
    saveKeys(work, { release, time })
    fs.writeFileSync(
      opt.request,
      JSON.stringify({ release: pub(release), time: pub(time) }) + '\n',
      { flag: 'wx', flush: true },
    )
    console.log('Working keys created. Transfer only the public request to the offline signer.')
    return
  }
  // A new source takes only the version numbers from the template.
  const config = fs.existsSync(source)
    ? json(source)
    : { mirror: '', root: null, versions: json(template).versions }
  insist(validVersions(config.versions), 'Invalid public source')
  if (what === 'root' || what === 'rotate') {
    const previous = config.root,
      rotating = what === 'rotate',
      mirror = origin(rotating ? config.mirror : opt.mirror)
    insist(
      rotating ? validRoot(previous) : !previous && !config.mirror,
      'Use root only for a new source, rotate for an existing one',
    )
    const old = signingFile(opt['root-env'], opt.out),
      target = rotating ? signingFile(opt['next-root-env'], opt.out) : old
    insist(
      !fs.existsSync(target) && path.resolve(source) !== target,
      'Use a new, separate offline signing file',
    )
    const { release, time } = json(opt.request),
      key = freshKey(),
      root = rootRecord(
        rotating ? previous.n + 1 : 1,
        { root: key, release, time },
        Date.now() + 3650 * DAY,
      )
    let prior
    if (rotating) {
      prior = readKeys(old, ['root']).root
      insist(pub(prior) === previous.root, 'The offline key does not match the public source')
      insist(
        !fs.existsSync(path.join(out, 'roots', root.n + '.json')),
        'A transition with this number already exists',
      )
    }
    saveKeys(target, { root: key })
    if (rotating) {
      const {
        n,
        expires,
        root: previousKey,
        release: previousRelease,
        time: previousTime,
      } = previous
      rotate(
        out,
        prior,
        { root: key },
        {
          ...root,
          previous: { n, expires, root: previousKey, release: previousRelease, time: previousTime },
        },
      )
    }
    atomic(
      source,
      JSON.stringify({ mirror, root, versions: versionsOnly(config.versions) }, null, 2) + '\n',
    )
    console.log(
      'Root ' +
        root.n +
        ' created. Transfer only the public source' +
        (rotating ? ' and roots/' + root.n + '.json' : '') +
        '.',
    )
    return
  }

  const { root } = config,
    mirror = origin(config.mirror)
  insist(validRoot(root) && root.expires > Date.now(), 'An active public source is required')
  const { release: releaseKey, time: timeKey } = readKeys(work, ['release', 'time'])
  insist(
    pub(releaseKey) === root.release && pub(timeKey) === root.time,
    'Wrong working keys for this root',
  )
  const { last, before } = previousRelease(out, root),
    life = opt.days === undefined ? DEFAULT_LIFE : Number(opt.days) * DAY
  const percent = Number(opt.percent ?? (what === 'make' ? 100 : last?.percent))
  insist(
    Number.isInteger(percent) && percent >= 0 && percent <= 100,
    'Use a whole percent between 0 and 100',
  )
  insist(
    positive(life) && life <= LIFE && Number.isInteger(life / DAY),
    'Choose 1 to 120 whole days',
  )
  insist(validTrial(opt.trial), 'Unknown trial method')
  let id = last?.id,
    program = before?.versions.program
  if (what === 'make') {
    const exe = path.resolve(opt.exe)
    const told = opt.told
      ? { status: 0, stdout: fs.readFileSync(opt.told, 'utf8') }
      : spawnSync(exe, ['--version'], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 10000,
          maxBuffer: 65536,
        })
    insist(told.status === 0, 'The file does not tell its version')
    const reported = JSON.parse(told.stdout)
    if (!opt.trial)
      insist(
        sameRoot(reported.root, root) && reported.mirror === mirror,
        'The file trusts a different source',
      )
    const versions =
      opt.trial && positive(reported)
        ? { ...config.versions, program: reported }
        : reported.versions
    insist(validVersions(versions), 'Expected version numbers')
    program = versions.program
    insist(!before || program > before.versions.program, 'Raise the program number and build again')
    const requires = {
      ...(opt['needs-program'] && { program: Number(opt['needs-program']) }),
      ...(opt['needs-system'] && { system: opt['needs-system'] }),
    }
    insist(validRequires(requires), 'Use a program number and a system version such as 10.0.17763')
    id = makePack({
      out,
      system,
      name: reported.name,
      requires,
      root,
      releaseKey,
      versions: versionsOnly(versions),
      program: fs.readFileSync(exe),
      notes: opt.notes ?? '',
      expires: Math.min(Date.now() + 730 * DAY, root.expires),
      trial: opt.trial,
    })
  } else {
    insist(last && last.root === root.n, 'Make a release under the current root first')
    insist(
      what === 'stop' || before.expires > Date.now(),
      'This release has expired. Make a new one.',
    )
  }
  const head = announce({
    out,
    root,
    timeKey,
    id,
    n: (last?.n ?? 0) + 1,
    percent,
    stop: what === 'stop',
    life,
  })
  console.log(
    (head.stop ? 'Stopped version ' : 'Version ') +
      program +
      ', list ' +
      head.n +
      ', ' +
      percent +
      ' %, valid until ' +
      new Date(head.expires).toISOString(),
  )
  console.log('Upload public files to ' + mirror + '/' + path.basename(out) + ', head.json last.')
}

try {
  main()
} catch (error) {
  // Native parsing errors can contain input bytes. Do not copy them into logs.
  console.error(
    error instanceof Usage
      ? error.message
      : 'Cannot sign. Check paths, permissions, source and signatures.',
  )
  process.exitCode = 1
}
