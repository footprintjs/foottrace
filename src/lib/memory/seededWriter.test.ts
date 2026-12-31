import { describe, expect, it } from 'vitest';
import {
  stateAt,
  findLastWriter,
  findLastWriterWithBasis,
  findReadSources,
  commitValueAtWithBasis,
} from '../../index.js';
import type { CommitBundle, TraceEntry } from './types.js';

const path = (...parts: string[]) => parts.join('\u001f');
const row = (verb: TraceEntry['verb'], ...parts: string[]): TraceEntry => ({ verb, path: path(...parts) });
function step(
  trace: TraceEntry[],
  overwrite: Record<string, unknown>,
  updates: Record<string, unknown> = {},
): CommitBundle {
  return { stage: 's', stageId: 's', runtimeStageId: 's#0', idx: 0, redactedPaths: [], trace, overwrite, updates };
}

describe('last writer with starting state', () => {
  const edit = step([row('set', 'a', 'note'), row('set', 'ok')], { a: { note: 9 }, ok: 1 });
  const list = { initialState: { a: [] } };
  const object = { initialState: { a: {} } };
  it.each([true, false])('uses the whole starting state for admission, frozen log = %s', (frozen) => {
    const log = [edit];
    if (frozen) Object.freeze(log);
    expect(findLastWriter(log, 'ok')).toBe(edit);
    expect(findLastWriter(log, 'ok', undefined, list)).toBeUndefined();
    expect(findLastWriterWithBasis(log, 'ok', 1, list)).toEqual({ basis: ['log-gap'] });
    expect(findLastWriter(log, 'ok', 1, object)).toBe(edit);
    expect(findLastWriterWithBasis(log, 'a', 1, object)).toEqual({ writer: edit, basis: ['nested-rows'] });
    expect(findLastWriter(log, 'ok')).toBe(edit);
    expect(list.initialState.a).toEqual([]);
  });
  it('counts a removal but ignores an unchanged child when replacing a parent', () => {
    const key = path('cfg', 'x');
    const seed = { initialState: { cfg: { x: 1 } } };
    const remove = step([row('set', 'cfg')], { cfg: {} });
    const same = step([row('set', 'cfg')], { cfg: { x: 1 } });
    expect(findLastWriter([remove], key)).toBeUndefined();
    expect(findLastWriter([remove], key, undefined, seed)).toBe(remove);
    expect(findLastWriter([same], key)).toBe(same);
    expect(findLastWriterWithBasis([same], key, 1, seed)).toEqual({ basis: ['never-written'] });
    expect(findLastWriter([], key, 0, seed)).toBeUndefined();
  });
  it('keeps the exclusive prefix and only restores credit after a repair', () => {
    const repair = step([row('set', 'ok')], { ok: 2 });
    const log = [edit, repair];
    expect(findLastWriterWithBasis(log, 'ok', 0, list)).toEqual({ basis: ['never-written'] });
    expect(findLastWriterWithBasis(log, 'ok', 1, list)).toEqual({ basis: ['log-gap'] });
    expect(findLastWriterWithBasis(log, 'ok', 2, list)).toEqual({ writer: repair, basis: [] });
    Object.defineProperty(log, 1, {
      get() {
        throw new Error('outside prefix');
      },
    });
    expect(findLastWriter(log, 'ok', 1, list)).toBeUndefined();
  });
  it('uses data properties only and keeps validation of other roots', () => {
    const initialState = {
      a: [],
      get ok() {
        throw new Error('getter');
      },
    };
    expect(findLastWriter([edit], 'ok', 1, { initialState })).toBeUndefined();
    expect(
      findLastWriter([edit], 'ok', 1, {
        get initialState(): never {
          throw new Error('base getter');
        },
      }),
    ).toBe(edit);
  });
  it('does not require stage labels on typed log queries', () => {
    const log = [step([row('set', 'x')], { x: 1 })];
    for (const field of ['stage', 'stageId', 'runtimeStageId']) Reflect.deleteProperty(log[0], field);
    expect(findLastWriter(log, 'x', 1, object)).toBe(log[0]);
  });
  it('keeps later redactions out of the explanation', () => {
    const masked = { ...step([], {}), redactedPaths: ['cfg'] };
    const key = path('cfg', 'x');
    const seed = { initialState: { cfg: { x: 1 } } };
    expect(findLastWriterWithBasis([masked], key, 0, seed)).toEqual({ basis: ['never-written'] });
    expect(findLastWriterWithBasis([masked], key, 1, seed)).toEqual({ basis: ['redacted'] });
  });
});
describe('list operands expose only stored items', () => {
  it.each(['set', 'merge'] as const)('never borrows the native length for a %s', (verb) => {
    const make = (a: unknown) =>
      step(
        [row(verb, 'a', 'length'), row('set', 'ok')],
        verb === 'set' ? { a, ok: 1 } : { ok: 1 },
        verb === 'merge' ? { a } : {},
      );
    const options = { initialState: { a: {} } };
    for (const a of [[], [2], {}]) {
      const log = [make(a), step([], {})];
      const result = stateAt({ commitLog: log, ...options }, 1);
      expect(result.state).toEqual(options.initialState);
      expect(result.skipped?.map((g) => g.index)).toEqual([0]);
      expect(findLastWriter(log, 'ok')).toBeUndefined();
      expect(findLastWriterWithBasis(log, 'ok', 1, options)).toEqual({ basis: ['log-gap'] });
      expect(commitValueAtWithBasis(log, 0, 'ok').basis).toContain('log-gap');
      expect(findReadSources(log, 1, 'ok', options).before).toBe(-1);
    }
    const good = make({ length: 0 });
    expect(stateAt({ commitLog: [good], ...options }, 0).state).toEqual({ a: { length: 0 }, ok: 1 });
    expect(findLastWriter([good], 'ok', 1, options)).toBe(good);
  });
  it('accepts real indices and distinguishes live fields from missing saved operands', () => {
    const make = (key: string, a: unknown) => step([row('set', 'a', key, 'x')], { a });
    const value = { x: 7 };
    const good = make('0', [value]);
    const live = make('item', Object.assign([], { item: value }));
    const saved = JSON.parse(JSON.stringify(live));
    expect(findLastWriter([good], 'a')).toBe(good);
    expect(findLastWriter([live], 'a')).toBe(live);
    expect(findLastWriter([saved], 'a')).toBeUndefined();
  });
});
