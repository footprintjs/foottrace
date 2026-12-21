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
const read = (runtimeStageId: string, found: string[], nothing: string[] = []) => ({
  runtimeStageId,
  stageReads: Object.fromEntries(found.map((key) => [key, 1])),
  ...(nothing.length > 0 && { undefinedReadKeys: nothing }),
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
      '  read and found nothing: coupon, shipping (written at runs › ship › shipping by ship#2), ' +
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
    const log = [step('clear#0', ['coupon']), step('use#1', ['total'])];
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

  it('still says a key the step found empty and then filled', () => {
    const log = [step('count#0', ['count'])];
    expect(chain(log, 'count#0', [read('count#0', [], ['count'])]).absentReads).toEqual({ keys: ['count'] });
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

it('costs one pass over the log and a fixed amount a read, however many rows share the name', () => {
  const steps = 300;
  const cost = (branches: number) => {
    // Every step reads `rate`, which only branches wrote, each under its own namespace.
    const log = [
      ...Array.from({ length: branches }, (_, i) => step(`b~${i}#${i}`, [['runs', `b~${i}`, 'rate']])),
      ...Array.from({ length: steps }, (_, i) => step(`s#${branches + i}`, [`k${i}`])),
    ];
    const tree = Array.from({ length: steps }, (_, i) => read(`s#${branches + i}`, i ? [`k${i - 1}`] : [], ['rate']));
    const { lookup } = keysReadFromExecutionTree(tree);
    const walk = (reads: typeof lookup) => {
      const before = queryWork.units;
      const root = causalChain(log, `s#${branches + steps - 1}`, reads, { maxDepth: steps, maxNodes: steps })!;
      return { root, units: queryWork.units - before };
    };
    const named = walk(lookup);
    expect(named.root.absentReads!.elsewhere).toHaveLength(3);
    // The wrapped lookup gives the same keys without the names.
    return named.units - walk((id) => lookup(id)).units;
  };
  // 4,000 rows more cost a few passes over them (8 units a commit), and not a pass a step (1,200,000).
  expect(cost(5000) - cost(1000)).toBeLessThan(10 * 4000);
});

it('names the reads that found nothing, less those whose step wrote the key over an earlier value', () => {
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
      (specs, mode) => {
        const state = new Set<string>();
        const expected: string[][] = [];
        const log = specs.map(({ writes, cleared, nothing }, i) => {
          const gone = cleared.filter((key) => !writes.includes(key));
          expected.push(
            nothing.filter((key) => !gone.includes(key) && !(writes.includes(key) && state.has(key))).sort(),
          );
          writes.forEach((key) => state.add(key));
          gone.forEach((key) => state.delete(key));
          return clears(`s${i}#${i}`, writes, gone, mode);
        });
        const tree = specs.map((spec, i) => read(`s${i}#${i}`, spec.found, spec.nothing));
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
