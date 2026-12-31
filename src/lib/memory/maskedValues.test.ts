import { describe, expect, it } from 'vitest';
import {
  stateAt,
  commitValueAt,
  commitValueAtWithBasis,
  findLastWriter,
  findReadSources,
  findLastWriterWithBasis,
} from '../../index.js';
import type { CommitBundle } from './types.js';
const key = 'items\u001f1';
const first = 'items\u001f0';
function step(idx: number, redactedPaths: string[] = [], items: unknown = [8, 2]): CommitBundle {
  return {
    idx,
    runtimeStageId: 's#' + idx,
    stageId: 's',
    stage: 's',
    trace: [{ path: 'items', verb: 'set' }],
    overwrite: { items },
    updates: {},
    redactedPaths,
  };
}
function immutable(log: CommitBundle[]) {
  for (const c of log) {
    c.trace.forEach(Object.freeze);
    for (const value of [c.trace, c.overwrite, c.updates, c.redactedPaths, c]) Object.freeze(value);
  }
  Object.freeze(log);
  return log;
}
describe.each([false, true])('masked value readers on a frozen log = %s', (frozen) => {
  const logged = (...rows: CommitBundle[]) => (frozen ? immutable(rows) : rows);
  it('hides both the declared array element and its sibling from every value lookup', () => {
    const log = logged(step(0, [first]));
    expect(commitValueAt(log, 0, 'items')).toBe('REDACTED');
    expect(stateAt({ commitLog: log }, 0).state.items).toBe('REDACTED');
    for (const path of [first, key]) {
      expect(commitValueAt(log, 0, path)).toBeUndefined();
      expect(commitValueAtWithBasis(log, 0, path)).toEqual({ value: undefined, basis: ['redacted'] });
      expect(findLastWriterWithBasis(log, path)).toEqual({ basis: ['redacted'] });
    }
  });
  it('returns independent copies, keeps object siblings, and distinguishes a later replacement', () => {
    const log = logged(step(0, [first], { 0: 8, 1: 2 }), step(1, [first]), step(2));
    const object = commitValueAt(log, 0, 'items') as Record<string, unknown>;
    expect(object).toEqual({ 0: 'REDACTED', 1: 2 });
    object['1'] = 7;
    expect(commitValueAtWithBasis(log, 0, key)).toEqual({ value: 2, basis: [] });
    expect(commitValueAt(log, 1, key)).toBeUndefined();
    expect(commitValueAtWithBasis(log, 2, key)).toEqual({ value: 2, basis: [] });
    expect((log[0].overwrite.items as number[])[0]).toBe(8);
  });
  it('uses supplied base values only for the current value query', () => {
    const log = logged({ ...step(0, [first]), trace: [], overwrite: {} });
    expect(commitValueAtWithBasis(log, 0, key, { initialState: { items: [8, 2] } }).basis).toContain('redacted');
    expect(commitValueAtWithBasis(log, 0, key, { initialState: { items: { 0: 8, 1: 2 } } }).value).toBe(2);
    expect(commitValueAt(log, 0, 'items')).toBeUndefined();
  });
  it.each([{}, null, 'items', [3]].map((bad) => ({ bad })))(
    'skips an invalid list $bad without exposing its write',
    ({ bad }) => {
      const damaged = { ...step(1), redactedPaths: bad } as unknown as CommitBundle;
      const log = logged(step(0, [], [4, 5]), damaged, step(2, [], [9, 7]));
      expect(findLastWriter(log, key, 2)).toBeUndefined();
      expect(findLastWriter(log, 'items', 2)).toBeUndefined();
      expect(commitValueAt(log, 1, 'items')).toEqual([4, 5]);
      expect(commitValueAtWithBasis(log, 1, key).value).toBe(5);
      expect(findLastWriter(log, key, 3)).toBe(log[2]);
      expect(commitValueAt(log, 2, key)).toBe(7);
    },
  );
});

it('honours a live patch’s native mask set without accepting a malformed saved object', () => {
  const paths = new Set([first]);
  const live = { ...step(0), redactedPaths: paths } as unknown as CommitBundle;
  const log = [live, step(1)];
  expect(stateAt({ commitLog: log }, 0)).toMatchObject({ state: { items: 'REDACTED' }, redactedPaths: [first] });
  expect(commitValueAt(log, 0, key)).toBeUndefined();
  expect(findReadSources(log, 1, key)).toEqual({
    before: -1,
    during: [],
    initialStatePresence: 'unknown',
    absenceReason: 'redacted',
  });
  Object.freeze(paths);
  paths.clear();
  expect(commitValueAt(log, 0, key)).toBe(2);
  expect(stateAt({ commitLog: JSON.parse(JSON.stringify(log)) }, 0).skipped?.[0]?.index).toBe(0);
});

it('keeps a legacy placeholder for direct value lookups but compares canonical replay values', () => {
  const log = [step(0, ['items'], '[REDACTED]'), step(1, ['items'], 'private')];
  expect(stateAt({ commitLog: log }, 0).state.items).toBe('REDACTED');
  expect(commitValueAt(log, 0, 'items')).toBe('[REDACTED]');
  expect(commitValueAtWithBasis(log, 0, 'items').value).toBe('[REDACTED]');
  expect(commitValueAt(log, 1, 'items')).toBe('REDACTED');
});

it('keeps a historical marker across sibling edits until the field itself is replaced', () => {
  const log = [
    step(0, [first], { 0: '[REDACTED]', 1: 1 }),
    { ...step(1, [], { 1: 2 }), trace: [{ path: key, verb: 'set' as const }] },
    { ...step(2, [], { 0: 'clear' }), trace: [{ path: first, verb: 'set' as const }] },
  ];
  expect(commitValueAt(log, 0, first)).toBe('[REDACTED]');
  expect(commitValueAt(log, 1, first)).toBe('[REDACTED]');
  expect(commitValueAtWithBasis(log, 1, first)).toEqual({ value: '[REDACTED]', basis: ['redacted'] });
  expect(stateAt({ commitLog: log }, 1).state.items).toEqual({ 0: 'REDACTED', 1: 2 });
  expect(commitValueAt(log, 2, first)).toBe('clear');
});
