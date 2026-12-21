/**
 * A read that found nothing is said by the walk back, by name, and only when the recording names it.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  causalChain,
  type CommitBundle,
  HONESTY_CODES,
  formatCausalChain,
  formatSlice,
  keysReadFromExecutionTree,
  keysReadFromMap,
  sliceForKey,
  sliceToJSON,
} from '../../../src/index.js';
import { queryWork } from '../../../src/lib/memory/keyPaths.js';
import { normalisePath } from '../../../src/lib/record-paths/codec.js';

function step(id: string, writes: ReadonlyArray<string | string[]>, readKeys?: string[]): CommitBundle {
  const paths = writes.map((path) => (typeof path === 'string' ? path : normalisePath(path)));
  return {
    stage: id.split('#')[0],
    stageId: id.split('#')[0],
    runtimeStageId: id,
    trace: paths.map((path) => ({ path, verb: 'set' as const, ...(readKeys && { readKeys }) })),
    overwrite: Object.fromEntries(paths.map((path) => [path, 1])),
    updates: {},
    redactedPaths: [],
  };
}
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
      code: 'absent-read',
      keys: ['coupon', 'shipping', 'taxRate'],
      elsewhere: [
        { key: 'shipping', path: normalisePath(['runs', 'ship', 'shipping']), writer: 'ship#2' },
        { key: 'taxRate', path: normalisePath(['runs', 'tax', 'taxRate']), writer: 'tax#1' },
      ],
    });
    expect(HONESTY_CODES['absent-read']).toContain('got no value');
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
    expect(root.absentReads).toEqual({ code: 'absent-read', keys: ['coupon'] });
    expect(root).not.toHaveProperty('preRunReads');
  });

  it('names no path written after the step began, and no path that only contains the name', () => {
    const log = [
      step('a#0', [['order', 'taxRateOld']]),
      step('use#1', ['total']),
      step('late#2', [['runs', 'tax', 'taxRate']]),
    ];
    const root = causalChain(log, 'use#1', keysReadFromExecutionTree([read('use#1', [], ['taxRate'])]).lookup)!;

    expect(root.absentReads).toEqual({ code: 'absent-read', keys: ['taxRate'] });
  });

  it('lists three paths of a wide fan-out and counts the rest', () => {
    const wide = Array.from({ length: 40 }, (_, i) => step(`item~${i}#${i}`, [['runs', `item~${i}`, 'price']]));
    const log = [...wide, step('sum#40', ['total'])];
    const root = causalChain(log, 'sum#40', keysReadFromExecutionTree([read('sum#40', [], ['price'])]).lookup)!;

    expect(root.absentReads!.elsewhere!.map((place) => place.writer)).toEqual([
      'item~39#39',
      'item~38#38',
      'item~37#37',
    ]);
    expect(root.absentReads!.elsewhereOmitted).toBe(37);
    expect(formatCausalChain(root)).toContain('(37 more paths)');
  });

  it('tells a step reached by two keys once, under per-write attribution', () => {
    const log = [step('mid#0', ['a'], ['x']), step('mid2#1', ['z']), step('end#2', ['out'])];
    log[0].trace.push({ path: 'b', verb: 'set', readKeys: ['x', 'y'] });
    log[0].overwrite.b = 1;
    const tree = [read('end#2', ['a', 'b']), read('mid#0', [], ['x', 'y'])];
    const root = causalChain(log, 'end#2', keysReadFromExecutionTree(tree).lookup, { edgeAttribution: 'per-write' })!;

    expect(root.parents[0].absentReads).toEqual({ code: 'absent-read', keys: ['x', 'y'] });
  });
});

describe('when the recording cannot say', () => {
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

it('indexes the log once per walk, and only when a read found nothing', () => {
  const log = Array.from({ length: 400 }, (_, i) => step(`s#${i}`, [`k${i}`, ['ns', `n${i}`]]));
  const tree = log.map(({ runtimeStageId }, i) => read(runtimeStageId, i ? [`k${i - 1}`] : [], ['missing']));
  const { lookup } = keysReadFromExecutionTree(tree);
  const cost = (reads: typeof lookup) => {
    const before = queryWork.units;
    causalChain(log, 's#399', reads, { maxDepth: 400, maxNodes: 400 });
    return queryWork.units - before;
  };
  // The wrapped lookup gives the same keys without the names. Every one of 400 steps misses a key, and the
  // extra work is one pass over the log (1200 units) and one writer lookup a step, never a pass a step.
  const extra = cost(lookup) - cost((id) => lookup(id));
  expect(extra).toBeGreaterThanOrEqual(1200);
  expect(extra).toBeLessThan(1200 + 4 * log.length);
});

it('names exactly the reads the tree says found nothing, for the keys the walk expanded', () => {
  const name = fc.constantFrom('a', 'b', 'c', 'd');
  const stepSpec = fc.record({
    writes: fc.uniqueArray(name),
    found: fc.uniqueArray(name),
    nothing: fc.uniqueArray(name),
  });
  fc.assert(
    fc.property(fc.array(stepSpec, { minLength: 1, maxLength: 8 }), (specs) => {
      const log = specs.map((spec, i) => step(`s${i}#${i}`, spec.writes));
      const tree = specs.map((spec, i) => read(`s${i}#${i}`, spec.found, spec.nothing));
      const root = causalChain(
        log,
        `s${specs.length - 1}#${specs.length - 1}`,
        keysReadFromExecutionTree(tree).lookup,
      )!;
      const seen = new Set<object>();
      const visit = (node: typeof root): void => {
        if (seen.has(node)) return;
        seen.add(node);
        const { nothing } = specs[Number(node.runtimeStageId.split('#')[1])];
        expect([...(node.absentReads?.keys ?? [])].sort()).toEqual([...nothing].sort());
        node.parents.forEach(visit);
      };
      visit(root);
    }),
  );
});
