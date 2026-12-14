import type { LogAddress } from '../../memory/eventPosition.js';
import type { GraphContext, MaybePromise } from '../types.js';

/** The host pins a single immutable revision. A request never changes it mid-walk. */
export interface CommitScope {
  readonly address: LogAddress;
  readonly revision: string;
}
export interface CommitPosition {
  readonly commitIdx: number;
  readonly runtimeStageId: string;
}
export interface CommitRequest extends CommitScope, CommitPosition {}
export interface FieldRequest extends CommitRequest {
  readonly key: string;
}
export interface WriterRequest extends CommitScope {
  readonly key: string;
  /** Absolute commit position, excluded. */
  readonly before: number;
}
export interface CommitHeader extends CommitRequest {
  /** A native bundle or just its header with trace paths, verbs, view marks and redactions. */
  readonly bundle: unknown;
  /** Absolute first position of this execution, including on repeat and exit. */
  readonly firstCommitIdx: number;
}
export interface StageProvenance extends CommitRequest {
  /** Original stage-level read names, independent of per-write provenance. */
  readonly reads?: readonly string[];
}
export interface FieldProvenance extends FieldRequest {
  /** Exact prefix at this write. Omitted means only the coarser stage evidence can be used. */
  readonly readKeys?: readonly string[];
}
export interface WriterPage extends WriterRequest {
  /** Last exact writer, or null for proven absence. Reject a missing or incomplete index. */
  readonly writer: CommitPosition | null;
}
export interface CommitList extends CommitScope {
  readonly positions: readonly CommitPosition[];
}
export type CommitAccess = CommitScope | CommitRequest | FieldRequest | WriterRequest;
type Read<Request, Page> = (request: Request, context: GraphContext) => MaybePromise<Page>;

/**
 * Trusted storage and access policy. Each returned page must echo its full request.
 * The writer index is authoritative for the latest position before a boundary.
 * It must never skip a withheld, ambiguous, or redacted write to return an earlier one.
 */
export interface StoredCommitHost {
  readonly revision: string;
  permit(request: CommitAccess, context: GraphContext): boolean;
  loadCommit: Read<CommitRequest, CommitHeader>;
  loadField: Read<FieldRequest, FieldProvenance>;
  loadWriter: Read<WriterRequest, WriterPage>;
  /** Only consulted on the execution’s first commit if a precise prefix is absent. */
  loadStage?: Read<CommitRequest, StageProvenance>;
  /** Needed only for openScope and when the caller omits commitIdx. */
  listCommits?: Read<CommitScope, CommitList>;
}
