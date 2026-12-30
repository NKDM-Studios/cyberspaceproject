// Turn a catalogue selection into a recommendation in the owner's draft.
// serve.mjs takes the owner's input. Do not fetch a site or publish the change here.
import fs from 'node:fs'
import { parse, write, visible } from '../viewer/lang.mjs'
let hosts

// A single recommendation in the owner's draft. Never visit, resolve, fetch
// logos or send a change to the network. The owner chooses when to publish.
export function favouriteDraft(store, { host, line }) {
  if (
    typeof host !== 'string' ||
    typeof line !== 'string' ||
    line.length > 38 ||
    /[\p{Cc}\p{Cf}<>]/u.test(line)
  )
    throw Error('Invalid favourite')
  hosts ??= new Set(
    JSON.parse(fs.readFileSync(new URL('../../web/places.json', import.meta.url))).places.map(
      (p) => p.domain,
    ),
  )
  if (!hosts.has(host) || !store.text)
    throw Error('A saved presence and a listed place are required')
  const doc = parse(store.text)
  // The heart and the verified catalogue URL identify the single editable service.
  const index = doc.children.findIndex((c) => {
    if (c.tag !== 'service' || !c.attrs.name?.startsWith('♡ ')) return false
    const site = /^https:\/\/([a-z0-9.-]+)\/$/.exec(c.attrs.to)?.[1]
    return hosts.has(site)
  })
  const title = line.trim()
  const item = {
    tag: 'service',
    attrs: { name: '♡ ' + title, to: 'https://' + host + '/', show: 'all' },
    children: [],
  }
  if (index >= 0) doc.children.splice(index, 1, ...(title ? [item] : []))
  else if (title) doc.children.push(item)
  else return false
  const next = write(doc)
  if (
    title &&
    !visible(parse(next)).children.some((c) => c.tag === 'service' && c.attrs.to === item.attrs.to)
  )
    throw Error('Invalid draft')
  store.change(next, 'owner')
  return true
}
