/**
 * Cause and impact queries, plus optional storage for backward commit evidence.
 *
 * @module foottrace/cause
 */
export { explain, attentionList } from './lib/cause/explain.js';
export { classifyEdge } from './lib/cause/comparison/edge.js';
export type { Comparison, EdgeClass } from './lib/cause/comparison/edge.js';
export {
  recordEvaluations,
  type RecordedEvaluation,
  type EvaluationReader,
} from './lib/cause/derivations/evaluations.js';
export { pathTo } from './lib/cause/walk.js';
export { largestDrop, mostAffected } from './lib/cause/strategies.js';
export { recordScopesFromSnapshot } from './lib/cause/recordScopesFromSnapshot.js';
export type { BooleanDecisionPolicy, DecisionMatch } from './lib/cause/recordScopesFromSnapshot/decision/match.js';
export type { SnapshotRecordScopes, SnapshotScopeGap } from './lib/cause/recordScopesFromSnapshot.js';
export { createRecordGraph } from './lib/cause/recordAdapter.js';
export { createStoredRecordGraph } from './lib/cause/storedRecordAdapter.js';
export type {
  Adjacency,
  AttentionListOptions,
  AttentionListResult,
  AttentionReason,
  BackwardResult,
  CauseGraph,
  CauseResult,
  Confidence,
  ExplainOptions,
  Gap,
  GapCode,
  GraphContext,
  GraphEdge,
  ImpactResult,
  ImpactStrategy,
  MarkedNode,
  MaybePromise,
  NodeId,
  RootSelection,
  RootStrategy,
  RootStrategyWalk,
  SourceLinkPage,
  TraversedEdge,
  TraversalLimits,
  WalkLimits,
  WithheldRoot,
} from './lib/cause/types.js';
export type {
  CaptureAwareRecordGraph,
  RecordScope,
  RecordGraphOptions,
  RecordCauseGraph,
  RecordNode,
} from './lib/cause/recordAdapter.js';
export type { StoredRecordScope, StoredRecordHost } from './lib/cause/storedRecordAdapter.js';

export type { RecordReadSources, ReadSourceExecution } from './lib/cause/recordSources.js';
export type {
  RecordFanoutCollection,
  RecordFanoutLimitation,
  RecordInputHandoff,
  RecordInputLimitation,
  RecordOutputHandoff,
  RecordOutputLimitation,
  RecordSubflowMount,
  RecordSubflows,
} from './lib/cause/recordSubflows.js';
export type {
  CaptureChannel,
  CaptureCoverage,
  CaptureFailure,
  CaptureMode,
  CaptureQuery,
  CaptureReason,
  CaptureWitness,
} from './lib/cause/recordCapture.js';

export { bindSourceLinkWrite, bindSourceLinkWrites } from './lib/cause/sourceLinks/bind.js';
export { readSourceLinkRow, readServedRow } from './lib/cause/sourceLinks/rows.js';
export type {
  RecordSourceLink,
  RecordSourceLinks,
  ServedRow,
  SourceLink,
  SourceLinkGap,
  SourceLinkLocator,
  SourceLinkPolicy,
  SourceLinkRow,
  SourceLinkRowLocation,
  SourceLinkWrite,
} from './lib/cause/sourceLinks/types.js';

export { couldHaveChanged } from './lib/cause/skippedWriters/couldHaveChanged.js';
export {
  evaluateSkippedPaths,
  type EvaluateSkippedPathsOptions,
  type EvaluateSkippedPathsResult,
} from './lib/cause/skippedWriters/evaluate.js';
export { causalChainWithCouldHaveChanged } from './lib/cause/skippedWriters/walk.js';
export { savedChartDigest } from './lib/cause/skippedWriters/savedBinding.js';
export type {
  CouldHaveChangedOptions,
  CouldHaveChangedResult,
  SavedSkippedChartAuthority,
} from './lib/cause/skippedWriters/couldHaveChanged.js';
export type { SavedChartCapture, TrustedSavedChartBinding } from './lib/cause/skippedWriters/savedBinding.js';
export type { CausalChainWithCouldHaveChanged, CouldHaveChangedEdge } from './lib/cause/skippedWriters/walk.js';
export type { SkippedChartProjection } from './lib/cause/skippedWriters/types.js';

export { createCommitRecordGraph, createStoredCommitRecordGraph } from './lib/cause/commits/graph.js';
export type { CommitAccess, StoredCommitHost } from './lib/cause/commits/types.js';

export { writeSqliteCommitIndex, deleteSqliteCommitIndex } from './lib/cause/commitIndex/write.js';
export { openSqliteCommitIndex } from './lib/cause/commitIndex/open.js';
export type { CommitIndexRef, SqliteCommitDatabase } from './lib/cause/commitIndex/types.js';
