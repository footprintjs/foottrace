/**
 * foottrace/write — the public way to write a record.
 *
 * A record is what a run wrote: a frozen base and an append-only log of bundles, one per step
 * (docs/guides/record-contract.md). This door hands out the classes the engine itself writes one
 * with — there is no wrapper, so a record written here and one a flowchart wrote come from the same
 * code and the same bytes:
 *
 *   - `SharedMemory` — the heap: live state, one generation per commit (copy-on-write);
 *   - `EventLog`     — the log: the fold base and the bundles, frozen as they are recorded;
 *   - `RecordFrame`  — one step's frame: what it read (`read`, `noteRead`), what it staged
 *                      (`write`, with a redaction verdict's bytes as `WriteScrub`), and its
 *                      commit onto the heap and the log (`commit`, named by a `CommitStamp`).
 *
 * The step's encoding is two dials (`RecordEncoding`): `commitValues` (`'full'` | `'delta'`) and
 * `writeProvenance` (`'off'` | `'reads-prefix'`, `WriteProvenanceMode`).
 *
 * A log can also hand every entry to a `RecordSink` AS IT LANDS (`new EventLog(base, { sink,
 * address })`): `opened`, `commit`, `note`, `closed` — so a run that never ends still leaves its
 * record. `memorySink` is the reference adapter; `readStoredRecord` (`foottrace`) reads the stored
 * entries back. A failing sink never stops the writer (`EventLog · sinkFailures`).
 *
 * A log that declares `collects` also keeps a run's evidence: `commit.about` (`record(bundle, about)`,
 * or `CommitStamp.about` through a frame), three `run.*` notes (`noteRun`) and `closed.runNotes`.
 * `keepsEvidence` is what a writer's seam asks first. `readRunEvidence` (`foottrace`) reads them back.
 *
 * Every type this door names is the record's own: nothing here loads or names the engine
 * (test/architecture/layering.test.ts). Its names and the bytes they write are promised under the
 * record fixtures' re-pin policy (test/fixtures/README.md): a refactor never moves a byte.
 *
 * @module foottrace/write
 *
 * @example
 * ```typescript
 * import { EventLog, RecordFrame, SharedMemory } from 'foottrace/write';
 * import { stateAt } from 'foottrace';
 *
 * const state = new SharedMemory(undefined, { count: 0 }); // the heap, seeded
 * const log = new EventLog(state.getState());              // its fold base is the seed
 *
 * const frame = new RecordFrame(state, log);               // one step, at the root
 * frame.useEncoding({ commitValues: 'full', writeProvenance: 'reads-prefix' });
 * const count = frame.read([], 'count') as number;
 * frame.noteRead([], 'count');                             // the bundle names the read
 * frame.write(frame.at([], 'count'), count + 1, 'set');
 * frame.commit(() => ({ stage: 'Increment', stageId: 'increment', runtimeStageId: 'increment#0' }));
 *
 * stateAt({ initialState: log.getInitialState(), commitLog: log.list() }, 0).state; // { count: 1 }
 * ```
 *
 * @module write
 */

// The heap and the log.
export { EventLog } from './lib/memory/EventLog.js';
export { SharedMemory } from './lib/memory/SharedMemory.js';

// Where a log's entries go as they land (1.1.0): the port, the stored entry, the reference adapter.
export type { RecordEntry, RecordSink } from './lib/memory/sink.js';
export { memorySink } from './lib/memory/sink.js';

// A run's evidence beside the log: what a writer hands `EventLog`, and the bounds the reader holds it to.
export type {
  CommitAbout,
  LogCollects,
  RunDecisionNote,
  RunLoopNote,
  RunNoteData,
  RunNoteKind,
  RunStageNote,
  RunStopNote,
  StoredDecideEvidence,
  StoredDecisionEvidence,
  StoredFilterCondition,
  StoredFilterRule,
  StoredFunctionRule,
  StoredReadInput,
  StoredRetryLoopDecision,
  StoredRule,
  StoredSelectEvidence,
} from './lib/run-evidence/kinds.js';
export { RUN_EVIDENCE_LIMITS } from './lib/run-evidence/kinds.js';

// One step's frame, and what it takes: the dials, the verbs, a verdict's bytes, the names on its bundle.
export type { Derivation, DerivationKey, DerivationOperand } from './lib/memory/derivation.js';
export type { CommitStamp } from './lib/memory/recordCommit.js';
export type { CommitLanding, CommitObservation } from './lib/memory/commitObservation.js';
export type { KeptValue, RecordEncoding, WriteScrub, WriteVerb } from './lib/memory/RecordFrame.js';
export { RecordFrame } from './lib/memory/RecordFrame.js';
export type { LocatedRead } from './lib/memory/readLocation.js';
export type { WriteProvenanceMode } from './lib/memory/types.js';

export { deepFreeze, freezeRecord } from './lib/capture/freeze.js';
export { LOG_PLACEHOLDER } from './lib/memory/placeholders.js';

export { createReadSourceRecord } from './lib/recording/readSourceRecord.js';
export { decodeReadSourceSnapshot } from './lib/read-sources/codec.js';
export type { ReadSourceRecord, ReadSourceRecordOptions } from './lib/recording/readSourceRecord.js';
export type {
  ReadSource,
  ReadSourceGap,
  ReadSourceLimits,
  ReadSourceOccurrence,
  ReadSourceOwner,
  ReadSourceSnapshot,
} from './lib/read-sources/types.js';

// The same RecordSink/EventLog framing; noted never means durable storage.
export { createObservationRecord } from './lib/observations/writer.js';
export type { ObservationRecordOptions, ObservationWriter } from './lib/observations/types.js';
