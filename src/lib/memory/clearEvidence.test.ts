import { describe, expect, it } from 'vitest';
import { commitValueAt, commitValueAtWithBasis, findLastWriter, readStoredRecord, stateAt } from '../../index.js';
import { EventLog, memorySink, RecordFrame, SharedMemory } from '../../write.js';
import type { CommitBundle } from './types.js';

const address = { logRunId: 'clear', drillPath: [] };
function save(mode: 'full' | 'delta', write: (f: RecordFrame) => void) {
  const initialState = { count: 2, box: { x: 7, kept: 5 }, list: [9, 2] };
  const sink = memorySink();
  const log = new EventLog(initialState, { sink, address });
  const frame = new RecordFrame(new SharedMemory(undefined, structuredClone(initialState)), log);
  frame.useEncoding({ commitValues: mode, writeProvenance: 'reads-prefix' });
  write(frame);
  frame.write(['total'], 1, 'set');
  frame.commit(() => ({ stage: 'Clear', stageId: 'clear', runtimeStageId: 'clear#0' }));
  frame.release();
  log.close('ok');
  const live = log.list();
  const wire = JSON.stringify(sink.entries);
  const stored = readStoredRecord(JSON.parse(wire)).log(address)!;
  const commitLog: CommitBundle[] = JSON.parse(JSON.stringify(live));
  return { initialState, live, stored, commitLog };
}

describe.each(['full', 'delta'] as const)('stored clears in %s mode', (mode) => {
  it.each(['set', 'delete', 'null'] as const)('retains a sibling and the own-slot semantics of %s', (action) => {
    const { initialState, live, stored, commitLog } = save(mode, (f) =>
      f.write(['count'], action === 'null' ? null : undefined, action === 'delete' ? 'delete' : 'set'),
    );
    const removed = action === 'delete' && mode === 'delta';
    const marker = action !== 'null' && !removed;
    expect(Object.hasOwn(commitLog[0].trace[0], 'cleared')).toBe(marker);
    expect(stored.complete).toBe(true);
    expect(stored.gaps).toEqual([]);
    for (const rows of [live, commitLog, stored.commitLog]) {
      const replay = stateAt({ initialState, commitLog: rows }, 0);
      expect(replay.skipped).toBeUndefined();
      expect(Object.hasOwn(replay.state, 'count')).toBe(!removed);
      expect(replay.state.count).toBe(action === 'null' ? null : undefined);
      expect(replay.state.total).toBe(1);
      expect(commitValueAtWithBasis([...rows], 0, 'total', { initialState })).toEqual({ value: 1, basis: [] });
      expect(findLastWriter([...rows], 'total', 1, { source: 'saved', initialState })).toBe(rows[0]);
    }
  });
  it('preserves separate nested clears without mutating a frozen wire record', () => {
    const { initialState, commitLog } = save(mode, (f) => {
      f.write(['box', 'x'], undefined, 'set');
      f.write(['count'], undefined, 'set');
    });
    const before = JSON.stringify(commitLog);
    Object.freeze(commitLog[0].overwrite.box);
    Object.freeze(commitLog[0].overwrite);
    Object.freeze(commitLog[0]);
    const view = stateAt({ initialState, commitLog }, 0);
    expect(view.skipped).toBeUndefined();
    expect(view.state.box).toStrictEqual({ x: undefined, kept: 5 });
    expect(Object.hasOwn(view.state, 'count')).toBe(true);
    expect(JSON.stringify(commitLog)).toBe(before);
  });
  it('restores a cleared list element even when the parent write holds the list', () => {
    const { initialState, commitLog, stored } = save(mode, (f) => {
      f.write(['list'], [17, 1], 'set');
      f.write(['list', 0], undefined, 'set');
    });
    const before = JSON.stringify(commitLog);
    expect(stateAt({ initialState, commitLog }, 0).state.list).toStrictEqual([undefined, 1]);
    expect(commitValueAt(commitLog, 0, 'list')).toStrictEqual([undefined, 1]);
    expect(stateAt(stored, 0).state.list).toStrictEqual([undefined, 1]);
    expect(JSON.stringify(commitLog)).toBe(before);
  });
  it('does not mark an earlier clear replaced by a defined write', () => {
    const { commitLog, stored } = save(mode, (f) => {
      f.write(['count'], undefined, 'set');
      f.write(['count'], 3, 'set');
    });
    expect(commitLog[0].trace.every((row) => !Object.hasOwn(row, 'cleared'))).toBe(true);
    expect(stateAt(stored, 0).state.count).toBe(3);
  });
  it('keeps the declared mask after a JSON round trip', () => {
    const { commitLog, initialState } = save(mode, (f) => f.write(['box'], undefined, 'set', { fields: ['x'] }));
    expect(stateAt({ initialState, commitLog }, 0).state.box).toBe('REDACTED');
    expect(commitValueAt(commitLog, 0, 'box')).toBe('REDACTED');
  });
});

it.each(['missing', 'false', 'accessor', 'inherited', 'null', 'number', 'wrong verb', 'missing parent', 'array hole'])(
  'refuses ambiguous or contradictory clear evidence (%s) for the whole commit',
  (kind) => {
    const { commitLog, initialState } = save('full', (f) => f.write(['count'], undefined, 'set'));
    const { trace, overwrite } = commitLog[0];
    const row = trace[0];
    Object.assign(row, { cleared: true });
    if (kind === 'missing') Reflect.deleteProperty(row, 'cleared');
    if (kind === 'false') Object.assign(row, { cleared: false });
    if (kind === 'accessor')
      Object.defineProperty(row, 'cleared', {
        get: () => {
          throw Error('called');
        },
      });
    if (kind === 'inherited') {
      Reflect.deleteProperty(row, 'cleared');
      Object.setPrototypeOf(row, { cleared: true });
    }
    if (kind === 'null') overwrite.count = null;
    if (kind === 'number') overwrite.count = 0;
    if (kind === 'wrong verb') row.verb = 'delete';
    if (kind === 'missing parent') row.path = 'box\u001fx';
    if (kind === 'array hole') {
      row.path = 'list\u001f0';
      overwrite.list = [];
    }
    expect(stateAt({ initialState, commitLog }, 0)).toMatchObject({ state: initialState, skipped: [{ index: 0 }] });
    expect(findLastWriter(commitLog, 'total')).toBeUndefined();
    expect(commitValueAtWithBasis(commitLog, 0, 'total').basis).toContain('log-gap');
  },
);
it('keeps the reason for an unreadable row even when the row equals that reason', () => {
  const commitLog = ['not an object (string)'] as unknown as CommitBundle[];
  expect(stateAt({ commitLog }, 0).skipped).toEqual([{ index: 0, reason: 'not an object (string)' }]);
});

it('restores repeated clears without evaluating unrelated metadata or editing an alias', () => {
  const { commitLog } = save('full', (f) => f.write(['box', 'x'], undefined, 'set'));
  const entry = commitLog[0];
  entry.trace.unshift({ ...entry.trace[0] });
  entry.trace.push({ path: 'copy', verb: 'set' });
  entry.overwrite.copy = entry.overwrite.box;
  Object.defineProperty(entry, 'comment', {
    enumerable: true,
    get: () => {
      throw Error('metadata read');
    },
  });
  const result = stateAt({ commitLog }, 0);
  expect(result.skipped).toBeUndefined();
  expect(result.state.box).toStrictEqual({ x: undefined });
  expect(result.state.copy).toStrictEqual({});
  expect(entry.overwrite.box).toStrictEqual({});
});
