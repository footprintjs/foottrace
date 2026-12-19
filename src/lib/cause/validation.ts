import { hasDetails, knownOperator, type Comparison } from './comparison/edge.js';
import { RUN_EVIDENCE_LIMITS } from '../run-evidence/kinds.js';
import { sourceLinkPageOf } from './sourceLinks/page.js';
import type { Adjacency, Attention, Gap, GapCode, GraphEdge, NodeId } from './types.js';

import { boundedList, boundedName, EvidenceRefusal, evidenceRefusalCode, ownData } from '../evidence/admission.js';
import { isGapCode } from '../evidence/codes.js';
import { admitMarks, ATTENTION_LIMITS } from '../evidence/marks.js';

const admissionFamily = Symbol();
/** Graph-port refusals carry their code through Session; loader refusals are handled at the record boundary. */
export class AdmissionError extends EvidenceRefusal {
  constructor(readonly code: GapCode = 'invalid-data') {
    super(code, 'Invalid cause evidence', admissionFamily);
  }
}
export const admissionCode = (error: unknown): GapCode | undefined => evidenceRefusalCode(error, admissionFamily);
/**
 * Only ordinary native promise wrappers belong to the async host contract.
 * An own constructor could run an accessor/species during intrinsic then().
 * Exotic wrappers remain the trusted host's responsibility, including rejection handling.
 */
export function observePromise(
  raw: unknown,
  accept: (raw: unknown) => void,
  reject: (reason: unknown) => void,
): boolean {
  if (!raw || typeof raw !== 'object' || Object.getPrototypeOf(raw) !== Promise.prototype) return false;
  if (Object.getOwnPropertyDescriptor(raw, 'constructor')) throw new AdmissionError();
  try {
    Promise.prototype.then.call(raw, accept, reject);
  } catch {
    throw new AdmissionError();
  }
  return true;
}
const refuseGraph = (code?: GapCode): AdmissionError => new AdmissionError(code);
const graphDescriptors = { translateTrapErrors: false, requireOwnValue: false };
export function graphOwn(value: unknown, key: string): unknown {
  return ownData(value, key, refuseGraph, graphDescriptors);
}
export function plain(value: unknown): void {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new AdmissionError();
}
export function graphName(value: unknown, maximum = 2048): string {
  return boundedName(value, maximum, refuseGraph);
}
export function graphList<T>(
  value: unknown,
  maximum: number,
  read: (item: unknown) => T,
  overflow: GapCode = 'invalid-data',
): readonly T[] {
  return boundedList(value, maximum, read, {
    refuse: refuseGraph,
    overflow,
    freeze: true,
    descriptors: graphDescriptors,
  });
}
export const refs = (value: unknown): readonly string[] =>
  graphList(value, ATTENTION_LIMITS.refs, (item) => graphName(item, ATTENTION_LIMITS.refLength));
export function attention(value: unknown): readonly Attention[] {
  return admitMarks(value, { refuse: refuseGraph, descriptors: graphDescriptors });
}
/** Existing caller-gap ceiling, shared by node-wide and page channels before de-duplication. */
export const CALLER_GAP_LIMIT = 32;
export function gaps(value: unknown, maximum = CALLER_GAP_LIMIT): readonly Gap[] {
  return graphList(value, maximum, (item) => {
    plain(item);
    const code = graphOwn(item, 'code'),
      nodeId = graphOwn(item, 'nodeId');
    if (!isGapCode(code)) throw new AdmissionError();
    return Object.freeze({
      code: code as GapCode,
      ...(nodeId === undefined ? {} : { nodeId: graphName(nodeId) }),
      evidence: refs(graphOwn(item, 'evidence')),
    });
  });
}
/** Accept only ordered, same-key coordinates from a graph adapter. Ignore untrusted value fields. */
function comparisonList(raw: unknown, remaining: { left: number }): readonly Comparison[] {
  let key: string | undefined,
    previous = -1;
  const { rules, conditions, text } = RUN_EVIDENCE_LIMITS;
  const parsed = graphList(
    raw,
    remaining.left,
    (entry) => {
      plain(entry);
      const name = graphName(graphOwn(entry, 'key'), text);
      const op = graphOwn(entry, 'op'),
        ruleIndex = graphOwn(entry, 'ruleIndex'),
        conditionIndex = graphOwn(entry, 'conditionIndex');
      if (
        !knownOperator(op) ||
        (key !== undefined && key !== name) ||
        typeof ruleIndex !== 'number' ||
        !Number.isSafeInteger(ruleIndex) ||
        ruleIndex < 0 ||
        ruleIndex >= rules ||
        typeof conditionIndex !== 'number' ||
        !Number.isSafeInteger(conditionIndex) ||
        conditionIndex < 0 ||
        conditionIndex >= conditions
      )
        throw new AdmissionError();
      const order = ruleIndex * conditions + conditionIndex;
      if (order <= previous) throw new AdmissionError();
      previous = order;
      key = name;
      const operand = graphOwn(entry, 'operand');
      if (operand !== undefined && operand !== 'left' && operand !== 'right' && operand !== 'both')
        throw new AdmissionError();
      return hasDetails(entry as Comparison)
        ? (entry as Comparison)
        : Object.freeze({ key: name, op, ruleIndex, conditionIndex, ...(operand && { operand }) });
    },
    'truncated',
  );
  if (!parsed.length) throw new AdmissionError();
  remaining.left -= parsed.length;
  return parsed;
}
export function adjacency(value: unknown, maximum: number, maximumGaps = CALLER_GAP_LIMIT): Adjacency {
  plain(value);
  const complete = graphOwn(value, 'complete');
  if (typeof complete !== 'boolean') throw new AdmissionError();
  const comparisonBudget = { left: RUN_EVIDENCE_LIMITS.rules * RUN_EVIDENCE_LIMITS.conditions };
  const edges = graphList(
    graphOwn(value, 'edges'),
    maximum,
    (item) => {
      plain(item);
      const nodeId = graphName(graphOwn(item, 'nodeId')),
        kind = graphOwn(item, 'kind'),
        attribution = graphOwn(item, 'attribution');
      if (
        (kind !== 'data' && kind !== 'control') ||
        (attribution !== 'per-write' &&
          attribution !== 'stage' &&
          attribution !== 'recorded-control' &&
          attribution !== 'recorded-read' &&
          attribution !== 'recorded-write' &&
          attribution !== 'recorded-derivation') ||
        (kind === 'control' && attribution !== 'recorded-control') ||
        (kind === 'data' && attribution === 'recorded-control')
      )
        throw new AdmissionError();
      const raw = graphOwn(item, 'comparisons');
      if (
        raw !== undefined &&
        (kind !== 'data' || attribution === 'recorded-write' || attribution === 'recorded-derivation')
      )
        throw new AdmissionError();
      return Object.freeze({
        nodeId,
        kind,
        attribution,
        evidence: refs(graphOwn(item, 'evidence')),
        ...(raw === undefined ? {} : { comparisons: comparisonList(raw, comparisonBudget) }),
      }) as GraphEdge;
    },
    'edge-limit',
  );
  const suppliedGaps = graphOwn(value, 'gaps');
  return Object.freeze({
    edges,
    complete,
    ...(suppliedGaps === undefined ? {} : { gaps: gaps(suppliedGaps, maximumGaps) }),
    ...sourceLinkPageOf(value as object),
  });
}
export const nodeIds = (value: unknown, max: number): readonly NodeId[] =>
  graphList(value, max, (item) => graphName(item), 'node-limit');
export const gap = (code: GapCode, nodeId?: NodeId): Gap =>
  Object.freeze({ code, ...(nodeId === undefined ? {} : { nodeId }), evidence: Object.freeze([]) });
export function uniqueGaps(items: readonly Gap[]): readonly Gap[] {
  const seen = new Set<string>();
  return Object.freeze(
    items.filter((item) => {
      const key = JSON.stringify(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  );
}
