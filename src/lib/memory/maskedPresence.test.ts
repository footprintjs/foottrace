import { describe, expect, it } from 'vitest';
import {
  commitValueAt,
  commitValueAtWithBasis,
  findReadSources,
  findLastWriterWithBasis,
  stateAt,
} from '../../index.js';
import { EventLog, RecordFrame, SharedMemory } from '../../write.js';
import type { CommitBundle } from './types.js';

const child = 'obj\u001fy';

describe.each(['full', 'delta'] as const)('live masked fields in %s records', (mode) => {
  it.each(['set', 'delete'] as const)('keeps presence when applying a child mask after %s', (verb) => {
    const initialState = { obj: { y: 1 } };
    const state = new SharedMemory(undefined, initialState);
    const events = new EventLog(initialState);
    const frame = new RecordFrame(state, events);
    frame.useEncoding({ commitValues: mode, writeProvenance: 'reads-prefix' });
    frame.write(['obj'], undefined, verb, { fields: ['y'] });
    frame.write(['kept'], 2, 'set');
    frame.commit(() => ({ stage: 'Clear', stageId: 'clear', runtimeStageId: 'clear#0' }));
    frame.release();
    const log = events.list();
    const replay = stateAt({ initialState, commitLog: log }, 0);
    const present = log[0].trace[0].verb !== 'delete';
    expect(replay.skipped).toBeUndefined();
    expect(replay.state.kept).toBe(2);
    expect(Object.hasOwn(replay.state, 'obj')).toBe(present);
    expect(replay.state.obj).toBe(present ? 'REDACTED' : undefined);
    expect(commitValueAtWithBasis(log, 0, 'obj', { initialState }).value).toBe(replay.state.obj);
    expect(commitValueAt(log, 0, 'obj')).toBe(replay.state.obj);
    expect(commitValueAt(log, 0, child)).toBeUndefined();
    expect(log[0].overwrite.obj).toBeUndefined();
  });
});

function mark(idx: number): CommitBundle {
  return {
    idx,
    runtimeStageId: 'mask#' + idx,
    stageId: 'mask',
    stage: 'Mask',
    trace: [],
    overwrite: {},
    updates: {},
    redactedPaths: [child],
  };
}

it('masks an own undefined seed and leaves an absent root absent on the same log', () => {
  const log = [mark(0)];
  const initialState = { obj: undefined };
  expect(stateAt({ initialState, commitLog: log }, 0).state.obj).toBe('REDACTED');
  expect(commitValueAtWithBasis(log, 0, 'obj', { initialState }).value).toBe('REDACTED');
  expect(commitValueAtWithBasis(log, 0, 'obj', { initialState: {} }).value).toBeUndefined();
  expect(commitValueAt(log, 0, 'obj')).toBeUndefined();
  expect(initialState.obj).toBeUndefined();
});

it('distinguishes an own undefined root from an absent one in read and writer explanations', () => {
  const log = [mark(0), { ...mark(1), redactedPaths: [] }];
  const sibling = 'obj\u001fz';
  for (const initialState of [{ obj: undefined }, { obj: null }, {}]) {
    const reason = Object.hasOwn(initialState, 'obj') ? 'redacted' : 'never-written';
    expect(findReadSources(log, 1, sibling, { initialState }).absenceReason).toBe(reason);
    expect(findLastWriterWithBasis(log, sibling, 1, { initialState }).basis).toEqual([reason]);
  }
});

it('carries presence through a later child deletion and clears it on root deletion', () => {
  const log: CommitBundle[] = [
    { ...mark(0), redactedPaths: [], trace: [{ path: 'obj', verb: 'set' }], overwrite: { obj: undefined } },
    { ...mark(1), trace: [{ path: child, verb: 'delete' }] },
    { ...mark(2), trace: [{ path: 'obj', verb: 'delete' }] },
    mark(3),
  ];
  for (const [i, value] of [undefined, 'REDACTED', undefined, undefined].entries()) {
    const { state } = stateAt({ commitLog: log }, i);
    expect(Object.hasOwn(state, 'obj')).toBe(i < 2);
    expect(state.obj).toBe(value);
    expect(commitValueAt(log, i, 'obj')).toBe(value);
  }
});
