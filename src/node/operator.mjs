// Only the owner writes preferences. A publication carries the selected
// fields with its ordinary signed description, never with a name request,
// a presence message or the public card at a meeting point.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parse, write } from '../viewer/lang.mjs'
import { operatorValues, operatorOf, completeOperator } from '../viewer/operator-model.mjs'
import { t } from '../viewer/words.js'

// The single way to replace one of the owner's files (store.mjs exports it as put). The suffix .new
// marks a leftover.
export function save(file, content) {
  const next = file + '.' + randomUUID() + '.new'
  try {
    fs.writeFileSync(next, content, { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(next, file)
  } catch (e) {
    fs.rmSync(next, { force: true })
    throw e
  }
}
function valid(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, 'scope') ||
    !Object.hasOwn(value, 'details') ||
    !['private', 'project', 'source'].includes(value.scope)
  )
    throw Error('operator.invalid')
  const details = operatorValues(value.details)
  if (value.scope !== 'project' && Object.keys(details).length) throw Error('operator.invalid')
  return { scope: value.scope, details }
}
export function operatorProfile(store) {
  const file = store.at('operator.json'),
    publication = join(store.public, 'space.xml')
  let settings = { scope: null, details: {} },
    failed = false,
    required = () => false
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat) {
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 32768) throw Error()
      settings = valid(JSON.parse(fs.readFileSync(file, 'utf8')))
    }
  } catch {
    settings = { scope: 'private', details: {} }
    failed = true
  }
  function merge(tree, value = settings, source = tree) {
    const attrs =
      value.scope === 'project'
        ? value.details
        : value.scope === 'private'
          ? null
          : operatorOf(source)
    if (required() && !completeOperator(attrs)) throw Error(t('operator.required'))
    tree.children = tree.children.filter((c) => c.tag !== 'operator')
    if (attrs && Object.keys(attrs).length)
      tree.children.unshift({ tag: 'operator', attrs: { ...attrs }, children: [] })
    return tree
  }
  function page(value) {
    const shown = store.shown
    if (!shown) return null
    // Edit only the current public projection. Never publish files or
    // scene edits from an unsaved draft while changing a contact field.
    const tree = parse(shown)
    const source =
      (value.scope === null || value.scope === 'source') && store.saved && parse(store.saved)
    const text = write(merge(tree, value, source))
    parse(text)
    return text === shown ? null : text
  }
  // A description that no longer fits or reads must not keep the program from starting.
  if (store.online && (failed || settings.scope || store.shown?.includes('<operator'))) {
    try {
      const text = page(settings)
      if (text !== null) save(publication, text)
    } catch {
      failed = true
    }
  }
  function view() {
    let source = false
    try {
      source = !!(store.saved && operatorOf(parse(store.saved)))
    } catch {}
    return { ...settings, failed, required: required(), source }
  }
  function set(input) {
    const next = valid(input)
    if (next.scope === 'source' && !(store.saved && operatorOf(parse(store.saved))))
      throw Error('operator.invalid')
    const text = page(next)
    if (
      required() &&
      !store.online &&
      !completeOperator(
        next.scope === 'source' ? operatorOf(store.saved && parse(store.saved)) : next.details,
      )
    )
      throw Error(t('operator.required'))
    save(file, JSON.stringify(next) + '\n')
    settings = next
    failed = false
    if (text !== null) save(publication, text)
    return view()
  }
  function eligible() {
    try {
      return !!store.online && completeOperator(operatorOf(parse(store.shown)))
    } catch {
      return false
    }
  }
  // A later lottery result can activate a company name, or a previous
  // installation can have no profile yet. Keep all drafts, versions and
  // settings. Only withdraw the public projection until the owner acts.
  function enforce() {
    if (!required() || !store.online || eligible()) return false
    fs.unlinkSync(publication)
    return true
  }
  return {
    merge,
    view,
    set,
    eligible,
    enforce,
    requireIf: (condition) => {
      required = condition
    },
  }
}
