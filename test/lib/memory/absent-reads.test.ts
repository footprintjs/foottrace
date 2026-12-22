/**
 * A read that found nothing is said by the walk back, by name, and only when the recording names it.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  causalChain,
  type CommitBundle,
  formatCausalChain,
  formatSlice,
  keysReadFromExecutionTree,
  keysReadFromMap,
  sliceForKey,
  sliceToJSON,
} from '../../../src/index.js';
import { queryWork } from '../../../src/lib/memory/keyPaths.js';
import { normalisePath } from '../../../src/lib/record-paths/codec.js';

/** Put `value` at `path` in a payload, nested as the writer nests it. */
function put(payload: Record<string, any>, path: string | string[], value: unknown): void {
  const segments = typeof path === 'string' ? [path] : path;
  const last = segments.length - 1;
  const parent = segments.slice(0, last).reduce((at, segment) => (at[segment] ??= {}), payload);
  parent[segments[last]] = value;
}

function step(id: string, writes: ReadonlyArray<string | string[]>, readKeys?: string[]): CommitBundle {
  const overwrite = {};
  for (const path of writes) put(overwrite, path, 1);
  return {
    stage: id.split('#')[0],
    stageId: id.split('#')[0],
    runtimeStageId: id,
    trace: writes.map((path) => ({
      path: typeof path === 'string' ? path : normalisePath(path),
      verb: 'set' as const,
      ...(readKeys && { readKeys }),
    })),
    overwrite,
    updates: {},
    redactedPaths: [],
  };
}

/** A step that also removes `cleared` keys, as each log mode spells it. */
function clears(id: string, writes: string[], cleared: Array<string | string[]>, mode: 'full' | 'delta' = 'full') {
  const bundle = step(id, mode === 'full' ? [...writes, ...cleared] : writes);
  for (const path of cleared) {
    if (mode === 'full') put(bundle.overwrite, path, undefined);
    else bundle.trace.push({ path: typeof path === 'string' ? path : normalisePath(path), verb: 'delete' });
  }
  return bundle;
}
const chain = (log: CommitBundle[], id: string, tree: unknown[]) =>
  causalChain(log, id, keysReadFromExecutionTree(tree).lookup)!;
const read = (runtimeStageId: string, found: string[], nothing: string[] = [], written?: string[]) => ({
  runtimeStageId,
  stageReads: Object.fromEntries(found.map((key) => [key, 1])),
  ...(nothing.length > 0 && { undefinedReadKeys: nothing }),
  ...(written && { stageWrites: Object.fromEntries(written.map((key) => [key, 1])) }),
});

/** Two branches each write under their own namespace; the join reads the bare names. */
const forkLog = [
  step('load#0', ['order']),
  step('tax#1', [['runs', 'tax', 'taxRate']]),
  step('ship#2', [['runs', 'ship', 'shipping']]),
  step('join#3', ['total']),
];
const forkTree = [read('join#3', ['order'], ['taxRate', 'shipping', 'coupon'])];

describe('a read that found nothing', () => {
  it('is named on the node, with the same name written elsewhere', () => {
    const root = causalChain(forkLog, 'join#3', keysReadFromExecutionTree(forkTree).lookup)!;

    expect(root.absentReads).toEqual({
      keys: ['coupon', 'shipping', 'taxRate'],
      elsewhere: [
        { key: 'shipping', path: normalisePath(['runs', 'ship', 'shipping']), writer: 'ship#2' },
        { key: 'taxRate', path: normalisePath(['runs', 'tax', 'taxRate']), writer: 'tax#1' },
      ],
    });
    // The older field keeps its answer: no commit wrote these names.
    expect(root.preRunReads).toEqual({ code: 'pre-run-origin', keys: ['coupon', 'shipping', 'taxRate'] });
  });

  it('is said in the chain text, the slice text and the slice JSON', () => {
    const reads = keysReadFromExecutionTree(forkTree);
    const line =
      '  last read found nothing: coupon, shipping (written at runs › ship › shipping by ship#2), ' +
      'taxRate (written at runs › tax › taxRate by tax#1)';
    const slice = sliceForKey(forkLog, 'total', reads);

    expect(formatCausalChain(causalChain(forkLog, 'join#3', reads.lookup)!).split('\n')).toEqual([
      'join (join#3) [wrote: total]',
      line,
      '  load (load#0) ← via order [wrote: order]',
    ]);
    expect(formatSlice(slice)).toContain(line);
    expect(sliceToJSON(slice).nodes!['join#3'].absentReads).toEqual(slice.root!.absentReads);
    expect(JSON.parse(JSON.stringify(sliceToJSON(slice)))).toEqual(sliceToJSON(slice));
  });

  it('is said for a key whose last write left no value, beside the edge to that write', () => {
    const log = [clears('clear#0', [], ['coupon']), step('use#1', ['total'])];
    const root = causalChain(log, 'use#1', keysReadFromExecutionTree([read('use#1', [], ['coupon'])]).lookup)!;

    expect(root.parents.map((parent) => parent.runtimeStageId)).toEqual(['clear#0']);
    expect(root.absentReads).toEqual({ keys: ['coupon'] });
    expect(root).not.toHaveProperty('preRunReads');
  });

  it('names no path written after the step began, and no path that only contains the name', () => {
    const log = [
      step('a#0', [['order', 'taxRateOld']]),
      step('use#1', ['total']),
      step('late#2', [['runs', 'tax', 'taxRate']]),
    ];
    const root = causalChain(log, 'use#1', keysReadFromExecutionTree([read('use#1', [], ['taxRate'])]).lookup)!;

    expect(root.absentReads).toEqual({ keys: ['taxRate'] });
  });

  it('still names the branch it could have meant when many later branches write the same name', () => {
    const log = [
      step('tax#0', [['runs', 'tax', 'taxRate']]),
      step('use#1', ['total']),
      ...Array.from({ length: 40 }, (_, i) => step(`late~${i}#${i + 2}`, [['runs', `late~${i}`, 'taxRate']])),
    ];
    const { absentReads } = chain(log, 'use#1', [read('use#1', [], ['taxRate'])]);

    expect(absentReads!.elsewhere!.map((place) => place.writer)).toEqual(['tax#0']);
    expect(absentReads).not.toHaveProperty('moreElsewhere');
  });

  it('lists three paths of a wide fan-out and says there may be more', () => {
    const wide = Array.from({ length: 40 }, (_, i) => step(`item~${i}#${i}`, [['runs', `item~${i}`, 'price']]));
    const log = [...wide, step('sum#40', ['total'])];
    const root = causalChain(log, 'sum#40', keysReadFromExecutionTree([read('sum#40', [], ['price'])]).lookup)!;

    expect(root.absentReads!.elsewhere!.map((place) => place.writer)).toEqual([
      'item~39#39',
      'item~38#38',
      'item~37#37',
    ]);
    expect(root.absentReads!.moreElsewhere).toEqual(['price']);
    expect(formatCausalChain(root)).toContain('by item~37#37, maybe more)');
  });

  it('names no path whose value was removed again, by a delete or with its container', () => {
    const tax = ['runs', 'tax', 'taxRate'];
    const ship = ['runs', 'ship', 'taxRate'];
    const use = [read('use#9', [], ['taxRate'])];
    const last = step('use#9', ['total']);
    const both = [step('tax#1', [tax]), step('ship#2', [ship])];
    const held = (path: string[], writer: string) => ({ key: 'taxRate', path: normalisePath(path), writer });

    expect(chain([...both, last], 'use#9', use).absentReads!.elsewhere).toEqual([
      held(ship, 'ship#2'),
      held(tax, 'tax#1'),
    ]);
    for (const mode of ['full', 'delta'] as const) {
      const log = [...both, clears('tax#3', [], [tax], mode), last];
      expect(chain(log, 'use#9', use).absentReads!.elsewhere).toEqual([held(ship, 'ship#2')]);
    }
    expect(chain([...both, step('reset#3', ['runs']), last], 'use#9', use).absentReads).toEqual({ keys: ['taxRate'] });
  });

  it('says there may be a place when it stopped looking before it found one', () => {
    const paths = Array.from({ length: 14 }, (_, i) => ['runs', `b~${i}`, 'price']);
    const log = [
      ...paths.map((path, i) => step(`b~${i}#${i}`, [path])),
      clears('clear#14', [], paths.slice(1), 'delta'),
      step('sum#15', ['total']),
    ];
    const root = chain(log, 'sum#15', [read('sum#15', [], ['price'])]);

    expect(root.absentReads).toEqual({ keys: ['price'], moreElsewhere: ['price'] });
    expect(formatCausalChain(root)).toContain('last read found nothing: price (maybe written elsewhere)');
  });

  it('tells a step reached by two keys once, under per-write attribution', () => {
    const log = [step('mid#0', ['a'], ['x']), step('mid2#1', ['z']), step('end#2', ['out'])];
    log[0].trace.push({ path: 'b', verb: 'set', readKeys: ['x', 'y'] });
    log[0].overwrite.b = 1;
    const tree = [read('end#2', ['a', 'b']), read('mid#0', [], ['x', 'y'])];
    const root = causalChain(log, 'end#2', keysReadFromExecutionTree(tree).lookup, { edgeAttribution: 'per-write' })!;

    expect(root.parents[0].absentReads).toEqual({ keys: ['x', 'y'] });
  });
});

describe('when the recording cannot say', () => {
  // The engine keeps the LAST read of a key: these steps may have read a value first.
  it.each(['full', 'delta'] as const)('leaves out a key the step cleared itself (%s log)', (mode) => {
    const log = [step('seed#0', ['discount', 'price']), clears('charge#1', ['total'], ['discount'], mode)];
    const root = chain(log, 'charge#1', [read('charge#1', ['price'], ['discount'])]);

    expect(root).not.toHaveProperty('absentReads');
    expect(root.parents.map((parent) => parent.runtimeStageId)).toEqual(['seed#0']);
  });

  it('leaves out a key that held a value before the step wrote it anew, or that was there before the run', () => {
    const again = [step('seed#0', ['cursor']), step('page#1', ['cursor'])];
    expect(chain(again, 'page#1', [read('page#1', [], ['cursor'])])).not.toHaveProperty('absentReads');

    const seeded = [clears('charge#0', ['total'], ['discount'])];
    expect(chain(seeded, 'charge#0', [read('charge#0', [], ['discount'])])).not.toHaveProperty('absentReads');
  });

  describe.each(['full', 'delta'] as const)('in a branch, which writes under its own namespace (%s log)', (mode) => {
    const discount = ['runs', 'charge', 'discount'];
    const total = ['runs', 'charge', 'total'];
    const charge = (nothing: string[], written: string[] | undefined) => [
      read('charge#1', ['price'], nothing, written),
    ];

    it('leaves out a key it used and cleared: one from before the branch, and one of its own', () => {
      const before = [step('seed#0', ['discount']), clears('charge#1', [], [discount], mode)];
      const own = [step('charge#0', [discount]), clears('charge#1', [], [discount], mode)];
      // No row: the value was there before the run, or the step set it, used it and cleared it.
      const noRow = [step('seed#0', ['price']), step('charge#1', [])];
      for (const log of [before, own, noRow]) {
        log[1] = { ...log[1], trace: [...log[1].trace, ...step('charge#1', [total]).trace] };
        expect(chain(log, 'charge#1', charge(['discount'], ['discount', 'total']))).not.toHaveProperty('absentReads');
      }
    });

    it('leaves out a key it had from an earlier pass, cleared, and wrote anew', () => {
      const log = [step('charge#0', [discount]), step('charge#1', [discount])];
      expect(chain(log, 'charge#1', charge(['discount'], ['discount']))).not.toHaveProperty('absentReads');
    });

    it('still says a key it found empty and then filled', () => {
      const log = [step('seed#0', ['price']), step('charge#1', [discount])];
      const told = { keys: ['discount'] };
      expect(chain(log, 'charge#1', charge(['discount'], ['discount'])).absentReads).toEqual(told);
      expect(chain(log, 'charge#1', charge(['discount'], undefined)).absentReads).toEqual(told);
    });

    it('does not take another key with the same ending for its own', () => {
      const order = ['order', 'discount'];
      const log = [step('seed#0', [order]), clears('charge#1', [], [order], mode)];
      expect(chain(log, 'charge#1', charge(['discount'], ['order'])).absentReads).toEqual({
        keys: ['discount'],
        elsewhere: [{ key: 'discount', path: normalisePath(order), writer: 'seed#0' }],
      });
    });
  });

  // JSON has no `undefined`: the tree of a step that cleared a key no longer names it among the step's writes.
  describe.each(['full', 'delta'] as const)('on a tree saved as JSON (%s log)', (mode) => {
    const saved = (written: string[]) => {
      const node = read('page#1', ['price'], ['cursor'], written) as { stageWrites: Record<string, unknown> };
      node.stageWrites.cursor = undefined;
      return JSON.parse(JSON.stringify([node])) as unknown[];
    };

    it.each([
      ['from before the run', [], 'cursor'],
      ['an earlier step wrote', ['cursor'], 'cursor'],
      ['a branch had from its own earlier pass', [['runs', 'page', 'cursor']], ['runs', 'page', 'cursor']],
    ] as const)('leaves out a cleared key %s', (_case, before, cleared) => {
      const log = [
        step('first#0', ['price', ...(before as unknown as string[])]),
        clears('page#1', [], [cleared as unknown as string], mode),
      ];
      expect(chain(log, 'page#1', saved(['total']))).not.toHaveProperty('absentReads');
      // The branch is told by its namespace, also when the step wrote a key with the branch's own name.
      expect(chain(log, 'page#1', saved(['page', 'runs']))).not.toHaveProperty('absentReads');
    });

    it('still says a key that is missing when only a longer key with that ending was cleared', () => {
      for (const other of [
        ['order', 'cursor'],
        ['order', 'items', 'cursor'],
        ['runs', 'page', 'order', 'cursor'],
      ]) {
        const log = [step('first#0', ['price']), clears('page#1', [], [other], mode)];
        expect(chain(log, 'page#1', saved(['order'])).absentReads).toEqual({ keys: ['cursor'] });
      }
    });
  });

  it('leaves out a key the step cleared and put back, which leaves no row', () => {
    const log = [step('seed#0', ['discount']), step('charge#1', ['total'])];
    const tree = [read('charge#1', [], ['discount'], ['discount', 'total'])];
    expect(chain(log, 'charge#1', tree)).not.toHaveProperty('absentReads');
  });

  it('still says a key the step found empty and then filled', () => {
    const log = [step('count#0', ['count'])];
    for (const written of [undefined, ['count']]) {
      expect(chain(log, 'count#0', [read('count#0', [], ['count'], written)]).absentReads).toEqual({ keys: ['count'] });
    }
  });

  it('reads the names of a hostile or misshapen write bag as unknown', () => {
    const log = [step('use#0', ['total'])];
    const node = read('use#0', [], ['rate']);
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    for (const stageWrites of [null, 7, proxy]) {
      expect(chain(log, 'use#0', [{ ...node, stageWrites }]).absentReads).toEqual({ keys: ['rate'] });
    }
  });

  it('says less, and does not throw, on a log it cannot fold', () => {
    const log = [step('tax#0', [['runs', 'tax', 'taxRate']]), step('use#1', ['total'])];
    log[0].trace[0] = { ...log[0].trace[0], verb: 'swap' as never };
    expect(chain(log, 'use#1', [read('use#1', [], ['taxRate'])]).absentReads).toEqual({ keys: ['taxRate'] });
  });

  it('stays silent for a key that was there before the run', () => {
    const root = causalChain(forkLog, 'join#3', keysReadFromExecutionTree([read('join#3', ['region'])]).lookup)!;

    expect(root.preRunReads).toEqual({ code: 'pre-run-origin', keys: ['region'] });
    expect(root).not.toHaveProperty('absentReads');
    expect(formatCausalChain(root)).not.toContain('found nothing');
  });

  it.each([
    ['a map of names', keysReadFromMap({ 'join#3': ['taxRate'] }).lookup],
    ['a bare function', () => ['taxRate']],
  ])('stays silent for %s', (_name, lookup) => {
    expect(causalChain(forkLog, 'join#3', lookup)).not.toHaveProperty('absentReads');
  });
});

it.each([
  ['held', 0],
  ['the newest ones deleted', 20],
])('costs one pass over the log and a fixed amount a read, however many rows share the name: %s', (_name, gone) => {
  const steps = 300;
  const cost = (branches: number) => {
    // Every step reads `rate`, which only branches wrote, each under its own namespace.
    const paths = Array.from({ length: branches }, (_, i) => ['runs', `b~${i}`, 'rate']);
    const log = [
      ...paths.map((path, i) => step(`b~${i}#${i}`, [path])),
      ...Array.from({ length: steps }, (_, i) => step(`s#${branches + i}`, [`k${i}`])),
    ];
    if (gone > 0) log[branches] = clears(`s#${branches}`, ['k0'], paths.slice(-gone), 'delta');
    const tree = Array.from({ length: steps }, (_, i) => read(`s#${branches + i}`, i ? [`k${i - 1}`] : [], ['rate']));
    const { lookup } = keysReadFromExecutionTree(tree);
    const walk = (reads: typeof lookup) => {
      const before = queryWork.units;
      const root = causalChain(log, `s#${branches + steps - 1}`, reads, { maxDepth: steps, maxNodes: steps })!;
      return { root, units: queryWork.units - before };
    };
    const named = walk(lookup);
    if (gone === 0) expect(named.root.absentReads!.elsewhere).toHaveLength(3);
    else expect(named.root.absentReads).toEqual({ keys: ['rate'], moreElsewhere: ['rate'] });
    // The wrapped lookup gives the same keys without the names.
    return named.units - walk((id) => lookup(id)).units;
  };
  // 4,000 rows more cost a few passes over them (8 units a commit), and not a pass a step (1,200,000).
  expect(cost(5000) - cost(1000)).toBeLessThan(10 * 4000);
});

it('names the reads that found nothing, less those of a key that held a value or was left without one', () => {
  const name = fc.constantFrom('a', 'b', 'c', 'd');
  const stepSpec = fc.record({
    writes: fc.uniqueArray(name),
    cleared: fc.uniqueArray(name),
    found: fc.uniqueArray(name),
    nothing: fc.uniqueArray(name),
  });
  fc.assert(
    fc.property(
      fc.array(stepSpec, { minLength: 1, maxLength: 8 }),
      fc.constantFrom('full' as const, 'delta' as const),
      fc.boolean(),
      (specs, mode, withBag) => {
        const state = new Set<string>();
        const expected: string[][] = [];
        const log = specs.map(({ writes, cleared, nothing }, i) => {
          const gone = cleared.filter((key) => !writes.includes(key));
          expected.push(nothing.filter((key) => !gone.includes(key) && !state.has(key)).sort());
          writes.forEach((key) => state.add(key));
          gone.forEach((key) => state.delete(key));
          return clears(`s${i}#${i}`, writes, gone, mode);
        });
        const tree = specs.map(({ found, nothing, writes, cleared }, i) =>
          read(`s${i}#${i}`, found, nothing, withBag ? [...writes, ...cleared] : undefined),
        );
        const seen = new Set<object>();
        const visit = (node: ReturnType<typeof chain>): void => {
          if (seen.has(node)) return;
          seen.add(node);
          const at = Number(node.runtimeStageId.split('#')[1]);
          expect([...(node.absentReads?.keys ?? [])].sort()).toEqual(expected[at]);
          node.parents.forEach(visit);
        };
        visit(chain(log, `s${specs.length - 1}#${specs.length - 1}`, tree));
      },
    ),
  );
});
