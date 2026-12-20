import { describe, expect, it } from 'vitest';
import {
  classifyEdge,
  createRecordGraph,
  createStoredRecordGraph,
  explain,
  type RecordScope,
  recordScopesFromSnapshot,
} from '../../../../src/cause.js';

const address = { logRunId: 'checkout', drillPath: [] };
const ctx = { signal: new AbortController().signal };
function fixture() {
  const operand = (key: string, ordinal: number, value: number) => ({ key, ordinal, value, segment: 1 });
  const row = {
    version: 1,
    op: 'gt',
    left: operand('queuedMs', 1, 805),
    right: operand('waitLimitMs', 2, 750),
    outcome: 'evaluated',
  };
  const ids = ['observe#0', 'policy#1', 'compare#2'];
  const log = ['queuedMs', 'waitLimitMs', 'timedOut'].map((path, idx) => ({
    idx,
    stageId: ids[idx].split('#')[0],
    stage: ids[idx],
    runtimeStageId: ids[idx],
    trace: [
      {
        path,
        verb: 'set',
        readKeys: idx === 2 ? ['queuedMs', 'waitLimitMs'] : [],
        ...(idx === 2 ? { derivation: row } : {}),
      },
    ],
    overwrite: { [path]: [805, 750, true][idx] as unknown },
    updates: {},
    redactedPaths: [] as string[],
  }));
  const occurrences = ['queuedMs', 'waitLimitMs'].map((key, i) => ({
    ordinal: i + 1,
    key,
    runtimeStageId: ids[2],
    stateAddress: [],
    attemptId: 'compare#2@1',
    attemptStatus: 'known',
    frame: 1,
    disposition: 'released',
    source: { kind: 'committed', commitIdx: i },
  }));
  const sources = {
    record: {
      version: 1,
      address,
      segment: 1,
      status: 'captured',
      occurrences,
      gaps: [],
      limits: { maxOccurrences: 32, maxPerExecution: 32, maxBytes: 16384, maxOrigins: 32, maxStaging: 32 },
    },
    executions: [{ runtimeStageId: ids[2], stateAddress: [], attemptIds: ['compare#2@1'] }],
  };
  const scope = {
    address,
    commitLog: log,
    initialState: {},
    reads: { 'observe#0': [], 'policy#1': [], 'compare#2': ['queuedMs', 'waitLimitMs'] },
    attention: {},
    controlDeps: {},
    complete: true,
    readSources: sources,
  };
  const open = (details = false) => {
    const graph = createRecordGraph([JSON.parse(JSON.stringify(scope)) as RecordScope], {
      includeComparisonValues: details,
    });
    const keys = log.map((_, commitIdx) =>
      graph.nodeId(address, { runtimeStageId: ids[commitIdx], commitIdx, key: log[commitIdx].trace[0].path }),
    );
    return { graph, keys };
  };
  return { scope, log, row, sources, occurrences, open };
}

describe('recorded computations', () => {
  it('reopens one output through its rule to both exact source writes in both directions', async () => {
    const { graph, keys } = fixture().open();
    const parent = await graph.parents(keys[2], ctx);
    expect(parent.edges.map(classifyEdge)).toEqual(['derived']);
    const rule = parent.edges[0].nodeId;
    const inputs = await graph.parents(rule, ctx);
    expect(inputs.edges.map(classifyEdge)).toEqual(['compared', 'compared']);
    expect(inputs.edges.map((e) => e.nodeId)).toEqual(keys.slice(0, 2));
    expect(inputs.edges.map((e) => e.comparisons?.[0].operand)).toEqual(['left', 'right']);
    expect(JSON.stringify(inputs)).not.toMatch(/805|750|threshold|actualSummary/);
    for (const id of keys.slice(0, 2)) {
      const impact = await graph.children(id, ctx);
      expect(impact.edges.map((e) => e.nodeId)).toEqual([rule]);
      expect(impact.edges.map(classifyEdge)).toEqual(['compared']);
    }
    expect((await graph.children(rule, ctx)).edges.map((e) => e.nodeId)).toEqual([keys[2]]);
    const result = await explain(graph, keys[2], { includeBackward: true });
    expect(result.backward!.edges.map(classifyEdge)).toEqual(['derived', 'compared', 'compared']);
  });
  it.each(['both', 'literal', 'summary'])('keeps %s attribution distinct from disclosure', async (mode) => {
    const { row, open } = fixture();
    if (mode === 'both') {
      row.right = { ...row.left };
      row.op = 'gte';
    }
    if (mode === 'literal') Object.assign(row, { right: { literal: true, value: 750 } });
    if (mode === 'summary') {
      Reflect.deleteProperty(row.left, 'value');
      Reflect.deleteProperty(row.right, 'value');
    }
    const { graph, keys } = open(true);
    const rule = (await graph.parents(keys[2], ctx)).edges[0].nodeId;
    const inputs = await graph.parents(rule, ctx);
    expect(inputs.edges.map((e) => e.comparisons?.[0].operand)).toEqual(
      mode === 'both' ? ['both'] : mode === 'literal' ? ['left'] : ['left', 'right'],
    );
    if (mode === 'summary') expect(JSON.stringify(inputs)).not.toMatch(/805|750|threshold|actualSummary/);
  });
  it('counts virtual and operand edges against the walk limit', async () => {
    const { graph, keys } = fixture().open();
    const walk = (await explain(graph, keys[2], { includeBackward: true, maxEdges: 1 })).backward!;
    expect(walk.edges).toHaveLength(1);
    expect(walk.confidence).toBe('incomplete');
  });
  it('serves the ordered operand pair only when opted in', async () => {
    const { graph, keys } = fixture().open(true);
    const result = await explain(graph, keys[2], { includeBackward: true });
    expect(result.backward!.edges[2]?.comparisons?.[0]).toMatchObject({
      op: 'gt',
      operand: 'right',
      actualSummary: '805',
      threshold: 750,
      result: true,
    });
  });
  it.each(['ordinal', 'segment', 'discarded', 'wrong-attempt', 'wrong-value', 'bad-source', 'masked'])(
    'withholds %s source credit',
    async (mode) => {
      const { row, occurrences, log, sources, open } = fixture();
      if (mode === 'ordinal') row.left.ordinal = 2;
      if (mode === 'segment') row.left.segment = 2;
      if (mode === 'discarded') occurrences[0].disposition = 'discarded';
      if (mode === 'wrong-attempt') sources.executions[0].attemptIds.push('compare#2@2');
      if (mode === 'wrong-value') log[0].overwrite.queuedMs = 900;
      if (mode === 'bad-source') occurrences[0].source.commitIdx = 1;
      if (mode === 'masked') log[0].redactedPaths.push('queuedMs');
      const { graph, keys } = open(true);
      const walk = (await explain(graph, keys[2], { includeBackward: true })).backward!;
      expect(walk.edges.some((e) => e.to === keys[0] && classifyEdge(e) === 'compared')).toBe(false);
      if (mode === 'bad-source')
        expect(walk.edges.some((e) => e.to === keys[1] && classifyEdge(e) === 'compared')).toBe(true);
      expect(walk.confidence).toBe('incomplete');
      expect(JSON.stringify(walk)).not.toContain('805');
    },
  );
  it.each(['gle', 'wrong-answer', 'overwritten', 'duplicate', 'no-result', 'missing'])(
    'does not upgrade %s to a derived result',
    async (mode) => {
      const { row, log, open } = fixture();
      if (mode === 'gle') row.op = 'gle';
      if (mode === 'wrong-answer') log[2].overwrite.timedOut = false;
      if (mode === 'overwritten') log[2].trace.push({ path: 'timedOut', verb: 'set', readKeys: [] });
      if (mode === 'duplicate') log[2].trace.push({ ...log[2].trace[0] });
      if (mode === 'no-result') delete log[2].overwrite.timedOut;
      if (mode === 'missing') {
        Object.assign(row, { outcome: 'unknown', reason: 'missing' });
        log[2].overwrite.timedOut = null;
      }
      const { graph, keys } = open();
      const report = await graph.parents(keys[2], ctx);
      expect(report.edges.map(classifyEdge)).not.toContain('derived');
      expect(report.complete).toBe(false);
    },
  );
});

describe('native snapshot permissions', () => {
  it.each([
    'good',
    'export',
    'channel',
    'redacted',
    'owner',
    'different-run',
    'missing-boundary',
    'summary',
    'off',
    'limited',
  ])('validates %s before binding named operands', async (mode) => {
    const { log, sources, open } = fixture();
    const envelope = { runId: address.logRunId, logAddress: address, commits: { from: 0, to: 3 } };
    const ownership = {
      ...envelope,
      version: 1,
      segment: 1,
      status: 'captured',
      limitations: mode === 'owner' ? ['redacted-export'] : [],
      executions: sources.executions.map((item) => (mode === 'missing-boundary' ? item : { ...item, firstCommit: 2 })),
    };
    const readSources = {
      ...envelope,
      version: 2,
      status: mode === 'limited' ? 'partial' : 'captured',
      persistence: 'memory-only',
      record: sources.record,
      ownership,
      limitations: mode === 'redacted' ? ['redacted-source-export'] : mode === 'limited' ? ['untracked-read'] : [],
    };
    const snapshot = {
      ...envelope,
      runId: mode === 'different-run' ? 'crossed' : envelope.runId,
      commitLog: log,
      readSources,
      capture: {
        limitations: mode === 'export' ? ['redacted-export'] : [],
        channels: { readSources: mode === 'channel' ? 'failed' : 'captured' },
        modes: { readTracking: ['off', 'summary'].includes(mode) ? mode : 'full', writeProvenance: 'reads-prefix' },
      },
    };
    const { scopes, gaps } = recordScopesFromSnapshot(JSON.parse(JSON.stringify(snapshot)));
    const { keys } = open();
    expect(scopes).toHaveLength(1);
    const result = (
      await explain(createRecordGraph(scopes, { includeComparisonValues: true }), keys[2], { includeBackward: true })
    ).backward!;
    if (mode === 'good' || mode === 'limited') {
      expect(result.edges.map(classifyEdge)).toEqual(['derived', 'compared', 'compared']);
    } else {
      expect(gaps.some((g) => g.channel === 'readSources')).toBe(true);
      expect(result.edges.map(classifyEdge)).not.toContain('compared');
      expect(JSON.stringify(result)).not.toMatch(/805|750/);
    }
  });
});
describe('consistency checks at graph admission', () => {
  it.each([
    'early',
    'stale',
    'different-frame',
    'missing-amount',
    'summary',
    'orphan',
    'namespace',
    'borrowed',
    'failed',
  ])('refuses %s evidence even on matching coordinates', async (mode) => {
    const { open, log, sources, row, occurrences } = fixture();
    if (mode === 'early') Object.assign(log[2], { beganAt: 1 });
    if (mode === 'stale') {
      log[1].trace.push({ path: 'queuedMs', verb: 'set', readKeys: [] });
      log[1].overwrite.queuedMs = 502;
    }
    if (mode === 'different-frame') occurrences[0].frame = 2;
    if (mode === 'missing-amount') {
      Reflect.deleteProperty(row.left, 'value');
      log[2].overwrite.timedOut = false;
    }
    if (mode === 'summary') {
      Reflect.deleteProperty(row.left, 'value');
      Reflect.deleteProperty(row.right, 'value');
      log[2].overwrite.timedOut = false;
    }
    if (mode === 'orphan') Object.assign(log[2], { phase: 'exit' });
    if (mode === 'namespace') {
      log[2].trace[0].path = 'other\u001ftimedOut';
      log[2].overwrite = { other: { timedOut: true } };
    }
    if (mode === 'borrowed') {
      log[2].trace.push({ ...log[2].trace[0], path: 'other' });
      log[2].overwrite.other = true;
    }
    if (mode === 'failed') sources.record.status = 'failed';
    const { graph, keys } = open(true);
    const result = (await explain(graph, keys[2], { includeBackward: true })).backward!;
    expect(result.edges.filter((e) => classifyEdge(e) === 'compared').length).toBeLessThan(2);
    expect(JSON.stringify(result)).not.toContain('805');
    expect(result.confidence).toBe('incomplete');
  });
  it('preserves a separate ordinary consuming execution beside a rule', async () => {
    const { open, log } = fixture();
    log[2].trace.push({ path: 'other', verb: 'set', readKeys: ['queuedMs'] });
    log[2].overwrite.other = 'x';
    const { graph, keys } = open();
    expect((await graph.children(keys[0], ctx)).edges.map(classifyEdge)).toEqual(['compared', 'read']);
    expect((await graph.children(keys[1], ctx)).edges.map(classifyEdge)).toEqual(['compared']);
  });
  it.each([true, false])('keeps stored and memory rule validation identical, malformed=%s', async (bad) => {
    const { log, scope, row, open } = fixture();
    if (bad) log[2].trace.unshift({ ...log[2].trace[0], derivation: { ...row, op: 'gle' } });
    const { graph, keys } = open();
    const entries = [
      { kind: 'opened', address, at: 0, initialState: {} },
      ...log.map((bundle) => ({ kind: 'commit', address, at: 0, bundle })),
      { kind: 'closed', address, at: 0, outcome: 'ok', commits: log.length },
    ];
    const stored = createStoredRecordGraph({ loadLog: () => JSON.parse(JSON.stringify({ ...scope, entries })) });
    for (const reader of [graph, stored]) {
      const edges = (await explain(reader, keys[2], { includeBackward: true })).backward!.edges;
      expect(edges.map(classifyEdge)).toEqual(bad ? [] : ['derived', 'compared', 'compared']);
    }
  });
});

describe('unknown computation with one surviving input', () => {
  function partial(side: 'left' | 'right' = 'right', explicitNull = false) {
    const f = fixture();
    const { log, row, sources, occurrences } = f;
    const missing = side === 'left' ? 0 : 1;
    const reason = 'undefined-presence-unknown';
    Object.assign(row, { outcome: 'unknown', reason: 'missing' });
    Reflect.deleteProperty(row[side], 'value');
    log[2].overwrite.timedOut = null;
    if (explicitNull) log[missing].overwrite[row[side].key] = null;
    else {
      log[missing].trace = [];
      log[missing].overwrite = {};
      Object.assign(occurrences[missing], { source: { kind: 'unavailable', reason } });
      Object.assign(sources.record, { gaps: [{ reason, count: 1, exact: true }], status: 'partial' });
    }
    // A real earlier lookup cannot stand in for either operand.
    log[0].overwrite.quoteLimit = 930;
    log[0].trace.push({ path: 'quoteLimit', verb: 'set', readKeys: [] });
    log[2].trace[0].readKeys.unshift('quoteLimit');
    row.left.ordinal++;
    row.right.ordinal++;
    occurrences.forEach((x) => x.ordinal++);
    occurrences.unshift({
      ...occurrences[0],
      key: 'quoteLimit',
      ordinal: 1,
      source: { kind: 'committed', commitIdx: 0 },
    });
    const graph = () =>
      createRecordGraph([JSON.parse(JSON.stringify(f.scope)) as RecordScope], { includeComparisonValues: true });
    const key = (i: number) =>
      graph().nodeId(address, {
        runtimeStageId: log[i].runtimeStageId,
        commitIdx: i,
        key: ['queuedMs', 'waitLimitMs', 'timedOut'][i],
      });
    return { ...f, graph, key };
  }

  it.each(['stale', 'outside', 'pinned'])('checks the surviving source against its %s read window', async (mode) => {
    const { graph, key, log } = partial();
    log[1].trace.push({ path: 'queuedMs', verb: 'set', readKeys: [] });
    log[1].overwrite.queuedMs = 502;
    if (mode === 'pinned') Object.assign(log[2], { beganAt: 1 });
    if (mode === 'outside') Object.assign(log[2], { beganAt: 0 });
    const result = await graph().parents(key(2), ctx);
    expect(result.complete).toBe(false);
    expect(result.edges.map((e) => e.nodeId)).toEqual(mode === 'pinned' ? [key(0)] : []);
  });

  it.each(['missing', 'available'])('does not manufacture a writer for a %s base input', async (mode) => {
    const { graph, key, log, scope, occurrences: o } = partial();
    const i = mode === 'missing' ? 1 : 0;
    const field = i ? 'waitLimitMs' : 'queuedMs';
    scope.initialState = { [field]: i ? null : 805 };
    log[i].trace = log[i].trace.filter((t) => t.path !== field);
    delete log[i].overwrite[field];
    Object.assign(o[i + 1], { source: { kind: 'base', base: 1 } });
    if (i) Object.assign(scope.readSources.record, { status: 'captured', gaps: [] });
    const result = await graph().parents(key(2), ctx);
    expect(result.complete).toBe(false);
    expect(result.edges.map((e) => e.nodeId)).toEqual(i ? [key(0)] : []);
  });

  for (const side of ['left', 'right'] as const)
    for (const explicitNull of [true, false]) {
      it('retains the exact read but no comparison for ' + side + ' missing, null=' + explicitNull, async () => {
        const { graph, key } = partial(side, explicitNull);
        const i = side === 'left' ? 1 : 0,
          g = graph();
        const walk = (await explain(g, key(2), { includeBackward: true })).backward!;
        expect(walk.confidence).toBe('incomplete');
        expect(walk.gaps.map((g) => g.code)).toContain('unavailable');
        expect(walk.edges.map(classifyEdge)).toEqual(['read']);
        expect(walk.edges[0]).toMatchObject({
          from: key(2),
          to: key(i),
          attribution: 'stage',
          evidence: ['commit:' + i, 'read:' + (i + 2), 'compare#2@1'],
        });
        expect(JSON.stringify(walk)).not.toMatch(/805|750|930|quoteLimit|comparisons|derivationRow/);
        const forward = await g.children(key(i), ctx);
        expect(forward.edges.map(classifyEdge)).toEqual(['read']);
        expect(forward.edges[0].nodeId).not.toBe(key(2));
      });
    }

  it.each([
    'absent',
    'wrong-name',
    'other-segment',
    'old-attempt',
    'other-frame',
    'hidden-input',
    'hidden-missing',
    'hidden-output',
    'false-detail',
    'edited-null',
    'bad-prefix',
    'discard',
    'overwritten',
    'unknown-op',
    'invalid',
    'other-gap',
    'failed',
    'duplicate-claim',
    'wrong-order',
    'wrong-answer',
    'wrong-value',
    'missing-position',
    'no-sources',
  ])('does not infer a surviving operand from %s', async (mode) => {
    const { graph, key, occurrences: o, sources, row, log, scope } = partial('right', mode === 'edited-null');
    if (mode === 'absent') o.pop();
    if (mode === 'wrong-name') row.left.key = 'quoteLimit';
    if (mode === 'other-segment') row.right.segment = 2;
    if (mode === 'old-attempt') sources.executions[0].attemptIds.push('compare#2@2');
    if (mode === 'other-frame') o[2].frame = 2;
    if (mode === 'hidden-input') log[0].redactedPaths = ['queuedMs'];
    if (mode === 'hidden-missing') log[1].redactedPaths = ['waitLimitMs'];
    if (mode === 'hidden-output') log[2].redactedPaths = ['timedOut'];
    if (mode === 'false-detail') row.right.value = 7;
    if (mode === 'edited-null') log[1].overwrite.waitLimitMs = 'oops';
    if (mode === 'bad-prefix') log[2].trace[0].readKeys.pop();
    if (mode === 'discard') o[1].disposition = 'discarded';
    if (mode === 'overwritten') log[2].trace.push({ path: 'timedOut', verb: 'set', readKeys: [] });
    if (mode === 'unknown-op') row.op = 'gle';
    if (mode === 'invalid') Object.assign(row, { reason: 'invalid' });
    if (mode === 'other-gap') Object.assign(o[2].source, { reason: 'budget-exhausted' });
    if (mode === 'failed') sources.record.status = 'failed';
    if (mode === 'duplicate-claim') {
      log[2].overwrite.flag = null;
      log[2].trace.push({ ...log[2].trace[0], path: 'flag' });
    }
    if (mode === 'wrong-order') {
      [o[1], o[2]] = [o[2], o[1]];
      o[1].ordinal = row.right.ordinal = 2;
      o[2].ordinal = row.left.ordinal = 3;
    }
    if (mode === 'wrong-answer') log[2].overwrite.timedOut = false;
    if (mode === 'wrong-value') row.left.value = 1;
    if (mode === 'missing-position') Reflect.deleteProperty(row.right, 'ordinal');
    if (mode === 'no-sources') Reflect.deleteProperty(scope, 'readSources');
    const parents = await graph().parents(key(2), ctx);
    expect(parents.edges).toEqual([]);
    expect(parents.complete).toBe(false);
  });
});
