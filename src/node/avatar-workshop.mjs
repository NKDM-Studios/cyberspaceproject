// Translate workshop requests into avatar drafts and previews.
// workshop.mjs calls this adapter. Never make a draft public on an AI request.
import { parseAvatar } from '../viewer/avatar-text.mjs'
import { createHash } from 'node:crypto'

// The workshop can add a new private model and can ask the owner to wear exactly the reviewed
// bytes. It has no activate, delete or overwrite path.
const avatarGuide = [
  'Use avatar_make for one new private static draft. Supply XML in text.',
  'Start with <avatar name="Aurora"><ball r=".55" color="#88bbee"/></avatar>.',
  'Forms are ball, box, tube, ring, line, shape, group, repeat, define and use.',
  'Ask guide for the geometry attributes. Use at, turn, scale, material and color.',
  'Keep colors in blue, teal or neutral, no gold. No links, words, lights as objects, files or actions.',
  'At most 16384 UTF-8 bytes and 400 expanded parts. The viewer fits the figure into a fixed hull.',
  'Inspect all three returned pictures before asking the owner. Never claim it is active.',
].join(' ')

export async function avatarTool(shop, operation, args) {
  const store = shop.avatarStore
  if (!store || !args || Object.getPrototypeOf(args) !== Object.prototype)
    throw Error('Avatar workshop unavailable')
  const create = operation === 'make'
  if (Object.keys(args).some((k) => k !== (create ? 'text' : 'id')))
    throw Error('Unexpected avatar field')
  if (create && args.text === undefined) return { text: avatarGuide }
  let item
  if (create) {
    parseAvatar(args.text)
    const hash = createHash('sha256').update(args.text).digest('hex')
    const { items } = store.list()
    item = items.find((r) => r.hash === hash)
    if (!item) {
      if (items.length >= 128) throw Error('Private avatar shelf is full')
      item = store.save(null, args.text)
    }
  } else {
    item = store.list().items.find((i) => i.id === args.id)
    if (!item) throw Error('Unknown local avatar ID')
  }
  const bytes = item.format === 'glb' ? store.readGlb(item.id) : Buffer.from(store.read(item.id))
  if (createHash('sha256').update(bytes).digest('hex') !== item.hash) throw Error('Avatar changed')
  const job = item.format === 'glb' ? { glb: bytes.toString('base64') } : { text: bytes.toString() }
  const { images } = await shop.eyes.run('avatar', job)
  if (
    images?.length !== 3 ||
    !images.every((i) => typeof i === 'string' && i.startsWith('/9j/') && i.length < 800000)
  )
    throw Error('No matching preview')
  if (operation === 'offer') {
    if (!store.list().items.some((r) => r.id === item.id && r.hash === item.hash))
      throw Error('Avatar changed')
    shop.avatarOffer = {
      id: item.id,
      hash: item.hash,
      name: item.name,
      images,
      expires: Date.now() + 300000,
    }
    shop.owner('avatarOffer', { hash: item.hash })
  }
  return {
    text:
      'Avatar ' +
      item.id +
      ' · ' +
      item.size +
      ' bytes. Pictures at 3, 30 and 300 units. ' +
      (operation === 'offer'
        ? 'The owner must explicitly approve the choice in the program.'
        : 'The active selection did not change.'),
    images: images.map((data) => ({ mime: 'image/jpeg', data })),
  }
}
