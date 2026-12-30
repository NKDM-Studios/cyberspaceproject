// English is also the fixed language of the workshop API. Only translate keyed
// UI strings. Node source, ids, files, names and messages are data.
export const languages = [
  'en',
  'de',
  'fr',
  'es',
  'pt',
  'it',
  'pl',
  'tr',
  'uk',
  'ja',
  'zh',
  'hi',
  'ar',
]
const browser = typeof document !== 'undefined'
const app = browser && document.documentElement.hasAttribute('data-node-ui')
export let locale = 'en'
let current,
  serial = 0
const cache = new Map()
const requests = browser ? null : new (await import('node:async_hooks')).AsyncLocalStorage()
export async function localized(code, fn) {
  if (!requests || !languages.includes(code)) return fn()
  return requests.run(await read(code), fn)
}
async function read(code) {
  if (!languages.includes(code)) throw Error(code)
  if (cache.has(code)) return cache.get(code)
  const url = new URL('./words/' + code + '.json', import.meta.url)
  const doc = browser
    ? await fetch(url).then((r) => r.json())
    : JSON.parse((await import('node:fs')).readFileSync(url, 'utf8'))
  if (doc.code !== code || !doc.messages) throw Error(code)
  cache.set(code, doc)
  return doc
}
const master = (current = await read('en'))
export function t(key, values = {}) {
  const source = requests?.getStore() ?? current
  let s = source.messages[key] ?? master.messages[key]
  if (s == null) throw Error(key)
  if (typeof s !== 'string')
    s = s[new Intl.PluralRules(source.code).select(values.count)] ?? s.other
  return s.replace(/\{(v\d+|count|[a-z][a-zA-Z]+)\}/g, (token, k) =>
    Object.hasOwn(values, k) ? String(values[k]) : token,
  )
}
export const number = (v, options) => new Intl.NumberFormat(locale, options).format(v)
export const date = (v, options) => new Intl.DateTimeFormat(locale, options).format(v)
export function country(code) {
  try {
    return new Intl.DisplayNames(locale, { type: 'region' }).of(code.toUpperCase())
  } catch {
    return code
  }
}
const fonts = {
  ar: '"Segoe UI", "Geeza Pro", Tahoma, "Noto Sans Arabic"',
  ja: '"Yu Gothic UI", "Hiragino Kaku Gothic ProN", Meiryo, "Noto Sans CJK JP"',
  zh: '"Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC"',
  hi: '"Nirmala UI", "Kohinoor Devanagari", Mangal, "Noto Sans Devanagari"',
  latin: '"Segoe UI Variable Display", "Segoe UI", "Helvetica Neue", Arial, "Noto Sans"',
}
export function face(text = '') {
  const script = /\p{Script=Arabic}/u.test(text)
    ? 'ar'
    : /[\u0900-\u097f]/u.test(text)
      ? 'hi'
      : /[\u3040-\u30ff]/u.test(text)
        ? 'ja'
        : /\p{Script=Han}/u.test(text)
          ? locale === 'ja'
            ? 'ja'
            : 'zh'
          : locale
  return (fonts[script] ?? fonts.latin) + ', system-ui, sans-serif'
}
export function picker(select = document.createElement('select')) {
  select.dataset.language = ''
  select.setAttribute('aria-label', t('page.languagePicker'))
  select.replaceChildren(
    ...languages.map((code) => {
      const own = new Intl.DisplayNames(code, { type: 'language' }).of(code)
      const label = own + (['en', 'de'].includes(code) ? '' : ' · ' + t('page.machine'))
      const option = new Option(label, code, false, code === locale)
      option.dir = 'auto'
      return option
    }),
  )
  select.onchange = () =>
    change(select.value).catch(() => {
      select.value = locale
    })
  return select
}
function labelPage() {
  for (const e of document.querySelectorAll('[data-word]')) {
    const s = t(e.dataset.word)
    if (e.children.length) {
      if (e.firstChild.nodeType !== 3) e.prepend(document.createTextNode(''))
      e.firstChild.data = s + ' '
    } else e.textContent = s
  }
  for (const name of ['title', 'placeholder', 'aria-label']) {
    const attr = 'data-word-' + name
    for (const e of document.querySelectorAll('[' + attr + ']'))
      e.setAttribute(name, t(e.getAttribute(attr)))
  }
  for (const select of document.querySelectorAll('select[data-language]')) picker(select)
}
export async function change(code, remember = true) {
  const turn = ++serial,
    next = await read(code)
  if (turn !== serial) return
  locale = code
  current = next
  if (!browser) return
  if (app) {
    document.documentElement.lang = code
    document.documentElement.dir = next.dir
    document.documentElement.style.setProperty('--ui-face', face())
    if (remember)
      try {
        localStorage.setItem('node-language', locale)
      } catch {}
  }
  labelPage()
  if (app) dispatchEvent(new CustomEvent('wordschange', { detail: locale }))
}
if (browser) {
  let chosen
  if (app)
    try {
      chosen = localStorage.getItem('node-language')
    } catch {}
  const prefs = app
    ? [chosen, ...(navigator.languages ?? []), navigator.language]
    : [document.documentElement.lang]
  const selected =
    prefs
      .filter(Boolean)
      .map((s) => s.toLowerCase().split('-')[0])
      .find((s) => languages.includes(s)) ?? 'en'
  await change(selected, false).catch(() => change('en', false))
}

// The isolated model builder is a classic worker with no fetch or imports.
export function workerWords() {
  const labels = Object.fromEntries(
    Object.entries(master.messages).filter(([k]) => k.startsWith('maker.')),
  )
  return (
    'const trText=(k,v={})=>(' +
    JSON.stringify(labels) +
    ')[k].replace(/\\{(v\\d+)\\}/g,(_,p)=>String(v[p]));\n'
  )
}
