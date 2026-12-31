import { describe, expect, it } from 'vitest';
import {
  commitValueAt,
  commitValueAtWithBasis,
  findLastWriter,
  findLastWriterWithBasis,
  findReadSources,
  readStoredRecord,
  stateAt,
} from '../../index.js';
import { normalisePath } from '../record-paths/codec.js';
import { EventLog } from './EventLog.js';
import { memorySink } from './sink.js';
import { TransactionBuffer } from './TransactionBuffer.js';
import type { CommitBundle } from './types.js';

function row(idx: number, overwrite: Record<string, unknown>, path = 'a'): CommitBundle {
  return {
    stageId: 's',
    stage: 's',
    runtimeStageId: 's#' + idx,
    idx,
    overwrite,
    updates: {},
    trace: [{ path, verb: 'set' }],
    redactedPaths: [],
  };
}

const child = normalisePath(['a', 'x']);
function broken(idx: number): CommitBundle {
  return { ...row(idx, { a: 9 }), redactedPaths: {} } as unknown as CommitBundle;
}
function snapshot(log: CommitBundle[], frozen: boolean) {
  if (frozen) {
    for (const c of log) {
      c.trace.forEach(Object.freeze);
      for (const field of [c.trace, c.overwrite, c.updates, c.redactedPaths, c]) Object.freeze(field);
    }
    Object.freeze(log);
  }
  return log;
}

describe.each([false, true])('a gap keeps the last readable state, frozen = %s', (frozen) => {
  it.each(['invalid masks', 'missing value'])('reports uncertainty until the next full write for %s', (kind) => {
    const bad = kind === 'invalid masks' ? broken(1) : row(1, {});
    const log = snapshot([row(0, { a: 1 }), bad, row(2, { a: 4 })], frozen);
    expect(commitValueAtWithBasis(log, 0, 'a')).toEqual({ value: 1, basis: [] });
    expect(findLastWriterWithBasis(log, 'a', 1)).toEqual({ writer: log[0], basis: [] });
    expect(commitValueAtWithBasis(log, 1, 'a')).toEqual({ value: 1, basis: ['log-gap'] });
    expect(findLastWriterWithBasis(log, 'a', 2)).toEqual({ basis: ['log-gap'] });
    expect(stateAt({ commitLog: log }, 1)).toMatchObject({ state: { a: 1 }, skipped: [{ index: 1 }] });
    expect(commitValueAt(log, 1, 'a')).toBe(1);
    expect(findLastWriter(log, 'a', 2)).toBeUndefined();
    expect(findReadSources(log, 2, 'a')).toEqual({ before: -1, during: [], initialStatePresence: 'unknown' });
    expect(commitValueAtWithBasis(log, 2, 'a')).toEqual({ value: 4, basis: [] });
    expect(findLastWriterWithBasis(log, 'a', 3)).toEqual({ writer: log[2], basis: [] });
  });

  it('rejects the entire commit when a second set lacks its own nested payload', () => {
    const bad = row(1, { a: {}, b: 8 }, 'b');
    bad.trace.push({ verb: 'set', path: child });
    const log = snapshot([row(0, { a: { x: 1 } }), bad], frozen);
    expect(stateAt({ commitLog: log }, 1)).toMatchObject({ state: { a: { x: 1 } }, skipped: [{ index: 1 }] });
    expect(commitValueAt(log, 1, child)).toBe(1);
    expect(findLastWriter(log, 'b')).toBeUndefined();
  });

  it('keeps a real null, an own undefined slot and an explicit delete distinct from a missing payload', () => {
    const remove = row(2, {});
    remove.trace[0].verb = 'delete';
    const log = snapshot([row(0, { a: undefined }), row(1, { a: null }), remove], frozen);
    expect(commitValueAtWithBasis(log, 0, 'a').basis).toEqual(['deleted']);
    expect(commitValueAtWithBasis(log, 1, 'a')).toEqual({ value: null, basis: [] });
    expect(commitValueAtWithBasis(log, 2, 'a').basis).toEqual(['deleted']);
    expect(stateAt({ commitLog: log }, 2).skipped).toBeUndefined();
  });
});

it('distinguishes a real live full-mode delete from a missing value after JSON serialization', () => {
  const buffer = new TransactionBuffer({ a: 3 });
  buffer.delete(['a']);
  const patch = buffer.commit();
  const live = { ...row(0, {}), ...patch, redactedPaths: [...patch.redactedPaths] };
  expect(live.trace[0].verb).toBe('set');
  expect(Object.hasOwn(live.overwrite, 'a')).toBe(true);
  const initialState = { a: 3 };
  expect(stateAt({ initialState, commitLog: [live] }, 0).skipped).toBeUndefined();
  const saved = JSON.parse(JSON.stringify(live));
  expect(Object.hasOwn(saved.overwrite, 'a')).toBe(false);
  expect(stateAt({ initialState, commitLog: [saved] }, 0)).toMatchObject({ state: { a: 3 }, skipped: [{ index: 0 }] });
});

it('does not lose the skipped position when a stored record has already been admitted', () => {
  const address = { logRunId: 'run', drillPath: [] };
  const sink = memorySink();
  const events = new EventLog({}, { sink, address });
  events.record(row(0, { a: 1 }));
  events.record(row(1, { a: 2 }));
  events.close('ok');
  const entries = sink.entries.map((e) =>
    e.kind === 'commit' && e.bundle.idx === 1 ? { ...e, bundle: { ...e.bundle, overwrite: {} } } : e,
  );
  const stored = readStoredRecord(entries).log(address)!;
  expect(stored.gaps.map((g) => g.index)).toEqual([1]);
  const log = [...stored.commitLog];
  expect(findLastWriter(log, 'a')).toBeUndefined();
  expect(findLastWriterWithBasis(log, 'a')).toEqual({ basis: ['log-gap'] });
  expect(commitValueAtWithBasis(log, 1, 'a')).toEqual({ value: 1, basis: ['log-gap'] });
  expect(commitValueAt(log, 1, 'a')).toBe(1);
});

it('restores the value after an enclosing replacement and the writer only when the child changes', () => {
  const log = [row(0, { a: { x: 2 } }), broken(1), row(2, { a: { x: 2 } }), row(3, { a: { x: 3 } })];
  expect(commitValueAtWithBasis(log, 1, child)).toEqual({ value: 2, basis: ['log-gap'] });
  expect(commitValueAtWithBasis(log, 2, child)).toEqual({ value: 2, basis: [] });
  expect(findLastWriterWithBasis(log, child, 3)).toEqual({ basis: ['log-gap'] });
  expect(findLastWriterWithBasis(log, child, 4)).toEqual({ writer: log[3], basis: [] });
});

it('distinguishes proof of a later partial writer from proof of the whole value', () => {
  const merge = { ...row(2, {}), trace: [{ verb: 'merge' as const, path: 'a' }], updates: { a: { y: 2 } } };
  const log = [row(0, { a: { x: 1 } }), broken(1), merge, row(3, { b: 3 }, 'b'), row(4, { a: null })];
  expect(commitValueAtWithBasis(log, 3, 'a')).toEqual({ value: { x: 1, y: 2 }, basis: ['log-gap'] });
  expect(findLastWriterWithBasis(log, 'a', 4)).toEqual({ writer: merge, basis: [] });
  expect(commitValueAtWithBasis(log, 4, 'a')).toEqual({ value: null, basis: [] });
  expect(findLastWriterWithBasis(log, 'a')).toEqual({ writer: log[4], basis: [] });
});

it('reports the latest gap and never infers absence, even after a prior delete', () => {
  const drop = { ...row(2, {}), trace: [{ path: 'a', verb: 'delete' as const }] };
  const log = [row(0, { a: 1 }), broken(1), drop, row(3, {})];
  expect(commitValueAtWithBasis(log, 2, 'a')).toEqual({ value: undefined, basis: ['deleted'] });
  expect(findLastWriterWithBasis(log, 'a', 3)).toEqual({ writer: drop, basis: [] });
  expect(commitValueAtWithBasis(log, 3, 'a')).toEqual({ value: undefined, basis: ['log-gap'] });
  expect(findLastWriterWithBasis(log, 'a')).toEqual({ basis: ['log-gap'] });
  expect(commitValueAtWithBasis(log, 3, 'other', { initialState: { other: 4 } }).value).toBe(4);
  expect(commitValueAtWithBasis(log, 3, 'other').basis).not.toContain('never-written');
});

it('preserves the independent redaction warning across a later gap', () => {
  const log = [{ ...row(0, { a: { x: 1 } }), redactedPaths: [child] }, row(1, {})];
  expect(commitValueAtWithBasis(log, 1, child)).toEqual({ value: 'REDACTED', basis: ['log-gap', 'redacted'] });
  expect(findLastWriterWithBasis(log, child)).toEqual({ basis: ['log-gap', 'redacted'] });
});

it('tests the actual path in overwrite, including literal dots and empty names', () => {
  for (const name of ['x.y', '', 'n']) {
    const valid = row(0, { [name]: null }, name);
    const bad = row(1, {}, name);
    bad.updates = { [name]: 3 };
    expect(stateAt({ commitLog: [valid, bad] }, 1)).toMatchObject({ state: { [name]: null }, skipped: [{ index: 1 }] });
  }
});

it('does not follow inherited slots or read a getter while admitting a set', () => {
  let calls = 0;
  const inherited = Object.create({ x: 3 });
  const getter = Object.defineProperty({}, 'x', {
    get() {
      calls++;
      return 3;
    },
  });
  for (const a of [inherited, getter]) {
    const log = [row(0, { a }, child)];
    expect(stateAt({ commitLog: log }, 0).skipped?.[0].index).toBe(0);
    expect(findLastWriterWithBasis(log, child)).toEqual({ basis: ['log-gap'] });
  }
  expect(calls).toBe(0);
});

it('keeps a real live child edit whose value was replaced by the parent within the step', () => {
  const initialState = { a: { x: 3 } };
  const buffer = new TransactionBuffer(initialState);
  buffer.set(['a', 'x'], 4);
  buffer.set(['a'], {});
  const patch = buffer.commit();
  const live = { ...row(0, {}), ...patch, redactedPaths: [...patch.redactedPaths] };
  expect(live.trace.map((t) => t.path)).toEqual([child, 'a']);
  expect(live.overwrite).toEqual({ a: {} });
  const answer = stateAt({ initialState, commitLog: [live] }, 0);
  expect(answer.state).toEqual({ a: {} });
  expect(answer.skipped).toBeUndefined();
  expect(commitValueAtWithBasis([live], 0, 'a')).toEqual({ value: {}, basis: [] });
});

it('keeps a gap on a partial append and clears it only on an independent replacement', () => {
  const append = { ...row(2, { a: [2] }), trace: [{ path: 'a', verb: 'append' as const }] };
  const log = [row(0, { a: [1] }), row(1, {}), append, row(3, { a: [9] })];
  expect(commitValueAtWithBasis(log, 2, 'a')).toEqual({ value: [1, 2], basis: ['log-gap'] });
  expect(findLastWriterWithBasis(log, 'a', 3)).toEqual({ writer: append, basis: [] });
  expect(commitValueAtWithBasis(log, 3, 'a')).toEqual({ value: [9], basis: [] });
});

it('rejects a missing root even when a child row was superseded and does not confuse a prefix with a parent', () => {
  for (const [parent, overwrite] of [
    ['a', {}],
    ['ab', { ab: 2 }],
  ] as const) {
    const bad = row(0, overwrite, child);
    bad.trace.push({ path: parent, verb: 'set' });
    expect(stateAt({ commitLog: [bad] }, 0).skipped?.map((g) => g.index)).toEqual([0]);
  }
});
