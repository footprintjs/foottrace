import { describe, expect, it, vi } from 'vitest';
import { recordScopesFromSnapshot } from '../../../../cause.js';

const policy = { logRunId: 'example', runtimeStageId: 'route#1', key: 'flag', trueRuleIndex: 0 as const };
function fixture(flag = false, trueIndex: 0 | 1 = 0) {
  const address = { logRunId: 'example', drillPath: [] };
  const commits = { from: 0, to: 3 };
  const commitLog = ['compute', 'route', 'offer'].map((stageId, idx) => ({
    idx,
    stageId,
    runtimeStageId: stageId + '#' + idx,
    redactedPaths: [] as string[],
    updates: {},
    overwrite: idx === 0 ? { flag } : {},
    trace: idx === 0 ? [{ path: 'flag', verb: 'set', readKeys: [] }] : [],
  }));
  const rules = [0, 1].slice(0, 1 + (flag ? trueIndex : 1 - trueIndex)).map((ruleIndex) => {
    const threshold = ruleIndex === trueIndex,
      matched = threshold === flag;
    return {
      type: 'filter',
      ruleIndex,
      matched,
      branch: matched ? 'offer' : 'other',
      conditions: [{ key: 'flag', op: 'eq', threshold, actualSummary: String(flag), result: matched, redacted: false }],
    };
  });
  const executions = commitLog.map(({ idx, runtimeStageId }) => ({
    runtimeStageId,
    stateAddress: [],
    firstCommit: idx,
    attemptIds: [runtimeStageId + '@1'],
  }));
  const occurrences = rules.map(({ ruleIndex }) => ({
    ordinal: ruleIndex + 1,
    runtimeStageId: 'route#1',
    attemptId: 'route#1@1',
    attemptStatus: 'known',
    frame: 2,
    key: 'flag',
    stateAddress: [],
    source: { kind: 'committed', commitIdx: 0 },
    disposition: 'released',
  }));
  const decision = {
    deciderRuntimeStageId: 'route#1',
    chosen: 'Offer service',
    evidence: { default: 'ask', chosen: 'offer', rules },
  };
  const entry = { runtimeStageId: 'offer#2', id: 'offer', name: 'Offer service' };
  const route = { id: 'route', runtimeStageId: 'route#1', stageReads: { flag }, children: [entry] };
  const snapshot = {
    runId: 'example',
    logAddress: address,
    commitLog,
    initialState: {},
    executionTree: { id: 'compute', runtimeStageId: 'compute#0', next: route },
    recorders: [
      {
        name: 'control-dependencies',
        data: { decisions: [decision], controlDeps: { 'offer#2': { deciderId: 'route#1' } } },
      },
    ],
    readSources: {
      version: 2,
      status: 'captured',
      runId: 'example',
      commits,
      persistence: 'memory-only',
      limitations: [] as string[],
      ownership: {
        version: 1,
        status: 'captured',
        segment: 1,
        executions,
        logAddress: address,
        runId: 'example',
        commits,
        limitations: [],
      },
      record: {
        version: 1,
        address,
        segment: 1,
        status: 'captured',
        occurrences,
        gaps: [],
        limits: { maxOccurrences: 4096, maxPerExecution: 1024, maxBytes: 1048576, maxOrigins: 4096, maxStaging: 2048 },
      },
    },
  };
  return { snapshot, entry, decision, rules, route, commitLog, occurrences };
}
const match = (value: unknown, decisionPolicy = policy) =>
  recordScopesFromSnapshot(value, { decisionPolicy }).decisionMatch;
describe('explicit decision policy on saved Boolean filters', () => {
  for (const flag of [false, true])
    for (const trueRuleIndex of [0, 1] as const) {
      it('matches ' + flag + ' with true at ' + trueRuleIndex, () => {
        const { snapshot } = fixture(flag, trueRuleIndex);
        const raw = JSON.parse(JSON.stringify(snapshot));
        expect(recordScopesFromSnapshot(raw)).not.toHaveProperty('decisionMatch');
        const result = recordScopesFromSnapshot(raw, { decisionPolicy: { ...policy, trueRuleIndex } });
        expect(result.decisionMatch).toEqual({
          status: 'matched',
          deciderId: 'route#1',
          deciderCommitIdx: 1,
          entryId: 'offer#2',
          entryCommitIdx: 2,
          sourceId: 'compute#0',
          sourceCommitIdx: 0,
          key: 'flag',
          ruleIndex: flag ? trueRuleIndex : 1 - trueRuleIndex,
          conditionIndex: 0,
        });
        expect(result.scopes).toEqual(recordScopesFromSnapshot(raw).scopes);
      });
    }
  // Native coverage can leave control unknown even when the recorder has a
  // positive selection. Explicit channel failures override the saved selection.
  for (const status of [
    'unknown',
    'captured',
    'disabled',
    'failed',
    'partial',
    'recorder-snapshot-failed',
    'redaction-active',
  ]) {
    it('checks native control coverage ' + status, () => {
      const { snapshot } = fixture();
      const limitations = [
        'tracked-state-only',
        'final-attempt-views',
        'child-scopes-not-attested',
        'storage-not-attested',
      ];
      const limit = status === 'recorder-snapshot-failed' || status === 'redaction-active';
      if (limit) limitations.push(status);
      const capture = {
        version: 2,
        runId: snapshot.runId,
        scope: 'root-log',
        logAddress: snapshot.logAddress,
        commits: snapshot.readSources.commits,
        boundary: { status: 'completed' },
        modes: { readTracking: 'full', writeTracking: 'full', commitValues: 'full', writeProvenance: 'reads-prefix' },
        channels: {
          reads: 'captured',
          writes: 'captured',
          attention: 'captured',
          control: limit ? 'unknown' : status,
          readSources: 'captured',
        },
        persistence: 'memory-only',
        limitations,
      };
      expect(match({ ...snapshot, capture })?.status).toBe(
        ['unknown', 'captured'].includes(status) ? 'matched' : 'unknown',
      );
    });
  }
  it.each([2, 3])('binds the read frame to one execution with entry frame %i', (frame) => {
    const { snapshot, entry, occurrences } = fixture();
    Object.assign(entry, { stageReads: { flag: false } });
    occurrences.push({ ...occurrences[0], runtimeStageId: 'offer#2', attemptId: 'offer#2@1', frame, ordinal: 3 });
    expect(match(snapshot)?.status).toBe(frame === 2 ? 'unknown' : 'matched');
  });
  const edits: Record<string, (p: ReturnType<typeof fixture>) => void> = {
    mismatchedStageWrite: (p) => {
      Object.assign(p.snapshot.executionTree, { stageWrites: { flag: true } });
    },
    maskedWrite: (p) => {
      Object.assign(p.snapshot.executionTree, { stageWrites: { flag: '[REDACTED]' } });
    },
    mismatchedEntryName: (p) => {
      Object.assign(p.commitLog[2], { stage: 'Other' });
    },
    untracedWrite: (p) => {
      p.commitLog[1].overwrite = { flag: true };
    },
    fallbackMarker: (p) => {
      Object.assign(p.decision, { defaultLabel: 'Fallback' });
    },
    sourceTreeCross: (p) => {
      p.snapshot.executionTree.runtimeStageId = 'absent#0';
    },
    sourceTreeWrongId: (p) => {
      p.snapshot.executionTree.id = 'unrelated';
    },
    sourceLimited: (p) => {
      p.snapshot.readSources.limitations.push('privacy-active');
    },
    ownerLimited: (p) => {
      Object.assign(p.snapshot.readSources.ownership, { limitations: ['source-address-unproven'] });
    },
    partialCapture: (p) => {
      Object.assign(p.snapshot, { capture: { version: 2, limitations: ['redaction-active'] } });
    },
    inconsistentInvocations: (p) => {
      Object.assign(p.route, { readSourceInvocations: 2 });
    },
    contradictoryPresence: (p) => {
      Object.assign(p.route, { undefinedReadKeys: ['flag'] });
    },
    crossedSource: (p) => {
      p.commitLog[0].stageId = 'foreign';
    },
    crossedDecider: (p) => {
      p.route.id = p.commitLog[1].stageId = 'foreign';
    },
    crossedPosition: (p) => {
      p.commitLog[2].idx = 12;
    },
    crossedOwner: (p) => {
      p.snapshot.readSources.ownership.executions[2].firstCommit = 1;
    },
    missingOwner: (p) => {
      p.snapshot.readSources.ownership.executions.pop();
    },
    extraAttempt: (p) => {
      p.snapshot.readSources.ownership.executions[2].attemptIds.push('offer#2@2');
    },
    conflictingCounts: (p) => {
      Object.assign(p.route, { readSourceCounts: { observed: 1, retained: 1, kinds: { committed: 1 } } });
    },
    display: (p) => {
      p.decision.chosen = 'Other';
    },
    branch: (p) => {
      p.entry.id = 'fallback';
    },
    commit: (p) => {
      p.commitLog[2].stageId = 'different';
    },
    child: (p) => {
      p.entry.runtimeStageId = 'other#2';
    },
    descendant: (p) => {
      Object.assign(p.route, { next: p.entry, children: [] });
    },
    selected: (p) => {
      p.decision.evidence.chosen = 'other';
    },
    result: (p) => {
      p.rules[1].conditions[0].result = false;
    },
    threshold: (p) => {
      p.rules[1].conditions[0].threshold = true;
    },
    summary: (p) => {
      p.rules[0].conditions[0].actualSummary = 'true';
    },
    duplicate: (p) => {
      p.rules[0].matched = true;
    },
    fallback: (p) => {
      p.rules[1].matched = false;
      p.decision.evidence.default = 'offer';
    },
    extra: (p) => {
      p.rules[1].conditions.push({ ...p.rules[1].conditions[0] });
    },
    unsupported: (p) => {
      p.rules[0].conditions[0].op = 'gle';
    },
    hidden: (p) => {
      p.rules[0].conditions[0].redacted = true;
    },
    masked: (p) => {
      Object.assign(p.rules[1].conditions[0], { thresholdRedacted: true });
    },
    summarized: (p) => {
      Object.assign(p.rules[1].conditions[0], { thresholdSummarized: true });
    },
    privacy: (p) => {
      p.commitLog[0].redactedPaths.push('flag');
    },
    withheld: (p) => {
      p.snapshot.readSources.limitations.push('redacted-source-export');
    },
    source: (p) => {
      p.commitLog[0].overwrite.flag = true;
    },
    missing: (p) => {
      p.occurrences.pop();
    },
    ambiguous: (p) => {
      p.occurrences.push({ ...p.occurrences[1], ordinal: 3 });
    },
    stale: (p) => {
      p.occurrences[1].source.commitIdx = 1;
    },
    discarded: (p) => {
      p.occurrences[1].disposition = 'discarded';
    },
    crossed: (p) => {
      p.occurrences[0].attemptId = 'route#1@2';
    },
    frame: (p) => {
      p.occurrences[1].frame = 3;
    },
    control: (p) => {
      p.snapshot.recorders[0].data.controlDeps['offer#2'].deciderId = 'compute#0';
    },
    missingTable: (p) => {
      p.snapshot.recorders = [];
    },
  };
  for (const [name, edit] of Object.entries(edits))
    it('withholds ' + name, () => {
      const f = fixture();
      edit(f);
      expect(match(f.snapshot)).toEqual({ status: 'unknown' });
    });
  it.each(['offer#0', 'other#2', 'nested/offer#2'])('refuses crossed entry %s', (id) => {
    const raw = JSON.parse(JSON.stringify(fixture().snapshot).replaceAll('offer#2', id));
    expect(match(raw)).toEqual({ status: 'unknown' });
  });
  it('refuses a crossed run, decider, input or schedule', () => {
    const { snapshot } = fixture();
    for (const change of [
      { logRunId: 'other' },
      { runtimeStageId: 'route#2' },
      { key: 'other' },
      { trueRuleIndex: 1 as const },
    ]) {
      expect(recordScopesFromSnapshot(snapshot, { decisionPolicy: { ...policy, ...change } }).decisionMatch).toEqual({
        status: 'unknown',
      });
    }
  });
  it('does not call policy or display accessors or lose controls', () => {
    const { entry, snapshot } = fixture();
    const get = vi.fn(() => {
      throw Error();
    });
    for (const options of [
      Object.defineProperty({}, 'decisionPolicy', { get }),
      { decisionPolicy: Object.defineProperty({ ...policy }, 'key', { get }) },
      { decisionPolicy: policy },
    ]) {
      Object.defineProperty(entry, 'name', { get, configurable: true });
      const result = recordScopesFromSnapshot(snapshot, options);
      expect(result.decisionMatch).toEqual({ status: 'unknown' });
      expect(result.scopes[0].controlDeps?.['offer#2']).toEqual({ deciderId: 'route#1' });
    }
    expect(get).not.toHaveBeenCalled();
  });
});

describe('corroborating a saved branch without revealing a rule label', () => {
  function observed() {
    const f = fixture(false, 0);
    const edge = f.snapshot.recorders[0].data.controlDeps['offer#2'];
    const nodes = [f.snapshot.executionTree, f.route, f.entry];
    f.rules.forEach((rule, index) => Object.assign(rule, { label: index === 0 ? 'private-first' : 'private-second' }));
    Object.assign(f.decision, { ruleLabel: 'private-second' });
    Object.assign(edge, { label: 'private-second' });
    nodes.forEach((node, i) => {
      const n = i === 1 ? 2 : 0;
      Object.assign(node, {
        nativeInvocations: 1,
        readSourceInvocations: 1,
        readSourceCounts: {
          observed: n,
          retained: n,
          kinds: { base: 0, committed: n, staged: 0, unavailable: 0 },
        },
      });
    });
    return { ...f, nodes, edge };
  }

  function withheld(snapshot: unknown) {
    const { decisionMatch, ...ordinary } = recordScopesFromSnapshot(snapshot, { decisionPolicy: policy });
    expect(ordinary).toEqual(recordScopesFromSnapshot(snapshot));
    expect(decisionMatch).toEqual({ status: 'unknown' });
  }

  it('accepts agreeing copies without leaking their text', () => {
    const { snapshot } = observed();
    const answer = match(JSON.parse(JSON.stringify(snapshot)));
    expect(answer).toEqual(match(fixture().snapshot));
    expect(answer).toMatchObject({ status: 'matched', ruleIndex: 1 });
    expect(JSON.stringify(answer)).not.toContain('private-');
  });
  it('checks the legacy label only when present', () => {
    const { edge, snapshot } = observed();
    const copy = { ...edge, label: 'private-second' };
    Object.assign(snapshot, { controlDeps: { 'offer#2': copy } });
    expect(match(snapshot)).toMatchObject({ status: 'matched', ruleIndex: 1 });
    copy.label = 'private-first';
    withheld(snapshot);
  });
  it('accepts a matching label on the first rule', () => {
    const { rules, snapshot, decision } = fixture(true);
    Object.assign(rules[0], { label: 'first' });
    Object.assign(decision, { ruleLabel: 'first' });
    Object.assign(snapshot.recorders[0].data.controlDeps['offer#2'], { label: 'first' });
    expect(match(snapshot)).toMatchObject({ status: 'matched', ruleIndex: 0 });
  });
  for (const key of ['event', 'entry', 'both', 'rule'])
    it('rejects a stale label on ' + key, () => {
      const { decision, edge, rules, snapshot } = observed();
      if (key === 'event' || key === 'both') Object.assign(decision, { ruleLabel: 'private-first' });
      if (key === 'entry' || key === 'both') Object.assign(edge, { label: 'private-first' });
      if (key === 'rule') Object.assign(rules[1], { label: 'private-first' });
      withheld(snapshot);
    });
  it('refuses conflicting metadata without reading accessors', () => {
    const { decision, edge, snapshot } = observed();
    const get = vi.fn(() => {
      throw Error('should not execute');
    });
    Object.defineProperty(decision, 'ruleLabel', { get });
    Object.defineProperty(edge, 'label', { get });
    withheld(snapshot);
    expect(get).not.toHaveBeenCalled();
  });
  for (const [i, role] of ['writer', 'decider', 'entry'].entries()) {
    for (const field of ['nativeInvocations', 'readSourceInvocations']) {
      for (const n of [0, 2])
        it('rejects ' + role + ' ' + field + ' ' + n, () => {
          const { nodes, snapshot } = observed();
          Object.assign(nodes[i], { [field]: n });
          withheld(snapshot);
        });
    }
    it('refuses ' + role + ' doubled counts even when they agree', () => {
      const { nodes, snapshot } = observed();
      Object.assign(nodes[i], { nativeInvocations: 2, readSourceInvocations: 2 });
      withheld(snapshot);
    });
    it('refuses ' + role + ' counts that disagree with the saved occurrences', () => {
      const { nodes, snapshot } = observed();
      Object.assign(nodes[i], {
        readSourceCounts: { observed: 1, retained: 1, kinds: { base: 0, committed: 1, staged: 0, unavailable: 0 } },
      });
      withheld(snapshot);
    });
  }
});
