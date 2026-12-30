// Declare the tools and instructions that the workshop offers to an AI client.
// mcp.mjs reads these descriptions. Tool discovery must not edit the node.
import { t as trText } from '../viewer/words.js'
// The workshop tools as an AI client sees them. workshop.mjs implements them.
import { TOPICS } from './guide.mjs'

const text = (description, more) => ({ type: 'string', description, ...more }),
  bool = (description) => ({ type: 'boolean', description })
const PART = trText('tools.id21PathFrom')
const LOOK = {
  view: text(trText('tools.nearForArrivalFarFor'), {
    enum: ['near', 'front', 'middle', 'far', 'distances', 'sides', 'phone'],
  }),
  place: text(trText('tools.roomIDForAnInterior')),
  part: text(trText('tools.frameOnePartByID') + PART),
  eye: text(trText('tools.customCameraPositionXY')),
  target: text(trText('tools.targetXYZDefaults')),
}
const tool = (name, title, description, properties = {}, required = [], hints = {}) => ({
  name,
  title,
  description,
  inputSchema: {
    type: 'object',
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  },
  annotations: { title, openWorldHint: false, destructiveHint: false, ...hints },
})
const reads = { readOnlyHint: true }

export const TOOLS = [
  tool(
    'avatar_make',
    'Draft avatar',
    'Omit text for syntax. Add a private text avatar and receive three real pictures. Cannot overwrite or activate.',
    { text: text('Static <avatar name="…"> description, limited to 16 KiB and 400 parts.') },
  ),
  tool(
    'avatar_look',
    'Inspect avatar',
    'View a private avatar at distances of 3, 30 and 300 units.',
    { id: text('Local avatar ID from avatar_make') },
    ['id'],
    reads,
  ),
  tool(
    'avatar_offer',
    'Offer avatar',
    'Ask the owner to wear the pictured model. Only their separate click activates it.',
    { id: text('Local avatar ID from avatar_make') },
    ['id'],
  ),
  tool('overview', trText('prefs.overview'), trText('tools.startHereGetTheCurrent'), {}, [], reads),
  tool(
    'guide',
    trText('tools.guide'),
    trText('tools.shortGuideAndTestedExamples', { v0: Object.keys(TOPICS).join(', ') }),
    { topic: text(trText('tools.topicOrElement')) },
    [],
    reads,
  ),
  tool(
    'read',
    trText('tools.read'),
    trText('tools.returnNodeSourceAPart'),
    {
      part: text(PART),
      made: text(trText('tools.nameUsedInMake')),
      node: text(trText('tools.addressOfAnotherVisibleNode')),
    },
    [],
    reads,
  ),
  tool('edit', trText('tools.edit'), trText('tools.changeThePrivateDraftAtomically'), {
    changes: {
      type: 'array',
      description: trText('tools.allPathsReferToThe'),
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['do'],
        properties: {
          do: text(trText('tools.replaceWithCodeInsertCode'), {
            enum: ['replace', 'insert', 'remove', 'set'],
          }),
          part: text(PART + trText('tools.forInsertUseTheReference')),
          where: text(trText('tools.forInsertInsideAppendsA'), {
            enum: ['inside', 'first', 'before', 'after'],
          }),
          code: text(trText('tools.oneOrMoreElementsFor')),
          attrs: { type: 'object', description: trText('tools.newAttributesForSetUse') },
        },
      },
    },
    text: text(trText('tools.completeNodeNodeSource')),
    note: text(trText('tools.oneSentenceDescribingTheChange')),
    view: text(trText('tools.previewAfterEditingAsIn'), {
      enum: ['near', 'front', 'middle', 'far', 'distances', 'sides', 'phone', 'none'],
    }),
    place: text(trText('tools.previewThisRoomAfterEditing')),
  }),
  tool(
    'make',
    trText('tools.buildACustomModel'),
    trText('tools.runThreeJsOnceIn'),
    {
      name: text(trText('tools.shortNameSuchAsTower')),
      code: text(trText('tools.functionBodyReturningATHREE')),
      images: {
        type: 'array',
        items: { type: 'string' },
        description: trText('tools.namesOfReferenceImagesOr'),
      },
    },
    ['name', 'code'],
  ),
  tool('add_file', trText('tools.addAFile'), trText('tools.importPNGJPEGWebPOr'), {
    base64: text(trText('tools.contents')),
    reference: text(trText('tools.nameOfAReferenceImage')),
    name: text(trText('tools.requestedFileNameEG')),
    as: text(trText('tools.fileDefaultOrReference'), { enum: ['file', 'reference'] }),
  }),
  tool(
    'references',
    trText('tools.viewReferences'),
    trText('tools.inspectTheReferenceImagesSupplied'),
    { name: text(trText('tools.enlargeOneReferenceImage')) },
    [],
    reads,
  ),
  tool(
    'look',
    trText('tools.look'),
    trText('tools.renderActualDraftViewsFrom'),
    {
      ...LOOK,
      others: bool(trText('tools.useVisitorViewToCheck')),
      compare: text(trText('tools.nameOfAReferenceTo')),
      strip: {
        type: 'object',
        additionalProperties: false,
        description: trText('tools.sixFramesOverTime'),
        properties: {
          touch: text(PART),
          seconds: { type: 'number', description: trText('tools.05To12Seconds') },
        },
      },
    },
    [],
    reads,
  ),
  tool(
    'check',
    trText('tools.check'),
    trText('tools.inspectDraftLimitsVisibilityMissing'),
    {},
    [],
    reads,
  ),
  tool(
    'note',
    trText('assist.buildLog'),
    trText('tools.recordWhatTheOwnerWants'),
    {
      text: text(trText('tools.shortEntry')),
      replace: bool(trText('tools.replaceTheEntireBuildLog')),
    },
    ['text'],
  ),
  tool('undo', trText('program.back'), trText('tools.undoTheLastChangeOr'), {
    to: { type: 'integer', description: trText('tools.numberFromVersions') },
  }),
  tool(
    'versions',
    trText('assist.versions'),
    trText('tools.listSavedVersionsAndTheir'),
    {},
    [],
    reads,
  ),
  tool(
    'propose',
    trText('tools.propose'),
    trText('tools.showTheFinishedDraftTo'),
    { summary: text(trText('tools.oneOrTwoSentencesFor')) },
    ['summary'],
  ),
]

// A misspelt argument must not be ignored: "id" instead of "part" would change the whole node.
export function refuseUnknown(name, args) {
  const schema = TOOLS.find((t) => t.name === name)?.inputSchema.properties
  if (!schema) return
  const look = (given, known) => {
    const wrong = Object.keys(given).find((k) => !Object.hasOwn(known, k))
    if (wrong)
      throw new Error(
        trText('workshop.unknownArgument', { v0: wrong, v1: Object.keys(known).join(', ') || '–' }),
      )
  }
  look(args, schema)
  for (const [k, value] of Object.entries(args)) {
    const known = schema[k].items?.properties
    if (!known || !Array.isArray(value)) continue
    for (const v of value) if (v && typeof v === 'object') look(v, known)
  }
}

export const INSTRUCTIONS = trText('tools.buildTheOwnerSNode')
