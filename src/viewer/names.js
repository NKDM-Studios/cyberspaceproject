// Resolve human-readable addresses and present directory results.
// The main view and directory use this adapter. A display label is never proof of ownership.
import { parseAddress, formatAddress, nameKey } from '../node/names/address.mjs'
import { t, locale, languages } from './words.js'

export { parseAddress, formatAddress }
const warn = [
  'Name book conflict. Use a verified address.',
  'Widerspruch im Namensbuch. Bitte eine geprüfte Adresse verwenden.',
  'Conflit du registre. Utilisez une adresse vérifiée.',
  'Conflicto en el registro. Use una dirección verificada.',
  'Conflito no registo. Use um endereço verificado.',
  'Conflitto nel registro. Usi un indirizzo verificato.',
  'Konflikt w rejestrze. Użyj sprawdzonego adresu.',
  'Kayıt çakışması. Doğrulanmış adres kullanın.',
  'Конфлікт у реєстрі. Скористайтеся перевіреною адресою.',
  '名前の記録が一致しません。確認済みのアドレスを使用してください。',
  '名称记录冲突。请使用已验证的地址。',
  'नाम रजिस्टर में टकराव है। सत्यापित पता इस्तेमाल करें।',
  'تعارض في سجل الأسماء. استخدم عنوانًا موثوقًا.',
]
export function showRegistry(state) {
  if (!['conflict', 'invalid-copy'].includes(state?.status)) return
  let panel = document.querySelector('#name-conflict')
  if (!panel) {
    panel = document.createElement('aside')
    panel.id = 'name-conflict'
    panel.className = 'panel'
    panel.setAttribute('role', 'alert')
    Object.assign(panel.style, {
      position: 'fixed',
      inset: 'auto 8% 7rem',
      zIndex: 25,
      padding: '1em',
      textAlign: 'center',
    })
    document.body.append(panel)
  }
  panel.textContent = warn[languages.indexOf(locale)] ?? warn[0]
}
// Only explicit addresses can cause a name lookup. No partial keystrokes or
// text searches go to a point. A home query stops on the local network.
export function split(to) {
  if (typeof to !== 'string') return []
  // Only the local, labelled sample graph uses xNN addresses. Never forward
  // them to the directory or relax the public node grammar for a sample.
  const sample = to.replace(/^cyber:\/\//i, '')
  if (/^x\d{1,6}(?:\/[a-z][a-z0-9-]{0,30})?$/.test(sample)) return sample.split('/')
  const item = parseAddress(to)
  if (!item) return []
  if (item.kind === 'address') return [item.name, item.room || undefined]
  if (item.kind === 'domain' || item.kind === 'name') return [item.url, item.room || undefined]
  return [item.kind, item.name || item.room || undefined, (item.name && item.room) || undefined]
}
let request = 0
export async function resolveName(input, { me, real, remote, say, go }) {
  const part = parseAddress(input)
  if (!me || !['domain', 'name'].includes(part?.kind)) return false
  const serial = ++request
  const miss = () => {
    if (serial === request) say(t('main.thatNodeIsAway'))
    return true
  }
  try {
    let answer
    if (part.area === 'home') {
      const home = await fetch('/home', { cache: 'no-store' }).then((r) => r.json())
      const ref = nameKey(part.name)
      const key =
        nameKey(home.name) === ref && home.online
          ? real.get(me.address)?.id
          : home.peers.find((p) => nameKey(p.name) === ref)?.key
      const target = key && [...real.values()].find((n) => n.id === key && !n.via)
      if (!target) return miss()
      if (serial === request) go(target)
      return true
    }
    answer = await fetch('/names', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: part.url }),
    }).then((r) => r.json())
    if (serial !== request) return true
    showRegistry(answer)
    if (!answer.key || !answer.address) return miss()
    const arrive = (node) => {
      if (node?.id !== answer.key) return miss()
      if (serial === request) go(node)
    }
    if (real.has(answer.address)) {
      arrive(real.get(answer.address))
      return true
    }
    return await remote(answer.address, me, real, say, arrive)
  } catch {
    return miss()
  }
}
