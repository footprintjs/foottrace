import type { GraphEdge, TraversedEdge } from '../types.js';
import type { StoredFilterCondition } from '../../run-evidence/kinds.js';

const operators = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'notIn'] as const;
type Operator = (typeof operators)[number];
export function knownOperator(op: unknown): op is Operator {
  return typeof op === 'string' && operators.some((item) => item === op);
}

/** Location within the decision on the reader end of this edge. Values require an opted-in record graph. */
export interface Comparison extends Partial<Omit<StoredFilterCondition, 'key' | 'op'>> {
  readonly key: string;
  readonly op: Operator;
  readonly ruleIndex: number;
  readonly conditionIndex: number;
}

/** Derived is reserved for a future computation record. A read prefix is never a derivation. */
export type EdgeClass = 'read' | 'compared' | 'control' | 'built-on' | 'unknown';
export function classifyEdge(edge: Pick<GraphEdge | TraversedEdge, 'kind' | 'attribution' | 'comparisons'>): EdgeClass {
  if (edge.kind === 'control') return edge.attribution === 'recorded-control' ? 'control' : 'unknown';
  if (edge.kind !== 'data') return 'unknown';
  if (edge.attribution === 'recorded-write') return 'built-on';
  if (edge.attribution !== 'stage' && edge.attribution !== 'per-write' && edge.attribution !== 'recorded-read')
    return 'unknown';
  return edge.comparisons?.length && edge.comparisons.every((c) => knownOperator(c.op)) ? 'compared' : 'read';
}

// Only objects made from bounded, frozen, admitted rows can carry operands through the graph port.
// A custom adapter can supply coordinates. Copying in a payload cannot opt a consumer into values.
const detailed = new WeakSet<Comparison>();
export const hasDetails = (item: Comparison): boolean => detailed.has(item);
export function comparison(
  row: StoredFilterCondition,
  ruleIndex: number,
  conditionIndex: number,
  includeValues: boolean,
): Comparison | undefined {
  if (!knownOperator(row.op) || !row.key) return undefined;
  const item = Object.freeze({
    ...(includeValues
      ? {
          ...row,
          ...(row.redacted ? { actualSummary: '[REDACTED]' } : {}),
          ...(row.thresholdRedacted ? { threshold: '[REDACTED]' } : {}),
        }
      : {}),
    key: row.key,
    op: row.op,
    ruleIndex,
    conditionIndex,
  });
  if (includeValues) detailed.add(item);
  return item;
}
