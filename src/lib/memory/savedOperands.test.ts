import { describe, it, expect } from 'vitest';
import { EventLog, RecordFrame, SharedMemory } from '../../write.js';
import { stateAt, findLastWriter } from '../../index.js';

function write(
  commitValues: 'full' | 'delta',
  first: 'merge' | 'set',
  parts: string[],
  initial: unknown,
  nested = false,
) {
  const state = new SharedMemory(undefined, {});
  const log = new EventLog(state.getState());
  const frame = new RecordFrame(state, log);
  frame.useEncoding({ commitValues, writeProvenance: 'reads-prefix' });
  const at = nested ? ['box', 'd'] : ['d'];
  const before = structuredClone(initial);
  frame.write(at, initial, first);
  frame.write(at, {}, first === 'merge' ? 'set' : 'merge');
  frame.noteRead([], 'origin');
  frame.write([...at, ...parts], { v: 1 }, first);
  frame.write(['ok'], 1, 'set');
  frame.commit(() => ({ stage: 'Edit', stageId: 'edit', runtimeStageId: 'edit#0' }));
  const live = { initialState: log.getInitialState(), commitLog: log.list() };
  const saved = JSON.parse(JSON.stringify(live));
  const child = parts.reduceRight<unknown>((value, name) => ({ [name]: value }), { v: 1 });
  const d = first === 'set' ? { ...(before as object), ...(child as object) } : child;
  const expected = nested ? { box: { d }, ok: 1 } : { d, ok: 1 };
  expect(state.getState()).toEqual(expected);
  expect(stateAt(live, 0).state).toEqual(expected);
  const view = stateAt(saved, 0);
  expect(view.skipped).toBeUndefined();
  expect(view.state).toEqual(expected);
  const options = { source: 'saved', initialState: saved.initialState } as const;
  expect(saved.commitLog[0].trace).toContainEqual(expect.objectContaining({ path: 'ok', readKeys: ['origin'] }));
  expect(findLastWriter(saved.commitLog, 'ok', 1, options)).toBe(saved.commitLog[0]);
  expect(findLastWriter(saved.commitLog, [...at, ...parts].join('\u001f'), 1, options)).toBe(saved.commitLog[0]);
  expect(initial).toEqual(before);
}
describe.each(['full', 'delta'] as const)('JSON operand storage (%s)', (mode) => {
  describe.each(['merge', 'set'] as const)('after a %s holding a list', (verb) => {
    it('preserves the field after the parent becomes an object', () => write(mode, verb, ['x'], []));
    it('preserves a real field called length', () => write(mode, verb, ['length'], []));
    it('handles an intermediate field and a nested parent', () => write(mode, verb, ['01', 'inner'], [], true));
    it('preserves the intended numeric siblings of a nonempty list', () => write(mode, verb, ['x'], [2]));
    it('retains a numeric object key without growing a sparse array', () => write(mode, verb, ['4'], []));
    it('keeps the ordinary object control', () => write(mode, verb, ['x'], {}));
  });
});
