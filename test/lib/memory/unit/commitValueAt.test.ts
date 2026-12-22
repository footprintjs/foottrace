/**
 * Unit tests — `commitValueAt(commitLog, idx, key)` (#13c-B).
 *
 * The migration helper for the one real semantic break of delta mode:
 * "read `bundle.overwrite[key]` as the full value written". Folds
 * verb-qualified entries (set anchor + append tails + merge deltas +
 * delete resets) back into the full value at any commit index — the per-key
 * slice of `applySmartMerge` replay.
 */
import * as fc from 'fast-check';

import { deepFreeze } from '../../../../src/lib/capture/freeze';
import { commitValueAt } from '../../../../src/lib/memory/commitLogUtils';
import { queryWork } from '../../../../src/lib/memory/keyPaths';
import { logModel } from '../../../../src/lib/memory/logModel';
import { nativeGet } from '../../../../src/lib/memory/pathOps';
import type { CommitBundle } from '../../../../src/lib/memory/types';
import { applySmartMerge } from '../../../../src/lib/memory/verbs';
import { DELIM } from '../../../../src/lib/record-paths/codec';

let nextIdx = 0;
function bundle(
  trace: CommitBundle['trace'],
  overwrite: Record<string, unknown> = {},
  updates: Record<string, unknown> = {},
): CommitBundle {
  return {
    idx: nextIdx,
    stage: `S${nextIdx}`,
    stageId: `s${nextIdx++}`,
    runtimeStageId: `s${nextIdx}#${nextIdx}`,
    trace,
    redactedPaths: [],
    overwrite,
    updates,
  };
}

/** Put `value` at `path` in a payload. */
function put(payload: Record<string, any>, path: string[], value: unknown): void {
  const last = path.length - 1;
  const parent = path.slice(0, last).reduce((at, segment) => {
    if (at[segment] === null || typeof at[segment] !== 'object') at[segment] = {};
    return at[segment];
  }, payload);
  parent[path[last]] = value;
}

/** The value of `key` after commit `idx`, from a full replay of the log. */
function applied(log: CommitBundle[], idx: number, key: string): unknown {
  let state: unknown = {};
  for (const { updates, overwrite, trace } of log.slice(0, idx + 1)) {
    state = applySmartMerge(state, updates, overwrite, trace as never);
  }
  return nativeGet(state, key.split(DELIM));
}

beforeEach(() => {
  nextIdx = 0;
});

describe('Unit: commitValueAt (#13c-B)', () => {
  it('folds a set anchor plus append tails into the full array', () => {
    const log = [
      bundle([{ path: 'history', verb: 'set' }], { history: [1] }),
      bundle([{ path: 'history', verb: 'append' }], { history: [2] }),
      bundle([{ path: 'history', verb: 'append' }], { history: [3, 4] }),
    ];
    expect(commitValueAt(log, 0, 'history')).toEqual([1]);
    expect(commitValueAt(log, 1, 'history')).toEqual([1, 2]);
    expect(commitValueAt(log, 2, 'history')).toEqual([1, 2, 3, 4]);
  });

  it('a later set RE-ANCHORS — earlier appends are superseded', () => {
    const log = [
      bundle([{ path: 'tags', verb: 'set' }], { tags: ['a'] }),
      bundle([{ path: 'tags', verb: 'append' }], { tags: ['b'] }),
      bundle([{ path: 'tags', verb: 'set' }], { tags: ['z'] }), // e.g. a shrink fallback
      bundle([{ path: 'tags', verb: 'append' }], { tags: ['y'] }),
    ];
    expect(commitValueAt(log, 3, 'tags')).toEqual(['z', 'y']);
  });

  it('matches findLastWriter(...).overwrite[key] semantics on full-mode logs (set-only)', () => {
    const log = [bundle([{ path: 'k', verb: 'set' }], { k: 'v1' }), bundle([{ path: 'k', verb: 'set' }], { k: 'v2' })];
    expect(commitValueAt(log, 0, 'k')).toBe('v1');
    expect(commitValueAt(log, 1, 'k')).toBe('v2');
  });

  it('returns undefined for a never-written key and after a delete', () => {
    const log = [
      bundle([{ path: 'k', verb: 'set' }], { k: 1 }),
      bundle([{ path: 'k', verb: 'delete' }], { k: undefined }),
    ];
    expect(commitValueAt(log, 1, 'ghost')).toBeUndefined();
    expect(commitValueAt(log, 1, 'k')).toBeUndefined();
    expect(commitValueAt(log, 0, 'k')).toBe(1); // before the delete
  });

  it('a delete inside a string leaves the string, also when the last write on the container was a merge', () => {
    const log = [
      bundle([{ path: 'a', verb: 'set' }], { a: { b: 'xy' } }),
      bundle([{ path: 'a', verb: 'merge' }], {}, { a: { c: 1 } }),
      bundle([{ path: `a${DELIM}b${DELIM}0`, verb: 'delete' }]),
    ];
    expect(commitValueAt(log, 2, `a${DELIM}b${DELIM}0`)).toBe('x');
    expect(commitValueAt(log, 2, `a${DELIM}c${DELIM}0`)).toBeUndefined();
  });

  it('a deleted nested key costs its own rows, not every row beside it', () => {
    const cost = (beside: number) => {
      const rows = Array.from({ length: beside }, (_, i) =>
        bundle([{ path: `runs${DELIM}b${i}`, verb: 'set' }], { runs: { [`b${i}`]: i } }),
      );
      const key = `runs${DELIM}tax${DELIM}rate`;
      const log = [
        ...rows,
        bundle([{ path: key, verb: 'set' }], { runs: { tax: { rate: 1 } } }),
        bundle([{ path: key, verb: 'delete' }]),
      ];
      const model = logModel(log);
      model.valueAt('runs', 0); // the rows under the root are gathered once a model
      const before = queryWork.units;
      expect(model.valueAt(key, log.length - 1)).toBeUndefined();
      expect(model.valueAt(key, log.length - 2)).toBe(1);
      return queryWork.units - before;
    };
    expect(cost(2000)).toBeLessThan(cost(20) + 50);
  });

  it('a delete inside a string leaves it, also when one commit replaced the container and then added to it', () => {
    const key = `a${DELIM}1${DELIM}0`;
    for (const verb of ['merge', 'append'] as const) {
      const added = { a: ['xy'] };
      const log = [
        bundle(
          [
            { path: 'a', verb: 'set' },
            { path: 'a', verb },
          ],
          verb === 'append' ? { a: ['q', 'xy'] } : { a: ['q'] },
          verb === 'merge' ? added : {},
        ),
        bundle([{ path: key, verb: 'delete' }]),
      ];
      expect(commitValueAt(log, 1, key)).toBe(applied(log, 1, key));
    }
  });

  it('a key that was only ever updated costs its own rows, not every row beside it', () => {
    const key = `runs${DELIM}tax${DELIM}scratch`;
    const cost = (beside: number) => {
      const log = [
        bundle([{ path: key, verb: 'merge' }], {}, { runs: { tax: { scratch: { a: 1 } } } }),
        ...Array.from({ length: beside }, (_, i) =>
          bundle([{ path: `runs${DELIM}b${i}`, verb: 'merge' }], {}, { runs: { [`b${i}`]: { i } } }),
        ),
        bundle([{ path: key, verb: 'merge' }], {}, { runs: { tax: { scratch: { b: 2 } } } }),
      ];
      const model = logModel(log);
      model.valueAt('runs', 0); // the rows under the root are gathered once a model
      const before = queryWork.units;
      expect(model.valueAt(key, log.length - 2)).toEqual({ a: 1 });
      expect(model.valueAt(key, log.length - 1)).toEqual({ a: 1, b: 2 });
      return queryWork.units - before;
    };
    expect(cost(2000)).toBeLessThan(cost(20) + 50);
  });

  it('a top-level key that was only ever updated is folded once, not again at every question', () => {
    // Frozen, as the engine serves a log: the model keeps generations of the key and folds on from the last one.
    const log = deepFreeze(
      Array.from({ length: 200 }, (_, i) =>
        i % 2
          ? bundle([{ path: 'acc', verb: 'merge' }], {}, { acc: { [`g${i}`]: i } })
          : bundle([{ path: `acc${DELIM}f${i}`, verb: 'set' }], { acc: { [`f${i}`]: i } }),
      ),
      'indices',
    );
    const before = queryWork.units;
    for (let i = 0; i < log.length; i++) expect(commitValueAt(log, i, 'acc')).toEqual(applied(log, i, 'acc'));
    // One look at the rows up to the question is 200 * 201 / 2; folding them all again would double it.
    expect(queryWork.units - before).toBeLessThan(1.25 * ((200 * 201) / 2));
  });

  it('a delete inside a string leaves it, also when the string is an item of a list the log replaced', () => {
    const key = `a${DELIM}1${DELIM}0`;
    const log = [bundle([{ path: 'a', verb: 'set' }], { a: ['q', 'xy'] }), bundle([{ path: key, verb: 'delete' }])];
    expect(commitValueAt(log, 1, key)).toBe('x');
  });

  it('agrees with a full replay on logs of strings, lists and every verb, two rows a commit', () => {
    const segment = fc.constantFrom('a', 'b', '0', '1');
    const path = fc.array(segment, { minLength: 1, maxLength: 3 });
    const value = fc.oneof(
      fc.constantFrom<unknown>('xy', 'q', '', 1, null),
      fc.array(fc.constantFrom('xy', 'q'), { maxLength: 2 }),
      fc.dictionary(segment, fc.constantFrom<unknown>('xy', ['q'], 1), { maxKeys: 2 }),
    );
    const row = fc.record({ path, value, verb: fc.constantFrom('set' as const, 'merge' as const, 'delete' as const) });
    const commits = fc.array(fc.array(row, { minLength: 1, maxLength: 2 }), { minLength: 1, maxLength: 5 });
    fc.assert(
      fc.property(commits, path, (specs, asked) => {
        const log = specs.map((rows) => {
          const overwrite = {};
          const updates = {};
          for (const { path: at, value: written, verb } of rows) {
            // Copied, because the values above share lists and `put` writes into what is there.
            const own: unknown = JSON.parse(JSON.stringify(written));
            if (verb !== 'delete') put(verb === 'set' ? overwrite : updates, ['root', ...at], own);
          }
          return bundle(
            rows.map(({ path: at, verb }) => ({ path: ['root', ...at].join(DELIM), verb })),
            overwrite,
            updates,
          );
        });
        const key = ['root', ...asked].join(DELIM);
        for (let i = 0; i < log.length; i++) expect(commitValueAt(log, i, key)).toEqual(applied(log, i, key));
      }),
      { numRuns: 3000 },
    );
  });

  it('a set after a delete re-establishes the value', () => {
    const log = [
      bundle([{ path: 'k', verb: 'set' }], { k: 1 }),
      bundle([{ path: 'k', verb: 'delete' }], { k: undefined }),
      bundle([{ path: 'k', verb: 'set' }], { k: 2 }),
    ];
    expect(commitValueAt(log, 2, 'k')).toBe(2);
  });

  it('folds merge deltas onto the set anchor with deepSmartMerge semantics', () => {
    const log = [
      bundle([{ path: 'cfg', verb: 'set' }], { cfg: { a: 1 } }),
      bundle([{ path: 'cfg', verb: 'merge' }], {}, { cfg: { b: 2 } }),
    ];
    expect(commitValueAt(log, 1, 'cfg')).toEqual({ a: 1, b: 2 });
  });

  it('merge with NO set anchor folds from absent (the documented initial-state blind spot)', () => {
    const log = [bundle([{ path: 'cfg', verb: 'merge' }], {}, { cfg: { b: 2 } })];
    expect(commitValueAt(log, 0, 'cfg')).toEqual({ b: 2 });
  });

  it('idx beyond the log clamps to the end; idx before the first touch returns undefined', () => {
    const log = [bundle([], {}), bundle([{ path: 'k', verb: 'set' }], { k: 1 })];
    expect(commitValueAt(log, 99, 'k')).toBe(1);
    expect(commitValueAt(log, 0, 'k')).toBeUndefined();
  });

  it('returns a DETACHED clone — mutating the result never edits the log', () => {
    const log = [bundle([{ path: 'list', verb: 'set' }], { list: [{ v: 1 }] })];
    const out = commitValueAt(log, 0, 'list') as Array<{ v: number }>;
    out[0].v = 99;
    expect((log[0].overwrite.list as Array<{ v: number }>)[0].v).toBe(1);
  });

  it('handles duplicate full-mode trace entries on one path (replays each, last value wins)', () => {
    // Full-mode bundles may carry duplicate {path, verb:'set'} entries — each
    // replays the same final value; the fold must stay correct.
    const log = [
      bundle(
        [
          { path: 'k', verb: 'set' },
          { path: 'k', verb: 'set' },
        ],
        { k: 'final' },
      ),
    ];
    expect(commitValueAt(log, 0, 'k')).toBe('final');
  });
});
