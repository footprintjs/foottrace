import { usesOf } from './derivations/edges.js';
import { ATTENTION_LIMITS } from '../evidence/marks.js';
import { comparisonFields } from './comparison/record.js';
import { sliceForKey } from '../slice/sliceForKey.js';
import { relation } from '../memory/keyPaths.js';
import { builtOnChildren, builtOnParents } from './recordBuiltOn.js';
import { collectControlChildCoverage, collectControlParentCoverage } from './recordControl.js';
import { collectScopeCoverage, recordGapCollector, writtenKeysForNode } from './recordCoverage.js';
import { nodeIdFor } from './recordIdentity.js';
import { readKeysForStage } from './recordScope.js';
import type { ExactRecordRead } from './recordSources.js';
import type { AddRecordGap, PreparedRecordScope, RecordInspection, ResolvedRecordNode } from './recordTypes.js';
import type { Adjacency, GapCode, GraphEdge } from './types.js';

function evidence(read: ExactRecordRead): string[] {
  return [
    ...(read.commitIdx === undefined ? [] : ['commit:' + read.commitIdx]),
    'read:' + read.occurrence.ordinal,
    // Long canonical attempts remain reachable through the original read ordinal; graph refs have a 512-character ceiling.
    ...(read.occurrence.attemptId && read.occurrence.attemptId.length <= 512 ? [read.occurrence.attemptId] : []),
  ];
}
/** An identity past the ID ceiling is invalid data, not a full list: only `'full'` stops a caller's loop. */
function append(edges: GraphEdge[], edge: GraphEdge, maximum: number): 'added' | 'invalid' | 'full' {
  if (edge.nodeId === 'record:invalid') return 'invalid';
  // A comparison names a key and a decision, never one of several equivalent read ordinals.
  // Keep all supporting refs together, or refuse the attribution if they exceed the port limit.
  if (edge.comparisons) {
    const same = edges.findIndex((other) => other.nodeId === edge.nodeId && other.comparisons === edge.comparisons);
    if (same >= 0) {
      const refs = [...new Set([...edges[same].evidence, ...edge.evidence])];
      if (refs.length > ATTENTION_LIMITS.refs) {
        const { comparisons: _omitted, ...readOnly } = edges[same];
        edges[same] = readOnly;
        return 'full';
      }
      edges[same] = { ...edges[same], evidence: refs };
      return 'added';
    }
  }
  if (edges.length >= maximum) return 'full';
  edges.push(edge);
  return 'added';
}

/** An exact source proves a read by an execution; no occurrence-to-write join is recorded. */
export function inspectSourceParents(
  node: ResolvedRecordNode,
  maximum: number,
  extraGapCodes: readonly GapCode[] | undefined,
): RecordInspection {
  const { scope, identity, commitIndex } = node,
    sources = scope.readSources!,
    coverage = recordGapCollector();
  const first = scope.log.findIndex((bundle) => bundle.runtimeStageId === identity.runtimeStageId),
    bundle = scope.log[commitIndex];
  collectScopeCoverage(scope, bundle, extraGapCodes, coverage.addGap);
  for (const gap of sources.gaps) coverage.addGap(gap);
  collectControlParentCoverage(scope, identity, first, coverage.addGap);
  if (identity.key !== undefined && !identity.read) {
    const slice = sliceForKey(scope.log, identity.key, (id) => readKeysForStage(scope, id), {
      before: commitIndex + 1,
      maxDepth: 0,
      maxNodes: 1,
    });
    if (!slice.writer || scope.log.indexOf(slice.writer) !== commitIndex) {
      coverage.addGap('invalid-data');
      return { adjacency: { edges: [], complete: false }, gaps: coverage.gaps };
    }
  }
  const rows =
    identity.key === undefined ? [] : bundle.trace.filter((row) => relation(row.path, identity.key!) !== undefined);
  const keys =
    identity.read && identity.key !== undefined
      ? [identity.key]
      : identity.key === undefined
      ? readKeysForStage(scope, identity.runtimeStageId)
      : [...new Set(rows.flatMap((row) => row.readKeys ?? readKeysForStage(scope, identity.runtimeStageId)))];
  const reads = (sources.byOwner.get(identity.runtimeStageId) ?? []).filter(
    (read) =>
      (read.occurrence.disposition !== 'discarded' || identity.key === undefined || identity.read) &&
      read.occurrence.runtimeStageId === identity.runtimeStageId &&
      (identity.key === undefined || keys.includes(read.path) || keys.includes(read.occurrence.key)),
  );
  if (keys.some((key) => !reads.some((read) => read.path === key || read.occurrence.key === key)))
    coverage.addGap('unavailable');
  if (identity.key === undefined && !scope.sourceCoveredExecutions?.has(identity.runtimeStageId))
    coverage.addGap('not-collected');
  if (!sources.owners.has(identity.runtimeStageId) && keys.length) coverage.addGap('unavailable');
  if (identity.key !== undefined && !identity.read && (keys.length || rows.some((row) => row.readKeys === undefined)))
    coverage.addGap('conservative');
  const edges: GraphEdge[] = [];
  for (const read of reads) {
    if (read.commitIdx === undefined) continue;
    const added = append(
      edges,
      {
        nodeId: nodeIdFor(scope.address, {
          runtimeStageId: scope.log[read.commitIdx].runtimeStageId,
          commitIdx: read.commitIdx,
          key: read.path,
        }),
        kind: 'data',
        attribution: identity.key !== undefined && !identity.read ? 'stage' : 'recorded-read',
        ...(read.occurrence.disposition !== 'discarded' && (identity.key === undefined || identity.read)
          ? comparisonFields(scope, identity.runtimeStageId, read.occurrence.key)
          : {}),
        evidence: evidence(read),
      },
      maximum,
    );
    if (added === 'invalid') coverage.addGap('invalid-data');
    if (added === 'full') {
      coverage.addGap('edge-limit');
      break;
    }
  }
  // A write whose value still holds an earlier one with no read saying so: it was folded onto the
  // write before it, or the writer built its `set` row on the step's view (`recordBuiltOn.ts`). No
  // read occurrence names either. A value that rests on the state from before the run adds nothing
  // here: with exact sources the pre-run state is a known end of the walk, for a write as for a read
  // of it (`docs/cause.md`), and not a gap. One edge per node: a read occurrence that already names
  // that write keeps its edge. A source that is only possible brings `conservative`.
  if (identity.key !== undefined && !identity.read) {
    for (const { edge, certain } of builtOnParents(scope, identity.key, commitIndex, maximum + 1).parents) {
      if (edges.some((other) => other.nodeId === edge.nodeId)) continue;
      const added = append(edges, edge, maximum);
      if (added === 'invalid') coverage.addGap('invalid-data');
      if (added === 'full') {
        coverage.addGap('edge-limit');
        break;
      }
      if (added === 'added' && !certain) coverage.addGap('conservative');
    }
  }
  const deciderId = scope.control?.get(identity.runtimeStageId)?.deciderId;
  const parentIndex = scope.log.findIndex((entry) => entry.runtimeStageId === deciderId);
  if (deciderId && parentIndex >= 0 && parentIndex < first) {
    const added = append(
      edges,
      {
        nodeId: nodeIdFor(scope.address, { runtimeStageId: deciderId, commitIdx: parentIndex }),
        kind: 'control',
        attribution: 'recorded-control',
        evidence: ['commit:' + parentIndex],
      },
      maximum,
    );
    if (added === 'invalid') coverage.addGap('invalid-data');
    if (added === 'full') coverage.addGap('edge-limit');
  }
  collectSourceChildCoverage(node, first, maximum, coverage.addGap);
  return { adjacency: { edges, complete: coverage.gaps.length === 0 }, gaps: coverage.gaps };
}

/** Retain the adapter's shared immediate data/control adjacency cap and control-boundary gaps. */
function collectSourceChildCoverage(
  node: ResolvedRecordNode,
  firstCommitIndex: number,
  maximum: number,
  addGap: AddRecordGap,
): void {
  const { scope, identity } = node,
    children = sourceDataChildren(scope, node, maximum),
    neighbors = new Set(children.edges.map((_, index) => JSON.stringify(['data', index])));
  if (children.invalid) addGap('invalid-data');
  if (!children.complete) addGap('edge-limit');
  collectControlChildCoverage(scope, identity, firstCommitIndex, neighbors, addGap);
  if (neighbors.size > maximum) addGap('edge-limit');
}

/** Missing future source coverage limits impact without changing a complete backward explanation. */
export function sourceChildrenCollected(node: ResolvedRecordNode): boolean {
  const { scope, identity, commitIndex } = node;
  if (!writtenKeysForNode(scope.log[commitIndex], identity).length) return true;
  for (let index = commitIndex + 1; index < scope.log.length; index++)
    if (!scope.sourceCoveredExecutions?.has(scope.log[index].runtimeStageId)) return false;
  return true;
}

/**
 * Forward impact is the exact consuming execution, never an inferred output-write life. `complete: false` means
 * the edge list is full; `invalid` means an identity past the ID ceiling was left out, reported by the parent
 * inspection as `invalid-data`.
 */
export function sourceDataChildren(
  scope: PreparedRecordScope,
  node: ResolvedRecordNode,
  maximum: number,
): Adjacency & { readonly invalid: boolean } {
  const keys = writtenKeysForNode(scope.log[node.commitIndex], node.identity),
    edges: GraphEdge[] = [];
  let invalid = false;
  for (const read of scope.readSources!.byCommit.get(node.commitIndex) ?? []) {
    if (
      read.commitIdx !== node.commitIndex ||
      !keys.some((key) => {
        const position = relation(read.path, key);
        return position === 'exact' || position === 'inside';
      })
    )
      continue;
    const uses = usesOf(scope, read);
    if (uses) {
      for (const edge of uses) {
        const added = append(edges, edge, maximum);
        if (added === 'invalid') invalid = true;
        if (added === 'full') return { edges, complete: false, invalid };
      }
      const reader = scope.log[read.readerCommitIdx];
      // Keep the independently recorded stage read when it also precedes an ordinary output.
      if (
        !scope.comparisons?.has(reader.runtimeStageId) &&
        !reader.trace.some(
          (t) =>
            !t.derivation &&
            (!t.readKeys || t.readKeys.includes(read.path) || t.readKeys.includes(read.occurrence.key)),
        )
      )
        continue;
    }
    const commitIdx = read.readerCommitIdx;
    const added = append(
      edges,
      {
        nodeId: nodeIdFor(scope.address, { runtimeStageId: read.occurrence.runtimeStageId, commitIdx }),
        kind: 'data',
        attribution: 'recorded-read',
        ...(read.occurrence.disposition !== 'discarded' &&
          comparisonFields(scope, read.occurrence.runtimeStageId, read.occurrence.key)),
        evidence: evidence(read),
      },
      maximum,
    );
    if (added === 'invalid') invalid = true;
    if (added === 'full') return { edges, complete: false, invalid };
  }
  // The writes that still hold this one: no read occurrence names them (`recordBuiltOn.ts`).
  for (const key of keys) {
    for (const over of builtOnChildren(scope, key, node.commitIndex, maximum + 1)) {
      if (edges.some((edge) => edge.nodeId === over.nodeId)) continue;
      const added = append(edges, over, maximum);
      if (added === 'invalid') invalid = true;
      if (added === 'full') return { edges, complete: false, invalid };
    }
  }
  return { edges, complete: true, invalid };
}
