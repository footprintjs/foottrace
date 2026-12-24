import type { SourceLink, SourceLinkGap } from './sourceLinks/types.js';
import type { AttentionReason, GapCode } from '../evidence/codes.js';
export type { AttentionReason, GapCode } from '../evidence/codes.js';

/** Names and evidence references only. No state values, messages, credentials or business payloads. */
export type NodeId = string;
/** What kind of mark it is, such as `'error'` or `'timeout'`. It may be a word of your own. */
export type AttentionKind =
  | 'error'
  | 'unknown-effect'
  | 'gave-up'
  | 'timeout'
  | 'retried'
  | 'quality-drop'
  | 'not-collected'
  | 'outlier'
  | (string & {});
/** A mark on a step: what looked wrong there, and what shows it. */
export interface Attention {
  readonly kind: AttentionKind;
  readonly reason: AttentionReason;
  readonly evidence: readonly string[];
}
export type Confidence = 'complete' | 'incomplete';
export interface Gap {
  readonly code: GapCode;
  readonly nodeId?: NodeId;
  readonly evidence: readonly string[];
}
export interface GraphEdge {
  /** Evaluated filter conditions at the decision. No operands or results by default. */
  readonly comparisons?: readonly import('./comparison/edge.js').Comparison[];
  readonly nodeId: NodeId;
  readonly kind: 'data' | 'control';
  /**
   * How the edge is known. `'recorded-write'`: no read is behind it; the record's own rows say that the
   * child's write did not replace the value, so it was folded onto what the parent had written
   * (`memory/builtOn.ts`). That edge is exact.
   */
  readonly attribution:
    | 'per-write'
    | 'stage'
    | 'recorded-control'
    | 'recorded-read'
    | 'recorded-write'
    | 'recorded-derivation';
  readonly evidence: readonly string[];
}
export interface SourceLinkPage {
  readonly sourceLinks?: readonly SourceLink[];
  readonly sourceLinkGaps?: readonly SourceLinkGap[];
}
export interface Adjacency extends SourceLinkPage {
  readonly edges: readonly GraphEdge[];
  /** Complete edge enumeration does not override explicit confidence limitations. */
  readonly complete: boolean;
  /**
   * Coverage of this returned page only: parents affect backward, children affect impact.
   * With node-wide gaps, at most 32 supplied entries are admitted per node/direction.
   * Missing or empty reasons retain the incomplete-page not-collected fallback.
   */
  readonly gaps?: readonly Gap[];
}
export interface GraphContext {
  readonly signal: AbortSignal;
}
export type MaybePromise<T> = T | Promise<T>;
/** A host owns storage, authentication and service resolution. A node may represent a key-qualified write. */
export interface CauseGraph {
  parents(id: NodeId, context: GraphContext): MaybePromise<Adjacency>;
  children(id: NodeId, context: GraphContext): MaybePromise<Adjacency>;
  attention(id: NodeId, context: GraphContext): MaybePromise<readonly Attention[]>;
  /** Node-wide reasons apply to both directions; page-specific reasons belong to Adjacency.gaps. */
  gaps(id: NodeId, context: GraphContext): MaybePromise<readonly Gap[]>;
  /** Optional, bounded discovery seeds; attentionList can instead receive explicit nodeIds. */
  roots?(context: GraphContext): MaybePromise<readonly NodeId[]>;
}
export interface TraversedEdge extends Omit<GraphEdge, 'nodeId'> {
  readonly from: NodeId;
  readonly to: NodeId;
}
export interface MarkedNode {
  readonly nodeId: NodeId;
  readonly attention: readonly Attention[];
}
export interface ImpactResult extends SourceLinkPage {
  readonly nodes: readonly NodeId[];
  readonly edges: readonly TraversedEdge[];
  readonly confidence: Confidence;
  readonly gaps: readonly Gap[];
}
/** Bounded evidence already visited by the reverse walk. Edges point dependent → recorded parent. */
export interface BackwardResult extends SourceLinkPage {
  /** Includes the selected node and admitted discovered ancestors, even when coverage is incomplete. */
  readonly nodes: readonly NodeId[];
  readonly edges: readonly TraversedEdge[];
  /** Backward coverage and root selection only; forward impact gaps are separate. */
  readonly confidence: Confidence;
  readonly gaps: readonly Gap[];
}
export interface CauseResult extends SourceLinkPage {
  readonly nodeId: NodeId;
  readonly attention: readonly Attention[];
  /** Present only for one supported candidate and complete backward coverage. Not provider-internal proof. */
  readonly rootCause?: NodeId;
  /** Selected node → candidate, following recorded dependency edges. */
  readonly path: readonly NodeId[];
  readonly alternatives: readonly NodeId[];
  /** Evidence on the first shortest path to each root candidate. Control steps carry no operand claim. */
  readonly candidateEvidence?: readonly {
    readonly nodeId: NodeId;
    readonly support: 'only-read' | 'compared' | 'recorded' | 'unknown';
  }[];
  /** Nodes withheld by a host root policy, separately from coverage gaps. */
  readonly withheldRoots?: readonly WithheldRoot[];
  /** Included only when includeBackward is true; no extra graph traversal is performed. */
  readonly backward?: BackwardResult;
  readonly impact: ImpactResult;
  readonly confidence: Confidence;
  readonly gaps: readonly Gap[];
}
export interface AttentionListResult extends SourceLinkPage {
  readonly nodes: readonly MarkedNode[];
  readonly confidence: Confidence;
  readonly gaps: readonly Gap[];
}
/** Optional per-direction work allowances; the enclosing query still owns the deadline and total ceiling. */
export interface TraversalLimits {
  /** How many steps it looks at, at most. Without it, 100 for the whole question. */
  readonly maxNodes?: number;
  /** How many steps away from the first one it goes, at most. Without it, 20. */
  readonly maxDepth?: number;
  /** How many links it follows, at most. Without it, 1,000 for the whole question. */
  readonly maxEdges?: number;
  /** How often it asks the graph, at most. Without it, 1,000 times for the whole question. */
  readonly maxCalls?: number;
}
/** How far one question may go, and how long it may take. */
export interface WalkLimits extends TraversalLimits {
  /** How long it may take, in milliseconds. Without it, 1,000. */
  readonly timeoutMs?: number;
}
/** Bounded reverse-walk evidence already admitted for the current query. */
export interface RootStrategyWalk {
  readonly nodeId: NodeId;
  readonly nodes: readonly NodeId[];
  readonly edges: readonly TraversedEdge[];
  readonly candidates: readonly MarkedNode[];
}
export interface WithheldRoot {
  readonly nodeId: NodeId;
  /** Host code at most 64 characters long. */
  readonly reason: string;
}
export interface RootSelection {
  readonly select: readonly NodeId[];
  readonly withheld?: readonly WithheldRoot[];
}
/** A strategy selects a tied best tier of already recorded marked nodes; it cannot introduce identities. */
export type RootStrategy = (
  candidates: readonly MarkedNode[],
  context: GraphContext,
  walk: RootStrategyWalk,
) => MaybePromise<readonly NodeId[] | RootSelection>;
/** Reorder all already discovered impact references; never inject or drop evidence. */
export type ImpactStrategy = (nodes: readonly NodeId[], context: GraphContext) => MaybePromise<readonly NodeId[]>;
export interface ExplainOptions extends WalkLimits {
  /**
   * Also gives you each step and each link on the way back, and not only the cause.
   *
   * Return the existing bounded reverse-walk evidence. Omitted/false keeps the existing result shape.
   */
  readonly includeBackward?: boolean;
  /**
   * Smaller limits for the way back alone.
   *
   * Caps backward traversal and root ranking, without adding to the enclosing query budget.
   */
  readonly backward?: TraversalLimits;
  /**
   * Smaller limits for the way forward alone.
   *
   * Caps forward traversal and impact ranking; shared cached reads do not consume another call.
   */
  readonly impact?: TraversalLimits;
  /** Stops the question when you abort it. */
  readonly signal?: AbortSignal;
  /** Your own choice among the marked steps that could be the cause. */
  readonly rankRoots?: RootStrategy;
  /** Your own order for the steps that something came to. */
  readonly rankImpact?: ImpactStrategy;
}
/** Options for `attentionList()`. */
export interface AttentionListOptions extends WalkLimits {
  /** Stops the question when you abort it. */
  readonly signal?: AbortSignal;
  /** The steps to begin at. A graph of `createRecordGraph()` has none of its own. */
  readonly nodeIds?: readonly NodeId[];
}
