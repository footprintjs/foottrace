import { describe, expect, it } from 'vitest';
import { type Derivation, EventLog, memorySink, RecordFrame, SharedMemory } from '../../write.js';
import { normaliseStateKey } from '../record-paths/codec.js';

const stamp = () => ({ stage: 'Compare', stageId: 'compare', runtimeStageId: 'compare#0' });
const proof = () => ({
  version: 1 as const,
  op: 'gt' as const,
  left: { key: 'wait', segment: 1, ordinal: 3, value: 805 },
  right: { key: 'limit', segment: 1, ordinal: 4, value: 750 },
  outcome: 'evaluated' as const,
});
const output = ['late'];
const readKeys = ['wait', 'limit'];

describe.each(['full', 'delta'] as const)('%s evaluation capture', (commitValues) => {
  function start(initial: Record<string, unknown> = { late: true }, capture = true, prefix = true) {
    const heap = new SharedMemory(undefined, initial);
    const mirror = new SharedMemory(undefined, initial);
    const sink = memorySink();
    const log = new EventLog(heap.getState(), { sink, address: { logRunId: 'case', drillPath: [] } });
    const frame = new RecordFrame(heap, log);
    frame.useMirror(mirror);
    frame.useEncoding({ commitValues, writeProvenance: prefix ? 'reads-prefix' : 'off', captureEvaluations: capture });
    for (const name of readKeys) frame.noteRead([], name);
    function commit() {
      frame.commit(stamp);
      const entry = sink.entries.at(-1);
      if (entry?.kind !== 'commit') throw new Error('missing commit');
      expect(entry.bundle).toEqual(log.recorded().at(-1));
      return entry.bundle;
    }
    return { frame, commit, heap, mirror, log };
  }

  it('keeps a detached final answer with both inputs and the prefix as of that assignment', () => {
    const { frame, commit, heap, mirror } = start();
    const rule = proof();
    frame.writeDerived(output, false, { ...proof(), op: 'lt' });
    frame.writeDerived(output, true, rule);
    rule.right.ordinal = 99;
    frame.noteRead([], 'later');
    const bundle = commit();
    expect(bundle).toMatchObject({ idx: 0, overwrite: {}, updates: {}, trace: [], redactedPaths: [] });
    expect(JSON.parse(JSON.stringify(bundle)).unchangedSets).toEqual([
      { path: 'late', readKeys, result: true, derivation: proof() },
    ]);
    expect(Object.isFrozen(bundle.unchangedSets?.[0].derivation?.right)).toBe(true);
    expect(Object.isFrozen(bundle.unchangedSets?.[0].readKeys)).toBe(true);
    expect(heap.getState()).toEqual({ late: true });
    expect(mirror.getState()).toEqual({ late: true });
  });

  it('distinguishes an equal unknown from a later equal plain winner', () => {
    const { frame, commit } = start({ late: null, other: true });
    const unknown: Derivation = { ...proof(), right: { key: 'limit' }, outcome: 'unknown', reason: 'missing' };
    frame.writeDerived(output, null, unknown);
    frame.writeDerived(['other'], true, proof());
    frame.write(['other'], true, 'set');
    const bundle = commit();
    expect(bundle.trace).toEqual([]);
    expect(bundle.unchangedSets).toEqual([
      { path: 'late', readKeys, result: null, derivation: unknown },
      { path: 'other', readKeys: [] },
    ]);
  });

  it('does not duplicate a change or revive a discarded evaluation in a later empty commit', () => {
    const { frame, commit } = start({ late: false });
    frame.writeDerived(output, true, proof());
    const first = commit();
    expect(first.trace[0].derivation).toEqual(proof());
    expect(first.unchangedSets).toEqual([]);
    frame.release();
    frame.writeDerived(output, true, proof());
    frame.discard();
    expect(commit()).toMatchObject({ idx: 1, trace: [], unchangedSets: [] });
    frame.write(output, true, 'set');
    expect(commit().unchangedSets).toEqual([{ path: 'late', readKeys: [] }]);
  });

  it('requires both explicit evaluation capture and read prefixes', () => {
    expect(RecordFrame.supportsEvaluations).toBe(true);
    for (const [capture, prefix] of [
      [true, false],
      [false, true],
    ]) {
      const { frame, commit } = start(undefined, capture, prefix);
      expect(commit()).not.toHaveProperty('unchangedSets');
      frame.writeDerived(output, true, proof());
      expect(commit()).not.toHaveProperty('unchangedSets');
    }
  });

  it('never turns on capture through an inherited flag or a getter', () => {
    const base = { commitValues, writeProvenance: 'reads-prefix' as const };
    const inherited = Object.assign(Object.create({ captureEvaluations: true }), base);
    const getter = Object.defineProperty({ ...base }, 'captureEvaluations', {
      get() {
        throw new Error('must not inspect');
      },
    });
    for (const encoding of [inherited, getter]) {
      const { frame, commit } = start();
      frame.useEncoding(encoding);
      frame.writeDerived(output, true, proof());
      expect(commit()).not.toHaveProperty('unchangedSets');
    }
  });

  it('does not turn an ambiguous segment into a nested assignment', () => {
    const { frame, commit } = start();
    frame.writeDerived([normaliseStateKey(['box', 'late'])], true, proof());
    expect(commit().unchangedSets).toBeNull();
  });

  it('keeps false distinct from unknown beside a real change', () => {
    const { frame, commit } = start({ late: false });
    const less = { ...proof(), op: 'lt' as const };
    frame.writeDerived(output, false, less);
    frame.write(['other'], 10, 'set');
    const bundle = commit();
    expect(bundle.overwrite).toEqual({ other: 10 });
    expect(bundle.trace).toEqual([{ path: 'other', verb: 'set', readKeys }]);
    expect(bundle.unchangedSets).toEqual([{ path: 'late', readKeys, result: false, derivation: less }]);
  });

  it.each(['merge', 'delete'] as const)('does not certify an unchanged %s as a set', (verb) => {
    const { frame, commit } = start(verb === 'merge' ? { box: { size: 1 } } : {});
    frame.write(['box'], verb === 'merge' ? { size: 1 } : undefined, verb);
    expect(commit().unchangedSets).toBeNull();
  });

  it.each(['wait', 'limit', 'late'])('withholds all evidence after a net-zero mark on %s', (key) => {
    const { frame, commit } = start({ late: true, wait: 805, limit: 750 });
    frame.writeDerived(output, true, proof());
    if (key === 'late') frame.writeDerived(output, true, proof(), { whole: true });
    else frame.write([key], key === 'wait' ? 805 : 750, 'set', { whole: true });
    const bundle = commit();
    expect(bundle.trace).toEqual([]);
    expect(bundle.unchangedSets).toBeNull();
    expect(JSON.stringify(bundle)).not.toMatch(/805|750|derivation|"late"/);
  });

  it('respects a secret ancestor on a changed operand and an equal protected plain write', () => {
    const first = start();
    const rule = proof();
    rule.right.key = normaliseStateKey(['bounds', 'limit']);
    first.frame.writeDerived(output, true, rule);
    first.frame.write(['bounds'], { limit: 901 }, 'set', { whole: true });
    expect(first.commit().unchangedSets).toBeNull();
    const second = start({ box: { code: 7 } });
    second.frame.write(['box'], { code: 7 }, 'set', { fields: ['code'] });
    expect(second.commit().unchangedSets).toBeNull();
  });

  it('does not certify a net-zero family with overlapping assignments', () => {
    const { frame, commit } = start({ box: { late: true } });
    frame.write(['box'], { late: false }, 'set');
    frame.writeDerived(['box', 'late'], true, proof());
    expect(commit().unchangedSets).toBeNull();
  });

  it('withholds a winner if a getter adds another op during encoding', () => {
    const { frame, commit } = start();
    let once = true;
    frame.writeDerived(output, true, proof());
    frame.write(
      ['box'],
      {
        get value() {
          if (once) {
            once = false;
            frame.write(output, true, 'set');
          }
          return 1;
        },
      },
      'set',
    );
    expect(commit().unchangedSets).toBeNull();
  });

  it('does not assert equality to live state if another frame replaced the pinned value', () => {
    const { frame, commit, heap, log } = start();
    frame.writeDerived(output, true, proof());
    const other = new RecordFrame(heap, log);
    other.write(output, false, 'set');
    other.commit(() => ({ stage: 'Other', stageId: 'other', runtimeStageId: 'other#0' }));
    expect(commit()).toMatchObject({ idx: 1, trace: [], unchangedSets: null });
    expect(heap.getState().late).toBe(false);
  });

  it('adds no value traversal, even for an unchanged plain object', () => {
    function measured(capture: boolean) {
      const { frame, commit } = start({ box: { count: 5 } }, capture);
      let reads = 0;
      const box = {
        get count() {
          reads++;
          return 5;
        },
      };
      frame.write(['box'], box, 'set');
      return { bundle: commit(), reads };
    }
    const enabled = measured(true);
    expect(enabled.reads).toBe(measured(false).reads);
    expect(enabled.bundle.unchangedSets).toEqual([{ path: 'box', readKeys: [] }]);
  });
});
