import { describe, expect, it, vi } from 'vitest';
import { createRecordGraph, explain, type RecordScope } from '../../../cause.js';

const address = { logRunId: 'run', drillPath: [] };
function scope(oversized = true): RecordScope {
  return {
    address,
    complete: false,
    commitLog: ['source', 'answer'].map((path, idx) => ({
      stageId: path,
      runtimeStageId: path + '#' + idx,
      idx,
      trace: [{ path, verb: 'set', readKeys: idx ? ['source'] : [] }],
      redactedPaths: [],
      updates: {},
      overwrite: { [path]: oversized && idx === 0 ? Array(21_000).fill('unused') : 1 },
    })),
  };
}
const ctx = () => ({ signal: new AbortController().signal });
const key = { runtimeStageId: 'answer#1', commitIdx: 1, key: 'answer' };
const eager = createRecordGraph([]);
const target = eager.nodeId(address, key);
const source = eager.nodeId(address, { runtimeStageId: 'source#0', commitIdx: 0, key: 'source' });

describe('opt-in partial commit reads', () => {
  it('retains ordinary graph behavior and the default whole-scope refusal', async () => {
    const options = { includeBackward: true };
    for (const complete of [true, false]) {
      const input = {
        ...scope(false),
        complete,
        attention: {},
        controlDeps: {},
        reads: { 'source#0': [], 'answer#1': ['source'] },
      };
      const normal = await explain(createRecordGraph([input]), target, options);
      expect(await explain(createRecordGraph([input], { partialCommitReads: true }), target, options)).toEqual(normal);
    }
    const original = createRecordGraph([scope()]);
    await expect(original.openScope(address, ctx())).rejects.toMatchObject({ code: 'node-limit' });
    const graph = createRecordGraph([scope()], { partialCommitReads: true });
    expect(await graph.openScope(address, ctx())).toHaveLength(2);
    const answer = await explain(graph, target, options);
    expect(answer.backward?.edges).toEqual([
      { from: target, to: source, attribution: 'per-write', kind: 'data', evidence: ['commit:0'] },
    ]);
    expect(answer.backward?.gaps.map((g) => g.code)).toEqual(expect.arrayContaining(['not-collected', 'node-limit']));
    expect(answer.rootCause).toBeUndefined();
    expect(answer.confidence).toBe('incomplete');
    expect(answer.impact.confidence).toBe('incomplete');
  });

  it('refuses malformed whole records without admitting the partial path', async () => {
    const input = scope(false);
    const bad = { ...input, commitLog: [{ ...(input.commitLog[0] as object), updates: null }, input.commitLog[1]] };
    const graph = createRecordGraph([bad], { partialCommitReads: true });
    const answer = await explain(graph, target, { includeBackward: true });
    expect(answer.backward?.edges).toEqual([]);
    expect(answer.gaps.map((g) => g.code)).toContain('invalid-data');
  });

  it('does not downgrade attested, policy-bearing, ambiguous, mixed or unresolved coverage', async () => {
    const policy = vi.fn(() => true);
    const cases: [RecordScope[], boolean][] = [
      [[{ ...scope(), complete: true }], false],
      [[{ ...scope(), complete: undefined }], false],
      [[{ ...scope(), capture: {} }], false],
      [[{ ...scope(), initialState: {} }], false],
      [[{ ...scope(), sourceLinks: {} as never }], false],
      [[{ ...scope(), readSources: {} as never }], false],
      [[{ ...scope(), subflows: {} as never }], false],
      [[scope(), scope()], false],
      [[scope(), { ...scope(), address: { ...address, logRunId: 'other' } }], false],
      [[scope()], true],
    ];
    for (const [scopes, granted] of cases) {
      const graph = createRecordGraph(scopes, {
        partialCommitReads: true,
        ...(granted && { sourceLinkPolicy: policy }),
      });
      const result = await explain(graph, target, { includeBackward: true });
      expect(result.backward?.edges).toEqual([]);
      expect(result.rootCause).toBeUndefined();
      expect(result.confidence).toBe('incomplete');
    }
    expect(policy).not.toHaveBeenCalled();
  });

  it('accepts only a literal boolean and never invokes a configuration getter', () => {
    const getter = vi.fn(() => true);
    expect(() => createRecordGraph([scope()], { partialCommitReads: 'yes' as never })).toThrow();
    expect(() =>
      createRecordGraph([scope()], Object.defineProperty({}, 'partialCommitReads', { get: getter })),
    ).toThrow();
    expect(getter).not.toHaveBeenCalled();
  });

  it('keeps redacted coverage partial even when whole-scope admission stopped earlier', async () => {
    const input = scope();
    const guarded = {
      ...input,
      commitLog: [{ ...(input.commitLog[0] as object), redactedPaths: ['source'] }, input.commitLog[1]],
    };
    const graph = createRecordGraph([guarded], { partialCommitReads: true });
    const answer = await explain(graph, target, { includeBackward: true });
    expect(answer.backward?.edges).toEqual([]);
    expect(answer.gaps.map((g) => g.code)).toContain('redacted');
    expect(answer.rootCause).toBeUndefined();
  });
});
