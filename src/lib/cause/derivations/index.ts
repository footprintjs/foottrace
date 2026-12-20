import { windowsOf } from '../../memory/windowPlacement.js';
import { logModel } from '../../memory/logModel.js';
import { ancestorNodes, relation, type WriterIndex } from '../../memory/keyPaths.js';
import { nativeGet } from '../../memory/pathOps.js';
import { pathSegments } from '../../record-paths/codec.js';
import type { Derivation, DerivationKey } from '../../memory/derivation.js';
import type { TraceEntry, UnchangedSet } from '../../memory/types.js';
import { survivingRead, type PartialRead } from './missing.js';
import type { ExactRecordRead, ReadPosition } from '../recordSources.js';
import type { PreparedRecordScope } from '../recordTypes.js';
import { spend, type RecordBudget } from '../recordValidation.js';
import type { GapCode } from '../types.js';
import { operandComparison, type Comparison } from '../comparison/edge.js';

export interface Input {
  readonly source: ExactRecordRead;
  readonly comparisons: readonly Comparison[];
}
export interface Rule {
  readonly commit: number;
  readonly key: string;
  readonly row: number;
  readonly inputs: readonly Input[];
  readonly gap?: GapCode;
}
export interface DerivationIndex {
  readonly partial: Map<number, Map<string, ExactRecordRead>>;
  readonly outputs: Map<number, Map<string, Rule>>;
  readonly uses: Map<ExactRecordRead, Rule[]>;
  readonly gaps: Map<number, Map<string, GapCode>>;
}
function put<T>(index: Map<number, Map<string, T>>, commit: number, key: string, item: T) {
  const bucket = index.get(commit) ?? new Map<string, T>();
  bucket.set(key, item);
  index.set(commit, bucket);
}

// Consistency check only. Never fill a missing answer or operand from live state.
function consistent(proof: Derivation, answer: boolean, a = proof.left.value, b = proof.right.value) {
  if (a === undefined || b === undefined) return a === b;
  const order = a < b ? -1 : a > b ? 1 : 0;
  return answer === { gt: order > 0, gte: order >= 0, lt: order < 0, lte: order <= 0 }[proof.op];
}
const position = (segment: number, ordinal: number) => segment + ':' + ordinal;
function bind(operand: DerivationKey, commit: number, reads: Map<string, ExactRecordRead>) {
  if (operand.segment === undefined || operand.ordinal === undefined) return;
  const read = reads.get(position(operand.segment, operand.ordinal));
  if (
    !read ||
    !read.winner ||
    read.path !== operand.key ||
    read.readerCommitIdx !== commit ||
    typeof read.numeric !== 'number' ||
    !Number.isFinite(read.numeric) ||
    (operand.value !== undefined && operand.value !== read.numeric)
  )
    return;
  return read;
}

export function ruleFor(
  scope: PreparedRecordScope,
  commit: number,
  row: number,
  proof: Derivation,
  reads: Map<string, ExactRecordRead>,
  hidden: string[],
  details: boolean,
  budget: RecordBudget,
  unchanged?: UnchangedSet,
): Rule | GapCode {
  const bundle = scope.log[commit],
    entry = unchanged ?? bundle.trace[row],
    key = entry.path;
  const { left, right } = proof;
  const operands = 'key' in right ? [left, right] : [left];
  spend(budget, bundle.trace.length + hidden.length * 3 + key.length + operands.reduce((n, o) => n + o.key.length, 0));
  if (
    bundle.phase !== undefined ||
    (!unchanged && (bundle.trace[row].verb !== 'set' || bundle.trace[row].builtOnView)) ||
    !entry.readKeys ||
    bundle.trace.some((other, i) =>
      other.path === key
        ? !!unchanged || i > row || (i !== row && (other.derivation !== undefined || 'invalidDerivation' in other))
        : relation(other.path, key) !== undefined,
    )
  )
    return 'invalid-data';
  if (
    hidden.some(
      (mark) => relation(mark, key) !== undefined || operands.some((o) => relation(mark, o.key) !== undefined),
    )
  )
    return 'redacted';
  const output = pathSegments(key);
  // All names in this version of the helper are flat keys in one native state address.
  if (
    operands.some((o) => {
      const path = pathSegments(o.key);
      return path.length !== output.length || path.slice(0, -1).some((part, i) => part !== output[i]);
    })
  )
    return 'invalid-data';
  const answer = unchanged ? unchanged.result : nativeGet(bundle.overwrite, output);
  if (proof.outcome === 'unknown') return answer === null ? 'unavailable' : 'invalid-data';
  if (
    typeof answer !== 'boolean' ||
    !consistent(proof, answer) ||
    operands.some((o) => relation(o.key, key) !== undefined || !entry.readKeys!.includes(o.key))
  )
    return 'invalid-data';
  const same = 'key' in right && right.key === left.key;
  if (same && (right.ordinal !== left.ordinal || right.segment !== left.segment || right.value !== left.value))
    return 'invalid-data';
  const a = bind(left, commit, reads);
  const b = 'key' in right ? bind(right, commit, reads) : undefined;
  if (
    a &&
    b &&
    (!consistent(proof, answer, a.numeric, b.numeric) ||
      a.occurrence.frame !== b.occurrence.frame ||
      a.segment !== b.segment ||
      a.occurrence.attemptId !== b.occurrence.attemptId ||
      (!same && a.occurrence.ordinal >= b.occurrence.ordinal))
  )
    return 'invalid-data';
  const gap = !a || ('key' in right && !b) ? 'unavailable' : undefined;
  const show = details && !gap && left.value !== undefined && right.value !== undefined;
  const inputs: Input[] = [];
  const add = (source: ExactRecordRead, role: NonNullable<Comparison['operand']>) => {
    const item = operandComparison(
      source.path,
      role,
      proof.op,
      show ? { actualSummary: String(left.value), threshold: right.value!, result: answer } : undefined,
    );
    inputs.push({ source, comparisons: Object.freeze([item]) });
  };
  if (a) add(a, same ? 'both' : 'left');
  if (b && !same) add(b, 'right');
  return { commit, row, key, inputs, gap };
}

/**
 * The writer model folds the log without its initial state. A parent replacement
 * can remove a base-only leaf while that fold sees two absent values. Refuse a
 * base explanation across such an assignment. Sibling writes remain independent.
 */
export function baseObscured(index: WriterIndex, key: string, before: number) {
  return ancestorNodes(index, key).some((node) => node.positions.length > 0 && node.positions[0] < before);
}

/** Shared by change rows and distinct evaluation evidence. */
export function eligibleReads(scope: PreparedRecordScope) {
  const reads = new Map<string, ExactRecordRead>();
  const model = logModel(scope.log),
    window = windowsOf(scope.log);
  for (const read of scope.readSources?.observations ?? []) {
    if (!read.winner) continue;
    // A coordinate cannot name an overwritten value or a commit outside the stage view.
    const { start, end } = window(read.readerCommitIdx);
    const origin = read.commitIdx ?? -1;
    if (origin < 0 && baseObscured(model.index, read.path, start)) continue;
    if (origin >= end || (origin < start && model.lastWriterBefore(read.path, start) !== origin)) continue;
    reads.set(position(read.segment, read.occurrence.ordinal), read);
  }
  return reads;
}

/** Bounded per-scope join. Only explicit positions can select a read. */
export function indexDerivations(scope: PreparedRecordScope, budget: RecordBudget, details: boolean): void {
  if (!scope.log.some((c) => c.trace.some((t) => t.derivation !== undefined || 'invalidDerivation' in t))) return;
  const index: DerivationIndex = { partial: new Map(), outputs: new Map(), uses: new Map(), gaps: new Map() };
  const reads = eligibleReads(scope);
  const hidden = scope.log.flatMap((c) => c.redactedPaths);
  const allowance = { left: budget.left };
  const claims = new Map<ReadPosition, Rule | PartialRead>();
  const ambiguous = new Set<Rule | PartialRead>();
  const partial: PartialRead[] = [];
  const claim = (source: ReadPosition, item: Rule | PartialRead) => {
    const prior = claims.get(source);
    if (prior) {
      ambiguous.add(prior);
      ambiguous.add(item);
    } else claims.set(source, item);
  };
  const candidates: Rule[] = [];
  scope.log.forEach((bundle, commit) =>
    bundle.trace.forEach((entry: TraceEntry, row) => {
      if (!entry.derivation && !('invalidDerivation' in entry)) return;
      let rule: Rule | GapCode;
      try {
        rule = entry.derivation
          ? ruleFor(scope, commit, row, entry.derivation, reads, hidden, details, allowance)
          : 'invalid-data';
      } catch {
        rule = 'truncated';
      }
      if (typeof rule === 'string') {
        put(index.gaps, commit, entry.path, rule);
        // Only a structurally admitted null assignment can retain a read.
        if (rule === 'unavailable' && entry.derivation?.reason === 'missing') {
          const item = survivingRead(scope, commit, entry, reads);
          if (item) {
            partial.push(item);
            claim(item.source, item);
            claim(item.other, item);
          }
        }
        return;
      }
      candidates.push(rule);
      for (const { source } of rule.inputs) claim(source, rule);
    }),
  );
  // A second call must read again. Reject both claims instead of trusting log order.
  for (const rule of candidates) {
    if (ambiguous.has(rule)) {
      put(index.gaps, rule.commit, rule.key, 'invalid-data');
      continue;
    }
    put(index.outputs, rule.commit, rule.key, rule);
    for (const { source } of rule.inputs) index.uses.set(source, [rule]);
  }
  for (const item of partial) {
    if (ambiguous.has(item)) put(index.gaps, item.commit, item.key, 'invalid-data');
    else put(index.partial, item.commit, item.key, item.source);
  }
  scope.derivations = index;
}
