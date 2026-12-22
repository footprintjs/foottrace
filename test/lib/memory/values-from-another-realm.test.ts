/**
 * Values from another realm: what the record and its readers make of them.
 *
 * Under Jest, and in any `vm` context, `structuredClone` belongs to the outer realm. Every committed
 * object then has another `Object.prototype`, and a cloned `Map` is not `instanceof` this realm's `Map`.
 * One rule per kind (`capture/valueKinds.ts`) keeps the answers equal to the ones in plain Node.
 *
 * Test types: scenario (the real writer over a foreign clone, then the readers), unit (each user of the rule).
 */
import vm from 'node:vm';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { findLastWriter, findReadSources, keysReadFromMap } from '../../../src';
import { shallowCopy } from '../../../src/lib/memory/pathOps';
import { EventLog, RecordFrame, SharedMemory } from '../../../src/write';

const foreign = <T>(source: string): T => vm.runInNewContext(`(${source})`) as T;
/** A clone as another realm makes it. Enough for JSON values, which is all these tests write. */
const foreignClone = foreign<(text: string) => unknown>('(text) => JSON.parse(text)');

afterEach(() => vi.unstubAllGlobals());

describe('a record whose clones come from another realm', () => {
  it.each([
    ['an object', { rate: 1 }],
    ['a list of objects', [{ rate: 1 }, { rate: 2 }]],
  ])('writes no row for %s written again with equal content, so the last writer stays', (_name, value) => {
    vi.stubGlobal('structuredClone', (input: unknown) =>
      input === undefined ? undefined : foreignClone(JSON.stringify(input)),
    );
    const state = new SharedMemory();
    const log = new EventLog({});
    for (const id of ['price', 'again']) {
      const frame = new RecordFrame(state, log, []);
      frame.write(['cfg'], JSON.parse(JSON.stringify(value)), 'set');
      frame.commit(() => ({ stage: id, stageId: id, runtimeStageId: `${id}#0` }));
      frame.release();
    }

    const bundles = log.list();
    expect(bundles.map((bundle) => bundle.trace.length)).toEqual([1, 0]);
    expect(findLastWriter(bundles, 'cfg')?.stageId).toBe('price');
  });
});

describe('the readers of a value from another realm', () => {
  it('keysReadFromMap reads a foreign Map, as it reads this realm’s and a plain object', () => {
    const reads = foreign<Map<string, string[]>>("new Map([['price#0', ['rate']]])");
    expect(reads).not.toBeInstanceOf(Map);
    for (const source of [reads, new Map([['price#0', ['rate']]]), { 'price#0': ['rate'] }]) {
      expect(keysReadFromMap(source).lookup('price#0')).toEqual(['rate']);
      expect(keysReadFromMap(source).lookup('constructor')).toEqual([]);
    }
  });

  it('keysReadFromMap still reads a Map behind a proxy that forwards its methods, as a reactive Map is', () => {
    const reactive = new Proxy(new Map([['price#0', ['rate']]]), {
      get(target, key) {
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    expect(keysReadFromMap(reactive).lookup('price#0')).toEqual(['rate']);
  });

  it('findReadSources says whether a foreign initial state holds the key', () => {
    const initialState = foreign<Record<string, unknown>>('{ rate: 1 }');
    expect(findReadSources([], 0, 'rate', { initialState }).initialStatePresence).toBe('present');
    expect(findReadSources([], 0, 'tax', { initialState }).initialStatePresence).toBe('absent');
  });

  it('a shallow copy of a foreign object shares what is inside it', () => {
    const container = foreign<{ inside: object }>('{ inside: { rate: 1 } }');
    const copy = shallowCopy(container);
    expect(copy).not.toBe(container);
    expect(copy.inside).toBe(container.inside);
  });
});
