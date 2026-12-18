import { describe, expect, it, vi } from 'vitest';
import { recordScopesFromSnapshot } from '../../../cause.js';

const address = { logRunId: 'run', drillPath: [] };
const check = 'check#1';
const branch = 'late#2';
const deps = { [branch]: { deciderId: check } };
const bundle = (runtimeStageId: string, idx: number) => ({ runtimeStageId, idx });
const executionTree = {
  runtimeStageId: check,
  stageReads: { queuedMs: 805 },
  children: [{ runtimeStageId: branch }],
};
const commitLog = [bundle(check, 0), bundle(branch, 1)];
const snapshot = (recorders: unknown, extra = {}) => ({
  runId: 'run',
  logAddress: address,
  commitLog,
  executionTree,
  recorders,
  ...extra,
});
function decision() {
  const condition = { key: 'queuedMs', op: 'gt', threshold: 750, actualSummary: '805', redacted: false, result: true };
  const rule = { type: 'filter', ruleIndex: 0, branch: 'late', matched: true, conditions: [condition] };
  return {
    deciderRuntimeStageId: check,
    chosen: 'Pause',
    evidence: { rules: [rule], chosen: 'late', default: 'within' },
  };
}
const recorder = (decisions: unknown = [decision()], controlDeps: unknown = deps) => ({
  id: 'custom-id',
  name: 'control-dependencies',
  data: { decisions, controlDeps },
});
const composite = (children: unknown) => ({ name: 'Composite', data: { children } });
const acknowledgement = { version: 1, runId: 'run', control: 'captured' };

describe('control-dependencies recorder in a saved native snapshot', () => {
  it('uses runtime occurrence and the served evidence, keeping display names separate from branch IDs', () => {
    const row = decision();
    const raw = snapshot([recorder([row])]);
    const projected = recordScopesFromSnapshot(raw);
    expect(projected).toEqual(recordScopesFromSnapshot(JSON.parse(JSON.stringify(raw))));
    row.evidence.rules[0].conditions[0].threshold = 1;
    expect(projected.gaps).toEqual([]);
    expect(projected.scopes[0].controlDeps).toEqual(deps);
    expect(projected.scopes[0].decisionEvidence).toEqual({ [check]: decision().evidence });
    expect(Object.isFrozen(projected.scopes[0].decisionEvidence?.[check].rules[0])).toBe(true);
  });

  it('preserves a plain decision as control alone and skips attempt stops', () => {
    const plain = { deciderRuntimeStageId: check, chosen: 'Pause' };
    const stop = { kind: 'attempt-stop', deciderRuntimeStageId: branch, chosen: 'stop', evidence: decision().evidence };
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot([recorder([plain, stop])]));
    expect(gaps).toEqual([]);
    expect(scopes[0].controlDeps).toEqual(deps);
    expect(scopes[0].decisionEvidence).toBeUndefined();
  });

  it('admits a select inside a Composite and a matching legacy map, including repeat commits', () => {
    const evidence = { rules: decision().evidence.rules, selected: ['late'] };
    const selection = { deciderRuntimeStageId: check, chosen: ['Pause'], evidence };
    const row = { ...recorder([selection]), capture: acknowledgement };
    const raw = snapshot([composite([{ name: 'opaque' }, row])], {
      controlDeps: deps,
      commitLog: [...commitLog, { ...bundle(branch, 2), phase: 'repeat' }],
    });
    const { scopes, gaps } = recordScopesFromSnapshot(raw);
    expect(gaps).toEqual([]);
    expect(scopes[0].decisionEvidence).toEqual({ [check]: evidence });
    expect(scopes[0].controlDeps).toEqual(deps);
  });

  it('does not inspect unrelated recorder data or infer control from it', () => {
    const get = vi.fn();
    const other = Object.defineProperty({ name: 'other' }, 'data', { get });
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot([other], { controlDeps: deps }));
    expect(get).not.toHaveBeenCalled();
    expect(gaps).toEqual([]);
    expect(scopes[0].controlDeps).toEqual(deps);
    expect(scopes[0].decisionEvidence).toBeUndefined();
  });

  it('retains an empty selection but does not assign it a branch', () => {
    const evidence = { selected: [], rules: [] };
    const selection = { deciderRuntimeStageId: check, chosen: [], evidence };
    const projected = recordScopesFromSnapshot(snapshot([recorder([selection], {})]));
    expect(projected.gaps).toEqual([]);
    expect(projected.scopes[0].decisionEvidence).toEqual({ [check]: evidence });
    expect(projected.scopes[0].controlDeps).toBeUndefined();
  });

  it('does not cross a mount on control alone', () => {
    const extra = { ...deps, 'mount/foreign#3': { deciderId: check } };
    const projected = recordScopesFromSnapshot(snapshot([recorder(undefined, extra)]));
    expect(projected.gaps).toContainEqual({ code: 'scope-boundary', address });
    expect(projected.scopes[0].controlDeps).toEqual(deps);
  });

  it('bounds composite nesting including a cycle', () => {
    const rows: unknown[] = [recorder()];
    rows.push(composite(rows));
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot([composite(rows.slice(1))]));
    expect(scopes[0].controlDeps).toBeUndefined();
    expect(gaps).toContainEqual({ code: 'ambiguous', address });

    const cycle: unknown[] = [];
    cycle.push(composite(cycle));
    expect(recordScopesFromSnapshot(snapshot(cycle)).gaps).toContainEqual({ code: 'depth-limit', address });
  });

  it.each([
    ['duplicate recorder', [recorder(), composite([recorder()])]],
    ['duplicate execution', [recorder([decision(), decision()])]],
    ['a missing decider', [recorder([])]],
    ['an attempt stop as decider', [recorder([{ ...decision(), kind: 'attempt-stop' }])]],
    ['empty selection as decider', [recorder([{ deciderRuntimeStageId: check, chosen: [] }])]],
    ['unrecognized record kind', [recorder([{ ...decision(), kind: 'other' }])]],
    ['unsupported coverage version', [{ ...recorder(), capture: { ...acknowledgement, version: 2 } }]],
    ['crossed capture', [{ ...recorder(), capture: { ...acknowledgement, runId: 'other' } }]],
    ['partial capture', [{ ...recorder(), capture: { ...acknowledgement, control: 'partial' } }]],
    ['malformed payload', [{ ...recorder(), data: null }]],
    ['malformed composite', [{ name: 'Composite', data: false }]],
    ['malformed decision', [recorder([null])]],
    ['malformed dependency', [recorder(undefined, { [branch]: null })]],
    ['malformed control', [recorder(undefined, null)]],
    ['invalid recorder', [null]],
    ['sparse recorder array', new Array(2)],
    ['oversize decisions', [recorder(new Array(100_001))]],
  ])('withholds ambiguous control and keeps value history for %s', (_, rows) => {
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot(rows));
    expect(scopes[0].commitLog).toEqual(commitLog);
    expect(scopes[0].controlDeps).toBeUndefined();
    expect(scopes[0].decisionEvidence).toBeUndefined();
    expect(gaps.length).toBeGreaterThan(0);
  });

  it.each([
    ['wrong run', { runId: 'other' }],
    ['conflicting map', { controlDeps: { [branch]: { deciderId: branch } } }],
    ['empty conflicting map', { controlDeps: {} }],
    ['missing commit', { commitLog: [commitLog[1]] }],
    ['duplicate original commit', { commitLog: [...commitLog, bundle(check, 2)] }],
    ['repeat before owner', { commitLog: [{ ...bundle(check, 0), phase: 'repeat' }, ...commitLog] }],
    ['later decider', { commitLog: [...commitLog].reverse() }],
  ])('refuses %s', (_, extra) => {
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot([recorder()], extra));
    expect(scopes[0].controlDeps).toBeUndefined();
    expect(scopes[0].decisionEvidence).toBeUndefined();
    expect(gaps.length).toBeGreaterThan(0);
  });

  it('never runs a getter in the comparison and keeps independent recorded control', () => {
    const row = decision();
    const get = vi.fn();
    Object.defineProperty(row.evidence.rules[0].conditions[0], 'actualSummary', { get });
    const { scopes, gaps } = recordScopesFromSnapshot(snapshot([recorder([row])]));
    expect(get).not.toHaveBeenCalled();
    expect(scopes[0].controlDeps).toEqual(deps);
    expect(scopes[0].decisionEvidence).toBeUndefined();
    expect(gaps).toContainEqual({ code: 'invalid-data', address });
  });

  it('projects a global recorder only into the owning mounted occurrence', () => {
    const parent = 'mount#0';
    const childAddress = { ...address, drillPath: [parent] };
    const treeContext = { logAddress: childAddress, stageContexts: executionTree, history: commitLog };
    const mounted = snapshot([recorder()], {
      executionTree: { runtimeStageId: parent, subflowId: 'mount' },
      commitLog: [bundle(parent, 0)],
      subflowResults: { [parent]: { treeContext } },
    });
    const { scopes } = recordScopesFromSnapshot(mounted);
    expect(scopes[0].decisionEvidence).toBeUndefined();
    expect(scopes[0].controlDeps).toBeUndefined();
    expect(scopes[1].decisionEvidence).toEqual({ [check]: decision().evidence });
    expect(scopes[1].controlDeps).toEqual(deps);

    const crossed = recordScopesFromSnapshot({
      ...mounted,
      commitLog: [bundle(parent, 0), ...commitLog],
    });
    expect(crossed.scopes.every((scope) => !scope.decisionEvidence && !scope.controlDeps)).toBe(true);

    // Reusing the same execution in both logs cannot make the comparison evidence for either.
    const ambiguous = recordScopesFromSnapshot({
      ...mounted,
      executionTree: { ...mounted.executionTree, next: executionTree },
      commitLog: [bundle(parent, 0), ...commitLog],
    });
    expect(ambiguous.scopes.every((scope) => !scope.decisionEvidence && !scope.controlDeps)).toBe(true);
    expect(ambiguous.gaps.map((gap) => gap.code)).toContain('ambiguous');
  });
});
