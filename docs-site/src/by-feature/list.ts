/**
 * The features of the library, in the order of the menu, and the API of each one. The menu, the Features page and the
 * page of each feature read their names and words here.
 */
import type { Api } from 'footprint-docs';
import shots from '../shots/shots.json' with { type: 'json' };

export type Group = 'Ask a record' | 'Write a record' | 'Hand it on';
type Shot = keyof typeof shots.shots;
export interface Feature {
  /** Its address: `/features/<slug>/`. */
  readonly slug: string;
  readonly name: string;
  readonly what: string;
  readonly group: Group;
  /** Its picture. Without one, a few footprints go across its page. */
  readonly look?: Shot;
  /** It asks "why did this happen?", so its page and its tile are a detective film (../detective/noir.css). All others have the look of the clock tower. */
  readonly why?: true;
  readonly api: readonly Api[];
  /** The guides that tell more, by their place on this site. */
  readonly deeper: readonly (readonly [name: string, path: string])[];
}

export const FEATURES: readonly Feature[] = [
  // ---- Ask a record
  {
    slug: 'go-back-to-any-moment', name: 'Go back to any moment', what: 'Pick a step, and see everything that was there right after it.', group: 'Ask a record', look: 'moment',
    api: [
      { call: 'timeTravel()', of: ['TimeTravelOptions'] },
      { call: 'cursor.stops', as: 'cursor.stops' },
      { call: 'cursor.jumpTo()' },
      { call: 'cursor.next()' },
      { call: 'cursor.stateAt()' },
      { call: 'cursor.changedSince()' },
      { call: 'cursor.drill()' },
      { call: 'cursor.mark()' },
      { call: 'stateAt()' },
      { call: 'tagStops()' },
    ],
    deeper: [['Time travel', 'guides/time-travel/']],
  },
  {
    slug: 'ask-why', name: 'Ask why', what: 'Start at one value. foottrace goes back through what each step had read, to where the value comes from.', group: 'Ask a record', why: true, look: 'why',
    api: [
      { call: 'sliceForKey()', of: ['SliceForKeyOptions'], first: ['commitLog', 'key', 'keysRead', 'controlDeps'] },
      { call: 'formatSlice()' },
      { call: 'sliceToJSON()' },
      { call: 'keysReadFromMap()' },
      { call: 'controlDepsFromMap()' },
      { call: 'keysReadFromExecutionTree()' },
    ],
    deeper: [['Walk back and forward', 'guides/walk-back/'], ['Read sources', 'guides/read-sources/'], ['How it works', 'how-it-works/']],
  },
  {
    slug: 'see-why-a-step-ran', name: 'See why a step ran', what: 'Which decision let it run, and what the decision looked at. The answer is in the record when its writer kept its decisions.', group: 'Ask a record', why: true,
    api: [
      { call: 'readRunEvidence()' },
      { call: 'evidence.control()' },
      { call: 'RunEvidence', of: ['RunEvidence'], first: ['decisions', 'stops', 'reads', 'running'] },
      { call: 'log.noteRun()' },
    ],
    deeper: [['Run evidence', 'guides/run-evidence/']],
  },
  {
    slug: 'see-where-it-went', name: 'See where it went', what: 'The other direction: which steps used a value later, and what they made of it.', group: 'Ask a record', why: true, look: 'forward',
    api: [
      { call: 'forwardSliceForKey()', of: ['ForwardSliceForKeyOptions'], first: ['commitLog', 'key', 'keysRead'] },
      { call: 'formatForwardSlice()' },
      { call: 'forwardSliceToJSON()' },
    ],
    deeper: [['Walk back and forward', 'guides/walk-back/']],
  },
  {
    slug: 'follow-one-value', name: 'Follow one value', what: 'What the record has of it, in order: who changed it, who read it, and what it was after each step.', group: 'Ask a record',
    api: [
      { call: 'keyTimeline()', of: ['KeyTimelineOptions'] },
      { call: 'formatTimeline()' },
      { call: 'findLastWriter()' },
      { call: 'commitValueAt()' },
      { call: 'arrayProvenance()' },
    ],
    deeper: [['Walk back and forward', 'guides/walk-back/']],
  },
  {
    slug: 'find-the-cause', name: 'Find the cause', what: 'You mark what looks wrong. foottrace goes back to the first marked step, and says how sure it is and what is missing.', group: 'Ask a record', why: true,
    api: [
      { call: 'createRecordGraph()', of: ['RecordScope'], first: ['address', 'commitLog', 'attention', 'controlDeps', 'complete'] },
      { call: 'recordScopesFromSnapshot()' },
      { call: 'explain()', of: ['ExplainOptions'], first: ['graph', 'nodeId'] },
      { call: 'attentionList()' },
      { call: 'createStoredRecordGraph()' },
    ],
    deeper: [['Cause and impact', 'guides/cause/'], ['Read sources', 'guides/read-sources/']],
  },
  {
    slug: 'hear-what-it-does-not-know', name: 'Hear what it does not know', what: 'A record holds what was written down, and nothing more. Where a step used something that its writer marked as outside, the answer says so.', group: 'Ask a record', why: true, look: 'ends',
    api: [{ call: 'HONESTY_CODES' }, { call: 'readRequirementResults()' }],
    deeper: [['Where the tracks end', 'how-it-works/#ends'], ['Evidence requirements', 'guides/evidence/']],
  },
  // ---- Write a record
  {
    slug: 'write-your-own-record', name: 'Write your own record', what: 'Any program can write one. Each step reads and writes through a frame, and leaves one commit.', group: 'Write a record',
    api: [
      { call: 'SharedMemory.constructor' },
      { call: 'EventLog.constructor' },
      { call: 'RecordFrame.constructor' },
      { call: 'frame.read()' },
      { call: 'frame.readTracked()' },
      { call: 'frame.write()' },
      { call: 'frame.at()' },
      { call: 'frame.commit()' },
      { call: 'frame.discard()' },
      { call: 'frame.release()' },
      { call: 'frame.useEncoding()' },
      { call: 'log.list()' },
      { call: 'log.getInitialState()' },
    ],
    deeper: [['Quick start', 'getting-started/quick-start/'], ['The record contract', 'guides/record-contract/'], ['Read locations', 'guides/read-locations/']],
  },
  {
    slug: 'keep-it-when-the-program-dies', name: 'Keep it when the program dies', what: 'Each commit can go to a file as soon as its step is done.', group: 'Write a record', look: 'dies',
    api: [
      { call: 'readStoredRecord()' },
      { call: 'StoredLog', of: ['StoredLog'], first: ['complete', 'outcome', 'commitLog', 'gaps', 'notes', 'source'] },
      { call: 'EventLog.constructor' },
      { call: 'RecordSink' },
      { call: 'memorySink()' },
      { call: 'log.note()' },
      { call: 'log.close()' },
    ],
    deeper: [['A stored record', 'guides/record-contract/#a-stored-record']],
  },
  {
    slug: 'keep-secrets-out', name: 'Keep secrets out', what: 'Mark a value as secret when you write it. The program works with the real one, and the entry holds REDACTED.', group: 'Write a record', look: 'secret',
    api: [{ call: 'frame.write()', of: ['WriteScrub'] }, { call: 'LOG_PLACEHOLDER' }],
    deeper: [['Writing a record', 'guides/record-contract/#writing-a-record']],
  },
  {
    slug: 'note-what-others-saw', name: 'Note what others saw', what: 'What a gateway, a tool or a person saw of a step, kept beside its record. It is marked as a report, and never as proof.', group: 'Write a record',
    api: [
      { call: 'createObservationRecord()', of: ['ObservationRecordOptions'] },
      { call: 'saw.note()' },
      { call: 'saw.close()' },
      { call: 'readObservationRecord()', of: ['ObservationReadRequest'] },
    ],
    deeper: [['Host observations', 'guides/observations/']],
  },
  // ---- Hand it on
  {
    slug: 'plain-data', name: 'Plain data', what: 'A record is JSON. Put it in a file, a table or a bug report, and read it somewhere else.', group: 'Hand it on', look: 'plain',
    api: [
      { call: 'CommitBundle', of: ['CommitBundle'], first: ['stage', 'runtimeStageId', 'overwrite', 'updates', 'trace'] },
      { call: 'isCommitBundle()' },
      { call: 'parseRuntimeStageId()' },
      { call: 'canonicalizeJson()' },
    ],
    deeper: [['The record contract', 'guides/record-contract/'], ['IDs', 'guides/ids/']],
  },
  {
    slug: 'store-each-value-once', name: 'Store each value once', what: 'A long text that many steps carry along is stored one time, under a name made from its content.', group: 'Hand it on',
    api: [
      { call: 'createValueTable()', of: ['ValueTableOptions'] },
      { call: 'table.intern()' },
      { call: 'table.record()' },
      { call: 'readValueRecord()' },
      { call: 'readValueTable()' },
    ],
    deeper: [['Record values', 'guides/values/']],
  },
  {
    slug: 'share-it-without-its-values', name: 'Share it without its values', what: 'Only the names of the steps and of what they read and wrote. You can still ask which step came from which.', group: 'Hand it on',
    api: [{ call: 'readTraceMetadata()' }, { call: 'traceMetadata()', of: ['TraceMetadataQuery'], first: ['handle', 'scope', 'key', 'before'] }],
    deeper: [['Trace metadata', 'guides/metadata/']],
  },
  {
    slug: 'hand-it-to-other-tools', name: 'Hand it to other tools', what: 'The record as JSON-LD, in the W3C standard for where data comes from. The values stay with you.', group: 'Hand it on',
    api: [{ call: 'exportProv()', of: ['ProvExportOptions'], first: ['record', 'base'] }],
    deeper: [['PROV-O export', 'guides/prov/']],
  },
];

/** The colour of a page: that of the snow at the lower edge of its picture, or of any picture in its world. */
export const groundOf = ({ look, why }: Feature): string => shots.shots[look ?? (why ? 'why' : 'moment')].ground;
export const hrefOf = ({ slug }: Feature) => `/foottrace/features/${slug}/`;
