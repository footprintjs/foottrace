import { describe, expect, it } from 'vitest';
import { type Derivation, EventLog, LOG_PLACEHOLDER, memorySink, RecordFrame, SharedMemory } from '../../write.js';
import { normaliseStateKey } from '../record-paths/codec.js';

const stamp = () => ({ stage: 'Compare', stageId: 'compare', runtimeStageId: 'compare#0' });
const result = ['timedOut'];
const check = () => ({
  version: 1 as const,
  op: 'gt' as const,
  left: { key: 'queuedMs', value: 805 },
  right: { key: 'waitLimitMs', value: 750 },
  outcome: 'evaluated' as const,
});
const unknown: Derivation = {
  version: 1,
  op: 'gt',
  left: { key: 'queuedMs', value: 805 },
  right: { key: 'waitLimitMs' },
  outcome: 'unknown',
  reason: 'missing',
};

describe.each(['full', 'delta'] as const)('%s computation evidence', (commitValues) => {
  function start(initial: Record<string, unknown> = {}, enabled = true) {
    const heap = new SharedMemory(undefined, initial);
    const mirror = new SharedMemory(undefined, initial);
    const sink = memorySink();
    const log = new EventLog(heap.getState(), { sink, address: { logRunId: 'checkout', drillPath: [] } });
    const frame = new RecordFrame(heap, log);
    frame.useMirror(mirror);
    frame.useEncoding({ commitValues, writeProvenance: enabled ? 'reads-prefix' : 'off' });
    frame.noteRead([], 'queuedMs');
    frame.noteRead([], 'waitLimitMs');
    function finish() {
      frame.commit(stamp);
      frame.release();
      const entry = sink.entries.find((x) => x.kind === 'commit');
      if (!entry || entry.kind !== 'commit') throw new Error('missing durable commit');
      expect(entry.bundle).toEqual(log.recorded()[0]);
      return entry.bundle;
    }
    return { heap, mirror, frame, finish };
  }

  it('gives the sink a detached proof at the exact set, without repeating the answer', () => {
    const { frame, finish } = start();
    const proof = check();
    frame.writeDerived(result, true, proof);
    proof.left.value = 0;
    const bundle = finish();
    expect(bundle.overwrite).toEqual({ timedOut: true });
    expect(JSON.parse(JSON.stringify(bundle.trace))).toEqual([
      { path: 'timedOut', verb: 'set', readKeys: ['queuedMs', 'waitLimitMs'], derivation: check() },
    ]);
    expect(Object.isFrozen(bundle.trace[0].derivation?.left)).toBe(true);
  });

  it('keeps only the winning proof, including an unknown that replaces a previous false', () => {
    const { frame, finish } = start({ timedOut: false });
    frame.writeDerived(result, true, check());
    frame.writeDerived(result, null, unknown);
    const { trace, overwrite } = finish();
    expect(overwrite).toEqual({ timedOut: null });
    expect(trace.map((r) => r.derivation)).toEqual(commitValues === 'full' ? [undefined, unknown] : [unknown]);
  });

  it.each(['set', 'merge', 'delete'] as const)('cannot transfer a proof to a later %s', (verb) => {
    const { frame, finish } = start({ timedOut: false });
    frame.writeDerived(result, true, check());
    frame.write(result, verb === 'merge' ? { nested: true } : true, verb);
    expect(finish().trace.every((row) => !Object.hasOwn(row, 'derivation'))).toBe(true);
  });

  it('drops a discarded proof and a no-op even when both answers match the winner', () => {
    const { frame, finish } = start({ timedOut: true });
    frame.writeDerived(['flag'], true, check());
    frame.discard();
    frame.write(['flag'], true, 'set');
    frame.writeDerived(result, true, check());
    expect(finish().trace).toEqual([{ path: 'flag', verb: 'set', readKeys: [] }]);
  });

  it('keeps disjoint paths but declines to explain an overlapping family', () => {
    const { frame, finish } = start();
    frame.write(['order'], {}, 'set');
    frame.writeDerived(['order', 'flag'], true, check());
    frame.writeDerived(['orderFlag'], true, check());
    const rows = finish().trace;
    expect(rows.find((row) => row.path === normaliseStateKey(['order', 'flag']))?.derivation).toBeUndefined();
    expect(rows.filter((row) => row.derivation).map((row) => row.path)).toEqual(['orderFlag']);
  });

  it('scrubs the answer and omits its details before sending a marked write to the sink', () => {
    const { heap, frame, finish } = start();
    frame.writeDerived(result, true, check(), { whole: true });
    const bundle = finish();
    expect(heap.getState().timedOut).toBe(true);
    expect(bundle.overwrite.timedOut).toBe(LOG_PLACEHOLDER);
    expect(bundle.trace[0]).not.toHaveProperty('derivation');
    expect(JSON.stringify(bundle)).not.toContain('805');
  });

  it('evaluates the scrub verdict once for the evidence and answer together', () => {
    const { frame, finish } = start();
    let calls = 0;
    frame.writeDerived(result, true, check(), {
      get whole() {
        return ++calls === 1;
      },
    });
    const bundle = finish();
    expect(calls).toBe(1);
    expect(bundle.overwrite.timedOut).toBe(LOG_PLACEHOLDER);
    expect(bundle.trace[0]).not.toHaveProperty('derivation');
  });

  describe.each([true, false])('late privacy marks with read prefixes %s', (prefix) => {
    it.each(['queuedMs', 'waitLimitMs'])('masks both the proof and answer when %s is protected', (key) => {
      const { heap, mirror, frame, finish } = start({}, prefix);
      frame.writeDerived(result, true, check());
      frame.write([key], 1, 'set', { whole: true });
      const bundle = finish();
      expect(heap.getState().timedOut).toBe(true);
      expect(mirror.getState().timedOut).toBe(LOG_PLACEHOLDER);
      expect(bundle.overwrite).toEqual({ timedOut: LOG_PLACEHOLDER, [key]: LOG_PLACEHOLDER });
      expect(bundle.redactedPaths).toContain('timedOut');
      expect(JSON.stringify(bundle)).not.toContain('derivation');
    });

    it('respects a protected ancestor even if the marked write is unchanged', () => {
      const { mirror, frame, finish } = start({ limits: { ms: 750 } }, prefix);
      const proof = check();
      proof.right.key = normaliseStateKey(['limits', 'ms']);
      frame.writeDerived(result, true, proof);
      frame.write(['limits'], { ms: 750 }, 'set', { whole: true });
      const bundle = finish();
      expect(bundle.redactedPaths).toEqual(['timedOut']);
      expect(bundle.overwrite).toEqual({ timedOut: LOG_PLACEHOLDER });
      expect(mirror.getState().timedOut).toBe(LOG_PLACEHOLDER);
    });

    it('honors a field mark below the input without treating a dotted literal key as nested', () => {
      const { heap, mirror, frame, finish } = start({}, prefix);
      frame.writeDerived(result, true, check());
      frame.writeDerived(['unrelated'], true, { ...check(), right: { key: 'waitLimitMs.sensitive' } });
      frame.write(['waitLimitMs'], { sensitive: 750 }, 'set', { fields: ['sensitive'] });
      expect(frame.hiddenDerivedOutputs()).toEqual(['timedOut']);
      const bundle = finish();
      expect(heap.getState().timedOut).toBe(true);
      expect(mirror.getState().timedOut).toBe(LOG_PLACEHOLDER);
      expect(bundle.overwrite).toEqual({
        timedOut: LOG_PLACEHOLDER,
        unrelated: true,
        waitLimitMs: { sensitive: LOG_PLACEHOLDER },
      });
      expect(bundle.trace.filter((row) => row.derivation).map((row) => row.path)).toEqual(prefix ? ['unrelated'] : []);
    });

    it('keeps a later ordinary winner and unrelated literal keys visible', () => {
      const { mirror, frame, finish } = start({}, prefix);
      frame.writeDerived(result, true, check());
      frame.write(result, true, 'set');
      frame.writeDerived(['separate'], true, { ...check(), right: { key: 'waitLimitMs.value' } });
      frame.write(['waitLimitMs'], 1, 'set', { whole: true });
      const bundle = finish();
      expect(bundle.redactedPaths).toEqual(['waitLimitMs']);
      expect(bundle.overwrite).toEqual({ timedOut: true, separate: true, waitLimitMs: LOG_PLACEHOLDER });
      expect(mirror.getState().timedOut).toBe(true);
      expect(bundle.trace.filter((row) => row.derivation).map((row) => row.path)).toEqual(prefix ? ['separate'] : []);
    });
  });

  it('exposes the current marks to the stage without mutating the winner or retaining them past release', () => {
    const { heap, mirror, frame, finish } = start();
    expect(frame.hiddenDerivedOutputs()).toEqual([]);
    frame.writeDerived(result, true, check());
    frame.writeDerived(['second'], null, {
      ...unknown,
      left: { key: 'timedOut' },
      right: { literal: true, value: 1 },
      reason: 'invalid',
    });
    expect(frame.hiddenDerivedOutputs()).toEqual([]);
    frame.write(['waitLimitMs'], 900, 'set', { whole: true });
    expect(frame.hiddenDerivedOutputs()).toEqual(['timedOut', 'second']);
    const bundle = finish();
    expect(frame.hiddenDerivedOutputs()).toEqual([]);
    expect(heap.getState()).toMatchObject({ timedOut: true, second: null });
    expect(mirror.getState()).toMatchObject({ timedOut: LOG_PLACEHOLDER, second: LOG_PLACEHOLDER });
    expect(JSON.stringify(bundle)).not.toContain('derivation');
  });

  it('forgets effective output marks if the winning writes change after inspection', () => {
    const { frame, finish } = start();
    frame.writeDerived(result, true, check());
    frame.write(['queuedMs'], 900, 'set', { whole: true });
    expect(frame.hiddenDerivedOutputs()).toEqual(['timedOut']);
    frame.write(result, true, 'set');
    expect(frame.hiddenDerivedOutputs()).toEqual([]);
    expect(finish().overwrite.timedOut).toBe(true);
  });

  it('masks a rejected descriptor before the sink because its operand marks cannot be checked', () => {
    const { heap, mirror, frame, finish } = start();
    expect(
      frame.writeDerived(result, true, { ...check(), left: { key: normaliseStateKey(['child', 'x'.repeat(1024)]) } }),
    ).toBe(false);
    const bundle = finish();
    expect(heap.getState().timedOut).toBe(true);
    expect(mirror.getState().timedOut).toBe(LOG_PLACEHOLDER);
    expect(bundle.overwrite).toEqual({ timedOut: LOG_PLACEHOLDER });
    expect(bundle.trace[0]).not.toHaveProperty('derivation');
  });

  it('leaves the commit bytes unchanged when prefix capture is off', () => {
    const plain = start({}, false);
    const computed = start({}, false);
    plain.frame.write(result, true, 'set');
    expect(computed.frame.writeDerived(result, true, check())).toBe(true);
    expect(JSON.stringify(computed.finish())).toBe(JSON.stringify(plain.finish()));
  });
});
