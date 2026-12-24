/**
 * Read a recorded execution: replay, time travel, slicing and attribution.
 *
 * @module foottrace
 */
export type { CommitIdx, ExecutionCounter, ExecutionIndex, RuntimeStageId } from './lib/ids/runtimeStageId.js';
export {
  buildRuntimeStageId,
  createExecutionCounter,
  parseRuntimeStageId,
  splitStageId,
} from './lib/ids/runtimeStageId.js';
export type { AttemptId } from './lib/ids/attemptId.js';
export { buildAttemptId, parseAttemptId } from './lib/ids/attemptId.js';
export { UnknownVerbError } from './lib/memory/verbs.js';
export type { CommitBundle, MemoryPatch, TraceEntry, UnchangedSet } from './lib/memory/types.js';
export type { ExecutionChain, ExecutionTree } from './lib/memory/types.js';
export { applySmartMerge } from './lib/memory/verbs.js';
export type {
  ValueBasis,
  ValueBasisOptions,
  ValueWithBasis,
  WindowedReadSources,
  WriterBasis,
  WriterWithBasis,
} from './lib/memory/commitLogUtils.js';
export {
  buildCommitIndex,
  commitIndexOf,
  commitValueAt,
  commitValueAtWithBasis,
  findCommit,
  findCommits,
  findLastWriter,
  findLastWriterWithBasis,
  findReadSources,
  inferLegacyPhases,
  recordsPhases,
} from './lib/memory/commitLogUtils.js';
export { overlapOf } from './lib/memory/readWindow.js';
export type { ReadOverlap, ReadSources } from './lib/memory/readWindow.js';
export type { ViewOverlap } from './lib/memory/builtOn.js';
export type { CommitPhase } from './lib/memory/types.js';
export type {
  AxisRefusal,
  AxisSplit,
  BookendedAxis,
  FoldBasis,
  FoldedState,
  FoldSource,
  LogGap,
  Mark,
  Move,
  MoveRefusal,
  Stop,
  StopFilter,
  StopKind,
  StoredLog,
  StoredNote,
  StoredRecord,
  StoredRecordLimits,
  TimeTravel,
  TimeTravelOptions,
  TimeTravelSource,
  TimeTravelStrategy,
} from './lib/time-travel/index.js';
export {
  commitStops,
  commitStopsStrategy,
  filterStops,
  isCommitBundle,
  readStoredRecord,
  splitAxis,
  stateAt,
  tagStops,
  timeTravel,
} from './lib/time-travel/index.js';
export type { LogOutcome, Meta } from './lib/memory/sink.js';
export type {
  EvidenceChannel,
  RunControl,
  RunEvidence,
  RunEvidenceUnread,
  StoredDecision,
  StoredMarks,
  StoredReads,
  StoredRunningSubflow,
  StoredStage,
  StoredStop,
} from './lib/run-evidence/rows.js';
export type { RunEvidenceLimits } from './lib/run-evidence/kinds.js';
export { readRunEvidence } from './lib/run-evidence/read.js';
export { LoopBackEdges } from './lib/run-evidence/loopBackEdges.js';
export type {
  AbsentReads,
  CausalChainOptions,
  CausalChainWithUnchangedWritesOptions,
  CausalEdge,
  CausalEdgeWithUnchangedWrites,
  CausalNode,
  CausalNodeWithUnchangedWrites,
  ControlDependency,
  ControlDepLookup,
  EdgeWeigher,
  KeysReadLookup,
} from './lib/memory/backtrack.js';
export {
  causalChain,
  causalChainWithUnchangedWrites,
  flattenCausalDAG,
  formatCausalChain,
} from './lib/memory/backtrack.js';
export { findUnchangedWrites } from './lib/memory/unchangedWrites.js';
export type {
  UnchangedWrite,
  UnchangedWriteGap,
  UnchangedWriteRecording,
  UnchangedWriteResult,
} from './lib/memory/unchangedWriteTypes.js';
export { controlDepsFromMap } from './lib/memory/controlDeps.js';
export type { UntrackedSource } from './lib/memory/types.js';
export type { OutsideInputs } from './lib/evidence/outsideInputs.js';
export type {
  ArrayProvenance,
  AttributionBasis,
  ElementBirth,
  FedBasis,
  ForwardEdge,
  ForwardNode,
  ForwardRead,
  ForwardSlice,
  ForwardSliceJSON,
  HonestyNote,
  HonestyNoteCode,
  KeyMoment,
  KeysReadSource,
  KeyTimeline,
  MissingProvenanceReason,
  MissingSliceReason,
  ReadsCoverage,
  SliceJSON,
  StateKey,
  VariableSlice,
} from './lib/slice/index.js';
export type { ForwardSliceForKeyOptions, KeyTimelineOptions, SliceForKeyOptions } from './lib/slice/index.js';
export {
  arrayProvenance,
  elementProvenance,
  formatForwardSlice,
  formatSlice,
  formatTimeline,
  forwardSliceForKey,
  forwardSliceToJSON,
  keysReadFromExecutionTree,
  keysReadFromMap,
  keyTimeline,
  resolveKeysReadSource,
  sliceForKey,
  sliceToJSON,
} from './lib/slice/index.js';
export type { HonestyCode } from './lib/memory/honesty.js';
export { HONESTY_CODES } from './lib/memory/honesty.js';
export type { RangeEntry, RangeToken } from './lib/recorder/CommitRangeIndex.js';
export { CommitRangeIndex } from './lib/recorder/CommitRangeIndex.js';
export type { CommitValuesMode } from './lib/memory/types.js';
export type { EmitSourcePosition, LogAddress } from './lib/memory/eventPosition.js';
export {
  EXECUTION_DELIMITER,
  PATH_DELIMITER,
  isExecutionKey,
  joinPath,
  pathSegments as idPathSegments,
  stageIdOf,
  subflowSegmentsOf,
} from './lib/ids/runtimeStageId.js';
export { deepEqual } from './lib/memory/equality.js';
export { serveRecord } from './lib/capture/freeze.js';

/** Record attention types are shared with producers; the optional cause reader has its own door. */
export type { Attention, AttentionKind } from './lib/cause/types.js';

/** Reference-only requirement records: structural admission never grants authority or verifies domain truth. */
export type { RequirementReason } from './lib/evidence/codes.js';
export type {
  RequirementCheck,
  RequirementCheckDisposition,
  RequirementResult,
} from './lib/evidence/requirementTypes.js';
export {
  readRequirementResults,
  RequirementValidationError,
  REQUIREMENT_RESULT_LIMITS,
} from './lib/evidence/requirements.js';

// Opt-in host observations on existing stored records; never causal or authentication claims.
export { readObservationRecord } from './lib/observations/reader.js';
export { OBSERVATION_LIMITS } from './lib/observations/limits.js';
export { ObservationError } from './lib/observations/types.js';
export type {
  ObservationSubject,
  ObservationInput,
  ObservationRow,
  ObservationLimits,
  ObservationOmission,
  ObservationGapCode,
  ObservationGap,
  ObservationEvidence,
  ObservationReadRequest,
  ObservationErrorCode,
} from './lib/observations/types.js';
