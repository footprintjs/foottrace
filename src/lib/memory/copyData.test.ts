import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { copyData } from './copyData.js';

/** A `Map` whose methods answer something else than its slots hold: the clone reads the slots. */
class OddMap extends Map<string, number> {
  override forEach(): void {}
  override entries(): never {
    return [] as never;
  }
}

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

  it('for any tree of what a record holds: the same types, bytes, order and shared parts', () => {
    const memory = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const leaf = fc.oneof(
      fc.constantFrom<unknown>(1, 'a', null, undefined, NaN, -0, 2n, true),
      fc.constantFrom<() => unknown>(
        () => new Date(5),
        () => new Date(NaN),
        () => new Uint8Array([1, 2]),
        () => memory.subarray(2, 4),
        () => new Float32Array([1.5]),
        () => new DataView(new ArrayBuffer(3), 1),
        () => /x/g,
        () => new RangeError('no'),
      ).map((make) => make()), // prettier-ignore
    );
    // A program that builds a tree part by part: each part may take parts made before it, so parts are shared.
    const part = fc.record({
      kind: fc.constantFrom('object', 'array', 'map', 'set', 'holes'),
      own: fc.array(leaf, { maxLength: 3 }),
      earlier: fc.array(fc.nat(30), { maxLength: 3 }),
      loop: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(part, { minLength: 1, maxLength: 9 }), (parts) => {
        const made: any[] = [];
        for (const { kind, own, earlier, loop } of parts) {
          const inside = [...own, ...earlier.filter((at) => at < made.length).map((at) => made[at])];
          let one: any;
          if (kind === 'map') one = new Map(inside.map((value, i) => [i % 2 === 0 ? value : `k${i}`, inside[i]]));
          else if (kind === 'set') one = new Set(inside);
          else if (kind === 'object') one = Object.fromEntries(inside.map((value, i) => [`f${i}`, value]));
          else one = kind === 'holes' ? [, ...inside, ,] : inside; // prettier-ignore
          if (loop && kind === 'map') one.set(one, one);
          else if (loop && kind === 'set') one.add(one);
          else if (loop) one.me = one;
          made.push(one);
        }
        const value = { all: made[made.length - 1], last: made[made.length - 2] };
        const originals = new WeakMap<object, object>();
        const copy = copyData(value, originals);
        expect(outline(copy)).toEqual(outline(structuredClone(value)));
        expect(partsOf(copy).some((one) => partsOf(value).includes(one))).toBe(false);
        for (const one of partsOf(copy)) {
          if (one instanceof Map)
            for (const key of one.keys()) if (isObject(key)) expect(originals.has(key)).toBe(true);
        }
      }),
      { numRuns: 2_000, seed: 16 },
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
    [
      'a Map at the top, with an object as a key',
      new Map<unknown, unknown>([
        [{ id: 1 }, new Date(1)],
        ['b', NaN],
        [NaN, new Set([1])],
      ]),
    ],
    ['a subclass of a Map, with methods of its own', new OddMap([['a', 1]])],
    ['a Date with a field', { at: Object.assign(new Date(5), { note: 1 }) }],
    ['an error', { failed: new RangeError('no') }],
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

  it('also beside a Date, and inside a Map or a Set', () => {
    const memory = new Float32Array(1_000);
    const row = () => ({ at: new Date(1), vec: memory.subarray(10, 14) });
    expect(copyData(row()).vec.buffer.byteLength).toBe(16);
    expect(copyData(new Map([['a', row()]])).get('a')?.vec.buffer.byteLength).toBe(16);
    expect([...copyData(new Set([row()]))][0].vec.buffer.byteLength).toBe(16);
  });

  it('a view of a buffer that can change its size keeps the whole buffer, and its length', () => {
    const Resizable = ArrayBuffer as unknown as new (length: number, options: object) => ArrayBuffer;
    const memory = new Resizable(8, { maxByteLength: 16 });
    const copy = copyData({ vec: new Uint8Array(memory, 2, 2) }).vec;
    expect(copy.buffer).toMatchObject({ byteLength: 8, resizable: true, maxByteLength: 16 });
    expect([copy.byteOffset, copy.byteLength]).toEqual([2, 2]);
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

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** What is directly inside `value`, by the way of its kind. */
function inside(value: object): [string, unknown][] {
  if (value instanceof Map) return [...value].flatMap(([key, held], i) => [[`key ${i}`, key], [`held ${i}`, held]]); // prettier-ignore
  if (value instanceof Set) return [...value].map((member, i) => [`member ${i}`, member]);
  return ArrayBuffer.isView(value) ? [] : Object.entries(value);
}

/** Every object in `value`, itself included, each once. */
function partsOf(value: unknown): object[] {
  const seen = new Set<object>();
  const open = [value];
  for (let at = open.pop(); open.length > 0 || at !== undefined; at = open.pop()) {
    if (!isObject(at) || seen.has(at)) continue;
    seen.add(at);
    open.push(...inside(at).map(([, held]) => held));
  }
  return [...seen];
}

/** `value` written out: each object once, with its type, its own content, and numbers for the objects inside it. */
function outline(value: unknown): unknown[] {
  const numbers = new Map<object, number>();
  const rows: unknown[] = [];
  const open: object[] = [];
  const name = (part: unknown): unknown => {
    if (!isObject(part)) return part;
    if (!numbers.has(part)) {
      numbers.set(part, numbers.size);
      open.push(part);
    }
    return `#${numbers.get(part)}`;
  };
  name(value);
  for (let at = open.shift(); at !== undefined; at = open.shift()) {
    const type = Object.prototype.toString.call(at);
    const slot = ArrayBuffer.isView(at)
      ? [...new Uint8Array(at.buffer, at.byteOffset, at.byteLength)]
      : at instanceof Date || at instanceof RegExp || at instanceof Error
      ? String(at)
      : (at as { length?: unknown }).length;
    rows.push([type, slot, inside(at).map(([key, held]) => [key, name(held)])]);
  }
  return rows;
}

function twoViews(): { a: Uint8Array; b: Uint8Array } {
  const memory = new Uint8Array([1, 2, 3, 4]);
  return { a: memory.subarray(0, 2), b: memory.subarray(1, 3) };
}

function containersDeep(value: Record<string, unknown>): number {
  let count = 0;
  for (let at: unknown = value; at !== undefined; at = (at as Record<string, unknown>).deep) count++;
  return count;
}
