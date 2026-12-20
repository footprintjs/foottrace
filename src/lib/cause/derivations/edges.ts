import type { Gap, GraphEdge } from '../types.js';
import type { PreparedRecordScope, ResolvedRecordNode, RecordInspection } from '../recordTypes.js';
import { nodeIdFor } from '../recordIdentity.js';
import type { ExactRecordRead } from '../recordSources.js';
import type { Input, Rule } from './index.js';

function id(scope: PreparedRecordScope, rule: Rule, virtual: boolean) {
  return nodeIdFor(
    scope.address,
    { runtimeStageId: scope.log[rule.commit].runtimeStageId, commitIdx: rule.commit, key: rule.key },
    undefined,
    virtual ? rule.row : undefined,
  );
}
function derived(scope: PreparedRecordScope, rule: Rule, virtual: boolean): GraphEdge {
  return {
    nodeId: id(scope, rule, virtual),
    kind: 'data',
    attribution: 'recorded-derivation',
    evidence: ['commit:' + rule.commit, 'trace:' + rule.row],
  };
}
function compared(input: Input, nodeId: string): GraphEdge {
  const { occurrence, segment, commitIdx } = input.source;
  return {
    nodeId,
    kind: 'data',
    attribution: 'recorded-read',
    comparisons: input.comparisons,
    evidence: ['commit:' + commitIdx, 'segment:' + segment, 'read:' + occurrence.ordinal],
  };
}
export function usesOf(scope: PreparedRecordScope, read: ExactRecordRead): GraphEdge[] | undefined {
  return scope.derivations?.uses
    .get(read)
    ?.map((rule) => compared(rule.inputs.find((i) => i.source === read)!, id(scope, rule, true)));
}
export function outputRule(node: ResolvedRecordNode): Rule | undefined {
  const { scope, identity, commitIndex } = node;
  if (identity.read || identity.key === undefined) return;
  return scope.derivations?.outputs.get(commitIndex)?.get(identity.key);
}
export function ruleChild(node: ResolvedRecordNode): GraphEdge {
  return derived(node.scope, outputRule(node)!, false);
}
export function ruleParents(node: ResolvedRecordNode, maximum: number): RecordInspection {
  const rule = outputRule(node)!;
  const gaps: Gap[] = [],
    edges: GraphEdge[] = [];
  if (rule.gap) gaps.push({ code: rule.gap, evidence: [] });
  for (const input of rule.inputs) {
    const source = input.source;
    if (source.commitIdx === undefined) continue; // The recorded base is an input, not an invented writer.
    const nodeId = nodeIdFor(node.scope.address, {
      runtimeStageId: node.scope.log[source.commitIdx].runtimeStageId,
      commitIdx: source.commitIdx,
      key: source.path,
    });
    if (nodeId === 'record:invalid') {
      gaps.push({ code: 'invalid-data', evidence: [] });
      continue;
    }
    if (edges.length >= maximum) {
      gaps.push({ code: 'edge-limit', evidence: [] });
      break;
    }
    edges.push(compared(input, nodeId));
  }
  return { adjacency: { edges, complete: gaps.length === 0 }, gaps };
}

/** Preserve independent control, but never offer an earlier read shortcut to a computed output. */
export function projectOutput(
  node: ResolvedRecordNode,
  inspection: RecordInspection,
  maximum: number,
): RecordInspection {
  const { scope, identity, commitIndex } = node;
  if (!scope.derivations || identity.key === undefined || identity.read) return inspection;
  const rule = outputRule(node),
    gap = scope.derivations.gaps.get(commitIndex)?.get(identity.key);
  if (!rule && !gap) return inspection;
  const gaps = inspection.gaps.slice();
  if (gap && !gaps.some((g) => g.code === gap)) gaps.push({ code: gap, evidence: [] });
  // Keep a bounded, already admitted stage edge. No virtual rule, values or comparison.
  const partial = gap === 'unavailable' ? scope.derivations.partial.get(commitIndex)?.get(identity.key) : undefined;
  const edges = inspection.adjacency.edges.filter(
    (e) =>
      e.kind === 'control' ||
      (partial &&
        e.attribution === 'stage' &&
        e.evidence.includes('read:' + partial.occurrence.ordinal) &&
        e.evidence.includes('commit:' + partial.commitIdx)),
  );
  if (rule) {
    const edge = derived(scope, rule, true);
    if (edge.nodeId === 'record:invalid') gaps.push({ code: 'invalid-data', evidence: [] });
    else edges.unshift(edge);
  }
  if (edges.length > maximum) gaps.push({ code: 'edge-limit', evidence: [] });
  return {
    adjacency: { edges: edges.slice(0, maximum), complete: inspection.adjacency.complete && gaps.length === 0 },
    gaps,
  };
}
