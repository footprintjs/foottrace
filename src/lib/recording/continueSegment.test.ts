import { describe, expect, it } from 'vitest';
import { createReadSourceRecord, decodeReadSourceSnapshot, RecordFrame, SharedMemory } from '../../write.js';

const address = { logRunId: 'checkout', drillPath: [] };
const owner = { runtimeStageId: 'compare#0' };
const stamp = () => ({ stage: 'measure', stageId: 'measure', runtimeStageId: 'measure#0' });
function setup() {
  const state = new SharedMemory(undefined, { limit: 750 });
  const book = createReadSourceRecord(state, address);
  const frame = new RecordFrame(state, book.log);
  frame.write(['wait'], 805, 'set');
  frame.commit(stamp);
  frame.release();
  return { state, book, frame };
}

describe('native continuation of a read-source record', () => {
  it('preserves commit identity and the untouched base on exactly one continuation of this log', () => {
    const { state, book, frame } = setup();
    expect(frame.sourceSegment()).toBe(1);
    expect(book.continueSegment?.()).toBeUndefined();
    frame.readWithSource([], 'limit', owner);
    frame.release();
    book.retire();
    expect(frame.sourceSegment()).toBeUndefined();
    const before = book.snapshot();
    const next = book.continueSegment?.();
    expect(next?.log).toBe(book.log);
    expect(book.continueSegment?.()).toBeUndefined();
    expect(frame.sourceSegment()).toBe(2);
    expect(frame.readWithSource([], 'wait', owner)).toMatchObject({
      value: 805,
      occurrence: { ordinal: 1, source: { kind: 'committed', commitIdx: 0 } },
    });
    expect(frame.readWithSource([], 'limit', owner)).toMatchObject({
      value: 750,
      occurrence: { ordinal: 2, source: { kind: 'base', base: 2 } },
    });
    frame.release();
    expect(decodeReadSourceSnapshot(next?.snapshot())).toMatchObject({ segment: 2, status: 'captured', address });
    expect(book.snapshot()).toEqual(before);
    next?.retire();
    const third = next?.continueSegment?.();
    const last = new RecordFrame(state, third?.log);
    expect(last.sourceSegment()).toBe(3);
    expect(last.readWithSource([], 'wait', owner).occurrence?.source).toEqual({ kind: 'committed', commitIdx: 0 });
    expect(last.readWithSource([], 'limit', owner).occurrence?.source).toEqual({ kind: 'base', base: 3 });
  });

  it('keeps privacy, unlogged-write and discarded-attempt barriers across the cut', () => {
    const { state, book, frame } = setup();
    frame.write(['private'], 1, 'set', { whole: true });
    frame.commit(stamp);
    frame.release();
    state.setValue([], [], 'outside', 1);
    const abandoned = { ...owner, attemptId: 'compare#0@1' };
    frame.readWithSource([], 'limit', abandoned);
    frame.discard();
    book.retire();
    const next = book.continueSegment?.();
    expect(next?.log).toBe(book.log);
    expect(frame.readWithSource([], 'private', owner).occurrence?.source).toEqual({
      kind: 'unavailable',
      reason: 'redacted',
    });
    expect(frame.readWithSource([], 'outside', owner).occurrence?.source).toEqual({
      kind: 'unavailable',
      reason: 'untracked-write',
    });
    expect(frame.readWithSource([], 'wait', abandoned).occurrence?.disposition).toBe('discarded');
  });

  it.each(['write', 'empty generation', 'log append', 'clear', 'active', 'late read', 'retarget'] as const)(
    'refuses a crossed or unsealed cut after %s',
    (kind) => {
      const { state, book, frame } = setup();
      expect(typeof book.continueSegment).toBe('function');
      if (kind === 'active') frame.readWithSource([], 'wait', owner);
      book.retire();
      if (kind === 'write') state.setValue([], [], 'wait', 805);
      if (kind === 'empty generation') state.applyPatch({}, {}, []);
      if (kind === 'log append') book.log.record({ ...book.log.recorded()[0] });
      if (kind === 'clear') book.log.clear();
      if (kind === 'late read') frame.readWithSource([], 'wait', owner);
      if (kind === 'retarget') createReadSourceRecord(state, address).retire();
      frame.release();
      book.retire();
      expect(book.continueSegment?.()).toBeUndefined();
      expect(frame.sourceSegment()).toBeUndefined();
    },
  );
});
