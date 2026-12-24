import type { CaptureCoverage, CaptureObservation, CaptureQuery, CaptureWitness } from './recordCapture.js';
import type { ControlDependency } from '../memory/backtrack.js';
import type { LogAddress } from '../memory/eventPosition.js';
import type { CommitBundle } from '../memory/types.js';
import type { OutsideInputAdmission } from '../evidence/outsideInputs.js';
import type { PreparedReadSources, RecordReadSources } from './recordSources.js';
import type { SourceLinkInventory } from './sourceLinks/admission.js';
import type { RecordSourceLinks, SourceLinkPolicy } from './sourceLinks/types.js';
import type { PreparedRecordSubflows, RecordSubflows } from './recordSubflows.js';
import type { Adjacency, Attention, CauseGraph, Gap, GraphContext, NodeId } from './types.js';

/** Explicit complete maps record absence too; an omitted map means it was not collected. */
export interface RecordScope {
  /** Which run it is: `{ logRunId, drillPath: [] }`. The path leads to a flow inside of the run. */
  readonly address: LogAddress;
  /** The entries of the record, one for each step, in their order. */
  readonly commitLog: readonly unknown[];
  /** What was there before the first step. */
  readonly initialState?: Record<string, unknown>;
  /** Which entry each read took its value from, when the writer kept that. */
  readonly readSources?: RecordReadSources;
  /**
   * For a flow inside a run, and for a run that was paused. `recordScopesFromSnapshot()` gives it.
   *
   * Separately bounded child or contiguous resume witnesses. Never evidence of overall completeness.
   */
  readonly derivationSources?: unknown;
  /**
   * Where this run went into a flow of its own, and where it came back. `recordScopesFromSnapshot()` gives it.
   *
   * Explicit, value-free crossings. Native snapshot inventories remain partial.
   */
  readonly subflows?: RecordSubflows;
  /**
   * Checks of yours that say which output a step cites. They stand beside the answer, and do not change it.
   *
   * Optional value-free checks that cite an input to a recorded output.
   */
  readonly sourceLinks?: RecordSourceLinks;
  /**
   * What each step had read: its id, and the names. Needed for a decision that writes nothing, and when the writes do not
   * name what was read before them.
   */
  readonly reads?: Readonly<Record<string, readonly string[]>>;
  /**
   * What each decision looked at, by the id of its step.
   *
   * Admitted filter tables by runtime execution, in this address only.
   */
  readonly decisionEvidence?: Readonly<Record<string, import('../run-evidence/kinds.js').StoredDecisionEvidence>>;
  /** Which decision led to a step. `{}` says that none did. Without it, nobody knows, and the answer says so. */
  readonly controlDeps?: Readonly<Record<string, { readonly deciderId: string }>>;
  /** Your marks: the id of a step, and what looked wrong there. `explain()` looks for them on the way back. */
  readonly attention?: Readonly<Record<string, readonly Attention[]>>;
  /** Says that this is the whole record. Without it, no answer calls itself complete. */
  readonly complete?: boolean;
  /**
   * What the writer says that it kept. `graph.captureCoverage()` reads it.
   *
   * Optional producer note. Unknown or malformed versions do not remove record evidence.
   */
  readonly capture?: unknown;
  /**
   * The run and the entries that `capture` is about, taken from the record and not from that note.
   *
   * The record's own live identity and interval, obtained independently of capture.
   */
  readonly captureWitness?: CaptureWitness;
}
export interface RecordNode {
  readonly runtimeStageId: string;
  readonly commitIdx?: number;
  readonly key?: string;
}
export interface RecordGraphOptions {
  /** Only enable for authorized detail views. Includes served summaries, thresholds and results. */
  readonly includeComparisonValues?: boolean;
  readonly sourceLinkPolicy?: SourceLinkPolicy;
  readonly maxCommits?: number;
  readonly maxFields?: number;
  readonly maxEdges?: number;
  readonly maxScopes?: number;
  readonly loadTimeoutMs?: number;
}
export type ResolvedRecordGraphOptions = Required<
  Omit<RecordGraphOptions, 'sourceLinkPolicy' | 'includeComparisonValues'>
> &
  Pick<RecordGraphOptions, 'sourceLinkPolicy' | 'includeComparisonValues'>;
export interface RecordCauseGraph extends CauseGraph {
  nodeId(address: LogAddress, node: RecordNode): NodeId;
  /** Rejects with fixed message/code on discovery failure; never reports an unavailable scope as empty. */
  openScope(address: LogAddress, context: GraphContext): Promise<readonly NodeId[]>;
}
export interface CaptureAwareRecordGraph extends RecordCauseGraph {
  /** Coverage of tracked evidence in one admitted interval. Covered is not a search result. */
  captureCoverage(address: LogAddress, query: CaptureQuery, context: GraphContext): Promise<CaptureCoverage>;
}
export interface RecordLoaderResult {
  readonly scope: RecordScope;
  readonly gaps?: readonly Gap['code'][];
}
export interface RecordIdentity extends RecordNode {
  readonly address: LogAddress;
  readonly read?: true;
  /** A reader-only node naming the rule on this exact set row. */
  readonly derivationRow?: number;
}
export interface PreparedRecordScope {
  address: LogAddress;
  log: CommitBundle[];
  maximumValueWork?: number;
  derivations?: import('./derivations/index.js').DerivationIndex;
  reads?: Map<string, string[]>;
  control?: Map<string, ControlDependency>;
  comparisons?: ReadonlyMap<string, ReadonlyMap<string, readonly import('./comparison/edge.js').Comparison[]>>;
  comparisonGap?: Gap['code'];
  marks?: Map<string, readonly Attention[]>;
  complete: boolean;
  capture?: CaptureObservation;
  readSources?: PreparedReadSources;
  subflows?: PreparedRecordSubflows;
  sourceLinks?: SourceLinkInventory;
  sourceLinkBase?: Record<string, unknown>;
  sourceCoveredExecutions?: ReadonlySet<string>;
  outsideByExecution?: ReadonlyMap<string, OutsideInputAdmission>;
}
export interface RecordLoadFailure {
  failure: Gap['code'];
  scopeLoadFailed?: true;
}
export type LoadedRecordScope = PreparedRecordScope | RecordLoadFailure;
export interface ResolvedRecordNode {
  scope: PreparedRecordScope;
  identity: RecordIdentity;
  commitIndex: number;
}
export interface RecordInspection {
  adjacency: Adjacency;
  gaps: readonly Gap[];
}
export type RecordScopeHost = (
  address: LogAddress,
  context: GraphContext,
) => RecordLoaderResult | Promise<RecordLoaderResult>;
export interface RecordScopeLoader {
  loadScope(address: LogAddress, context: GraphContext): Promise<LoadedRecordScope>;
  extraGapCodes(scope: PreparedRecordScope): readonly Gap['code'][] | undefined;
}
export type AddRecordGap = (code: Gap['code']) => void;
