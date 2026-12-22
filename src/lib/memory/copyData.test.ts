import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { copyData } from './copyData.js';

/** Every container reachable through own string keys. */
function containers(value: unknown, seen = new Set<object>()): Set<object> {
  if (value === null || typeof value !== 'object' || seen.has(value)) return seen;
  seen.add(value);
  for (const key of Object.keys(value)) containers((value as Record<string, unknown>)[key], seen);
  return seen;
}

function sharesNothing(copy: unknown, original: unknown): void {
  const originals = containers(original);
  for (const container of containers(copy)) expect(originals.has(container)).toBe(false);
}

describe('copyData gives what structuredClone gives', () => {
  it('for any plain data, and shares no container with it', () => {
    const data = fc.oneof(fc.array(fc.jsonValue()), fc.dictionary(fc.string(), fc.jsonValue()));
    fc.assert(
      fc.property(data, (value) => {
        const copy = copyData(value as object);
        expect(copy).toStrictEqual(structuredClone(value));
        sharesNothing(copy, value);
      }),
      { numRuns: 500, seed: 16 },
    );
  });

  const holes = [1, , 3] as unknown[];
  const named = Object.assign([1, 2], { note: { a: 1 } });
  const ownProto = JSON.parse('{"__proto__": {"a": 1}, "b": 2}') as object;
  it.each<[string, object]>([
    ['an array with holes', holes],
    ['an array with a named property', named],
    ['an own __proto__ key', ownProto],
    ['an array with data named constructor', Object.assign([1, , 2], { constructor: 'x' })],
    ['an array with data named slice', Object.assign([1, , 2], { slice: 1 })],
    ['an object without a prototype', Object.assign(Object.create(null) as object, { a: { b: 1 } })],
    ['undefined, NaN, -0 and a bigint', { a: undefined, b: NaN, c: -0, d: 1n }],
    ['a Date in the tree', { at: new Date(5), rows: [{ a: 1 }] }],
    ['a Map in the tree', { map: new Map([['a', { b: 1 }]]) }],
    ['a Set at the top', new Set([{ a: 1 }])],
    ['a typed array at the top', new Float32Array([1, 2.5])],
    ['views of different buffers', { vec: new Uint16Array([1, 2]), raw: new DataView(new ArrayBuffer(4)) }],
    ['a view of a part of its buffer', { vec: new Uint8Array([1, 2, 3, 4]).subarray(1, 3) }],
    ['a Node Buffer', { bytes: Buffer.from('abc') }],
    ['an empty view', { vec: new Uint8Array(0) }],
    ['two views of one buffer', twoViews()],
    [
      'a class instance',
      {
        p: new (class Point {
          x = 1;
        })(),
      },
    ],
  ])('%s', (_name, value) => {
    const copy = copyData(value);
    expect(copy).toStrictEqual(structuredClone(value));
    expect(Object.keys(copy)).toEqual(Object.keys(structuredClone(value)));
    sharesNothing(copy, value);
  });

  it('a view takes its own bytes, not the buffer it was cut from', () => {
    const memory = new Float32Array(1_000);
    memory[10] = 7;
    const cut = copyData({ id: 1, vec: memory.subarray(10, 14) });
    expect(cut.vec.buffer.byteLength).toBe(16);
    expect([...cut.vec]).toEqual([7, 0, 0, 0]);
    expect(copyData(memory.subarray(10, 14)).buffer.byteLength).toBe(16);
  });

  it('two views of one buffer still share one', () => {
    const copy = copyData(twoViews());
    copy.a[1] = 9;
    expect(copy.b[0]).toBe(9);
  });

  it('a value reached twice is one copy reached twice, also from inside a Map', () => {
    const shared = { n: 1 };
    const plain = copyData({ a: shared, b: [shared] });
    expect(plain.b[0]).toBe(plain.a);
    const mixed = copyData({ a: shared, map: new Map([['x', shared]]) });
    expect(mixed.map.get('x')).toBe(mixed.a);
  });

  it('a cycle ends', () => {
    const value: Record<string, unknown> = { a: {} };
    (value.a as Record<string, unknown>).up = value;
    const copy = copyData(value);
    expect((copy.a as Record<string, unknown>).up).toBe(copy);
  });

  it('a tree 20,000 deep does not overflow the stack', () => {
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 20_000; i++) deep = { deep };
    expect(containersDeep(copyData(deep))).toBe(20_001);
  });

  it.each([
    ['a function', { a: () => 1 }],
    ['a symbol', { a: { b: Symbol('x') } }],
  ])('%s is refused as the clone refuses it', (_name, value) => {
    expect(() => copyData(value)).toThrow(/could not be cloned/);
  });
});

function twoViews(): { a: Uint8Array; b: Uint8Array } {
  const memory = new Uint8Array([1, 2, 3, 4]);
  return { a: memory.subarray(0, 2), b: memory.subarray(1, 3) };
}

function containersDeep(value: Record<string, unknown>): number {
  let count = 0;
  for (let at: unknown = value; at !== undefined; at = (at as Record<string, unknown>).deep) count++;
  return count;
}
