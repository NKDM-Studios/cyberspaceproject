// Static checks for the project's own JavaScript. Link the modules in V8 for
// syntax, imports and export names. Never evaluate the application or its tests.
//   node tools/check-code.mjs [--exports]   --exports also reports unused exports
import * as vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { posix, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(import.meta.dirname, '..')
// Modules that hold data: base64, translations and test sentences.
const data = new Set([
  'src/node/names/areas.mjs',
  'src/node/startup-words.mjs',
  'src/viewer/capitals.js',
  'src/viewer/geo/land.js',
  'src/viewer/names.js',
  'src/viewer/web-history-list.mjs',
  'src/viewer/xr-boards.js',
])
const read = (file) => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n')
if (!vm.SourceTextModule) {
  const args = [
    '--experimental-vm-modules',
    '--disable-warning=ExperimentalWarning',
    fileURLToPath(import.meta.url),
  ]
  const child = spawnSync(process.execPath, [...args, ...process.argv.slice(2)], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (child.error) throw child.error
  process.exit(child.status ?? 1)
}

function* sources(dir) {
  for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
    const file = dir + '/' + item.name
    if (item.isSymbolicLink()) throw Error('Linked source ' + file)
    if (item.isDirectory()) {
      if (
        file !== 'src/viewer/vendor' &&
        !/^(data|keys?|_temp|node_modules|\..*)$/i.test(item.name)
      )
        yield* sources(file)
    } else if (item.isFile() && /^[^.].*\.(?:[cm]?js|html)$/.test(item.name)) yield file
  }
}

// Language is a review aid. Catch common German words, including camel case,
// without treating localized JSON or third-party source as project code.
const german = new Set(
  (
    'aber adresse alle alles anfrage antwort anzeigen ausser schließen schliessen datei daten das dein deine deutsch deutscher deutsches ' +
    ' dies dieser diese ein eine einen einer eingabe einschalten entfernen erstellen beispiel berechnen bewohner besucher bild bitte ' +
    'bauen behandeln benutze benutzer beschreibung bestätigen blau danke dafür durch einstellung ende fehler fenster fern für fuer ' +
    'guten gruss grüsse grüße hallo hauser haus häuser hier hilfe ich immer innen ist jetzt kein keine klein klicken knoten kopieren ' +
    'laden licht löschen loeschen machen mein meine mensch mit morgen nach nachricht neue neuer nichts nicht noch nummer oder offen ' +
    'öffnen ort pfad prüfen pruefen raum rückgabe rot schalter schreiben schlüssel seite serveradresse sicher sich sind speichern spiel ' +
    'sprache stadt starten suchen suche teil testfall vergleich verbindung verstecken von vorher welt werden wer wenn wird wir ' +
    'zeichen zeigen zeit zurück und über zum zur zwischen kommentar funktion wert zahl zaehler zähler gültig ungültig verändern änderung'
  )
    .normalize('NFC')
    .split(' '),
)
function language(line) {
  const words =
    line
      .normalize('NFC')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? []
  return words.some((word) => german.has(word))
}
const issues = []
const modules = new Map(),
  needed = new Map(),
  inputs = new Map()
const use = (file, name) => {
  if (!needed.has(file)) needed.set(file, new Set())
  needed.get(file).add(name)
}
const target = (file, spec) =>
  posix.normalize(posix.join(posix.dirname(file), spec.split(/[?#]/)[0]))
function boundary(file, spec) {
  const path = spec.replaceAll('\\', '/')
  if (/(^|\/)tools\//.test(path)) issues.push(file + ' imports from tools')
  return target(file, path)
}
for (const file of sources('src')) {
  const code = read(file)
  inputs.set(file, code)
  if (file.endsWith('.html')) continue
  if (!/^src\/[a-z0-9._/-]+$/.test(file) || language(file))
    issues.push(file + ' needs an English lower-case file name')
  const header =
    code
      .match(/^(?:\/\/[^\n]*\n)+|^\/\*[\s\S]*?\*\//)?.[0]
      ?.trimEnd()
      .split('\n') ?? []
  if (header.length < 2 || header.filter((line) => /[a-z]{3}/i.test(line)).length < 2)
    issues.push(file + ' needs a module header')
  if (header.length > 4) issues.push(file + ' has a module header of more than 4 lines')
  code.split('\n').forEach((line, i) => {
    const place = file + ':' + (i + 1)
    if (line.length > 140 && !data.has(file)) issues.push(place + ' is longer than 140 characters')
    const comment = line.match(/(?:^|\s)\/\/\s(.*)/)?.[1]
    if (comment && language(comment)) issues.push(place + ' has a comment that is not English')
  })
  modules.set(file, new vm.SourceTextModule(code, { identifier: file }))
}

// Resolve project dependencies by file. External modules are inert stand-ins,
// so linking touches neither the browser nor Node's working network interfaces.
for (const [file, code] of inputs) {
  const clean = code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm, ' ')
  const external = new Map()
  if (/\b(?:import|require)\s*\(\s*['"\x60][^'"\x60]*\/tools\//.test(clean))
    issues.push(file + ' imports from tools')
  const bindings = /\b(?:import|export)\s+([^;'"\x60]{1,2500}?)\s*from\s*['"]([^'"\n]+)['"]/g
  for (const [, list, spec] of clean.matchAll(bindings)) {
    const dest = boundary(file, spec)
    const parts = list.match(/\{([^}]*)\}/)?.[1]?.split(',') ?? []
    const names = parts.map((p) => p.trim().split(/\s+as\s+/)[0]).filter(Boolean)
    if (/^\s*[\w$]+/.test(list)) names.push('default')
    for (const name of names) use(dest, name)
    const ns = list.match(/\*\s+as\s+([\w$]+)/)?.[1]
    if (ns) {
      const members = new RegExp(
        '\\b' + ns.replaceAll('$', '\\$') + '\\s*\\??\\.\\s*([\\w$]+)',
        'g',
      )
      for (const [, member] of clean.matchAll(members)) use(dest, member)
    }
    external.set(spec, new Set([...(external.get(spec) ?? []), ...names]))
  }
  for (const match of clean.matchAll(
    /\b(?:import|require)\s*\(\s*['"\x60]([^'"\x60]+)['"\x60]\s*\)/g,
  )) {
    const dest = boundary(file, match[1])
    const after = clean.slice(match.index + match[0].length)
    const prop = after.match(/^\s*\)?\s*\.\s*([\w$]+)/)?.[1]
    if (prop) use(dest, prop)
    const before = clean.slice(Math.max(0, match.index - 500), match.index)
    const list = before.match(/\{([^{}]*)\}\s*=\s*(?:await\s*)?$/)?.[1]
    if (list) for (const name of list.split(',')) use(dest, name.trim().split(/[:\s]/)[0])
  }
  const module = modules.get(file)
  if (!module) continue
  module.linkRequests(
    module.moduleRequests.map(({ specifier }) => {
      const to = boundary(file, specifier)
      if (modules.has(to)) return modules.get(to)
      if (specifier.startsWith('.') && to.startsWith('src/') && !to.includes('/vendor/'))
        issues.push(file + ' missing ' + to)
      return new vm.SyntheticModule([...(external.get(specifier) ?? [])], () => {})
    }),
  )
}
for (const module of modules.values()) if (module.status === 'unlinked') module.instantiate()

// With --exports: exports that neither the program nor a tool, a test or the website uses. A
// name that occurs in a module with a namespace import counts as used. The result is only
// meaningful in a tree that contains all tests.
const wanted = process.argv.includes('--exports') ? modules : []
const everything = [...inputs.values()]
const outside = readdirSync(root, { withFileTypes: true })
  .filter(
    (item) => item.isDirectory() && !/^(src|data|exports|_temp|node_modules|\..*)$/.test(item.name),
  )
  .flatMap((item) => [...sources(item.name)].map(read))
for (const [file, module] of wanted)
  for (const name of Object.getOwnPropertyNames(module.namespace)) {
    if (needed.get(file)?.has(name)) continue
    // One declaration may export several names; only the first one is checked.
    if (!new RegExp('^export [\\w* ]+ ' + RegExp.escape(name) + '\\b', 'm').test(inputs.get(file)))
      continue
    const word = new RegExp('\\b' + RegExp.escape(name) + '\\b')
    const others = everything.filter((code) => code !== inputs.get(file) && code.includes(' * as '))
    if ([...outside, ...others].some((code) => word.test(code))) continue
    issues.push(file + ' exports ' + name + ' without a user')
  }
for (const problem of new Set(issues)) console.error(problem)
if (issues.length) process.exitCode = 1
else console.log('Checked', modules.size, 'source modules')
