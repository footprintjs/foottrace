import { ruleChild } from './derivations/edges.js';
import { partialCommitReads } from './commits/fallback.js';
import { captureCoverage, type CaptureQuery } from './recordCapture.js';
import type { LogAddress } from '../memory/eventPosition.js';
import { childrenForRecordNode } from './recordChildren.js';
import { attentionForRecordNode, gapForRecordFailure } from './recordCoverage.js';
import { nodeIdFor } from './recordIdentity.js';
import { createRecordScopeLoader, openRecordScope } from './recordLoading.js';
import { createRecordQuery, whenResolved } from './recordQuery.js';
import { withSourceLinkPage } from './sourceLinks/page.js';
import { createSourceLinkProjection } from './sourceLinks/project.js';
import { subflowChildren } from './recordSubflowGraph.js';
import { recordOptions } from './recordScope.js';
import { truncatedRecordRead, withRecordValueFallback, withRecordValueReads } from './recordValueWork.js';
import type {
  CaptureAwareRecordGraph,
  RecordGraphOptions,
  RecordLoaderResult,
  RecordLoadFailure,
  RecordScopeLoader,
  ResolvedRecordGraphOptions,
  RecordNode,
  RecordScope,
} from './recordTypes.js';
import { addressKey, addressOf, recordList, recordOwn, RecordRefusal } from './recordValidation.js';
import type { Adjacency, GraphContext, NodeId } from './types.js';

/** Give each failed port its own incomplete page rather than sharing a mutable edge array. */
const unavailableAdjacency = (failure: RecordLoadFailure): Adjacency => ({
  edges: [],
  complete: false,
  ...(failure.scopeLoadFailed ? { gaps: gapForRecordFailure(failure.failure) } : {}),
});

export type {
  CaptureAwareRecordGraph,
  RecordCauseGraph,
  RecordGraphOptions,
  RecordLoaderResult,
  RecordNode,
  RecordScope,
} from './recordTypes.js';
export { recordOptions } from './recordScope.js';

/** Common engine for memory and one-scope-at-a-time host storage. Loader functions are trusted executable code. */
export function createLazyRecordGraph(
  load: (address: LogAddress, context: GraphContext) => RecordLoaderResult | Promise<RecordLoaderResult>,
  options: RecordGraphOptions = {},
): CaptureAwareRecordGraph {
  const limits = recordOptions(options),
    loader = createRecordScopeLoader(load, limits);
  return recordGraph(loader, limits);
}

function recordGraph(loader: RecordScopeLoader, limits: ResolvedRecordGraphOptions): CaptureAwareRecordGraph {
  const query = createRecordQuery(loader, limits.maxEdges, limits.maxFields);
  const linksFor = createSourceLinkProjection(limits.sourceLinkPolicy, limits.maxFields);
  return Object.freeze({
    nodeId: (address: LogAddress, node: RecordNode) => nodeIdFor(address, node),
    captureCoverage: (address: LogAddress, query: CaptureQuery, context: GraphContext) =>
      captureCoverage(loader, address, query, context),
    openScope: (address: LogAddress, context: GraphContext) => openRecordScope(address, context, loader),
    async parents(nodeId: NodeId, context: GraphContext) {
      return whenResolved<Promise<Adjacency>>(
        await query.resolve(nodeId, context),
        async (node) => {
          const { adjacency } = await query.parents(node, context);
          return adjacency.gaps || node.identity.derivationRow !== undefined
            ? adjacency
            : withSourceLinkPage(adjacency, linksFor(node, context, 'parents'));
        },
        async (failure) => unavailableAdjacency(failure),
      );
    },
    async gaps(nodeId: NodeId, context: GraphContext) {
      return whenResolved(
        await query.resolve(nodeId, context),
        async (node) => (await query.parents(node, context)).gaps,
        async (failure) => gapForRecordFailure(failure.failure),
      );
    },
    async attention(nodeId: NodeId, context: GraphContext) {
      return whenResolved(await query.resolve(nodeId, context), attentionForRecordNode, () => []);
    },
    async children(nodeId: NodeId, context: GraphContext) {
      return whenResolved(
        await query.resolve(nodeId, context),
        async (node) => {
          if (node.identity.derivationRow !== undefined) return { edges: [ruleChild(node)], complete: true };
          const inspection = query.inspect(node, context);
          if (inspection.adjacency.gaps) return inspection.adjacency;
          const local = withRecordValueFallback(
            () =>
              withRecordValueReads(node.scope.log, limits.maxFields, () =>
                childrenForRecordNode(node, limits.maxEdges, inspection),
              ),
            () => truncatedRecordRead().adjacency,
          );
          if (local.gaps) return local;
          const adjacency = await subflowChildren(node, context, loader, limits.maxEdges, local);
          return withSourceLinkPage(adjacency, linksFor(node, context, 'children'));
        },
        async (failure) => unavailableAdjacency(failure),
      );
    },
  });
}

/**
 * Makes a graph out of records that you have in memory, for `explain()` to walk on.
 *
 * A finished record already in memory; payload admission is lazy per requested scope.
 *
 * @param scopes The records: the run, and each flow inside it that has a record of its own.
 * @param options Limits, such as the most entries to read, and whether an answer may show the values that a
 *   decision compared.
 */
export function createRecordGraph(
  scopes: readonly RecordScope[],
  options: RecordGraphOptions & {
    /**
     * For one record that is not complete and too large for the limits: gives the way back in part, and not nothing.
     *
     * Recover partial backward edges when an incomplete single snapshot exceeds the field budget.
     */
    readonly partialCommitReads?: boolean;
  } = {},
): CaptureAwareRecordGraph {
  const limits = recordOptions(options);
  const allowed = recordOwn(options, 'partialCommitReads');
  if (allowed !== undefined && typeof allowed !== 'boolean') throw new TypeError('cause: invalid record configuration');
  const loader = createRecordScopeLoader((address) => {
    const requested = addressKey(address);
    let match: RecordScope | undefined;
    // Check every bounded address before admitting a payload. Input order cannot choose the evidence.
    for (const raw of recordList(scopes, limits.maxScopes)) {
      if (addressKey(addressOf(recordOwn(raw, 'address'))) !== requested) continue;
      if (match !== undefined) throw new RecordRefusal('invalid-data');
      match = raw as RecordScope;
    }
    if (match === undefined) throw new RecordRefusal('unavailable');
    return { scope: match };
  }, limits);
  const graph = recordGraph(loader, limits);
  return allowed && !limits.sourceLinkPolicy ? partialCommitReads(graph, loader, scopes, limits) : graph;
}
