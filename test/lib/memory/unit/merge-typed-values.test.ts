/**
 * A merge and the values that have no fields: a Date, a Map, a Set, bytes, a RegExp, an Error.
 *
 * Such a value is one value, so in a merge it replaces, as a number does. Until 4.4.0 the merge took its own
 * enumerable fields, and a Date or a Map has none: `{ at: new Date() }` merged into an object stored `at: {}`.
 * For JSON data nothing changed: the property holds the rule against the one it replaced.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { EventLog } from '../../../../src/lib/memory/EventLog';
import { deepSmartMerge } from '../../../../src/lib/memory/merge';
import { RecordFrame } from '../../../../src/lib/memory/RecordFrame';
import { SharedMemory } from '../../../../src/lib/memory/SharedMemory';

const VALUES: Array<[string, () => object]> = [
  ['Date', () => new Date(5)],
  ['Map', () => new Map([['a', 1]])],
  ['Set', () => new Set([1, 2])],
  ['Uint8Array', () => new Uint8Array([7, 8])],
  ['ArrayBuffer', () => new Uint8Array([7, 8]).buffer],
  ['RegExp', () => /a+/g],
  ['Error', () => new TypeError('no')],
];

describe.each(VALUES)('a merged %s is one value', (_name, make) => {
  it.each([
    ['nothing', {}],
    ['a number', { at: 1 }],
    ['an object', { at: { x: 1 } }],
    ['a list', { at: [1] }],
    ['a Date', { at: new Date(1) }],
    ['a Map', { at: new Map([['b', 2]]) }],
  ])('over %s', (_over, dst) => {
    const value = make();
    expect(deepSmartMerge(dst, { at: value }).at).toBe(value);
    expect(deepSmartMerge(dst, { deep: { at: value } }).deep.at).toBe(value);
  });

  it('an object merged over it replaces it', () => {
    expect(deepSmartMerge({ at: make() }, { at: { x: 1 } })).toEqual({ at: { x: 1 } });
  });

  it.each(['full', 'delta'] as const)('is recorded and read back as itself (%s)', (commitValues) => {
    const state = new SharedMemory(undefined, { order: { id: 1 } });
    const log = new EventLog(state.getState());
    const frame = new RecordFrame(state, log);
    frame.useEncoding({ commitValues, writeProvenance: 'off', nestedReadTracking: false });
    frame.write(['order'], { at: make() }, 'merge');
    expect(frame.read([], 'order')).toEqual({ id: 1, at: make() });
    frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
    expect(state.getState()).toEqual({ order: { id: 1, at: make() } });
    expect(log.materialise()).toEqual(state.getState());
  });
});

it('a class instance is merged by its fields, as the record keeps it', () => {
  class Money {
    constructor(public amount: number) {}
  }
  expect(deepSmartMerge({ price: { currency: 'EUR' } }, { price: new Money(5) })).toEqual({
    price: { currency: 'EUR', amount: 5 },
  });
});

/** The rule before 4.4.0, without its guard against cycles. */
function before(dst: any, src: any): any {
  if (src === null || typeof src !== 'object') return src;
  if (Array.isArray(src)) {
    if (src.length === 0) return [];
    return Array.isArray(dst) ? [...new Set([...dst, ...src])] : [...src];
  }
  const out: any = { ...(dst && typeof dst === 'object' ? dst : {}) };
  for (const k of Object.keys(src)) out[k] = before(Object.hasOwn(out, k) ? out[k] : undefined, src[k]);
  return out;
}

it('JSON data merges as it always did', () => {
  const key = fc.constantFrom('a', 'b', '0');
  const json = fc.letrec((tie) => ({
    v: fc.oneof(
      { depthSize: 'small' },
      fc.constantFrom(0, 1, 's', null, true),
      fc.array(tie('v'), { maxLength: 3 }),
      fc.dictionary(key, tie('v'), { maxKeys: 3 }),
    ),
  })).v;
  fc.assert(
    fc.property(json, json, (dst, src) => {
      expect(JSON.stringify(deepSmartMerge(dst, src))).toBe(JSON.stringify(before(dst, src)));
    }),
    { numRuns: 2_000, seed: 440 },
  );
});
