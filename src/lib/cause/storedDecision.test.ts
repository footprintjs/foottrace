import { describe, expect, it } from 'vitest';
import { evidenceStore } from '../../../test/helpers/evidenceFixture.js';
import { createStoredRecordGraph, explain, type StoredRecordScope } from '../../cause.js';
import type { RunDecisionNote } from '../../write.js';

const address = { logRunId: 'checkout', drillPath: [] };
const log = [address.logRunId];
const condition = { key: 'queuedMs', op: 'gt', actualSummary: '805', threshold: 750, result: true, redacted: false };
const rules = [{ type: 'filter' as const, ruleIndex: 0, branch: 'late', matched: true, conditions: [condition] }];
const decision: RunDecisionNote = {
  id: 'check#1',
  by: 'decide',
  chosen: 'Pause',
  evidence: { rules, chosen: 'late', default: 'on-time' },
};

// Write and reopen a file through the native writer. Both the decision and its child read the same key.
function saved(...notes: RunDecisionNote[]) {
  const store = evidenceStore();
  store.commit(log, 'measure#0', {}, { trace: [{ path: 'queuedMs', verb: 'set' }], overwrite: { queuedMs: 805 } });
  store.commit(log, 'check#1', { parent: 'measure#0', reads: ['queuedMs'] });
  for (const note of notes) store.note(log, 'run.decision', note);
  store.commit(log, 'late#2', { parent: 'check#1', reads: ['queuedMs'] });
  store.close(log);
  return store.entries();
}

async function walk(file: StoredRecordScope, includeComparisonValues = false) {
  const graph = createStoredRecordGraph({ loadLog: () => file }, { includeComparisonValues });
  const id = graph.nodeId(address, { runtimeStageId: 'late#2', commitIdx: 2 });
  const check = graph.nodeId(address, { runtimeStageId: 'check#1', commitIdx: 1 });
  const { backward } = await explain(graph, id, { includeBackward: true });
  const edges = backward!.edges;
  return {
    edges,
    gaps: backward!.gaps,
    decisionRead: edges.find((edge) => edge.from === check && edge.kind === 'data'),
    childRead: edges.find((edge) => edge.from === id && edge.kind === 'data'),
    control: edges.find((edge) => edge.to === check && edge.kind === 'control'),
  };
}

describe('the decision evidence owned by a stored log', () => {
  it.each<RunDecisionNote>([
    decision,
    { id: 'check#1', by: 'select', chosen: ['Pause'], total: 2, evidence: { rules, selected: ['late'] } },
  ])('joins only the $by execution and keeps operands opt-in', async (note) => {
    const file = { entries: saved(note) };
    const { edges, decisionRead, childRead, control } = await walk(file);
    expect(control).toMatchObject({ attribution: 'recorded-control' });
    expect(control).not.toHaveProperty('comparisons');
    expect(childRead).toMatchObject({ attribution: 'stage' });
    expect(childRead).not.toHaveProperty('comparisons');
    expect(decisionRead?.comparisons).toMatchObject([{ key: 'queuedMs', op: 'gt', ruleIndex: 0, conditionIndex: 0 }]);
    expect(JSON.stringify(edges)).not.toMatch(/805|750|actualSummary|threshold|result/);
    const detailed = await walk(file, true);
    expect(detailed.decisionRead?.comparisons).toMatchObject([{ actualSummary: '805', threshold: 750, result: true }]);
  });

  it('does not attach the first decision when another row contests the same execution', async () => {
    const entries = saved(decision, { id: 'check#1', by: 'plain', chosen: 'Other' });
    const { decisionRead } = await walk({ entries });
    expect(decisionRead).toMatchObject({ attribution: 'stage' });
    expect(decisionRead).not.toHaveProperty('comparisons');
  });

  it('keeps a read but withholds a comparison from an unfinished file', async () => {
    const entries = saved(decision).filter((entry) => entry.kind !== 'closed');
    const { decisionRead } = await walk({ entries });
    expect(decisionRead).toMatchObject({ attribution: 'stage' });
    expect(decisionRead).not.toHaveProperty('comparisons');
  });

  it('refuses a note from another checkout even if the execution ID is the same', async () => {
    const entries = saved(decision).map((entry) =>
      entry.kind === 'note' ? { ...entry, address: { ...address, logRunId: 'another' } } : entry,
    );
    const { edges, gaps } = await walk({ entries });
    expect(edges).toEqual([]);
    expect(gaps.map((gap) => gap.code)).toContain('invalid-data');
  });

  it('retains the file comparison when only the attention map is replaced', async () => {
    const { decisionRead } = await walk({ entries: saved(decision), attention: {} });
    expect(decisionRead?.comparisons).toMatchObject([{ key: 'queuedMs', op: 'gt' }]);
  });

  it('never combines the file decision with host-supplied reads or branch links', async () => {
    const entries = saved(decision);
    const reads = { 'measure#0': [], 'check#1': ['queuedMs'], 'late#2': ['queuedMs'] };
    const controlDeps = { 'late#2': { deciderId: 'check#1' } };
    for (const override of [{ reads }, { controlDeps }]) {
      const { decisionRead } = await walk({ entries, ...override });
      expect(decisionRead).toMatchObject({ attribution: 'stage' });
      expect(decisionRead).not.toHaveProperty('comparisons');
    }
  });
});
