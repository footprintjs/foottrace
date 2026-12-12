import { describe, expect, it } from 'vitest';
import { createRecordGraph, explain, type RecordScope } from '../../cause.js';

const address = { logRunId: 'run', drillPath: ['cart#0'] };
const ctx = { signal: new AbortController().signal };
const total = { runtimeStageId: 'total#1', commitIdx: 1, key: 'total' };
const commitLog = ['price', 'total'].map((key, idx) => ({
  idx,
  stage: key,
  stageId: key,
  runtimeStageId: key + '#' + idx,
  trace: [{ path: key, verb: 'set', readKeys: idx ? ['price'] : [] }],
  redactedPaths: [],
  overwrite: { [key]: idx ? 120 : 100 },
  updates: {},
}));

function marked(id: string): RecordScope {
  return {
    address: { ...address, drillPath: [...address.drillPath] },
    commitLog,
    attention: { [id]: [{ kind: 'error', reason: 'BUSINESS_RULE_MATCHED', evidence: ['rule:check'] }] },
    controlDeps: {},
    complete: true,
  };
}

describe('one in-memory record per requested address', () => {
  const price = marked('price#0');
  const charge = marked('total#1');

  it.each([
    [price, charge],
    [charge, price],
    [price, price],
  ])('withholds cause and impact for duplicate addresses (case %#)', async (first, second) => {
    const g = createRecordGraph([first, second]);
    const id = g.nodeId(address, total);
    const result = await explain(g, id, { includeBackward: true });
    expect(result.rootCause).toBeUndefined();
    expect(result.path).toEqual([]);
    expect(result.attention).toEqual([]);
    expect(result.backward).toMatchObject({ confidence: 'incomplete', edges: [] });
    expect(result.impact).toMatchObject({ confidence: 'incomplete', nodes: [], edges: [] });
    expect(result.gaps.map((gap) => gap.code)).toContain('invalid-data');
    await expect(g.openScope(address, ctx)).rejects.toMatchObject({ code: 'invalid-data' });
  });

  it('keeps other runs and drill paths independent without opening their payloads', async () => {
    const otherRun = { ...address, logRunId: 'another' };
    const sibling = { ...address, drillPath: ['cart#1'] };
    let reads = 0;
    const unrelated = Object.defineProperty({ ...charge, address: otherRun }, 'commitLog', {
      get() {
        reads++;
        throw new Error('unrequested log');
      },
    });
    const g = createRecordGraph([unrelated, price, { ...charge, address: sibling }, unrelated]);
    const seed = g.nodeId(address, { runtimeStageId: 'price#0', commitIdx: 0, key: 'price' });
    const end = g.nodeId(address, total);
    expect(await explain(g, end)).toMatchObject({ confidence: 'complete', rootCause: seed, path: [end, seed] });
    expect((await explain(g, seed)).impact.nodes).toEqual([end]);
    const other = g.nodeId(sibling, total);
    expect((await explain(g, other)).rootCause).toBe(other);
    expect(reads).toBe(0);
  });
});
