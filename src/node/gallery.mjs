// An explicit local draft change. No links are opened. The request names
// neither a source path on the computer nor a destination filename.
import fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parse, write, starter } from '../viewer/lang.mjs'
import { allowance, appendRoom } from '../viewer/gallery-plan.mjs'
import { inspect } from './store.mjs'

export const galleryLimit = 4_200_000
export function draftGallery(store, request) {
  const { base, title, images } = request ?? {}
  if (!Array.isArray(images) || typeof title !== 'string' || title.length > 40) throw Error('limit')
  const budget = allowance(images.length)
  const doc = store.text ? parse(store.text, { strict: false }) : starter('')
  if (write(doc) !== base) throw Error('conflict')
  const prefix = 'gallery-' + randomUUID().slice(0, 13)
  const tiles = images.map(({ data, label, href }, i) => {
    if (
      typeof data !== 'string' ||
      data.length > 4 * Math.ceil(budget.bytes / 3) ||
      typeof label !== 'string' ||
      label.length > 40
    )
      throw Error('image')
    const raw = Buffer.from(data, 'base64')
    if (raw.length > budget.bytes || raw.toString('base64') !== data) throw Error('image')
    const image = inspect('import.png', raw)
    const file = prefix + '-' + String(i + 1).padStart(2, '0') + '.' + image.type
    return {
      file,
      width: image.width,
      height: image.height,
      bytes: image.bytes.length,
      body: image.bytes,
      label,
      href,
    }
  })
  // Parse the entire proposed description before creating a single file.
  const proposal = appendRoom(doc, title, tiles)
  const dir = store.files.dir,
    created = []
  if (!fs.lstatSync(dir).isDirectory()) throw Error('folder')
  try {
    for (const { file, body } of tiles) {
      const path = join(dir, file)
      const fd = fs.openSync(path, 'wx', 0o600)
      created.push(path)
      try {
        fs.writeFileSync(fd, body)
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
    }
    store.change(proposal.text, 'gallery', title)
    return {
      id: proposal.id,
      count: tiles.length,
      text: proposal.text,
      bytes: tiles.reduce((sum, t) => sum + t.bytes, 0),
    }
  } catch (e) {
    // Roll back only our own new files. Never rename, replace or erase an existing picture.
    if (store.text !== proposal.text)
      for (const path of created)
        try {
          fs.unlinkSync(path)
        } catch {}
    throw e
  }
}
