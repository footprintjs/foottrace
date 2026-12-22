/**
 * `deepEqual` on sets, maps, and values that share parts or point back at themselves.
 *
 * A set and a map are compared in order, member by member, because code reads that order. The first
 * difference ends the comparison, and a pair of objects is compared once however often it is met.
 */
import { describe, expect, it } from 'vitest';

import { deepEqual } from '../../../../src/lib/memory/equality.js';
import { TransactionBuffer } from '../../../../src/lib/memory/TransactionBuffer.js';

describe('deepEqual — an object met in a set and again beside it', () => {
  it('two different objects stay different', () => {
    const o1 = { v: 1 };
    const o2 = { v: 2 };
    const a = [new Set([o1, { v: 2 }]), o1];
    const b = [new Set([o2, { v: 1 }]), o2];
    expect(deepEqual(o1, o2)).toBe(false);
    expect(deepEqual(a, b)).toBe(false);
  });

  it('so do two that sit deeper', () => {
    const inner1 = { v: 1 };
    const inner2 = { v: 2 };
    const a = [
      new Set([
        { same: 0, box: inner1 },
        { same: 0, box: { v: 2 } },
      ]),
      inner1,
    ];
    const b = [
      new Set([
        { same: 0, box: inner2 },
        { same: 0, box: { v: 1 } },
      ]),
      inner2,
    ];
    expect(deepEqual(a, b)).toBe(false);
  });

  it('and two in a set inside a set', () => {
    const o1 = { v: 1 };
    const o2 = { v: 2 };
    const a = [new Set([new Set([o1, { v: 2 }])]), o1];
    const b = [new Set([new Set([o2, { v: 1 }])]), o2];
    expect(deepEqual(a, b)).toBe(false);
  });

  it('the net-change filter records the change such a value hides', () => {
    const o1 = { v: 1 };
    const o2 = { v: 2 };
    const before = { k: [new Set([o1, { v: 2 }]), o1] };
    const buffer = new TransactionBuffer(before, 'full');
    buffer.set(['k'], [new Set([o2, { v: 1 }]), o2]);
    expect(buffer.commit().trace.map((row) => row.path)).toEqual(['k']);
  });
});

describe('deepEqual — a subclass with methods of its own is compared by what it holds, as the clone reads it', () => {
  class Odd extends Map<string, number> {
    override entries(): never {
      return [] as never;
    }
    override [Symbol.iterator](): never {
      return this.entries();
    }
  }
  class OddSet extends Set<number> {
    override values(): never {
      return [] as never;
    }
    override [Symbol.iterator](): never {
      return this.values();
    }
  }

  it('on either side', () => {
    const map = new Map([['a', 1]]);
    expect([deepEqual(map, new Odd(map)), deepEqual(new Odd(map), map)]).toEqual([true, true]);
    expect([deepEqual(map, new Odd([['a', 2]])), deepEqual(new Odd([['a', 2]]), map)]).toEqual([false, false]);
    const set = new Set([1]);
    expect([deepEqual(set, new OddSet(set)), deepEqual(new OddSet(set), set)]).toEqual([true, true]);
    expect([deepEqual(set, new OddSet([2])), deepEqual(new OddSet([2]), set)]).toEqual([false, false]);
  });
});

describe('deepEqual — a pair is compared once', () => {
  /**
   * `depth` levels, each a set of two objects that share the level below. The innermost object counts
   * how often it is read, so the tests count comparisons and need no clock.
   */
  function shared(depth: number, leaf: number) {
    const counter = { reads: 0 };
    const innermost = Object.defineProperty({}, 'v', {
      enumerable: true,
      get() {
        counter.reads++;
        return leaf;
      },
    });
    let level: unknown = new Set([innermost]);
    for (let d = 0; d < depth; d++) {
      const below = level;
      level = new Set([
        { n: below, t: 1 },
        { n: below, t: 2 },
      ]);
    }
    return { value: level, counter };
  }
  const DEPTH = 16; // comparing the innermost pair once per path would be 2^16 comparisons

  it('equal values', () => {
    const a = shared(DEPTH, 0);
    const b = shared(DEPTH, 0);
    expect(deepEqual(a.value, b.value)).toBe(true);
    expect(a.counter.reads).toBeLessThanOrEqual(4);
  });

  it('different values', () => {
    const a = shared(DEPTH, 0);
    const b = shared(DEPTH, 1);
    expect(deepEqual(a.value, b.value)).toBe(false);
    expect(a.counter.reads).toBeLessThanOrEqual(4);
  });

  it('a value that shares one object many times, with no set at all, is walked once', () => {
    const counter = { reads: 0 };
    const leaf = () =>
      Object.defineProperty({}, 'v', {
        enumerable: true,
        get() {
          counter.reads++;
          return 1;
        },
      });
    const diamonds = (inner: object) => {
      let level: object = inner;
      for (let d = 0; d < DEPTH; d++) level = { left: level, right: level };
      return level;
    };
    expect(deepEqual(diamonds(leaf()), diamonds(leaf()))).toBe(true);
    expect(counter.reads).toBeLessThanOrEqual(4);
  });
});

describe('deepEqual — values that point back at themselves', () => {
  it('two rings of the same shape are equal, and a ring with one different link is not', () => {
    const ring = (values: number[]) => {
      const nodes = values.map((v) => ({ v, next: null as unknown }));
      nodes.forEach((node, i) => (node.next = nodes[(i + 1) % nodes.length]));
      return nodes[0];
    };
    expect(deepEqual(ring([1, 2, 3]), ring([1, 2, 3]))).toBe(true);
    expect(deepEqual(ring([1, 2, 3]), ring([1, 2, 4]))).toBe(false);
    // The same ring unrolled twice has the same structure: every walk from the start reads the same values.
    expect(deepEqual(ring([1, 2]), ring([1, 2, 1, 2]))).toBe(true);
  });

  it('a ring whose links are doubled is still walked once', () => {
    // Each node points at the next one twice. The second link meets a pair that was found equal
    // only as long as the ring's first pair is; comparing it again each time would double per node.
    const counter = { reads: 0 };
    const ring = (length: number) => {
      const nodes = Array.from({ length }, (_, i) => {
        const node: Record<string, unknown> = { i };
        if (i === length - 1) {
          Object.defineProperty(node, 'mark', {
            enumerable: true,
            get() {
              counter.reads++;
              return 'last';
            },
          });
        }
        return node;
      });
      nodes.forEach((node, i) => {
        node.left = nodes[(i + 1) % length];
        node.right = nodes[(i + 1) % length];
      });
      return nodes[0];
    };
    expect(deepEqual(ring(18), ring(18))).toBe(true);
    expect(counter.reads).toBeLessThanOrEqual(8);
  });

  it('an equal answer that rested on a pair still being compared is not kept when that pair fails', () => {
    // inner(a) and inner(b) look equal only while their owners are assumed equal; the owners differ in `tail`.
    const make = (tail: number) => {
      const owner: Record<string, unknown> = {};
      const inner = { back: owner };
      owner.first = new Set([inner]);
      owner.tail = tail;
      return { owner, inner };
    };
    const a = make(1);
    const b = make(2);
    expect(deepEqual([a.owner, a.inner], [b.owner, b.inner])).toBe(false);
    expect(deepEqual(a.inner, b.inner)).toBe(false);
  });

  it('a member that leads back to its owner: the same shape with two values swapped is different', () => {
    const owner = (v: number, w: number) => {
      const r: Record<string, unknown> = {};
      const members = [
        { back: r, v },
        { back: r, v: w },
      ];
      r.s = new Set(members);
      r.o = members[0];
      return r;
    };
    expect(deepEqual(owner(1, 2), owner(1, 2))).toBe(true);
    expect(deepEqual(owner(1, 2), owner(2, 1))).toBe(false);
  });

  it('a chain that shares each next node twice and points back at its root is walked once', () => {
    const counter = { reads: 0 };
    const chain = (depth: number) => {
      const root: Record<string, unknown> = {};
      let node: Record<string, unknown> = Object.defineProperty({ back: root }, 'leaf', {
        enumerable: true,
        get() {
          counter.reads++;
          return 1;
        },
      });
      for (let d = 0; d < depth; d++) node = { p: node, q: node, back: root };
      root.top = node;
      return root;
    };
    expect(deepEqual(chain(18), chain(18))).toBe(true);
    expect(counter.reads).toBeLessThanOrEqual(8);
  });

  it('a state whose items all share one config that points back at the state is walked once', () => {
    const counter = { reads: 0 };
    const state = (items: number) => {
      const root: Record<string, unknown> = {};
      const cfg: Record<string, unknown> = { owner: root };
      Object.defineProperty(cfg, 'setting', {
        enumerable: true,
        get() {
          counter.reads++;
          return 'on';
        },
      });
      root.cfg = cfg;
      root.items = Array.from({ length: items }, (_, id) => ({ id, cfg }));
      return root;
    };
    expect(deepEqual(state(200), state(200))).toBe(true);
    // One comparison of (cfg, cfg'), not one per item.
    expect(counter.reads).toBeLessThanOrEqual(8);
  });

  it('two parts that are equal only while their owners are taken as equal', () => {
    // r and r2 differ (tail). P is equal to P2 only while r is taken as equal to r2, and G is equal to G2 only through P.
    const record = (tail: number) => {
      const r: Record<string, unknown> = {};
      const P = { back: r };
      const G = { p: P };
      Object.assign(r, { p: P, g: G, tail });
      return { r, G };
    };
    const a1 = record(1);
    const aTwin = record(2);
    const b2 = record(2);
    const bTwin = record(1);
    const a = new Set<unknown>([a1.r, { g: a1.G }, aTwin.r]);
    const b = new Set<unknown>([b2.r, bTwin.r, { g: b2.G }]);
    expect(deepEqual({ g: a1.G }, { g: b2.G })).toBe(false);
    expect(deepEqual(a, b)).toBe(false);
  });

  it('an "equal by assumption" answer is forgotten when the comparison it was made in ends different', () => {
    // f and f2 differ (tail), and both lead back to the two roots. P is equal to P2 only while f is
    // taken as equal to f2.
    const rootA: Record<string, unknown> = {};
    const rootB: Record<string, unknown> = {};
    const member = (root: object, tail: number) => {
      const f: Record<string, unknown> = {};
      const P = { back: f };
      Object.assign(f, { p: P, r: root, tail });
      return { f, P };
    };
    const a1 = member(rootA, 1);
    const aTwin = member(rootA, 2);
    const b2 = member(rootB, 2);
    const bTwin = member(rootB, 1);
    Object.assign(rootA, { s: new Set([a1.f, aTwin.f]), later: a1.P });
    Object.assign(rootB, { s: new Set([b2.f, bTwin.f]), later: b2.P });
    expect(deepEqual(rootA, rootB)).toBe(false);
    expect(deepEqual(rootB, rootA)).toBe(false);
  });

  it('a map that holds a set that holds the map', () => {
    const make = (extra: number) => {
      const map = new Map<string, unknown>();
      map.set('k', new Set([map]));
      map.set('n', extra);
      return map;
    };
    expect(deepEqual(make(1), make(1))).toBe(true);
    expect(deepEqual(make(1), make(2))).toBe(false);
  });
});

describe('deepEqual — the order of a set and a map counts', () => {
  it('a set in a new order is another set, of primitives and of objects', () => {
    expect(deepEqual(new Set([1, 'a', null]), new Set([1, 'a', null]))).toBe(true);
    expect(deepEqual(new Set([1, 'a', null]), new Set([null, 1, 'a']))).toBe(false);
    expect(deepEqual(new Set([{ v: 1 }, { v: 2 }]), new Set([{ v: 1 }, { v: 2 }]))).toBe(true);
    expect(deepEqual(new Set([{ v: 1 }, { v: 2 }]), new Set([{ v: 2 }, { v: 1 }]))).toBe(false);
  });

  it('a map in a new order is another map', () => {
    const map = (...keys: string[]) => new Map(keys.map((key) => [key, { at: key }]));
    expect(deepEqual(map('a', 'b'), map('a', 'b'))).toBe(true);
    expect(deepEqual(map('a', 'b'), map('b', 'a'))).toBe(false);
  });

  it('a map that only moved one entry to the end is a change on the record, and so is a set', () => {
    for (const [before, after] of [
      [
        new Map([
          ['a', 1],
          ['b', 2],
        ]),
        new Map([
          ['b', 2],
          ['a', 1],
        ]),
      ],
      [new Set(['a', 'b']), new Set(['b', 'a'])],
    ]) {
      const buffer = new TransactionBuffer({ recent: before }, 'full');
      buffer.set(['recent'], after);
      const { overwrite, trace } = buffer.commit();
      expect(trace.map((row) => row.path)).toEqual(['recent']);
      expect([...(overwrite.recent as Map<string, number>).keys()]).toEqual(['b', 'a']);
    }
  });

  it('an object key of a map is the same object, unless both maps are copies of one record', () => {
    const key = { id: 1 };
    const map = new Map([[key, 'x']]);
    expect(deepEqual(map, new Map([[key, 'x']]))).toBe(true);
    expect(deepEqual(map, new Map([[{ id: 1 }, 'x']]))).toBe(false);
    expect(deepEqual(map, structuredClone(map), 'copies')).toBe(true);
    expect(deepEqual(map, new Map([[{ id: 2 }, 'x']]), 'copies')).toBe(false);
  });

  it('the order of the keys of an object does not count, as in JSON', () => {
    expect(deepEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
  });

  it('a primitive member is equal to itself only', () => {
    expect(deepEqual(new Set([1, 2]), new Set([1, 3]))).toBe(false);
    expect(deepEqual(new Set([NaN, 0]), new Set([NaN, -0]))).toBe(true);
    expect(deepEqual(new Set(['1']), new Set([1]))).toBe(false);
  });

  it('two equal members of one set need two in the other', () => {
    expect(deepEqual(new Set([{ v: 1 }, { v: 1 }]), new Set([{ v: 1 }, { v: 2 }]))).toBe(false);
  });

  it('a member is compared by content, also when both sets hold it', () => {
    const shared = { v: 1 };
    expect(deepEqual(new Set([{ v: 1 }, shared]), new Set([shared, { v: 1 }]))).toBe(true);
    expect(deepEqual(new Set([{ v: 1 }, shared]), new Set([shared, { v: 2 }]))).toBe(false);
  });

  it('a set that holds itself still ends, and compares by structure', () => {
    const a = new Set<unknown>([1]);
    a.add(a);
    const b = new Set<unknown>([1]);
    b.add(b);
    expect(deepEqual(a, b)).toBe(true);
    const c = new Set<unknown>([2]);
    c.add(c);
    expect(deepEqual(a, c)).toBe(false);
  });

  it('a large set is compared in one pass (no quadratic scan)', () => {
    const n = 200_000;
    const make = () => new Set(Array.from({ length: n }, (_, i) => ({ i })));
    const [a, b] = [make(), make()];
    const started = performance.now();
    expect(deepEqual(a, b)).toBe(true);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
