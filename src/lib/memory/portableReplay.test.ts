import { describe, expect, it } from 'vitest';
import { stateAt, commitValueAt, commitValueAtWithBasis, findLastWriter, findReadSources } from '../../index.js';
import { arrayProvenance, elementProvenance } from '../slice/index.js';
import { TransactionBuffer } from './TransactionBuffer.js';
import type { CommitBundle, TraceEntry } from './types.js';

const path = (...parts: string[]) => parts.join('\u001f');
const row = (verb: TraceEntry['verb'], ...parts: string[]): TraceEntry => ({ verb, path: path(...parts) });
function step(
  i: number,
  trace: TraceEntry[],
  overwrite: Record<string, unknown>,
  updates: Record<string, unknown> = {},
): CommitBundle {
  return { stage: 's', stageId: 's', runtimeStageId: 's#' + i, idx: i, redactedPaths: [], trace, overwrite, updates };
}
function assertSkipped(first: CommitBundle, change: CommitBundle) {
  const log = [first, change, step(2, [], {})];
  const before = stateAt({ commitLog: log }, 0).state;
  for (const input of [log, Object.freeze(structuredClone(log)) as CommitBundle[]]) {
    const after = stateAt({ commitLog: input }, 2);
    expect(after.skipped?.map((g) => g.index)).toEqual([1]);
    expect(after.state).toEqual(before);
    expect(commitValueAtWithBasis(input, 1, 'ok').basis).toContain('log-gap');
    expect(findLastWriter(input, 'ok')).toBeUndefined();
    expect(findReadSources(input, 2, 'ok').before).toBe(-1);
  }
}

describe('parent merge proof', () => {
  const first = step(0, [row('set', 'c')], { c: [10, 20] });
  const rows = [row('merge', 'c', '1'), row('merge', 'c'), row('set', 'ok')];
  it('refuses missing data that a nonempty union could retain', () => {
    assertSkipped(first, step(1, rows, { ok: 2 }, { c: [7] }));
    assertSkipped(first, step(1, [row('merge', 'c', '0', 'y'), ...rows.slice(1)], { ok: 2 }, { c: [7] }));
  });
  it('a clear covers a missing child without first creating a sparse slot', () => {
    const log = [first, step(1, [row('merge', 'c', '4'), ...rows.slice(1)], { ok: 2 }, { c: [] })];
    expect(stateAt({ commitLog: log }, 1).state).toEqual({ c: [], ok: 2 });
    expect(findLastWriter(log, path('c', '4'))).toBe(log[1]);
  });
  it.each(['full', 'delta'] as const)('matches the %s recorder on a child followed by a parent merge', (mode) => {
    const initialState = { c: { y: {} }, b: 0 };
    const buffer = new TransactionBuffer(structuredClone(initialState), mode);
    buffer.merge(['c', 'y'], {});
    buffer.merge(['c'], [1]);
    buffer.set(['b'], 2);
    const expected = structuredClone(buffer.peek([])),
      data = buffer.commit();
    const wire = JSON.parse(JSON.stringify({ ...step(0, [], {}), ...data, redactedPaths: [...data.redactedPaths] }));
    const after = stateAt({ initialState, commitLog: [wire] }, 0);
    expect(after.state).toEqual(expected);
    expect(after.skipped).toBeUndefined();
  });
});
describe('list properties and append tails', () => {
  const first = step(0, [row('set', 'a')], { a: [1] });
  it.each(['01', '-1', '+0', 'note', 'length', '4294967295'])(
    'rejects list field %s but accepts it in an object',
    (name) => {
      const change = step(1, [row('set', 'ok'), row('set', 'a', name)], { ok: 2, a: { [name]: 0 } });
      assertSkipped(first, change);
      const plain = step(0, [row('set', 'a')], { a: {} });
      expect(stateAt({ commitLog: [plain, change] }, 1).state).toEqual({ a: { [name]: 0 }, ok: 2 });
    },
  );
  it('checks intermediate parents and every write inside the same commit', () => {
    const change = step(
      1,
      [row('set', 'ok'), row('set', 'a', '0'), row('merge', 'a', '0', 'bad', 'leaf')],
      { ok: 1, a: { 0: [] } },
      { a: { 0: { bad: { leaf: 5 } } } },
    );
    assertSkipped(first, change);
  });
  it.each([7, null, false, {}, 'tail'])('refuses %j as a tail and preserves the prior list', (tail) => {
    const change = step(1, [row('set', 'ok'), row('append', 'a')], { ok: 1, a: tail });
    assertSkipped(first, change);
    expect(arrayProvenance([first, change], 'a')).toMatchObject({ length: 1, basis: ['log-gap'] });
    expect(elementProvenance([first, change], 'a', 0)?.commitIdx).toBe(0);
    const log = [first, change, step(2, [row('append', 'a')], { a: [7] })];
    expect(commitValueAt(log, 2, 'a')).toEqual([1, 7]);
  });
  it('allows a covering redaction but not a mask on a sibling', () => {
    const change = step(1, [row('append', 'a')], { a: 'REDACTED' });
    assertSkipped(first, { ...change, redactedPaths: ['a2'] });
    const visible = stateAt({ commitLog: [first, { ...change, redactedPaths: ['a'] }] }, 1);
    expect(visible.state).toEqual({ a: 'REDACTED' });
    expect(visible.skipped).toBeUndefined();
  });
});
