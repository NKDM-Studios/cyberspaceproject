// Describe the building language with examples for the owner's AI.
// tools.mjs and workshop.mjs request help text. Examples must stay separate from saved content.
import { t as trText, locale } from '../viewer/words.js'
// What an AI needs to know to build a node, short and by topic. tools/test-mcp.mjs runs every
// example in this file.
import { ELEMENTS, PARTS, ACTIONS, LIMIT, EXAMPLE, tell, every } from '../viewer/lang.mjs'

const xml = {
  parts: trText('guide.groupIdTorAt0'),
  repeat: trText('guide.defineIdLichtBallR'),
  places: trText('guide.placeIdWerkstattNameWorkshop'),
  touch: trText('guide.boxIdLampeSize0'),
  near: trText('guide.groupIdBlumeAt4'),
  files: trText('guide.imageFileBildPngAt'),
}
const js = {
  solid: trText('guide.lathedShapeWithAPainted'),
  motion: trText('guide.repeatedPartsWithLoopingAnimation'),
  relief: trText('guide.heightFromLuminancePreservingColour'),
}
export const EXAMPLES = { xml, js }

const n = (v) => v.toLocaleString(locale)
export const TOPICS = {
  start: [
    trText('guide.workflowAndBasics'),
    () => trText('guide.designTheOwnerSNode', { v0: EXAMPLE }),
  ],
  parts: [
    trText('guide.partsTemplatesAndRepetition'),
    () =>
      trText('guide.sharedAttributesExampleTemplateAnd', {
        v0: PARTS.map(tell).join('\n'),
        v1: every(),
        v2: xml.parts,
        v3: xml.repeat,
      }),
  ],
  places: [
    trText('guide.rooms'),
    () => trText('guide.theOriginIsTheCentre', { v0: tell('place'), v1: xml.places }),
  ],
  behaviour: [
    trText('guide.touchDistanceAndTime'),
    () =>
      trText('guide.actionsRunInOrderWait', {
        v0: ['on', ...ACTIONS].map(tell).join('\n'),
        v1: xml.touch,
        v2: xml.near,
      }),
  ],
  make: [
    trText('guide.customModelsInJavaScriptAnd'),
    () =>
      trText('guide.makeNameCodeImagesRuns', {
        v0: n(LIMIT.triangles),
        v1: LIMIT.model / 1e6,
        v2: js.solid,
        v3: js.motion,
        v4: js.relief,
      }),
  ],
  files: [
    trText('guide.picturesAndModels'),
    () =>
      trText('guide.useAddFileForPNG', {
        v0: LIMIT.image / 1e6,
        v1: LIMIT.model / 1e6,
        v2: n(LIMIT.triangles),
        v3: xml.files,
      }),
  ],
  look: [trText('guide.inspectAndCompare'), () => trText('guide.lookRendersTheCurrentDraft')],
  taste: [trText('guide.visualDesign'), () => trText('guide.theBackgroundIsDarkWarm')],
  limits: [
    trText('guide.limits'),
    () =>
      trText('guide.descriptionUpToBytesElements', {
        v0: n(LIMIT.bytes),
        v1: n(LIMIT.elements),
        v2: LIMIT.depth,
        v3: LIMIT.files,
        v4: n(LIMIT.drawn),
        v5: LIMIT.live,
        v6: n(LIMIT.triangles),
        v7: LIMIT.model / 1e6,
        v8: LIMIT.image / 1e6,
        v9: n(LIMIT.side),
      }),
  ],
  frame: [
    trText('guide.nodeServicesAndConnections'),
    () =>
      ['node', 'operator', 'service', 'link', 'define', 'use'].map(tell).join('\n') +
      trText('guide.showHintRevealsOnlyThat'),
  ],
}
export function guide(topic) {
  if (!topic)
    return trText('guide.topicsAvailableUsingGuideTopic', {
      v0: Object.entries(TOPICS)
        .map(([k, [title]]) => `- ${k}: ${title}`)
        .join('\n'),
      v1: TOPICS.start[1](),
    })
  const t = String(topic).toLowerCase()
  if (Object.hasOwn(TOPICS, t)) return TOPICS[t][1]()
  if (Object.hasOwn(ELEMENTS, t))
    return tell(t) + (PARTS.includes(t) ? trText('guide.eachPartAlsoAccepts', { v0: every() }) : '')
  throw new Error(
    trText('guide.unknownTopicChooseOrAn', { v0: topic, v1: Object.keys(TOPICS).join(', ') }),
  )
}
