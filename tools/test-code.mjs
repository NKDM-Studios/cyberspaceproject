// Standalone positive and negative tests of tools/check-code.mjs in a disposable, offline
// source tree under _temp.
import { mkdirSync, mkdtempSync, copyFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'

const temp = resolve(import.meta.dirname, '../_temp')
mkdirSync(temp, { recursive: true })
const root = mkdtempSync(join(temp, 'code-'))
for (const dir of ['src', 'tools']) mkdirSync(join(root, dir))
const write = (file, code) => writeFileSync(join(root, file), code + '\n')
copyFileSync(join(import.meta.dirname, 'check-code.mjs'), join(root, 'tools/check-code.mjs'))
const head = '// This fixture is linked by the caller.\n// Never run its body during a check.\n'
write('src/good.mjs', head + 'export const a = 1, b = 2')
write('src/start.mjs', head + "import {a, b as other} from './good.mjs'\nthrow Error(a + other)")
const run = () =>
  spawnSync(process.execPath, ['tools/check-code.mjs', '--exports'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })
const result = run()
assert.equal(result.status, 0, result.stderr)
write(
  'src/bad.mjs',
  head +
    [
      '// ' + 'a'.repeat(141),
      '// Dieser Kommentar ist nicht englisch.',
      'export const orphanValue = 1',
      'const ' + 'Kno' + 'ten = 2',
      "import /* split */ '../tools/module.mjs'",
      'await ' + 'import' + "('../tools/second.mjs')",
    ].join('\n'),
)
write('src/Mixed.mjs', 'const value = 2')
const bad = run()
assert.equal(bad.status, 1)
for (const text of [
  'module header',
  'file name',
  'not English',
  'longer than 140',
  'exports orphanValue without a user',
  'imports from tools',
]) {
  assert(bad.stderr.includes(text), text + ' missing in ' + bad.stderr)
}
console.log('PASS source rules, aliases, inert modules and negative controls')
