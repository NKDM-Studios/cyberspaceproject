// Additional transports must reuse the installed point identity.
// Only a standalone point may initialise a missing identity.
import fs from 'node:fs'
import path from 'node:path'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'

export function identity(dir, existing = false) {
  if (existing && (!dir || !path.isAbsolute(dir))) throw Error('Use an absolute identity directory')
  if (!existing) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Use a private point directory')
  const file = path.join(dir, 'point.pk8')
  if (!fs.existsSync(file)) {
    if (existing)
      throw Error('Missing mounted identity. Do not create a replacement during a move.')
    const { privateKey } = generateKeyPairSync('ed25519')
    fs.writeFileSync(file, privateKey.export({ format: 'der', type: 'pkcs8' }), {
      mode: 0o600,
      flag: 'wx',
    })
  }
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512)
    throw Error('Invalid private point file')
  const key = createPrivateKey({ key: fs.readFileSync(file), format: 'der', type: 'pkcs8' })
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519')
  return key
}
