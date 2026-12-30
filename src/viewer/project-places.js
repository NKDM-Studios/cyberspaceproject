// Four ordinary node documents hosted locally by the program. They have no peer key, presence
// source, external link or network ID.
import { parse, write } from './lang.mjs'
import { t } from './words.js'

const documents = {
  origin: [
    'voyage.origin',
    'voyage.history',
    `<node form="sphere" material="glass" color="#478bb4" color2="#abf2fd" spin="0.13">
    <group turn="0 0 -21" spin="0.11">
      <ring r="2.7" width="0.028" turn="90 0 0" material="light"/>
      <ring r="3.1" width="0.018" turn="90 0 0" color="#d8f6ff"/>
      <repeat on="ring" count="32" r="2.9"><box size="0.035 0.18 0.035" color="#c0eff9"/></repeat>
      <ball at="2.7 0 0" r="0.18" material="light" color="#a6e8ed"/>
    </group>
  </node>`,
  ],
  network: [
    'voyage.network',
    'voyage.links',
    `<node form="crystal" material="glass" color="#42b6cb" color2="#a7eaff" spin="0.08">
    <group spin="0.2" turn="0 0 12">
      <repeat on="ring" r="3" count="6">
        <ball r="0.22" color="#8ad2f3"/>
        <ring r="0.32" width="0.018" material="light" color="#d2f3fe"/>
      </repeat>
      <repeat on="ring" r="0" count="6">
        <line end="3 0 0" width="0.017" color="#a3dfec" material="light"/>
      </repeat>
      <ring r="3" width="0.022" turn="90 0 0"/>
    </group>
  </node>`,
  ],
  build: [
    'voyage.build',
    'voyage.recipe',
    `<node form="cube" material="metal" color="#639bd5" color2="#d4f1ff" spin="0.18">
    <group spin="-0.14">
      <repeat count="8" on="ring" r="2.8">
        <box size="0.34 0.34 0.34" turn="45 0 45" color="#96daec"/>
      </repeat>
      <ring turn="90 0 0" r="2.8" width="0.013" material="light"/>
    </group>
  </node>`,
  ],
  wishes: [
    'voyage.wishes',
    'voyage.request',
    `<node form="ring" material="metal" color="#51bcbe" color2="#b8eef4" spin="0.12">
    <group turn="15 0 18">
      <ring r="2" width="0.024" color="#b1edfa" arc="290"/>
      <ring r="2.55" width="0.038" color="#6eacdc" arc="240" turn="0 0 42"/>
      <ring r="3.15" width="0.029" color="#a9fbe9" arc="186" turn="0 0 78"/>
      <ball at="0 3.15 0" r="0.14" color="#a9fbe9" material="light"/>
    </group>
  </node>`,
  ],
}

export const stations = Object.keys(documents)
export function description(id) {
  const [name, line, source] = documents[id]
  const doc = parse(source)
  doc.attrs = { name: t(name), line: t(line), ...doc.attrs }
  return parse(write(doc))
}
