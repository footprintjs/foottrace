import { type Derivation } from '../../memory/derivation.js';
import { relation } from '../../memory/keyPaths.js';
import { logModel } from '../../memory/logModel.js';
import { nativeGet, nativeHas } from '../../memory/pathOps.js';
import type { UnchangedSet } from '../../memory/types.js';
import { windowsOf } from '../../memory/windowPlacement.js';
import { pathSegments } from '../../record-paths/codec.js';
import { nodeIdFor } from '../recordIdentity.js';
import { prepareRecordScope, recordOptions } from '../recordScope.js';
import type { RecordGraphOptions, RecordScope, PreparedRecordScope } from '../recordTypes.js';
import {
  addressOf,
  names,
  dataCopy,
  recordName,
  recordOwn,
  RecordRefusal,
  recordRefusalCode,
  spend,
  type RecordBudget,
} from '../recordValidation.js';
import type { GapCode, NodeId } from '../types.js';
import { baseObscured, eligibleReads, ruleFor, type Rule } from './index.js';
import { admitUnchanged, checkClaims, assignmentTouches } from './unchanged.js';

/** A comparison evaluated by a committed stage. It need not have changed the value. */
export type RecordedEvaluation =
  | { readonly status: 'unknown'; readonly reason: GapCode }
  | {
      readonly status: 'evaluated';
      readonly stateEffect: 'changed' | 'unchanged';
      readonly key: string;
      readonly commitIdx: number;
      readonly runtimeStageId: string;
      readonly attemptId: string;
      readonly op: Derivation['op'];
      readonly inputs: readonly {
        readonly operand: 'left' | 'right' | 'both';
        readonly key: string;
        readonly segment: number;
        readonly ordinal: number;
        /** Absent for a confirmed input from initial state. */
        readonly nodeId?: NodeId;
      }[];
    };

export interface EvaluationReader {
  /** The final assignment to this key in the supplied log, with its computation if established. */
  latest(key: string): RecordedEvaluation;
  /** Only for a confirmed stage read in this scope. Use both node IDs and the evidence of the backward read edge. */
  beforeRead(reader: NodeId, source: NodeId, evidence?: readonly string[]): RecordedEvaluation;
}

const unknown = (reason: GapCode = 'unavailable'): RecordedEvaluation => Object.freeze({ status: 'unknown', reason });

function describe(scope: PreparedRecordScope, rule: Rule, changed: boolean, op: Derivation['op']): RecordedEvaluation {
  const attemptId = rule.inputs[0]?.source.occurrence.attemptId;
  if (!attemptId || rule.gap) return unknown(rule.gap);
  const inputs = rule.inputs.map(({ source, comparisons }) => {
    const { path: key, segment, occurrence, commitIdx } = source;
    const nodeId =
      commitIdx === undefined
        ? undefined
        : nodeIdFor(scope.address, { runtimeStageId: scope.log[commitIdx].runtimeStageId, commitIdx, key });
    if (nodeId === 'record:invalid') throw new RecordRefusal();
    return Object.freeze({
      operand: comparisons[0].operand!,
      key,
      segment,
      ordinal: occurrence.ordinal,
      ...(nodeId && { nodeId }),
    });
  });
  return Object.freeze({
    status: 'evaluated',
    stateEffect: changed ? 'changed' : 'unchanged',
    key: rule.key,
    commitIdx: rule.commit,
    runtimeStageId: scope.log[rule.commit].runtimeStageId,
    attemptId,
    op,
    inputs: Object.freeze(inputs),
  });
}

/** Validate against the true value source before interpreting a separate equal assignment. */
function admitted(
  scope: PreparedRecordScope,
  equal: UnchangedSet[][],
  base: unknown,
  budget: RecordBudget,
): EvaluationReader {
  const { log, readSources } = scope;
  if (!readSources || readSources.gaps.length) throw new RecordRefusal(readSources?.gaps[0] ?? 'unavailable');
  checkClaims(log, equal, budget);
  const reads = eligibleReads(scope);
  const touches = assignmentTouches(budget);
  const unavailable = Symbol();
  const model = logModel(log);
  const window = windowsOf(log);
  const hidden = log.flatMap((c) => c.redactedPaths);
  const observations = new Map<string, RecordedEvaluation>();
  const atRead = new Map<string, { allowed: Set<string>; answer: RecordedEvaluation; ambiguous: boolean }>();
  const pair = (reader: string, source: string) => JSON.stringify([reader, source]);

  function prior(key: string, before: number) {
    const position = model.lastWriterBefore(key, before);
    if (position < 0)
      return base === undefined || baseObscured(model.index, key, before)
        ? unavailable
        : nativeGet(base, pathSegments(key));
    const change = log[position];
    spend(budget, change.trace.length);
    if (
      !change.trace.some((t) => t.path === key && t.verb === 'set') ||
      change.trace.some((t) => (t.path === key ? t.verb !== 'set' : relation(t.path, key) !== undefined)) ||
      nativeHas(change.updates, pathSegments(key))
    )
      return unavailable;
    if (!nativeHas(change.overwrite, pathSegments(key))) return unavailable;
    return nativeGet(change.overwrite, pathSegments(key));
  }

  const current = (key: string, before: number) => {
    const answer = observations.get(key);
    if (!answer || answer.status === 'unknown') return unknown();
    if (touches.superseded(key, answer.commitIdx) || answer.commitIdx < model.lastWriterBefore(key, before))
      return unknown();
    return answer;
  };
  log.forEach((bundle, commit) => {
    const { runtimeStageId } = bundle;
    const view = window(commit);
    const sequential = bundle.phase === undefined && view.start === commit && view.end === commit;
    const reader = nodeIdFor(scope.address, { runtimeStageId, commitIdx: commit });
    // Discarded and winning attempts can read the very same value version.
    // Their node pair is then identical. Only the winning read can authorize a link.
    for (const read of readSources.byOwner.get(runtimeStageId) ?? []) {
      const { path: key, commitIdx: origin, occurrence } = read;
      if (
        read.readerCommitIdx !== commit ||
        origin === undefined ||
        !sequential ||
        model.lastWriterBefore(key, commit) !== origin
      )
        continue;
      const source = nodeIdFor(scope.address, { runtimeStageId: log[origin].runtimeStageId, commitIdx: origin, key });
      if (reader === 'record:invalid' || source === 'record:invalid') continue;
      const id = pair(reader, source);
      const entry = atRead.get(id) ?? {
        allowed: new Set(['commit:' + origin]),
        answer: current(key, commit),
        ambiguous: false,
      };
      atRead.set(id, entry);
      if (!read.winner || reads.get(read.segment + ':' + occurrence.ordinal) !== read) {
        entry.ambiguous = true;
        continue;
      }
      entry.allowed.add('read:' + occurrence.ordinal);
      if (occurrence.attemptId) entry.allowed.add(occurrence.attemptId);
    }
    for (const { path: key, derivation } of bundle.trace) {
      // A whole-object replacement may preserve the leaf's value but not its explanation.
      touches.observe(key, commit);
      observations.delete(key);
      if (!derivation || !sequential) continue;
      const rule = scope.derivations?.outputs.get(commit)?.get(key);
      if (!rule || rule.gap) continue;
      const previous = prior(key, commit);
      const path = pathSegments(key);
      if (previous === unavailable || previous === nativeGet(bundle.overwrite, path) || nativeHas(bundle.updates, path))
        continue;
      observations.set(key, describe(scope, rule, true, derivation.op));
    }
    for (const entry of equal[commit]) {
      const { path: key, derivation } = entry;
      touches.observe(key, commit);
      observations.delete(key);
      if (!sequential || !derivation || prior(key, commit) !== entry.result) continue;
      const rule = ruleFor(scope, commit, -1, derivation, reads, hidden, false, budget, entry);
      if (typeof rule !== 'string' && !rule.gap) observations.set(key, describe(scope, rule, false, derivation.op));
    }
  });
  return {
    latest(key) {
      try {
        return current(recordName(key, true), log.length);
      } catch {
        return unknown('invalid-data');
      }
    },
    beforeRead(reader, source, evidence) {
      if (typeof reader !== 'string' || typeof source !== 'string' || reader.length > 2048 || source.length > 2048)
        return unknown('invalid-data');
      const found = atRead.get(pair(reader, source));
      if (!found) return unknown();
      if (evidence === undefined) return found.ambiguous ? unknown() : found.answer;
      try {
        const refs = names(evidence, 128);
        return refs.some((r) => r.startsWith('read:')) && refs.every((r) => found.allowed.has(r))
          ? found.answer
          : unknown();
      } catch {
        return unknown('invalid-data');
      }
    },
  };
}

/**
 * Separate, value-free evaluation evidence for one admitted scope. Existing graph
 * edges continue to name the state writer. Incomplete coverage never falls back
 * to an earlier expression. Like the graph, this checks consistency, not origin.
 */
export function recordEvaluations(
  value: RecordScope,
  options: Pick<RecordGraphOptions, 'maxFields' | 'maxCommits'> = {},
): EvaluationReader {
  const limits = recordOptions(options);
  try {
    const address = addressOf(recordOwn(value, 'address'));
    const budget = { left: limits.maxFields };
    const equal: UnchangedSet[][] = [];
    const scope = prepareRecordScope(
      value,
      address,
      limits.maxCommits,
      limits.maxFields,
      limits.maxScopes,
      false,
      false,
      (raw) => equal.push(admitUnchanged(raw, budget)),
    );
    const base = dataCopy(recordOwn(value, 'initialState'), budget, { allowShared: true });
    return admitted(scope, equal, base, budget);
  } catch (error) {
    const refused = () => unknown(recordRefusalCode(error) ?? 'invalid-data');
    return { latest: refused, beforeRead: refused };
  }
}
