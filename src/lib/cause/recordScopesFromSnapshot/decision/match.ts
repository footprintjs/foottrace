import { recordName, recordOwn } from '../../../evidence/recordData.js';
import type { ReadSourceOccurrence } from '../../../read-sources/types.js';
import { nativeExecution } from '../../../ids/nativeExecution.js';
import { logModel } from '../../../memory/logModel.js';
import { windowsOf } from '../../../memory/windowPlacement.js';
import { prepareRecordScope } from '../../recordScope.js';
import type { RecordScope } from '../../recordTypes.js';
import { field, plain } from '../read.js';

/** Caller-authorized order of a public Boolean equality table for one root execution. */
export interface BooleanDecisionPolicy {
  readonly logRunId: string;
  readonly runtimeStageId: string;
  readonly key: string;
  readonly trueRuleIndex: 0 | 1;
}

/** A matched condition discloses routing information. Only request it for an authorized public policy. */
export type DecisionMatch =
  | { readonly status: 'unknown' }
  | {
      readonly status: 'matched';
      readonly deciderId: string;
      readonly deciderCommitIdx: number;
      readonly entryId: string;
      readonly entryCommitIdx: number;
      readonly sourceId: string;
      readonly sourceCommitIdx: number;
      readonly key: string;
      readonly ruleIndex: 0 | 1;
      readonly conditionIndex: 0;
    };

// Private to one bounded projection. No raw node or saved comparison escapes this query.
export interface DecisionQuery {
  policy?: BooleanDecisionPolicy;
  tree?: Map<string, unknown>;
  parent?: unknown;
  child?: unknown;
  displayName?: string;
  event?: unknown;
  recordedDeps?: unknown;
  snapshot?: unknown;
  withheld?: boolean;
}

export const unknownMatch: DecisionMatch = Object.freeze({ status: 'unknown' });

export function decisionQuery(options: unknown): DecisionQuery | undefined {
  try {
    const raw = recordOwn(options, 'decisionPolicy');
    if (raw === undefined) return;
    if (!plain(raw)) return {};
    const trueRuleIndex = field(raw, 'trueRuleIndex');
    if (trueRuleIndex !== 0 && trueRuleIndex !== 1) return {};
    return {
      tree: new Map(),
      policy: {
        logRunId: recordName(field(raw, 'logRunId')),
        runtimeStageId: recordName(field(raw, 'runtimeStageId')),
        key: recordName(field(raw, 'key'), true),
        trueRuleIndex,
      },
    };
  } catch {
    return {};
  }
}

// Support only the evaluated prefix of a complementary two-rule table. Missing
// suffixes say nothing about the unevaluated rules. Do not infer a winner from order.
function winner(
  scope: RecordScope,
  policy: BooleanDecisionPolicy,
  chosen: string,
  actual: boolean,
  q: DecisionQuery,
  entryId: string,
) {
  const decision = recordOwn(scope.decisionEvidence, policy.runtimeStageId) as
    | import('../../../run-evidence/kinds.js').StoredDecisionEvidence
    | undefined;
  if (!decision || !('chosen' in decision) || decision.retryLoop || decision.chosen !== chosen) return;
  const rules = decision.rules;
  if (rules.length !== 1 && rules.length !== 2) return;
  for (const [i, rule] of rules.entries()) {
    if (rule.type !== 'filter' || rule.ruleIndex !== i || rule.matchError !== undefined || rule.conditions.length !== 1)
      return;
    const c = rule.conditions[0];
    if (
      c.op !== 'eq' ||
      c.key !== policy.key ||
      c.redacted ||
      c.thresholdRedacted ||
      c.thresholdSummarized ||
      c.threshold !== (policy.trueRuleIndex === i) ||
      c.actualSummary !== String(actual) ||
      c.result !== (actual === c.threshold) ||
      rule.matched !== c.result ||
      rule.matched !== (i === rules.length - 1)
    )
      return;
    if (rule.matched && rule.branch === chosen) {
      // The recorder copies the winning label onto the event and control edge.
      // Those private strings can veto a match but cannot prove one.
      if (field(q.event, 'ruleLabel') !== rule.label || field(field(q.recordedDeps, entryId), 'label') !== rule.label)
        return;
      const legacyLabel = field(field(field(q.snapshot, 'controlDeps'), entryId), 'label');
      if (legacyLabel !== undefined && legacyLabel !== rule.label) return;
      return i === 0 ? 0 : 1;
    }
  }
  return;
}

// One admitted owner, one attempt. Retained counters are optional cross-checks.
// A source can itself read base values. Only the deciding reads must be committed.
function consistentCounts(node: unknown, id: string, occurrences: readonly ReadSourceOccurrence[]): boolean {
  for (const key of ['nativeInvocations', 'readSourceInvocations']) {
    if (plain(node) && Object.hasOwn(node, key) && field(node, key) !== 1) return false;
  }
  const counts = field(node, 'readSourceCounts');
  if (counts === undefined) return true;
  const kinds = field(counts, 'kinds');
  const byKind = { base: 0, committed: 0, staged: 0, unavailable: 0 };
  let n = 0;
  for (const read of occurrences)
    if (read.runtimeStageId === id) {
      n++;
      byKind[read.source.kind]++;
    }
  return (
    field(counts, 'observed') === n &&
    field(counts, 'retained') === n &&
    Object.entries(byKind).every(([kind, count]) => field(kinds, kind) === count)
  );
}

/** A direct branch and a committed scalar source, both in the same root as the decision. */
export function matchDecision(q: DecisionQuery, scope: RecordScope | undefined, maxFields = 20000): DecisionMatch {
  try {
    if (
      !scope ||
      q.withheld ||
      !q.policy ||
      scope.address.drillPath.length ||
      q.policy.logRunId !== scope.address.logRunId ||
      !plain(q.parent) ||
      !plain(q.child) ||
      !q.displayName ||
      field(q.child, 'name') !== q.displayName ||
      field(q.child, 'subflowId') !== undefined ||
      field(q.parent, 'subflowId') !== undefined
    )
      return unknownMatch;
    const { runtimeStageId: deciderId, key } = q.policy;
    const entryId = recordName(field(q.child, 'runtimeStageId'));
    const prepared = prepareRecordScope(scope, scope.address, 256, maxFields);
    const { log, readSources, control } = prepared;
    if (
      !readSources ||
      readSources.gaps.length ||
      prepared.comparisonGap ||
      control?.get(entryId)?.deciderId !== deciderId
    )
      return unknownMatch;
    const reads = readSources.byOwner.get(deciderId);
    if (!reads?.length || reads.length > 2) return unknownMatch;
    const { readerCommitIdx: deciderCommitIdx, commitIdx: sourceCommitIdx, occurrence } = reads[0];
    const entryCommitIdx = log.findIndex((b) => b.runtimeStageId === entryId);
    if (sourceCommitIdx === undefined || sourceCommitIdx >= deciderCommitIdx || entryCommitIdx <= deciderCommitIdx)
      return unknownMatch;
    const parent = log[deciderCommitIdx],
      entry = log[entryCommitIdx],
      source = log[sourceCommitIdx];
    if (
      parent.runtimeStageId !== deciderId ||
      parent.stageId !== field(q.parent, 'id') ||
      entry.stageId !== field(q.child, 'id') ||
      parent.trace.length ||
      Object.keys(parent.overwrite).length ||
      Object.keys(parent.updates).length ||
      occurrence.frame === undefined ||
      scope.readSources?.record.occurrences.some(
        (r) => r.frame === occurrence.frame && r.runtimeStageId !== deciderId,
      ) ||
      parent.untrackedSources?.length ||
      logModel(log).lastWriterBefore(key, deciderCommitIdx) !== sourceCommitIdx
    )
      return unknownMatch;
    const window = windowsOf(log);
    let previousExecution = -1;
    if (!scope.readSources) return unknownMatch;
    const { executions, record } = scope.readSources;
    for (const index of [sourceCommitIdx, deciderCommitIdx, entryCommitIdx]) {
      const { stageId, runtimeStageId } = log[index];
      const execution = nativeExecution(runtimeStageId);
      const node = q.tree?.get(runtimeStageId);
      if (!consistentCounts(node, runtimeStageId, record.occurrences)) return unknownMatch;
      const label = field(scope.commitLog[index], 'stage');
      if (label !== undefined && label !== field(node, 'name')) return unknownMatch;
      if (
        !execution ||
        execution.subflowPath ||
        execution.stageId !== stageId ||
        execution.executionIndex <= previousExecution ||
        field(node, 'id') !== stageId ||
        field(node, 'subflowId') !== undefined ||
        field(scope.commitLog[index], 'idx') !== index
      )
        return unknownMatch;
      previousExecution = execution.executionIndex;
      const owner = executions.find((row) => row.runtimeStageId === runtimeStageId);
      if (
        !owner ||
        field(owner, 'firstCommit') !== index ||
        owner.stateAddress.length ||
        owner.attemptIds?.length !== 1 ||
        owner.attemptIds[0] !== runtimeStageId + '@1'
      )
        return unknownMatch;
      const span = window(index);
      if (log[index].phase !== undefined || span.start !== index || span.end !== index) return unknownMatch;
    }
    if (
      reads.some(
        (r) =>
          !r.winner ||
          r.path !== key ||
          r.occurrence.stateAddress.length ||
          r.readerCommitIdx !== deciderCommitIdx ||
          r.occurrence.frame !== occurrence.frame ||
          r.occurrence.attemptId !== occurrence.attemptId ||
          r.commitIdx !== sourceCommitIdx,
      )
    )
      return unknownMatch;
    const derived = prepared.derivations?.outputs.get(sourceCommitIdx)?.get(key);
    const rows = source.trace.filter((row) => row.path === key);
    if (
      rows.length !== 1 ||
      rows[0].verb !== 'set' ||
      prepared.derivations?.gaps.get(sourceCommitIdx)?.has(key) ||
      'invalidDerivation' in rows[0] ||
      (rows[0].derivation && (!derived || derived.gap))
    )
      return unknownMatch;
    const actual = recordOwn(source.overwrite, key);
    const writes = field(q.tree?.get(source.runtimeStageId), 'stageWrites');
    if (writes !== undefined && field(writes, key) !== actual) return unknownMatch;
    if (
      typeof actual !== 'boolean' ||
      recordOwn(source.updates, key) !== undefined ||
      field(field(q.parent, 'stageReads'), key) !== actual
    )
      return unknownMatch;
    const i = winner(scope, q.policy, entry.stageId, actual, q, entryId);
    if (
      i === undefined ||
      reads.length !== i + 1 ||
      prepared.comparisons?.get(deciderId)?.get(key)?.length !== reads.length
    )
      return unknownMatch;
    return Object.freeze({
      status: 'matched',
      deciderId,
      deciderCommitIdx,
      entryId,
      entryCommitIdx,
      sourceId: source.runtimeStageId,
      sourceCommitIdx,
      key,
      ruleIndex: i,
      conditionIndex: 0,
    });
  } catch {
    return unknownMatch;
  }
}
