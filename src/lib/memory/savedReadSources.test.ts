import { describe, expect, it, vi } from 'vitest';
import { findReadSources, stateAt } from '../../index.js';
import type { CommitBundle } from './types.js';

const child = 'p\u001fx';
function step(idx: number, overwrite: Record<string, unknown> = {}): CommitBundle {
  return {
    idx,
    runtimeStageId: 's#' + idx,
    stageId: 's',
    stage: 's',
    trace: Object.keys(overwrite).map((path) => ({ path, verb: 'set' as const })),
    redactedPaths: [],
    overwrite,
    updates: {},
  };
}
function broken(idx: number) {
  const part = step(idx, { x: 3 });
  part.trace.push({ path: 'other', verb: 'invalid' as never });
  return part;
}

describe('read sources across replay gaps', () => {
  it('rejects the whole bundle and discards pre-gap attribution without claiming absence', () => {
    const log = [step(0, { x: 2 }), broken(1), step(2)];
    const snapshot = stateAt({ commitLog: log, initialState: {} }, 1);
    expect(snapshot.state).toEqual({ x: 2 });
    expect(snapshot.skipped?.map((gap) => gap.index)).toEqual([1]);
    expect(findReadSources(log, 2, 'x')).toEqual({ before: -1, during: [], initialStatePresence: 'unknown' });
    log[1].trace.pop();
    expect(stateAt({ commitLog: log }, 1).state).toEqual({ x: 3 });
    expect(findReadSources(log, 2, 'x').before).toBe(1);
  });

  it('keeps a pinned read independent of a later damaged commit', () => {
    const log = [step(0, { x: 2 }), broken(1), { ...step(2), beganAt: 1 }];
    expect(findReadSources(log, 2, 'x')).toMatchObject({ before: 0, during: [] });
  });

  it('retains only writers after the last gap in a moving window', () => {
    const log = [step(0, { x: 1 }), step(1, { x: 2 }), broken(2), step(3, { x: 5 }), step(4)];
    expect(findReadSources(log, 4, 'x').before).toBe(3);
    expect(findReadSources([...log.slice(0, 4), { ...step(4), beganAt: 1, sawUntil: 4 }], 4, 'x')).toEqual({
      before: -1,
      during: [3],
      initialStatePresence: 'unknown',
    });
  });

  it('does not let a missing entry, invalid path or invalid patch pass as evidence', () => {
    for (const invalid of [
      null,
      {},
      { ...step(1), trace: [{ path: 4, verb: 'set' }] },
      { ...step(1, { x: 2 }), overwrite: 3 },
    ]) {
      const log = [step(0, { x: 1 }), invalid as CommitBundle, step(2)];
      expect(findReadSources(log, 2, 'x')).toEqual({ before: -1, during: [], initialStatePresence: 'unknown' });
    }
  });

  it('preserves replay values across a gap for later comparisons without crediting an earlier writer', () => {
    const same = { p: { x: 2 } };
    const log = [step(0, same), broken(1), step(2, same), step(3)];
    expect(findReadSources(log, 3, child)).toEqual({ before: -1, during: [], initialStatePresence: 'unknown' });
    log[2] = step(2, { p: { x: 4 } });
    expect(findReadSources(log, 3, child).before).toBe(2);
  });
});

describe('child read sources with a supplied base', () => {
  const base = { initialState: { p: { x: 1 } } };
  it('credits a parent deletion even when the only previous value came from the base', () => {
    const remove: CommitBundle = { ...step(0), trace: [{ path: 'p', verb: 'delete' }] };
    const log = [remove, step(1)];
    expect(findReadSources(log, 1, child, base)).toEqual({ before: 0, during: [], initialStatePresence: 'present' });
    expect(findReadSources(log, 1, child).before).toBe(-1);
    expect(findReadSources([step(0, base.initialState), { ...remove, idx: 1 }, step(2)], 2, child).before).toBe(1);
    expect(
      findReadSources([{ ...remove, trace: [{ path: child, verb: 'delete' }] }, step(1)], 1, child, base).before,
    ).toBe(0);
  });

  it('keeps per-call initial values independent even for the same frozen log', () => {
    const log = Object.freeze(
      [step(0, { p: { x: 1, y: 2 } }), step(1)].map((bundle) => {
        bundle.trace.forEach(Object.freeze);
        Object.freeze(bundle.trace);
        Object.freeze(bundle.overwrite);
        Object.freeze(bundle.updates);
        return Object.freeze(bundle);
      }),
    );
    expect(findReadSources(log, 1, child, base).before).toBe(-1);
    expect(findReadSources(log, 1, child, { initialState: { p: { x: null } } }).before).toBe(0);
    expect(findReadSources(log, 1, child).before).toBe(0);
    expect(findReadSources(log, 1, child, base).before).toBe(-1);
  });

  it('counts only changes across the whole commit within the visible window', () => {
    const noNet = step(0, { p: { x: 2 } });
    noNet.updates = { p: { x: 1 } };
    noNet.trace.push({ path: 'p', verb: 'merge' });
    const log = [noNet, step(1, { p: { x: null } }), { ...step(2), beganAt: 0, sawUntil: 2 }];
    expect(findReadSources(log, 2, child, base)).toEqual({ before: -1, during: [1], initialStatePresence: 'present' });
    expect(base.initialState).toEqual({ p: { x: 1 } });
  });

  it('does not invoke accessors when a parent is replaced', () => {
    const get = vi.fn(() => 1);
    const p = Object.defineProperty({}, 'x', { get });
    const log = [step(0, base.initialState), step(1)];
    expect(findReadSources(log, 1, child, { initialState: { p } }).initialStatePresence).toBe('unknown');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('read source boundaries', () => {
  it.each([true, false])('includes later sibling writes replacing string containers (delete=%s)', (remove) => {
    const log = [step(0, { p: 'abc' })];
    const path = 'p\u001f0';
    if (remove) log.push({ ...step(1), trace: [{ path, verb: 'delete' }] });
    const last = log.length;
    log.push({ ...step(last, { p: { field: 'new' } }), trace: [{ path: 'p\u001ffield', verb: 'set' }] });
    log.push(step(last + 1));
    expect(findReadSources(log, last + 1, path).before).toBe(last);
    log[last + 1].beganAt = 1;
    expect(findReadSources(log, last + 1, path).before).toBe(0);
  });

  it('never runs accessors while comparing an initial value through a parent edit', () => {
    const get = vi.fn(() => {
      throw new Error('unexpected getter');
    });
    const p = Object.defineProperty({ x: 1 }, 'sibling', { enumerable: true, get });
    const merge: CommitBundle = { ...step(0), trace: [{ path: 'p', verb: 'merge' }], updates: { p: { y: 4 } } };
    expect(findReadSources([merge, step(1)], 1, child, { initialState: { p } }).before).toBe(-1);
    const x = Object.defineProperty({}, 'z', { enumerable: true, get });
    const replace = step(0, { p: { x: { z: 2 } } });
    expect(findReadSources([replace, step(1)], 1, child, { initialState: { p: { x } } }).initialStatePresence).toBe(
      'present',
    );
    const proxy = new Proxy({ x: 2 }, { get });
    const same = step(0, { p: { x: 2 } });
    expect(findReadSources([same, step(1)], 1, child, { initialState: { p: proxy } }).before).toBe(-1);
    expect(get).not.toHaveBeenCalled();
  });

  it('uses initial array members when a union can move the queried element', () => {
    const merge: CommitBundle = { ...step(0), trace: [{ path: 'p', verb: 'merge' }], updates: { p: [1, 2, 3] } };
    const initialState = { p: [1, 2] };
    expect(findReadSources([merge, step(1)], 1, 'p\u001f1', { initialState }).before).toBe(-1);
    expect(findReadSources([merge, step(1)], 1, 'p\u001f2', { initialState }).before).toBe(0);
    expect(initialState.p).toEqual([1, 2]);
  });
});
