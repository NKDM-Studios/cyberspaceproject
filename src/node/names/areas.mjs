// The IDs are protocol tokens. Display names are also accepted as input.
// Stored in the same order as the viewer's languages. No network or local state.
export const languages = Object.freeze([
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
])
export function labels(values) {
  const words = values.split('|')
  if (words.length !== languages.length) throw Error('areas.languages')
  return Object.freeze(Object.fromEntries(languages.map((lang, i) => [lang, words[i]])))
}

// One line describes each area. Keys belong in the signed operator list only.
const area = (id, open, who, days, proof, words) =>
  Object.freeze({ id, open, who, days, proof, labels: labels(words) })
export const places = [
  area(
    'central',
    false,
    'system',
    0,
    'none',
    'central|Zentrale|centre|central|central|centrale|centrala|merkez|центр|中央|中心|केंद्र|المركز',
  ),
  area(
    'land',
    false,
    'system',
    0,
    'none',
    'country|Land|pays|país|país|paese|kraj|ülke|країна|国|国家|देश|دولة',
  ),
  area(
    'city',
    false,
    'system',
    0,
    'none',
    'city|Stadt|ville|ciudad|cidade|città|miasto|şehir|місто|都市|城市|शहर|مدينة',
  ),
  area(
    'home',
    false,
    'local',
    0,
    'none',
    'home|Zuhause|maison|casa|casa|casa|dom|ev|дім|自宅|家|घर|المنزل',
  ),
]
export const areas = [
  area('me', true, 'everyone', 120, 'none', 'me|Ich|moi|yo|eu|io|ja|ben|я|自分|我|मैं|أنا'),
  area(
    'company',
    true,
    'organization',
    120,
    'domain',
    'company|Firma|entreprise|empresa|empresa|impresa|firma|şirket|компанія|会社|公司|कंपनी|شركة',
  ),
  area(
    'games',
    true,
    'world',
    120,
    'none',
    'games|Spiele|jeux|juegos|jogos|giochi|gry|oyunlar|ігри|ゲーム|游戏|खेल|ألعاب',
  ),
  area(
    'play',
    true,
    'everyone',
    30,
    'none',
    'play|Spielwiese|essais|pruebas|testes|prove|próby|deneme|спроби|遊び場|试验场|प्रयोग|تجارب',
  ),
  area(
    'shop',
    false,
    'everyone',
    120,
    'none',
    'shop|Laden|boutique|tienda|loja|negozio|sklep|mağaza|магазин|お店|商店|दुकान|متجر',
  ),
  area(
    'club',
    false,
    'everyone',
    120,
    'none',
    'club|Verein|club|club|clube|circolo|klub|kulüp|клуб|クラブ|俱乐部|क्लब|نادي',
  ),
  area(
    'stage',
    false,
    'everyone',
    120,
    'none',
    'stage|Bühne|scène|escenario|palco|palco|scena|sahne|сцена|舞台|舞台|मंच|مسرح',
  ),
  area(
    'learn',
    false,
    'everyone',
    120,
    'none',
    'learn|Lernen|apprendre|aprender|aprender|imparare|nauka|öğren|навчання|学び|学习|सीखें|تعلم',
  ),
  area(
    'help',
    false,
    'host',
    120,
    'hours',
    'help|Hilfe|aide|ayuda|ajuda|aiuto|pomoc|yardım|допомога|支援|帮助|सहायता|مساعدة',
  ),
  area(
    'lab',
    false,
    'everyone',
    120,
    'none',
    'lab|Labor|labo|laboratorio|laboratório|laboratorio|laboratorium|laboratuvar|лабораторія|実験室|实验室|प्रयोगशाला|مختبر',
  ),
  area(
    'event',
    false,
    'everyone',
    120,
    'date',
    'event|Veranstaltung|événement|evento|evento|evento|wydarzenie|etkinlik|подія|催し|活动|आयोजन|فعالية',
  ),
]
Object.freeze(places)
Object.freeze(areas)

const fold = (s) => s.normalize('NFC').replaceAll('İ', 'i').toLowerCase()
const german = (s) =>
  s.replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
const scripts = {
  ar: /^[\p{Script=Arabic}\p{M}]+$/u,
  hi: /^[\p{Script=Devanagari}\p{M}]+$/u,
  ja: /^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+$/u,
  uk: /^\p{Script=Cyrillic}+$/u,
  zh: /^\p{Script=Han}+$/u,
}
function index(rows) {
  const aliases = new Map(),
    ids = new Set()
  for (const { id, labels } of [...places, ...rows]) {
    if (
      !/^[a-z][a-z0-9-]{0,22}[a-z0-9]$/.test(id) ||
      id.includes('--') ||
      ids.has(id) ||
      /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/.test(id) ||
      Object.keys(labels).length !== languages.length
    )
      throw Error('areas.id')
    ids.add(id)
    function add(label) {
      if (aliases.has(label) && aliases.get(label) !== id) throw Error('areas.ambiguous')
      aliases.set(label, id)
    }
    add(id)
    for (const lang of languages) {
      const label = labels[lang]
      if (
        typeof label !== 'string' ||
        !label ||
        label.length > 40 ||
        label !== label.normalize('NFC') ||
        !(scripts[lang] ?? /^\p{Script=Latin}+$/u).test(label) ||
        !/\p{L}/u.test(label)
      )
        throw Error('areas.label')
      add(fold(label))
      if (lang === 'de') add(german(fold(label)))
    }
  }
  return aliases
}
const indexes = new WeakMap([[areas, index(areas)]])
export function resolveArea(input, rows = areas) {
  if (typeof input !== 'string' || input.length > 64 || /[\u212a\u212b]/u.test(input)) return null
  return (indexes.get(rows) ?? index(rows)).get(fold(input)) ?? null
}

// Signed data only. Callers must pin the authority separately. The application
// ships neither that key nor a default operator. No keys are created here.
const fail = (message) => {
  throw Error('areas.' + message)
}
const encoded = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
function decoded(s, length) {
  if (
    typeof s !== 'string' ||
    s.length !== Math.ceil((length * 4) / 3) ||
    !/^[A-Za-z0-9_-]+$/.test(s)
  )
    fail('encoding')
  const raw = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
  if (raw.length !== length || encoded(raw) !== s) fail('encoding')
  return raw
}
function keyBytes(key) {
  if (typeof key !== 'string' || !key.startsWith('ed25519:')) fail('key')
  return decoded(key.slice(8), 32)
}
function exact(value, fields) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(' ') !== fields
  )
    fail('fields')
}
// Same canonical JSON as the node's signed messages, without Node imports.
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(value[k]))
        .join(',') +
      '}'
    )
  return JSON.stringify(value)
}
const message = (doc) => new TextEncoder().encode(canonical(doc))
function check(body) {
  exact(body, 'areas key seq type v')
  const { v, type, seq, key, areas: rows } = body
  if (type !== 'areas' || v !== 1 || !Number.isSafeInteger(seq) || seq < 1) fail('header')
  keyBytes(key)
  if (!Array.isArray(rows) || !rows.length || rows.length > 256) fail('count')
  for (const row of rows) {
    exact(row, 'days id key labels open proof who')
    exact(row.labels, [...languages].sort().join(' '))
    keyBytes(row.key)
    if (
      typeof row.id !== 'string' ||
      typeof row.open !== 'boolean' ||
      !Number.isInteger(row.days) ||
      row.days < 1 ||
      row.days > 3650 ||
      !['everyone', 'organization', 'world', 'host'].includes(row.who) ||
      !['none', 'domain', 'hours', 'date'].includes(row.proof)
    )
      fail('rules')
    Object.freeze(row.labels)
    Object.freeze(row)
  }
  indexes.set(rows, index(rows))
  Object.freeze(rows)
}
const maxFile = 512 * 1024
function snapshot(value) {
  const raw = JSON.stringify(value)
  if (!raw || raw.length > maxFile) fail('size')
  return JSON.parse(raw)
}
export async function signAreas(rows, keyPair, seq = 1) {
  const subtle = globalThis.crypto.subtle
  const key = 'ed25519:' + encoded(await subtle.exportKey('raw', keyPair.publicKey))
  const body = { v: 1, type: 'areas', seq, key, areas: snapshot(rows) }
  check(body)
  const sig = encoded(await subtle.sign('Ed25519', keyPair.privateKey, message(body)))
  return Object.freeze({ ...body, sig })
}
// A portable JSON file with one line per area. Changes require a new
// signature and a higher sequence number, never a new parser.
export function areaFile({ v, type, seq, key, areas: rows, sig }) {
  const header = JSON.stringify({ v, type, seq, key }).slice(0, -1)
  return (
    header +
    ',"areas":[\n' +
    rows.map(canonical).join(',\n') +
    '\n],"sig":' +
    JSON.stringify(sig) +
    '}\n'
  )
}
export async function verifyAreas(input, trustedKey, previous) {
  const text = typeof input === 'string' ? input.replaceAll('\r\n', '\n') : null
  if (text !== null && text.length > maxFile) fail('size')
  const doc = text === null ? snapshot(input) : JSON.parse(text)
  exact(doc, 'areas key seq sig type v')
  const { sig, ...body } = doc
  if (body.key !== trustedKey) fail('authority')
  check(body)
  if (text !== null && text !== areaFile(doc) && text !== JSON.stringify(doc)) fail('file')
  const subtle = globalThis.crypto.subtle
  const key = await subtle.importKey('raw', keyBytes(trustedKey), 'Ed25519', false, ['verify'])
  if (!(await subtle.verify('Ed25519', key, decoded(sig, 64), message(body)))) fail('signature')
  // Pass the last accepted signed document when applying an update.
  if (
    previous &&
    (previous.key !== trustedKey ||
      !Number.isSafeInteger(previous.seq) ||
      body.seq < previous.seq ||
      (body.seq === previous.seq && sig !== previous.sig))
  )
    fail('sequence')
  return body.areas
}
