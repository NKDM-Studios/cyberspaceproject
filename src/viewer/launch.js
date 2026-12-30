// Restores local preferences, starts the viewer and shows a fallback if the 3D start fails.
// index.html loads this module. The fallback must not depend on WebGL.
import { t as trText } from './words.js'
import { program } from './program.js'
import { restore } from './memory.js'
await restore()
const address = new URL(location.href)
const route = address.searchParams.get('start')
const notes = []
if (route === 'again' || route === 'both') notes.push(trText('launch.again'))
if (route === 'browser' || route === 'both') notes.push(trText('launch.browser'))
if (notes.length) {
  address.searchParams.delete('start')
  history.replaceState(history.state, '', address)
}
try {
  await import('./main.js')
  if (notes.length) window.viewer?.say(notes.join(' '))
} catch (error) {
  console.error(error)
  const plain = document.createElement('main')
  plain.id = 'plain'
  const line = (text) => {
    const p = document.createElement('p')
    p.textContent = text
    plain.append(p)
  }
  document.body.replaceChildren(plain)
  line(trText('launch.the3DViewCouldnT'))
  if (route === 'again' || route === 'both') line(trText('launch.again'))
  try {
    const { nodes, me } = await fetch('/world.json').then((r) => r.json())
    line(trText('launch.cyberCentral'))
    for (const n of nodes) line(n.title + ' · cyber://' + n.address)
    plain.append(program(!!me))
  } catch {
    line(trText('launch.yourNodeIsnTResponding'))
  }
}
