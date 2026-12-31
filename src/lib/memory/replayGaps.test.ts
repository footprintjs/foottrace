import { LOG_PLACEHOLDER } from './placeholders.js';
import { describe, expect, it } from 'vitest';
import {
  formatSlice,
  formatForwardSlice,
  formatTimeline,
  arrayProvenance,
  elementProvenance,
  forwardSliceForKey,
  keyTimeline,
  sliceForKey,
} from '../slice/index.js';
import {
  commitValueAt,
  commitValueAtWithBasis,
  findLastWriter,
  findLastWriterWithBasis,
  findReadSources,
  readStoredRecord,
  stateAt,
  timeTravel,
} from '../../index.js';
import { EventLog } from './EventLog.js';
import { memorySink } from './sink.js';
import type { CommitBundle, TraceEntry } from './types.js';

function step(
  idx: number,
  trace: TraceEntry[],
  overwrite: Record<string, unknown>,
  updates: Record<string, unknown> = {},
): CommitBundle {
  return { idx, stage: 's', stageId: 's', runtimeStageId: 's#' + idx, trace, overwrite, updates, redactedPaths: [] };
}
const set = (path: string): TraceEntry => ({ verb: 'set', path });
const slot = (n: number) => 'b\u001flist\u001f' + n;
const list = 'b\u001flist';
const initial = () => step(0, [set('b')], { b: { list: [] } });
const changed = (n: number) => step(1, [set('other'), set(slot(n))], { other: 7, b: { list: { [n]: 9 } } });
const reads = () => ['elsewhere'];

describe('gaps and absence', () => {
  it('distinguishes an unreadable step from a clean prefix with no matching writer', () => {
    const log = [step(0, [set('ok')], { ok: 0 }), step(1, [set('x')], {})];
    for (const query of [sliceForKey, forwardSliceForKey, keyTimeline]) {
      expect(query(log, 'z', reads).missing).toBe('log-gap');
      expect(query(log, 'z', reads, { before: 1 }).missing).toBe('never-written');
    }
    for (const text of [
      formatSlice(sliceForKey(log, 'z', reads)),
      formatForwardSlice(forwardSliceForKey(log, 'x', reads)),
      formatTimeline(keyTimeline(log, 'x', reads)),
    ]) {
      expect(text).toContain('skipped step');
      expect(text).not.toMatch(/never written/i);
    }
    expect(forwardSliceForKey(log, 'ok', reads).missing).toBe('log-gap');
    expect(arrayProvenance(log, 'z').missing).toBe('log-gap');
    expect(arrayProvenance(log, 'z', { atIdx: 0 }).missing).toBe('never-written');
    expect(sliceForKey(log, 'ok', reads).missing).toBe('log-gap');
    expect(sliceForKey([...log, step(2, [set('ok')], { ok: 2 })], 'ok', reads).missing).toBeUndefined();
  });
  it('keeps readable items with a gap warning until a complete replacement', () => {
    const log = [step(0, [set('a')], { a: [1] }), step(1, [{ path: 'a', verb: 'append' }], {})];
    expect(elementProvenance(log, 'a', 0)).toMatchObject({ commitIdx: 0, value: 1, valueBasis: ['log-gap'] });
    log.push(step(2, [set('a')], { a: [2] }));
    expect(elementProvenance(log, 'a', 0)).toEqual(expect.objectContaining({ commitIdx: 2, value: 2 }));
    expect(arrayProvenance(log, 'a').basis).toBeUndefined();
  });
  it.each(['append', 'merge'] as const)(
    'rejects an absent nested %s operand atomically, even in the wrong bag',
    (verb) => {
      const payload = { b: { list: [1] } };
      const row = step(
        1,
        [set('other'), { path: list, verb }],
        { other: 7, ...(verb === 'merge' ? payload : {}) },
        verb === 'append' ? payload : {},
      );
      const log = [initial(), row];
      const view = stateAt({ commitLog: log }, 1);
      expect(view.skipped?.map((g) => g.index)).toEqual([1]);
      expect(view.state).toEqual({ b: { list: [] } });
      expect(findLastWriter(log, 'other')).toBeUndefined();
      expect(commitValueAtWithBasis(log, 1, list)).toEqual({ value: [], basis: ['log-gap'] });
      const good = step(
        1,
        row.trace,
        { other: 7, ...(verb === 'append' ? payload : {}) },
        verb === 'merge' ? payload : {},
      );
      expect(stateAt({ commitLog: [initial(), good] }, 1).state).toEqual({ b: { list: [1] }, other: 7 });
    },
  );
  it('accepts a missing child replaced by a later total parent, never the reverse', () => {
    const parent = set('b'),
      child = { path: list, verb: 'append' } as const;
    const log = [initial(), step(1, [child, parent], { b: {} })];
    expect(stateAt({ commitLog: log }, 1).state).toEqual({ b: {} });
    expect(findLastWriter(log, list)).toBe(log[1]);
    expect(stateAt({ commitLog: [initial(), step(1, [parent, child], { b: {} })] }, 1).skipped?.[0].index).toBe(1);
    expect(
      stateAt({ commitLog: [initial(), step(1, [set(list), { path: 'b', verb: 'append' }], { b: [8] })] }, 1)
        .skipped?.[0].index,
    ).toBe(1);
  });
});

describe('portable list writes', () => {
  it('keeps local gap indices when a resume continues an earlier list', () => {
    for (const seed of [{ initialState: { b: { list: [] } } }, {}]) {
      const cursor = timeTravel([
        { commitLog: [initial()] },
        { ...seed, commitLog: [changed(1), step(2, [set('c')], { c: 7 })] },
      ]);
      cursor.last();
      expect(cursor.stateAt()).toMatchObject({
        sourceIdx: 1,
        state: { b: { list: [] }, c: 7 },
        skipped: [{ index: 0 }],
      });
      expect(cursor.stateAt().state).not.toHaveProperty('other');
    }
  });
  it('never needs a future value to check an earlier list or an unrelated seed accessor for attribution', () => {
    const log = [initial(), step(1, [set('b')], { b: () => 1 }), changed(1)];
    expect(stateAt({ commitLog: log }, 0).state).toEqual({ b: { list: [] } });
    const initialState = {
      b: {
        list: [],
        get other() {
          throw Error('getter ran');
        },
      },
    };
    expect(findReadSources([changed(0), step(2, [], {})], 1, 'other', { initialState }).before).toBe(0);
  });
  it('reports the original row after an earlier child was superseded', () => {
    const log = [step(0, [set(list), set('b'), { path: 'b', verb: 'bad' } as unknown as TraceEntry], { b: {} })];
    expect(() => arrayProvenance(log, 'b')).toThrow(expect.objectContaining({ row: 2, commit: 0 }));
  });
  it('keeps an unrelated set when a later merge replaced a child delta with a list', () => {
    const trace: TraceEntry[] = [{ path: list, verb: 'merge' }, set('ok'), { path: 'b', verb: 'merge' }];
    const log = [step(0, trace, { ok: 3 }, { b: [1] })];
    expect(commitValueAt(log, 0, 'ok')).toBe(3);
    expect(stateAt({ commitLog: log }, 0).state).toEqual({ ok: 3, b: [1] });
    expect(stateAt({ commitLog: [step(0, trace, { ok: 3 }, { b: {} })] }, 0).skipped?.[0].index).toBe(0);
  });
  it.each([false, true])('skips the whole step and clears attribution for every root, frozen = %s', (frozen) => {
    const log = [initial(), changed(1), step(2, [], {})];
    if (frozen) {
      for (const c of log) {
        Object.freeze(c.trace);
        Object.freeze(c.overwrite);
        Object.freeze(c.updates);
        Object.freeze(c);
      }
      Object.freeze(log);
    }
    const view = stateAt({ commitLog: log }, 2);
    expect(view.skipped?.map((g) => g.index)).toEqual([1]);
    expect(view.state).toEqual({ b: { list: [] } });
    expect(commitValueAt(log, 1, list)).toEqual([]);
    expect(findLastWriter(log, 'other')).toBeUndefined();
    expect(findLastWriterWithBasis(log, 'b')).toEqual({ basis: ['log-gap'] });
    expect(findReadSources(log, 2, 'other').before).toBe(-1);
    expect(arrayProvenance(log, ['b', 'list'])).toMatchObject({ length: 0, births: [], basis: ['log-gap'] });
    expect(elementProvenance(log, ['b', 'list'], 0)).toBeUndefined();
  });
  it('distinguishes a seeded list, a numeric field, a consecutive write and an explicit null', () => {
    const commitLog = [changed(1)];
    expect(stateAt({ initialState: { b: { list: [] } }, commitLog }, 0).skipped?.[0].index).toBe(0);
    expect(commitValueAtWithBasis(commitLog, 0, list, { initialState: { b: { list: [] } } }).basis).toContain(
      'log-gap',
    );
    expect(stateAt({ initialState: { b: { list: {} } }, commitLog }, 0).state).toMatchObject({
      b: { list: { '1': 9 } },
    });
    expect(stateAt({ initialState: { b: { list: [null] } }, commitLog }, 0).state).toMatchObject({
      b: { list: [null, 9] },
    });
    expect(stateAt({ commitLog: [initial(), changed(0)] }, 1).state).toMatchObject({ b: { list: [9] } });
  });
  it('uses intermediate list lengths, rolls back a gap and accepts later recovery', () => {
    const grow = step(1, [set(slot(0)), set(slot(1))], { b: { list: { '0': 3, '1': 4 } } });
    const log = [initial(), grow, changed(3), changed(2)];
    const result = stateAt({ commitLog: log }, 3);
    expect(result.skipped?.map((g) => g.index)).toEqual([2]);
    expect(result.state).toEqual({ b: { list: [3, 4, 9] }, other: 7 });
    expect(findLastWriter(log, 'b')).toBe(log[3]);
  });
  it('does not invent a birth for a hole in a live array, including with a warning', () => {
    const a: unknown[] = [];
    a[1] = 9;
    const log = [step(0, [set('a')], { a: [] }), step(1, [set('a')], { a })];
    expect(elementProvenance(log, 'a', 0)).toBeUndefined();
    expect(elementProvenance(log, 'a', 1)?.value).toBe(9);
    log.push(step(2, [set('bad')], {}));
    expect(elementProvenance(log, 'a', 0)).toBeUndefined();
    log.push(step(3, [set('a')], { a: [undefined, 9] }));
    expect(elementProvenance(log, 'a', 0)?.commitIdx).toBe(3);
  });
  it('exposes the same gap for a stored log and its replay', () => {
    const address = { logRunId: 'r', drillPath: [] },
      sink = memorySink();
    const events = new EventLog({ b: { list: [] } }, { sink, address });
    events.record({ ...changed(1), idx: 0 });
    events.close('ok');
    const stored = readStoredRecord(sink.entries).log(address)!;
    expect(stored.gaps.map((g) => g.index)).toEqual([0]);
    expect(stateAt(stored.source(), 0).skipped?.map((g) => g.index)).toEqual([0]);
  });
});

describe('live paths beside a mask', () => {
  const saved = { source: 'saved' } as const;
  const k = 'a\u001fs\u001f0';
  const hide = 'a\u001fhidden';
  const visible = (s = 'ab') => step(0, [set('a')], { a: { s, hidden: 7 } });
  for (const masks of [[], [hide]]) {
    it('preserves character attribution with ' + masks.length + ' masks', () => {
      const log = [{ ...visible(), redactedPaths: masks }, step(1, [], {})];
      expect(findLastWriter(log, k, 1)).toBe(log[0]);
      expect(findReadSources(log, 1, k).before).toBe(0);
      expect(commitValueAt(log, 0, k)).toBe('a');
      expect(commitValueAtWithBasis(log, 0, k).value).toBe('a');
      expect(findLastWriter(log, k, 1, saved)).toBeUndefined();
      expect(findReadSources(log, 1, k, saved).before).toBe(-1);
    });
  }
  it('credits a sibling edit that replaces a visible string with an object', () => {
    for (const redactedPaths of [[], [hide]]) {
      const replace = step(1, [set('a\u001fs\u001fnote')], { a: { s: { note: 1 } } });
      const log = [{ ...visible(), redactedPaths }, replace, step(2, [], {})];
      expect(commitValueAt(log, 1, k)).toBeUndefined();
      expect(findLastWriter(log, k, 2)).toBe(replace);
      expect(findReadSources(log, 2, k).before).toBe(1);
      expect(findReadSources(log, 2, k, saved).before).toBe(-1);
    }
  });
  const masked = { ...step(0, [set('a')], { a: ['private'] }), redactedPaths: ['a\u001f0'] };
  const character = 'a\u001f0\u001f0';
  it('does not unmask a scalar on a nested delete', () => {
    const remove = step(1, [{ verb: 'delete', path: 'a\u001f0' }], {});
    const log = [masked, remove, step(2, [], {})];
    expect(commitValueAt(log, 1, character)).toBeUndefined();
    expect(findLastWriter(log, character, 2)).toBeUndefined();
    expect(findReadSources(log, 2, character).before).toBe(-1);
    expect(findReadSources(log, 2, character, saved).before).toBe(-1);
  });
  it('treats an appended literal as new data when it replaces a masked scalar', () => {
    const append = step(1, [{ verb: 'append', path: 'a' }], { a: [LOG_PLACEHOLDER] });
    const log = [masked, append, step(2, [], {})];
    expect(commitValueAt(log, 1, character)).toBe(LOG_PLACEHOLDER[0]);
    expect(findLastWriter(log, character, 2)).toBe(append);
    expect(findReadSources(log, 2, character).before).toBe(1);
    expect(findReadSources(log, 2, character, saved).before).toBe(-1);
  });
  it('distinguishes a hidden character from a visible literal and a replacement', () => {
    const hidden = { ...visible(), redactedPaths: ['a\u001fs'] };
    const log = [hidden, step(1, [set('a')], { a: { s: LOG_PLACEHOLDER } }), step(2, [], {})];
    expect(commitValueAt(log, 0, k)).toBeUndefined();
    expect(findLastWriter(log, k, 1)).toBeUndefined();
    expect(commitValueAt(log, 1, k)).toBe(LOG_PLACEHOLDER[0]);
    expect(findReadSources(log, 2, k).before).toBe(1);
    expect(findReadSources(log, 2, k, saved).before).toBe(-1);
    const merge = (s: string) => step(1, [{ path: 'a', verb: 'merge' }], {}, { a: { s } });
    const other = step(1, [{ path: 'a', verb: 'merge' }], {}, { a: { other: 1 } });
    expect(commitValueAt([hidden, other], 1, k)).toBeUndefined();
    expect(commitValueAt([hidden, merge('ab')], 1, k)).toBe('a');
    expect(commitValueAt([hidden, merge(LOG_PLACEHOLDER)], 1, k)).toBe(LOG_PLACEHOLDER[0]);
    const sibling = [{ ...visible(LOG_PLACEHOLDER), redactedPaths: [hide] }];
    expect(commitValueAt(sibling, 0, k)).toBe(LOG_PLACEHOLDER[0]);
  });
});

describe('timeline attribution across a skipped step', () => {
  const first = step(0, [set('x')], { x: 1 });
  const gap = step(1, [set('x')], {});
  const read = step(2, [], {});
  const lookup = (id: string) => (id === 's#2' ? ['x'] : []);
  it('withholds an uncertain link and keeps the clean prefix and complete replacement', () => {
    const log = [first, gap, read];
    expect(keyTimeline(log, 'x', lookup).missing).toBe('log-gap');
    expect(keyTimeline(log, 'x', lookup, { before: 1 }).moments).toHaveLength(1);
    expect(keyTimeline([first, step(1, [set('x')], { x: 2 }), read], 'x', lookup).moments?.at(-1)).toMatchObject({
      fromWriteIdx: 1,
    });
    expect(
      keyTimeline([first, gap, step(2, [set('x')], { x: 3 }), step(3, [], {})], 'x', (id) =>
        id === 's#3' ? ['x'] : [],
      ).moments?.at(-1),
    ).toMatchObject({ fromWriteIdx: 2 });
  });
  it('checks the cut of the read even when the reader committed later', () => {
    const early = { ...read, beganAt: 1 };
    expect(keyTimeline([first, gap, early], 'x', lookup).moments?.at(-1)).toMatchObject({ fromWriteIdx: 0 });
  });
  it('can still place a view pinned before the gap', () => {
    const view = { ...step(2, [{ ...set('x'), builtOnView: true }], { x: 3 }), viewAt: 1 };
    expect(keyTimeline([first, gap, view], 'x', reads).missing).toBeUndefined();
  });
  it('also withholds uncertain fold and view links', () => {
    const view = step(2, [{ ...set('x'), builtOnView: true }], { x: 3 });
    const fold = step(2, [{ path: 'x', verb: 'merge' }], {}, { x: { y: 2 } });
    for (const edit of [view, fold]) expect(keyTimeline([first, gap, edit], 'x', reads).missing).toBe('log-gap');
  });
});
