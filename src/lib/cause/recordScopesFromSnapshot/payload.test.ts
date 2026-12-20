import { expect, it, vi } from 'vitest';
import { createRecordGraph, recordEvaluations, recordScopesFromSnapshot } from '../../../cause.js';
import { findLastWriterWithBasis, isCommitBundle } from '../../../index.js';

const address = { logRunId: 'run', drillPath: [] };
const query = { signal: new AbortController().signal };
const wider = { maxFields: 250_000 };
const smaller = { maxFields: 100_000 };
const nodeLimit = { scopes: [], gaps: [{ code: 'node-limit' }] };

function recording(samples: number[]) {
  const bundle = {
    stageId: 'compute',
    runtimeStageId: 'compute#1',
    idx: 0,
    trace: [{ path: 'total', verb: 'set' }],
    overwrite: { total: 20, samples },
    updates: {},
    redactedPaths: [],
  };
  return { logAddress: address, executionTree: { runtimeStageId: 'compute#1' }, commitLog: [bundle] };
}

it.each([40_000, 52_000, 64_000])('preserves the entire %i-element operand and its unrelated writer', async (size) => {
  const samples = Array.from({ length: size }, (_, i) => i);
  const snapshot = recording(samples);
  const { scopes, gaps } = recordScopesFromSnapshot(snapshot, wider);
  expect(gaps).toEqual([]);
  const log = scopes[0].commitLog.filter(isCommitBundle);
  expect(log[0].overwrite.samples).toEqual(samples);
  expect(log[0].overwrite.samples).not.toBe(samples);
  expect(findLastWriterWithBasis(log, 'total', log.length)?.writer?.runtimeStageId).toBe('compute#1');
  await expect(createRecordGraph(scopes, wider).openScope(address, query)).resolves.toHaveLength(1);
  const ordinary = recordScopesFromSnapshot(snapshot);
  expect(ordinary.scopes.length).toBe(size === 40_000 ? 1 : 0);
  if (size > 40_000) {
    expect(recordScopesFromSnapshot(snapshot, smaller)).toEqual(nodeLimit);
    await expect(createRecordGraph(scopes, smaller).openScope(address, query)).rejects.toMatchObject({
      code: 'node-limit',
    });
  }
});

it('shares one default budget between initial state and commit operands when maxFields is omitted', () => {
  const snapshot = (samples: number, seed: number) => ({
    ...recording(Array(samples).fill(1)),
    initialState: { seed: Array(seed).fill(0) },
  });
  expect(recordScopesFromSnapshot(snapshot(30_000, 0)).scopes).toHaveLength(1);
  expect(recordScopesFromSnapshot(snapshot(0, 25_000)).scopes).toHaveLength(1);
  const combined = snapshot(30_000, 25_000);
  const ordinary = recordScopesFromSnapshot(combined);
  expect(ordinary.scopes.length).toBe(0);
  expect(ordinary.gaps).toEqual(nodeLimit.gaps);
  expect(recordScopesFromSnapshot(combined, wider).scopes).toHaveLength(1);
});

it('admits sparse capacity and populated elements independently at each reader', async () => {
  const sparse = new Array<number>(64_000);
  sparse[42] = 9;
  const { scopes } = recordScopesFromSnapshot(recording(sparse), smaller);
  const saved = scopes[0].commitLog.filter(isCommitBundle)[0].overwrite.samples as number[];
  expect(saved.length).toBe(sparse.length);
  expect(Object.keys(saved)).toEqual(['42']);
  await expect(createRecordGraph(scopes, smaller).openScope(address, query)).resolves.toHaveLength(1);
  saved.fill(42);
  await expect(createRecordGraph(scopes, smaller).openScope(address, query)).rejects.toMatchObject({
    code: 'node-limit',
  });
  const standalone = { address, commitLog: recording(saved).commitLog };
  await expect(createRecordGraph([standalone], smaller).openScope(address, query)).rejects.toMatchObject({
    code: 'node-limit',
  });
  expect(recordScopesFromSnapshot(recording(new Array(120_000)), smaller)).toEqual(nodeLimit);
});

it('shares the operand allowance across scopes and keeps other commit data on the discovery budget', () => {
  const root = recording(Array(40_000).fill(1));
  const nested = {
    ...root,
    executionTree: { ...root.executionTree, children: [{ runtimeStageId: 'branch#1', subflowId: 'child' }] },
    subflowResults: {
      'branch#1': {
        treeContext: {
          logAddress: { ...address, drillPath: ['branch#1'] },
          history: recording(Array(40_000).fill(2)).commitLog,
          stageContexts: root.executionTree,
        },
      },
    },
  };
  expect(recordScopesFromSnapshot(nested, wider).scopes).toHaveLength(2);
  expect(recordScopesFromSnapshot(nested, smaller)).toEqual(nodeLimit);
  const oversizedMetadata = { ...root, commitLog: [{ ...root.commitLog[0], metadata: Array(52_000).fill(1) }] };
  expect(recordScopesFromSnapshot(oversizedMetadata, wider)).toEqual(nodeLimit);
});

it('enforces the graph configuration bounds and reads maxFields as data', () => {
  const input = recording([]);
  const getter = vi.fn(() => 250_000);
  for (const options of [
    { maxFields: 0 },
    { maxFields: 1_000_001 },
    { maxFields: 1.5 },
    Object.defineProperty({}, 'maxFields', { get: getter }),
  ]) {
    expect(() => recordScopesFromSnapshot(input, options)).toThrow(TypeError);
    expect(() => createRecordGraph([], options)).toThrow(TypeError);
  }
  expect(getter).not.toHaveBeenCalled();
});

it.each(['field', 'row', 'oversized', 'malformed', 'cycle'])(
  'isolates an invalid evaluation channel (%s) from saved state',
  async (kind) => {
    const input = recording([]);
    const original = input.commitLog[0];
    const read = vi.fn(() => []);
    const row = { path: 'same', readKeys: [] };
    const rows: unknown[] = [row];
    if (kind === 'row') Object.defineProperty(row, 'readKeys', { enumerable: true, get: read });
    if (kind === 'oversized') rows.length = 100_001;
    if (kind === 'malformed') rows.push({ path: 'another', readKeys: [], result: true });
    if (kind === 'cycle') rows.push(rows);
    Object.defineProperty(
      original,
      'unchangedSets',
      kind === 'field' ? { enumerable: true, get: read } : { enumerable: true, value: rows },
    );
    const { scopes, gaps } = recordScopesFromSnapshot(input);
    expect(read).not.toHaveBeenCalled();
    expect(scopes).toHaveLength(1);
    expect(gaps).toEqual([]);
    const scope = scopes[0];
    expect(scope.commitLog[0]).not.toHaveProperty('unchangedSets');
    expect(recordEvaluations(scope).latest('same').status).toBe('unknown');
    expect(findLastWriterWithBasis(scope.commitLog.filter(isCommitBundle), 'total', 1)?.writer?.runtimeStageId).toBe(
      'compute#1',
    );
    await expect(createRecordGraph(scopes).openScope(address, query)).resolves.toHaveLength(1);
  },
);

it('copies valid equal assignments without spending the ordinary payload allowance', () => {
  // A single shared 100,000-unit allowance would discard this scope.
  const input = { ...recording(Array(48_000).fill(42)), runId: 'run' };
  const rows = Array.from({ length: 1000 }, (_, i) => ({ path: 'same' + i, readKeys: [] as string[] }));
  Object.assign(input.commitLog[0], { unchangedSets: rows });
  const projected = recordScopesFromSnapshot(input);
  rows[0].path = 'edited';
  expect(projected.gaps).toEqual([]);
  expect(projected.scopes[0].commitLog[0]).toHaveProperty('unchangedSets.length', 1000);
  expect(projected.scopes[0].commitLog[0]).toHaveProperty('unchangedSets.0.path', 'same0');
});
