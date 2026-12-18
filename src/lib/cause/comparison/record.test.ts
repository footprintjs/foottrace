import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { classifyEdge, createRecordGraph, explain, type RecordScope } from '../../../cause.js';
import type { StoredDecisionEvidence, StoredRule } from '../../run-evidence/kinds.js';

const address = { logRunId: 'order', drillPath: [] };
const context = { signal: new AbortController().signal };
const makeCondition = (key = 'queuedMs', op = 'gt', result = true) => ({
  key,
  op,
  result,
  threshold: 750,
  actualSummary: '805',
  redacted: false,
});
const filter = (ruleIndex: number, matched: boolean, key = 'queuedMs', op = 'gt'): StoredRule => ({
  type: 'filter',
  ruleIndex,
  matched,
  branch: 'option' + ruleIndex,
  conditions: [makeCondition(key, op, matched)],
});
const decide = (...rules: StoredRule[]) => ({
  rules,
  chosen: rules.find((r) => r.matched)?.branch ?? 'ok',
  default: 'ok',
});
function checkout(decision?: StoredDecisionEvidence, details = false, overrides: Partial<RecordScope> = {}) {
  const scope: RecordScope = {
    address,
    complete: true,
    commitLog: ['queue', 'check', 'result'].map((stage, idx) => ({
      idx,
      stage,
      stageId: stage,
      runtimeStageId: stage + '#' + idx,
      trace: idx === 1 ? [] : [{ path: idx ? 'late' : 'queuedMs', verb: 'set', readKeys: [] }],
      overwrite: idx === 1 ? {} : idx ? { late: true } : { queuedMs: 805 },
      updates: {},
      redactedPaths: [],
    })),
    controlDeps: { 'result#2': { deciderId: 'check#1' } },
    reads: { 'queue#0': [], 'check#1': ['queuedMs'], 'result#2': [] },
    attention: { 'queue#0': [{ kind: 'error', reason: 'BUSINESS_RULE_MATCHED', evidence: ['queue'] }] },
    ...(decision ? { decisionEvidence: { 'check#1': decision } } : {}),
    ...overrides,
  };
  const graph = createRecordGraph([scope], { includeComparisonValues: details });
  const id = (runtimeStageId: string, commitIdx: number, key?: string) =>
    graph.nodeId(address, { runtimeStageId, commitIdx, ...(key ? { key } : {}) });
  const writer = id('queue#0', 0, 'queuedMs'),
    check = id('check#1', 1),
    end = id('result#2', 2, 'late');
  return { graph, writer, check, end, parent: async () => (await graph.parents(check, context)).edges[0] };
}

describe('recorded filter comparisons', () => {
  it('follows control back through the checked input with explicit permission for the served values', async () => {
    const { graph, end, writer } = checkout(decide(filter(0, true)), true);
    const report = await explain(graph, end, { includeBackward: true });
    expect(report.backward?.edges.map(classifyEdge)).toEqual(['control', 'compared']);
    expect(report.backward?.edges[1].comparisons).toEqual([{ ...makeCondition(), ruleIndex: 0, conditionIndex: 0 }]);
    expect(report.candidateEvidence).toContainEqual({ nodeId: writer, support: 'compared' });
    expect((await graph.children(writer, context)).edges.map(classifyEdge)).toEqual(['compared']);
  });
  it('keeps old reads and records without an evaluated condition as reads', async () => {
    for (const decision of [
      undefined,
      decide(filter(0, true, 'unused')),
      decide(filter(0, false, 'queuedMs', 'gle')),
      decide({ ...filter(0, false), matchError: 'failed' }),
      decide({ type: 'function', ruleIndex: 0, inputs: [], branch: 'ok', matched: true }),
    ]) {
      const { graph, end, writer, parent } = checkout(decision);
      expect(classifyEdge(await parent())).toBe('read');
      expect((await explain(graph, end)).candidateEvidence).toContainEqual({ nodeId: writer, support: 'only-read' });
    }
  });
  it('does not put operands or outcomes in the default serialized result', async () => {
    const { graph, end } = checkout(decide(filter(0, true)));
    const report = await explain(graph, end, { includeBackward: true });
    expect(report.backward?.edges[1].comparisons).toEqual([
      { key: 'queuedMs', op: 'gt', ruleIndex: 0, conditionIndex: 0 },
    ]);
    expect(JSON.stringify(report)).not.toMatch(/805|750|actualSummary|threshold|"result":/);
  });
  it('retains both comparisons on one read and preserves masking', async () => {
    const { parent } = checkout(
      decide({
        type: 'filter',
        branch: 'ok',
        matched: true,
        ruleIndex: 0,
        conditions: [
          {
            ...makeCondition(),
            actualSummary: '[REDACTED]',
            redacted: true,
            threshold: '[REDACTED]',
            thresholdRedacted: true,
          },
          makeCondition('queuedMs', 'lt'),
        ],
      }),
      true,
    );
    expect((await parent()).comparisons).toMatchObject([
      { op: 'gt', actualSummary: '[REDACTED]', threshold: '[REDACTED]', redacted: true },
      { op: 'lt', conditionIndex: 1 },
    ]);
  });
  it('select checks every rule, decide stops at its first winner including earlier misses', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            key: fc.constantFrom('queuedMs', 'other'),
            op: fc.constantFrom('gt', 'eq', 'gle'),
            matched: fc.boolean(),
          }),
          { minLength: 1, maxLength: 9 },
        ),
        fc.boolean(),
        async (table, select) => {
          const rules = table.map((r, i) => filter(i, r.matched, r.key, r.op));
          const decision = select
            ? { rules, selected: rules.filter((r) => r.matched).map((r) => r.branch) }
            : decide(...rules);
          const winner = table.findIndex((r) => r.matched);
          const expected = table.flatMap((r, i) =>
            (select || winner < 0 || i <= winner) && r.key === 'queuedMs' && r.op !== 'gle' ? [i] : [],
          );
          const edge = await checkout(decision).parent();
          expect(edge.comparisons?.map((c) => c.ruleIndex) ?? []).toEqual(expected);
          expect(classifyEdge(edge)).toBe(expected.length ? 'compared' : 'read');
        },
      ),
      { numRuns: 120, seed: 805750 },
    );
  });
});

describe('conflicting or missing comparison evidence', () => {
  it('withholds crossed choices, absent executions and malformed rows without erasing the read', async () => {
    const one = decide(filter(0, true));
    const cases: Array<Record<string, StoredDecisionEvidence>> = [
      { 'check#1': { ...one, chosen: 'other' } },
      { 'check#1': { rules: one.rules, selected: [] } },
      { 'check#1': { rules: one.rules, selected: ['other'] } },
      { 'check#1': decide(filter(1, true)) },
      { 'other#8': one },
      {
        'check#1': {
          ...one,
          get rules(): never {
            throw Error('must not be called');
          },
        },
      },
    ];
    for (const decisionEvidence of cases) {
      const { parent, graph, end } = checkout(undefined, true, { decisionEvidence });
      expect(classifyEdge(await parent())).toBe('read');
      expect((await explain(graph, end)).gaps.map((g) => g.code)).toContain('invalid-data');
    }
  });
  it('never opts in through truthiness or an accessor', () => {
    expect(() => createRecordGraph([], { includeComparisonValues: 1 as never })).toThrow();
    let calls = 0;
    expect(() =>
      createRecordGraph([], {
        get includeComparisonValues() {
          calls++;
          return true;
        },
      }),
    ).toThrow();
    expect(calls).toBe(0);
  });
});

describe('the reader may not choose an occurrence or unmask a hole', () => {
  const evidence = decide(filter(0, true));
  const commit = (idx: number, path?: string) => ({
    idx,
    stage: 'check',
    stageId: 'check',
    runtimeStageId: 'check#1',
    trace: path ? [{ path, verb: 'set' }] : [],
    overwrite: path ? { [path]: 805 } : {},
    updates: {},
    redactedPaths: [],
  });
  const seed = {
    ...commit(0, 'queuedMs'),
    runtimeStageId: 'queue#0',
    stageId: 'queue',
    stage: 'queue',
    overwrite: { queuedMs: 20 },
  };
  it('does not claim a previous committed value was compared after a staged overwrite', async () => {
    const { parent } = checkout(evidence, false, { commitLog: [seed, commit(1, 'queuedMs')] });
    expect(classifyEdge(await parent())).toBe('read');
    const untouched = checkout(evidence, false, { commitLog: [seed, commit(1, 'other')] });
    expect(classifyEdge(await untouched.parent())).toBe('compared');
  });
  it('withholds repeated and phase-only identities', async () => {
    for (const commitLog of [
      [seed, commit(1), commit(2)],
      [seed, { ...commit(1), phase: 'repeat' }],
    ]) {
      const { parent } = checkout(evidence, false, { commitLog });
      expect((await parent())?.comparisons).toBeUndefined();
    }
  });
  it('respects explicit mask flags even if a file also supplied raw text', async () => {
    const { parent } = checkout(
      decide({
        type: 'filter',
        ruleIndex: 0,
        branch: 'late',
        matched: true,
        conditions: [{ ...makeCondition(), redacted: true, thresholdRedacted: true }],
      }),
      true,
    );
    expect((await parent()).comparisons?.[0]).toMatchObject({ actualSummary: '[REDACTED]', threshold: '[REDACTED]' });
  });
});
