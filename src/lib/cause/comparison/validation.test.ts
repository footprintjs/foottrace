import { describe, expect, it } from 'vitest';
import { classifyEdge, type GraphEdge } from '../../../cause.js';
import { adjacency } from '../validation.js';
import { candidatePaths } from '../walk.js';

const read: GraphEdge = { nodeId: 'step', kind: 'data', attribution: 'recorded-read', evidence: [] };
const control: GraphEdge = { ...read, kind: 'control', attribution: 'recorded-control' };
const built: GraphEdge = { ...read, attribution: 'recorded-write' };
const c = { key: 'queuedMs', op: 'gt', ruleIndex: 0, conditionIndex: 0 } as const;
const parse = (comparisons: unknown, edge = read) =>
  adjacency({ complete: true, edges: [{ ...edge, comparisons }] }, 2).edges[0];
describe('adapter comparison admission', () => {
  it('classifies existing adapters from the original fields alone', () => {
    expect(
      [
        read,
        control,
        built,
        { ...read, attribution: 'stage' as const },
        { ...read, attribution: 'per-write' as const },
      ].map(classifyEdge),
    ).toEqual(['read', 'control', 'built-on', 'read', 'read']);
    expect(classifyEdge({ ...control, kind: 'data' })).toBe('unknown');
    expect(classifyEdge({ ...read, attribution: 'recorded-control' })).toBe('unknown');
    expect(classifyEdge({ ...read, kind: 'other' as never })).toBe('unknown');
    expect(parse(undefined)).toEqual(read);
  });
  it('never takes raw values or extra properties from a host marker', () => {
    const edge = parse([
      {
        ...c,
        actualSummary: '805',
        threshold: 750,
        result: true,
        get secret() {
          throw Error();
        },
      },
    ]);
    expect(edge.comparisons).toEqual([c]);
    expect(Object.isFrozen(edge.comparisons?.[0])).toBe(true);
    expect(Object.isFrozen(edge.comparisons)).toBe(true);
  });
  it('requires ordered, distinct, bounded conditions for one key, on a read', () => {
    for (const edge of [built, control]) expect(() => parse([c], edge)).toThrow();
    for (const rows of [
      [],
      [c, c],
      [c, { ...c, key: 'other', conditionIndex: 1 }],
      [{ ...c, ruleIndex: 256 }],
      [{ ...c, conditionIndex: 64 }],
      [{ ...c, op: 'gle' }],
      [{ ...c, op: 'toString' }],
      [{ ...c, ruleIndex: -1 }],
      [{ ...c, conditionIndex: 0.1 }],
      [
        {
          ...c,
          get op() {
            throw Error('secret');
          },
        },
      ],
    ])
      expect(() => parse(rows)).toThrow('Invalid cause evidence');
    for (const op of ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'notIn'])
      expect(classifyEdge(parse([{ ...c, op }]))).toBe('compared');
  });
  it('reports the first shortest route and preserves a read-only step anywhere on it', () => {
    const edge = (from: string, to: string, base: GraphEdge) => ({ ...base, from, to });
    const checked = { ...read, comparisons: [c] };
    const edges = [
      edge('s', 'a', read),
      edge('s', 'b', checked),
      edge('s', 'c', control),
      edge('a', 'x', checked),
      edge('b', 'x', checked),
      edge('b', 'y', read),
    ];
    expect(candidatePaths(edges, 's', ['x', 'b', 'c', 'y', 'z']).candidateEvidence?.map((e) => e.support)).toEqual([
      'only-read',
      'compared',
      'recorded',
      'only-read',
      'unknown',
    ]);
  });
});
