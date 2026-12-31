import { describe, expect, it } from 'vitest';
import { findLastWriter, findLastWriterWithBasis, findReadSources } from '../../index.js';
import { LogModel } from './logModel.js';
import type { CommitBundle } from './types.js';

const child = (field: string) => ['a', field].join('\u001f');
function write(a: unknown, masked = false): CommitBundle {
  return {
    idx: 0,
    stage: 'edit',
    stageId: 'edit',
    runtimeStageId: 'edit#0',
    trace: [{ path: 'a', verb: 'set' }],
    updates: {},
    overwrite: { a },
    redactedPaths: masked ? [child('hidden')] : [],
  };
}
describe('saved parent comparisons', () => {
  for (const [label, value, name] of [
    ['array native length', [], 'length'],
    ['string length', 'ab', 'length'],
    ['string character', 'ab', '0'],
    ['list method', ['ok'], 'map'],
  ] as const) {
    it('does not assign a writer to ' + label, () => {
      const model = new LogModel([write(value)], undefined, { root: 'a', value: undefined, saved: true });
      expect(model.lastWriterBefore(child(name), 1)).toBe(-1);
      const removal = new LogModel([write({})], undefined, { root: 'a', value, saved: true });
      expect(removal.lastWriterBefore(child(name), 1)).toBe(-1);
    });
  }
  it('still attributes stored nulls, zero and named fields', () => {
    for (const [value, key] of [
      [{ length: 0 }, 'length'],
      [[null], '0'],
      [{ map: false }, 'map'],
    ] as const) {
      const model = new LogModel([write(value)], undefined, { root: 'a', value: undefined, saved: true });
      expect(model.lastWriterBefore(child(key), 1)).toBe(0);
    }
  });
  it('applies the same rule under a masked ancestor', () => {
    const model = new LogModel([write({ a: [], hidden: 7 }, true)], undefined, {
      root: 'a',
      value: undefined,
      saved: true,
    });
    expect(model.lastWriterBefore(child('a') + '\u001flength', 1)).toBe(-1);
  });
});
const saved = { source: 'saved' } as const;
describe('saved and live lookup on the same JS log', () => {
  it.each([
    [[], 'length'],
    [['ab'], 'map'],
    [['a'], 'concat'],
    ['ab', '0'],
    ['ab', 'length'],
  ] as const)('does not create a child of %j for %s', (value, field) => {
    const edit = write(value);
    const read = { ...write(null), idx: 1, runtimeStageId: 'consumer#1' };
    const log = [edit, read];
    const key = child(field);
    expect(findLastWriter(log, key, 1, saved)).toBeUndefined();
    expect(findLastWriterWithBasis(log, key, 1, saved)).toEqual({ basis: ['never-written'] });
    expect(findReadSources(log, 1, key, saved).before).toBe(-1);
    const seed = { ...saved, initialState: { a: value } };
    expect(findReadSources(log, 1, key, seed).initialStatePresence).toBe('absent');
    expect(findLastWriter([write({})], key, 1, seed)).toBeUndefined();
  });
  it('preserves live string and array lookups across saved calls', () => {
    for (const [value, field] of [
      ['ab', '0'],
      [[], 'length'],
    ] as const) {
      const log = [write(value), { ...write(null), idx: 1, runtimeStageId: 'consumer#1' }];
      const key = child(field);
      const base = { initialState: {} };
      expect(findLastWriter(log, key, 1, base)).toBe(log[0]);
      expect(findLastWriter(log, key, 1, { ...base, ...saved })).toBeUndefined();
      expect(findReadSources(log, 1, key, base).before).toBe(0);
      expect(findLastWriterWithBasis(log, key, 1)).toEqual({ writer: log[0], basis: [] });
    }
  });
  it('does not read a source getter', () => {
    const options = {
      get source(): never {
        throw new Error('accessor');
      },
      initialState: {},
    };
    const log = [write('ab')];
    expect(findLastWriter(log, child('0'), 1, options)).toBe(log[0]);
  });
  it('distinguishes a real length from an array length when changing container kind', () => {
    const options = { ...saved, initialState: { a: [] } };
    const log = [write({ length: 0 }), { ...write([]), idx: 1, runtimeStageId: 's#1' }];
    expect(findLastWriter(log, child('length'), 1, options)).toBe(log[0]);
    expect(findLastWriter(log, child('length'), 2, options)).toBe(log[1]);
    expect(findReadSources(log, 1, child('length'), options).before).toBe(0);
  });
  it('allows arrays inside objects and objects inside arrays', () => {
    const log = [write([{ length: null }])];
    expect(findLastWriter(log, ['a', '0', 'length'].join('\u001f'), 1, saved)).toBe(log[0]);
  });
});
