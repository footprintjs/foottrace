import type {
  AttentionListOptions,
  AttentionListResult,
  BackwardResult,
  CauseGraph,
  CauseResult,
  ExplainOptions,
  Gap,
  ImpactResult,
  NodeId,
  WithheldRoot,
} from './types.js';
import { Session } from './session.js';
import { candidatePaths, frontier, pathTo, walk } from './walk.js';
import { gap, graphName, nodeIds, graphOwn, uniqueGaps } from './validation.js';
import { sourceLinkPage } from './sourceLinks/page.js';
import { admitRanking, admitRootRanking } from './ranking.js';

/**
 * Goes back from one value to the first marked step that led to it, and forward to what came of it. When it is not sure
 * which one it is, `alternatives` has all it found.
 *
 * Read-only deterministic cause localisation and impact. No inference from timestamps or structural ancestry.
 *
 * @param graph The graph that `createRecordGraph()` made, or one of your own.
 * @param nodeId The value to begin at: `graph.nodeId(address, { runtimeStageId, commitIdx, key })`.
 * @param options Limits, and your own choice when several steps could be the cause.
 */
export async function explain(graph: CauseGraph, nodeId: NodeId, options: ExplainOptions = {}): Promise<CauseResult> {
  graphName(nodeId);
  const session = new Session(graph, options);
  try {
    const backwardBudget = session.direction('backward'),
      impactBudget = session.direction('impact');
    const backward = await walk(session, backwardBudget, [nodeId], 'parents');
    const missing: Gap[] = [...backward.gaps];
    const defaultCandidates = frontier(backward);
    const defaultIds = defaultCandidates.map((item) => item.nodeId);
    let candidates: readonly NodeId[] = defaultIds;
    let withheldRoots: readonly WithheldRoot[] | undefined;
    const rank = graphOwn(options, 'rankRoots');
    if (rank !== undefined) {
      if (typeof rank !== 'function') throw new TypeError('CAUSE_CONFIGURATION_INVALID');
      const eligible = backward.marked.filter((item) => item.attention.some((mark) => mark.kind !== 'not-collected'));
      const strategyWalk = Object.freeze({
        nodeId,
        nodes: backward.nodes,
        edges: backward.edges,
        candidates: Object.freeze(defaultCandidates),
      });
      const selection = await session.invoke(
        backwardBudget,
        undefined,
        () => rank(Object.freeze(eligible), session.context, strategyWalk),
        (raw) =>
          admitRootRanking(
            raw,
            new Set(eligible.map((item) => item.nodeId)),
            new Set(backward.nodes),
            session.limits.maxNodes,
          ),
      );
      if (selection.gap) missing.push(selection.gap, gap('strategy-failed'));
      else if (selection.value) {
        candidates = selection.value.select;
        if (selection.value.withheld?.length) withheldRoots = selection.value.withheld;
      }
    }
    const stopped = session.stopGap(nodeId);
    if (stopped) missing.push(stopped);
    const causeComplete = missing.length === 0;
    const rootCause = causeComplete && candidates.length === 1 ? candidates[0] : undefined;
    const backwardResult: BackwardResult | undefined = session.includeBackward
      ? Object.freeze({
          nodes: backward.nodes,
          edges: backward.edges,
          confidence: causeComplete ? 'complete' : 'incomplete',
          gaps: uniqueGaps(missing),
          ...sourceLinkPage(backward.sourceLinks ?? [], backward.sourceLinkGaps ?? []),
        })
      : undefined;
    const forward = await walk(session, impactBudget, [nodeId], 'children');
    let impactNodes = Object.freeze(forward.nodes.filter((id) => id !== nodeId));
    const impactGaps = [...forward.gaps],
      rankImpact = graphOwn(options, 'rankImpact');
    if (typeof rankImpact === 'function') {
      const selection = await session.invoke(
        impactBudget,
        undefined,
        () => rankImpact(impactNodes, session.context),
        (raw) =>
          admitRanking(raw, new Set(impactNodes), {
            exactPermutation: true,
            maximum: session.limits.maxNodes,
          }),
      );
      if (selection.gap) impactGaps.push(selection.gap, gap('strategy-failed'));
      else impactNodes = selection.value ?? impactNodes;
    }
    const impact: ImpactResult = Object.freeze({
      nodes: impactNodes,
      edges: forward.edges,
      confidence: impactGaps.length ? 'incomplete' : 'complete',
      gaps: uniqueGaps(impactGaps),
      ...sourceLinkPage(forward.sourceLinks ?? [], forward.sourceLinkGaps ?? []),
    });
    const allGaps = uniqueGaps([...missing, ...impactGaps]);
    const alternatives = (candidates.length === 0 && withheldRoots ? defaultIds : candidates).filter(
      (id) => id !== nodeId,
    );
    return Object.freeze({
      nodeId,
      attention: backward.marked.find((item) => item.nodeId === nodeId)?.attention ?? Object.freeze([]),
      ...(rootCause ? { rootCause } : {}),
      path: rootCause ? pathTo(backward.edges, nodeId, rootCause) : Object.freeze([]),
      alternatives: Object.freeze(rootCause ? [] : alternatives),
      ...(withheldRoots ? { withheldRoots } : {}),
      ...(backwardResult ? { backward: backwardResult } : {}),
      impact,
      confidence: allGaps.length ? 'incomplete' : 'complete',
      gaps: allGaps,
      ...sourceLinkPage(backward.sourceLinks ?? [], backward.sourceLinkGaps ?? []),
      ...candidatePaths(backward.edges, nodeId, rootCause ? [rootCause] : alternatives),
    });
  } finally {
    session.dispose();
  }
}

/**
 * Goes forward from the steps that you name in `nodeIds`, and gives back each marked one that it comes to.
 *
 * Discover only bounded host seeds; this is not a global scan of arbitrary storage.
 *
 * @param graph The graph that `createRecordGraph()` made, or one of your own.
 * @param options The steps to begin at, `nodeIds`, and limits. A graph of `createRecordGraph()` has no such steps of its
 *   own, so without them the list is empty, and says `not-collected`.
 */
export async function attentionList(
  graph: CauseGraph,
  options: AttentionListOptions = {},
): Promise<AttentionListResult> {
  const session = new Session(graph, options);
  try {
    const budget = session.total;
    let seeds: readonly NodeId[] = [],
      missing: Gap[] = [];
    const requested = graphOwn(options, 'nodeIds');
    const admitSeeds = (raw: unknown): readonly NodeId[] => {
      // Only inspect the bounded prefix; the unread tail is explicitly incomplete.
      if (!Array.isArray(raw)) return nodeIds(raw, session.limits.maxNodes);
      const length = graphOwn(raw, 'length');
      if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0)
        return nodeIds(raw, session.limits.maxNodes);
      if (length > session.limits.maxNodes) missing.push(gap('node-limit'));
      const prefix: unknown[] = [];
      for (let i = 0; i < Math.min(length, session.limits.maxNodes); i++) prefix.push(graphOwn(raw, String(i)));
      return nodeIds(prefix, session.limits.maxNodes);
    };
    if (requested !== undefined) {
      const read = await session.invoke(budget, undefined, () => requested, admitSeeds);
      if (read.gap) missing.push(read.gap);
      else seeds = read.value ?? [];
    } else if (session.hasRoots()) {
      const read = await session.read(budget, 'roots', undefined, admitSeeds);
      if (read.gap) missing.push(read.gap);
      else seeds = read.value ?? [];
    } else missing.push(gap('not-collected'));
    const result = await walk(session, budget, seeds, 'children');
    missing = [...missing, ...result.gaps];
    return Object.freeze({
      nodes: result.marked,
      confidence: missing.length ? 'incomplete' : 'complete',
      gaps: uniqueGaps(missing),
      ...sourceLinkPage(result.sourceLinks ?? [], result.sourceLinkGaps ?? []),
    });
  } finally {
    session.dispose();
  }
}
