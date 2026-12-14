import { describe, expect, it, vi } from 'vitest';
import { createRecordGraph, createCommitRecordGraph, explain, type RecordScope } from '../../../cause.js';

const address = { logRunId: 'exact', drillPath: [] };
const ctx = () => ({ signal: new AbortController().signal });
function row(i: number, path: string, readKeys?: string[]) {
  return {
    stageId: 's',
    runtimeStageId: 's#' + i,
    idx: i,
    trace: [{ path, verb: 'set', readKeys }],
    redactedPaths: [] as string[],
    overwrite: {},
    updates: {},
  };
}
const target = (at: number, key: string) => ({ runtimeStageId: 's#' + at, key, commitIdx: at });
const base = () => [row(0, 'a', []), row(1, 'b', []), row(2, 'x', ['a'])];

describe('commit record scope', () => {
  it('preserves exact native IDs and ancestry when a sibling exhausts whole-record admission', async () => {
    const log = base();
    log[1].overwrite = { b: Array(30_000).fill(1) };
    const scope = { address, commitLog: log, complete: true, controlDeps: {}, attention: {} };
    const original = createRecordGraph([scope]);
    await expect(original.openScope(address, ctx())).rejects.toMatchObject({ code: 'node-limit' });
    const graph = createCommitRecordGraph(scope);
    const id = original.nodeId(address, target(2, 'x'));
    const answer = await explain(graph, id, { includeBackward: true });
    expect(answer.rootCause).toBeUndefined();
    expect(answer.confidence).toBe('incomplete');
    expect(answer.backward?.edges).toEqual([
      {
        from: id,
        to: original.nodeId(address, target(0, 'a')),
        kind: 'data',
        attribution: 'per-write',
        evidence: ['commit:0'],
      },
    ]);
    expect(answer.backward?.gaps).toContainEqual({ code: 'not-collected', evidence: [] });
    expect(answer.impact.confidence).toBe('incomplete');
    expect(await graph.openScope(address, ctx())).toEqual(
      log.map(({ runtimeStageId, idx }) => original.nodeId(address, { runtimeStageId, commitIdx: idx })),
    );
  });

  it('does not inspect unrelated payloads, initial values, source links or sibling read prefixes', async () => {
    const seen = vi.fn(() => {
      throw new Error('should never run');
    });
    const log = Array.from({ length: 1702 }, (_, i) => row(i, 'irrelevant', []));
    const wanted = row(1698, 'receipt', ['a']);
    wanted.trace.push({ path: 'sibling', verb: 'set', readKeys: [] });
    Object.defineProperty(wanted.trace[1], 'readKeys', { get: seen });
    log[1698] = wanted;
    log[0] = row(0, 'a', []);
    for (const entry of log) Object.defineProperty(entry, 'overwrite', { get: seen });
    const scope = Object.defineProperties(
      { address, commitLog: log },
      { initialState: { get: seen }, sourceLinks: { get: seen }, reads: { get: seen } },
    );
    const graph = createCommitRecordGraph(scope, { maxCommits: 4096, sourceLinkPolicy: seen });
    const answer = await explain(graph, graph.nodeId(address, target(1698, 'receipt')), { includeBackward: true });
    expect(answer.backward?.nodes).toEqual([
      graph.nodeId(address, target(1698, 'receipt')),
      graph.nodeId(address, target(0, 'a')),
    ]);
    expect(answer.backward?.edges).toHaveLength(1);
    expect(seen).not.toHaveBeenCalled();
    expect(answer.sourceLinks).toBeUndefined();
  });

  it('charges the bounded directory, reads and lookup pages and never treats exhaustion as absence', async () => {
    const scope = { address, commitLog: base() };
    for (const options of [{ maxCommits: 2 }, { maxFields: 5 }, { maxFields: 9 }]) {
      const graph = createCommitRecordGraph(scope, options);
      const page = await graph.parents(graph.nodeId(address, target(2, 'x')), ctx());
      expect(page).toEqual({ edges: [], complete: false, gaps: [{ code: 'node-limit', evidence: [] }] });
    }
    const g = createCommitRecordGraph({ address, commitLog: [...base(), row(3, 'z', ['a', 'b'])] }, { maxEdges: 1 });
    const page = await g.parents(g.nodeId(address, target(3, 'z')), ctx());
    expect(page.edges).toHaveLength(1);
    expect(page.gaps?.map((g) => g.code)).toContain('edge-limit');
  });

  it('uses a recorded empty prefix and marks stage attribution conservative when there is no prefix', async () => {
    for (const readKeys of [[], undefined]) {
      const g = createCommitRecordGraph({
        address,
        commitLog: [row(0, 'a'), row(1, 'b', readKeys)],
        reads: { 's#1': ['a'] },
      });
      const page = await g.parents(g.nodeId(address, { runtimeStageId: 's#1', key: 'b' }), ctx());
      expect(page.edges.map((e) => e.attribution)).toEqual(readKeys === undefined ? ['stage'] : []);
      expect(page.gaps?.map((g) => g.code).includes('conservative')).toBe(readKeys === undefined);
    }
  });

  it('dates stage reads at the first commit and keeps append and pinned-view predecessors distinct', async () => {
    const previous = row(0, 'a', []);
    const recent = row(1, 'a', []);
    for (const [patch, expected] of [
      [{ trace: [{ path: 'a', verb: 'append', readKeys: [] }] }, 1],
      [{ viewAt: 1, trace: [{ path: 'a', verb: 'set', builtOnView: true, readKeys: [] }] }, 0],
    ] as const) {
      const g = createCommitRecordGraph({ address, commitLog: [previous, recent, { ...row(2, 'a'), ...patch }] });
      const page = await g.parents(g.nodeId(address, target(2, 'a')), ctx());
      expect(page.edges).toEqual([
        {
          nodeId: g.nodeId(address, target(expected, 'a')),
          kind: 'data',
          attribution: 'recorded-write',
          evidence: ['commit:' + expected],
        },
      ]);
    }
    const exit = { ...row(3, 'z', ['a']), phase: 'exit', runtimeStageId: 's#2' };
    const g = createCommitRecordGraph({ address, commitLog: [previous, recent, { ...row(2, 'x'), beganAt: 1 }, exit] });
    const page = await g.parents(g.nodeId(address, { runtimeStageId: 's#2', commitIdx: 3, key: 'z' }), ctx());
    expect(page.edges.map((e) => e.nodeId)).toEqual([g.nodeId(address, target(0, 'a'))]);
  });

  it.each([
    ['redacted', { redactedPaths: ['a'], trace: [] }],
    ['redacted', { redactedPaths: ['a'] }],
    ['invalid-data', { idx: 0 }],
    ['invalid-data', { trace: [{ path: 'a', verb: 'unknown' }] }],
    ['ambiguous', { runtimeStageId: 's#0' }],
    [
      'ambiguous',
      {
        trace: [
          { path: 'a', verb: 'set' },
          { path: 'a', verb: 'set' },
        ],
      },
    ],
    ['ambiguous', { trace: [{ path: 'a\u001fchild', verb: 'set' }] }],
  ] as const)('refuses %s evidence instead of substituting the older writer', async (code, patch) => {
    const g = createCommitRecordGraph({
      address,
      commitLog: [row(0, 'a'), { ...row(1, 'a'), ...patch }, row(2, 'x', ['a'])],
    });
    const page = await g.parents(g.nodeId(address, target(2, 'x')), ctx());
    expect(page.edges).toEqual([]);
    expect(page.gaps?.map((g) => g.code)).toContain(code);
  });

  it('never guesses which overlapping writer was seen and never downgrades exact read sources', async () => {
    const log = [row(0, 'a'), row(1, 'a'), { ...row(2, 'x', ['a']), beganAt: 1, sawUntil: 2 }];
    for (const [extra, code] of [
      [{}, 'ambiguous'],
      [{ readSources: {} }, 'unsupported'],
    ] as const) {
      const graph = createCommitRecordGraph({ address, commitLog: log, ...extra } as RecordScope);
      const page = await graph.parents(graph.nodeId(address, target(2, 'x')), ctx());
      expect(page.edges).toEqual([]);
      expect(page.gaps?.map((g) => g.code)).toContain(code);
    }
  });
});
