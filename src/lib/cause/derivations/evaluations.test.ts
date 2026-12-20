import { describe, expect, it } from 'vitest';
import { createRecordGraph, recordEvaluations, type RecordScope } from '../../../cause.js';

const address = { logRunId: 'repeat', drillPath: [] };
function saved() {
  const stages = ['busy#0', 'delay#1', 'initial#2', 'repeat#3', 'read#4'];
  const input = (key: string, ordinal: number) => ({ key, ordinal, segment: 1 });
  const repeat = {
    path: 'wait',
    readKeys: ['latency', 'limit'],
    result: true,
    derivation: { version: 1, op: 'gte', left: input('latency', 1), right: input('limit', 2), outcome: 'evaluated' },
  };
  const values: Record<string, unknown>[] = [{ latency: 805 }, { limit: 750 }, { wait: true }, {}, {}];
  const commitLog = stages.map((runtimeStageId, idx) => ({
    idx,
    runtimeStageId,
    stageId: runtimeStageId.split('#')[0],
    stage: runtimeStageId,
    trace: Object.keys(values[idx]).map((path) => ({ path, verb: 'set', readKeys: [] })),
    overwrite: values[idx],
    updates: {},
    redactedPaths: [] as string[],
    unchangedSets: (idx === 3 ? [repeat] : []) as unknown,
  }));
  const occurrences = ['latency', 'limit', 'wait'].map((key, i) => {
    const runtimeStageId = stages[i < 2 ? 3 : 4];
    return {
      key,
      stateAddress: [],
      ordinal: i + 1,
      runtimeStageId,
      attemptId: runtimeStageId + '@1',
      attemptStatus: 'known',
      frame: i < 2 ? 1 : 2,
      disposition: 'released',
      source: { kind: 'committed', commitIdx: i },
    };
  });
  const readSources = {
    record: {
      version: 1,
      address,
      segment: 1,
      status: 'captured',
      occurrences,
      gaps: [] as unknown[],
      limits: { maxOccurrences: 32, maxPerExecution: 32, maxBytes: 16384, maxOrigins: 32, maxStaging: 32 },
    },
    executions: stages
      .slice(3)
      .map((runtimeStageId) => ({ runtimeStageId, stateAddress: [], attemptIds: [runtimeStageId + '@1'] })),
  };
  const scope = { address, commitLog, readSources, initialState: {} } as unknown as RecordScope;
  const graph = createRecordGraph([scope]);
  const id = (commitIdx: number, key?: string) =>
    graph.nodeId(address, { runtimeStageId: stages[commitIdx], commitIdx, key });
  return { scope, id, commitLog, repeat, occurrences, readSources };
}

function nested() {
  const fixture = saved();
  const { repeat, commitLog, occurrences, readSources } = fixture;
  const at = (k: string) => 'ns\u001f' + k;
  for (const entry of [...occurrences, ...readSources.executions]) Object.assign(entry, { stateAddress: ['ns'] });
  for (const bundle of commitLog.slice(0, 3)) {
    bundle.overwrite = { ns: bundle.overwrite };
    bundle.trace[0].path = at(bundle.trace[0].path);
  }
  repeat.path = at('wait');
  repeat.derivation.left.key = at('latency');
  repeat.derivation.right.key = at('limit');
  repeat.readKeys = repeat.readKeys.map(at);
  return { ...fixture, at };
}

describe('evaluation observations are separate from state changes', () => {
  it('binds the later evaluation to its exact two inputs and original unchanged read', async () => {
    const { scope, id } = saved();
    const query = recordEvaluations(JSON.parse(JSON.stringify(scope)));
    const expected = query.latest('wait');
    expect(expected).toMatchObject({
      status: 'evaluated',
      stateEffect: 'unchanged',
      commitIdx: 3,
      attemptId: 'repeat#3@1',
      op: 'gte',
      inputs: [
        { operand: 'left', key: 'latency', nodeId: id(0, 'latency') },
        { operand: 'right', key: 'limit', nodeId: id(1, 'limit') },
      ],
    });
    expect(JSON.stringify(expected)).not.toMatch(/805|750|threshold|result|value/);
    expect(query.beforeRead(id(4), id(2, 'wait'))).toEqual(expected);
    expect(query.beforeRead(id(3), id(2, 'wait')).status).toBe('unknown');
    expect(query.beforeRead(id(4), id(1, 'wait')).status).toBe('unknown');
    const got = await createRecordGraph([scope]).parents(id(4), { signal: new AbortController().signal });
    expect(got.edges.map((e) => e.nodeId)).toEqual([id(2, 'wait')]);
  });
  it('never uses a later ordinary overwrite to explain an earlier decision', () => {
    const { scope, id, commitLog } = saved();
    commitLog.push({
      ...commitLog[4],
      idx: 5,
      runtimeStageId: 'later#5',
      unchangedSets: [{ path: 'wait', readKeys: [] }],
    });
    const q = recordEvaluations(scope);
    expect(q.latest('wait').status).toBe('unknown');
    expect(q.beforeRead(id(4), id(2, 'wait')).status).toBe('evaluated');
  });
  it.each([
    'gap',
    'disabled',
    'duplicate',
    'crossed',
    'plain',
    'masked',
    'tampered',
    'wrong-writer',
    'rejected',
    'overlap',
    'partial',
    'mixed',
    'missing',
    'invalid-key',
    'unknown-op',
    'wrong-read',
    'bad-index',
    'interleaving',
    'unrelated',
  ] as const)('withholds %s', (mode) => {
    const { scope, commitLog: log, repeat, occurrences: reads, readSources } = saved();
    switch (mode) {
      case 'gap':
        log[3].unchangedSets = null;
        break;
      case 'disabled':
        for (const b of log) Reflect.deleteProperty(b, 'unchangedSets');
        break;
      case 'duplicate':
        log[3].unchangedSets = [repeat, repeat];
        break;
      case 'crossed':
        repeat.derivation.right.ordinal = 1;
        break;
      case 'plain':
        log[3].unchangedSets = [{ path: 'wait', readKeys: [] }];
        break;
      case 'masked':
        log[4].redactedPaths = ['limit'];
        break;
      case 'tampered':
        repeat.result = false;
        break;
      case 'wrong-writer':
        reads[0].source.commitIdx = 1;
        break;
      case 'rejected':
        reads[1].disposition = 'discarded';
        break;
      case 'overlap':
        log[3].trace.push({ path: 'wait', verb: 'set', readKeys: [] });
        break;
      case 'partial':
        readSources.record.status = 'partial';
        readSources.record.gaps.push({ reason: 'capture-failed' });
        break;
      case 'mixed':
        Reflect.deleteProperty(log[4], 'unchangedSets');
        break;
      case 'missing':
        repeat.readKeys.pop();
        break;
      case 'invalid-key':
        repeat.path = 'other';
        break;
      case 'unknown-op':
        repeat.derivation.op = 'gle';
        break;
      case 'wrong-read':
        reads[1].runtimeStageId = 'read#4';
        break;
      case 'bad-index':
        log[3].idx = 42;
        break;
      case 'interleaving':
        Object.assign(log[3], { beganAt: 1 });
        break;
      case 'unrelated':
        log[2].overwrite.wait = false;
        break;
    }
    expect(recordEvaluations(scope).latest('wait').status).toBe('unknown');
  });
  it.each(['updates', 'overwrite'] as const)(
    'refuses a change smuggled into the %s patch of an unchanged evaluation',
    (field) => {
      const { scope, id, commitLog } = saved();
      commitLog[3][field] = { wait: false };
      const query = recordEvaluations(scope);
      expect(query.latest('wait').status).toBe('unknown');
      expect(query.beforeRead(id(4), id(2, 'wait')).status).toBe('unknown');
    },
  );
  it('requires a genuinely different answer for a changed computation', () => {
    const { scope, repeat, commitLog } = saved();
    Object.assign(commitLog[3], {
      unchangedSets: [],
      overwrite: { wait: true },
      trace: [{ path: 'wait', verb: 'set', readKeys: repeat.readKeys, derivation: repeat.derivation }],
    });
    expect(recordEvaluations(scope).latest('wait').status).toBe('unknown');
    commitLog[2].overwrite.wait = false;
    expect(recordEvaluations(scope).latest('wait')).toMatchObject({ status: 'evaluated', stateEffect: 'changed' });
  });
  it('does not assign a stage read to a continuation', () => {
    const { scope, id, commitLog } = saved();
    Object.assign(commitLog[4], { phase: 'exit' });
    expect(recordEvaluations(scope).beforeRead(id(4), id(2, 'wait')).status).toBe('unknown');
  });
  describe.each(['replace', 'delete', 'sibling'])('%s before the comparison', (operation) => {
    function fromBase() {
      const f = nested();
      const sibling = operation === 'sibling';
      const remove = operation === 'delete';
      Object.assign(f.commitLog[0], {
        trace: [{ path: sibling ? f.at('other') : 'ns', verb: remove ? 'delete' : 'set', readKeys: [] }],
        overwrite: remove ? {} : { ns: { other: 1 } },
      });
      return { ...f, status: sibling ? 'evaluated' : 'unknown' };
    }
    it('requires the initial output to survive until an equal assignment', () => {
      const { scope, commitLog, occurrences, at, status } = fromBase();
      Object.assign(scope, { initialState: { ns: { wait: true } } });
      for (const [i, key] of ['latency', 'limit'].entries()) {
        commitLog[i + 1].trace[0].path = at(key);
        commitLog[i + 1].overwrite = { ns: { [key]: i ? 750 : 805 } };
        occurrences[i].source.commitIdx = i + 1;
      }
      occurrences.pop();
      expect(recordEvaluations(JSON.parse(JSON.stringify(scope))).latest(at('wait')).status).toBe(status);
    });
    it.each([true, false])('requires both inputs to survive (changed = %s)', (changed) => {
      const { scope, commitLog, repeat, occurrences, id, at, status } = fromBase();
      Object.assign(scope, { initialState: { ns: { latency: 805 } } });
      Object.assign(occurrences[0], { source: { kind: 'base', base: 1 } });
      const writer = changed ? 3 : 2;
      if (changed) {
        commitLog[2].overwrite = { ns: { wait: false } };
        Object.assign(commitLog[3], {
          trace: [{ path: repeat.path, verb: 'set', readKeys: repeat.readKeys, derivation: repeat.derivation }],
          overwrite: { ns: { wait: true } },
          unchangedSets: [],
        });
        occurrences[2].source.commitIdx = writer;
      }
      const reader = recordEvaluations(JSON.parse(JSON.stringify(scope)));
      const evidence = ['commit:' + writer, 'read:3', 'read#4@1'];
      expect(reader.latest(at('wait')).status).toBe(status);
      expect(reader.beforeRead(id(4), id(writer, at('wait')), evidence).status).toBe(status);
    });
  });
  it('a matching ancestor assignment masks a nested evaluation but a sibling does not', () => {
    const { scope, commitLog, at } = nested();
    commitLog[4].unchangedSets = [{ path: at('other'), readKeys: [] }];
    expect(recordEvaluations(scope).latest(at('wait')).status).toBe('evaluated');
    commitLog[4].unchangedSets = [{ path: 'ns', readKeys: [] }];
    expect(recordEvaluations(scope).latest(at('wait')).status).toBe('unknown');
    Object.assign(commitLog[4], {
      unchangedSets: [],
      trace: [{ path: at('other'), verb: 'set', readKeys: [] }],
      overwrite: { ns: { other: 1 } },
    });
    expect(recordEvaluations(scope).latest(at('wait')).status).toBe('evaluated');
    // A changed object can carry the previous boolean without computing it.
    Object.assign(commitLog[4], {
      trace: [{ path: 'ns', verb: 'set', readKeys: [] }],
      overwrite: { ns: { latency: 805, limit: 750, wait: true, other: 1 } },
    });
    expect(recordEvaluations(scope).latest(at('wait')).status).toBe('unknown');
  });
  it('does not accept an earlier set when a merge supersedes it', () => {
    const { scope, commitLog } = saved();
    Object.assign(commitLog[2], { updates: { wait: false } });
    commitLog[2].trace.push({ path: 'wait', verb: 'merge', readKeys: [] });
    expect(recordEvaluations(scope).latest('wait').status).toBe('unknown');
  });
  it('selects the winning stage read by its own reference and refuses discarded, mixed and unspecified ones', () => {
    const { scope, id, readSources, occurrences } = saved();
    const first = occurrences[2];
    first.disposition = 'discarded';
    occurrences.push({ ...first, frame: 3, ordinal: 4, attemptId: 'read#4@2', disposition: 'released' });
    readSources.executions[1].attemptIds.push('read#4@2');
    const query = recordEvaluations(scope);
    const at = (refs?: string[]) => query.beforeRead(id(4), id(2, 'wait'), refs).status;
    expect(at()).toBe('unknown');
    expect(at(['read:3', 'read#4@1'])).toBe('unknown');
    expect(at(['read:3', 'read:4'])).toBe('unknown');
    expect(at(['commit:2', 'read:4', 'read#4@2'])).toBe('evaluated');
    expect(at(['commit:2', 'read:4', 'read#4@1'])).toBe('unknown');
    expect(at(['read:999'])).toBe('unknown');
    expect(at([])).toBe('unknown');
    expect(Object.isFrozen(query.beforeRead(id(4), id(2, 'wait')))).toBe(true);
  });
  it('never executes input accessors and preserves its bounded detached result', () => {
    const { scope, repeat } = saved();
    const q = recordEvaluations(scope);
    let hits = 0;
    Object.defineProperty(repeat, 'result', {
      get() {
        hits++;
        return true;
      },
    });
    expect(recordEvaluations(scope).latest('wait').status).toBe('unknown');
    expect(hits).toBe(0);
    expect(q.latest('wait').status).toBe('evaluated');
    expect(recordEvaluations(scope, { maxFields: 1 }).latest('wait').status).toBe('unknown');
  });
});
