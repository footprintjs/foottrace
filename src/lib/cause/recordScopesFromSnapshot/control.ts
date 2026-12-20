import { evidenceRefusalCode } from '../../evidence/admission.js';
import { recordName, refuseRecord, spend } from '../../evidence/recordData.js';
import type { LogAddress } from '../../memory/eventPosition.js';
import { admitDecision, admitDecisionEvidence } from '../../run-evidence/admit.js';
import { RUN_EVIDENCE_LIMITS, type StoredDecisionEvidence } from '../../run-evidence/kinds.js';
import type { RecordScope } from '../recordTypes.js';
import type { GapCode } from '../types.js';
import { field, list, MAX_DISCOVERY_DEPTH, MAX_WORK, plain, type Budget } from './read.js';

type Gap = { code: GapCode; address: LogAddress };
type Owner = { scope: number; index: number };

/** Only walk named Composite bundles. An unrelated recorder's payload is opaque. */
function findRecorder(snapshot: unknown, budget: Budget) {
  const rows = field(snapshot, 'recorders');
  if (rows === undefined) return;
  const pending: { rows: unknown; depth: number }[] = [{ rows, depth: 0 }];
  let found: unknown;
  while (pending.length) {
    const { rows, depth } = pending.pop()!;
    if (depth > MAX_DISCOVERY_DEPTH) throw refuseRecord('depth-limit');
    for (const row of list(rows, budget)) {
      if (!plain(row)) throw refuseRecord();
      const name = field(row, 'name');
      if (name === 'Composite') {
        const data = field(row, 'data');
        if (!plain(data)) throw refuseRecord();
        pending.push({ rows: field(data, 'children'), depth: depth + 1 });
      }
      if (name !== 'control-dependencies') continue;
      if (found !== undefined) throw refuseRecord('ambiguous');
      found = row;
    }
  }
  return found;
}

/** Explicit snapshots need not carry a coverage acknowledgement. Never use one from a different run. */
function recorderData(snapshot: unknown, row: unknown, address: LogAddress) {
  const capture = field(row, 'capture');
  if (field(snapshot, 'runId') !== address.logRunId) throw refuseRecord('stale');
  if (capture !== undefined) {
    if (!plain(capture) || field(capture, 'version') !== 1) throw refuseRecord();
    if (field(capture, 'runId') !== address.logRunId) throw refuseRecord('stale');
    if (field(capture, 'control') !== 'captured') throw refuseRecord('unavailable');
  }
  const data = field(row, 'data');
  if (!plain(data)) throw refuseRecord();
  return data;
}

/** One global recorder covers the root and all mounts. An execution must occur in exactly one tree and log. */
function owners(scopes: readonly RecordScope[], ids: readonly ReadonlySet<string>[], budget: Budget) {
  const result = new Map<string, Owner>();
  const seen = new Map<string, number>();
  for (const [scope, tree] of ids.entries()) {
    spend(budget, tree.size + scopes[scope].commitLog.length);
    for (const id of tree) {
      if (seen.has(id)) throw refuseRecord('ambiguous');
      seen.set(id, scope);
    }
  }
  for (const [scope, { commitLog }] of scopes.entries()) {
    for (const [index, bundle] of commitLog.entries()) {
      const id = field(bundle, 'runtimeStageId');
      if (typeof id !== 'string' || !seen.has(id)) continue;
      if (seen.get(id) !== scope) throw refuseRecord('scope-boundary');
      if (field(bundle, 'phase') !== undefined) {
        if (!result.has(id)) throw refuseRecord();
        continue;
      }
      if (result.has(id)) throw refuseRecord('ambiguous');
      result.set(id, { scope, index });
    }
  }
  return result;
}

/** The event chose display names. Stored rules chose branch IDs. Only the decision shape is shared. */
function decision(row: unknown, id: string, budget: Budget, address: LogAddress, gaps: Gap[]) {
  const chosen = field(row, 'chosen');
  const by = typeof chosen === 'string' ? 'decide' : 'select';
  const admission = { budget, limits: RUN_EVIDENCE_LIMITS };
  const control = admitDecision({ id, by, chosen }, admission);
  try {
    const raw = field(row, 'evidence');
    return raw === undefined ? control : { ...control, evidence: admitDecisionEvidence(raw, by, admission) };
  } catch (error) {
    // Control can still be independently recorded even when a rule payload is unreadable.
    gaps.push({ code: evidenceRefusalCode(error) ?? 'invalid-data', address });
    return control;
  }
}

function project(
  data: unknown,
  scopes: readonly RecordScope[],
  owner: Map<string, Owner>,
  budget: Budget,
  gaps: Gap[],
  query?: import('./decision/match.js').DecisionQuery,
) {
  const decisions = new Map<string, boolean>();
  const evidence = scopes.map(() => new Map<string, StoredDecisionEvidence>());
  const control = scopes.map(() => new Map<string, { readonly deciderId: string }>());
  for (const row of list(field(data, 'decisions'), budget)) {
    if (!plain(row)) throw refuseRecord();
    const id = recordName(field(row, 'deciderRuntimeStageId'));
    if (decisions.has(id)) throw refuseRecord('ambiguous');
    const kind = field(row, 'kind');
    // A stopped attempt governs itself. It is never a branch dispatch.
    if (kind === 'attempt-stop') {
      decisions.set(id, false);
      continue;
    }
    if (kind !== undefined) throw refuseRecord();
    const where = owner.get(id);
    if (!where) throw refuseRecord('scope-boundary');
    const note = decision(row, id, budget, scopes[where.scope].address, gaps);
    if (query?.policy && id === query.policy.runtimeStageId && where.scope === 0 && typeof note.chosen === 'string') {
      // The outer marker denotes an actual fallback, unlike the declared default inside evidence.
      try {
        if (field(row, 'defaultLabel') !== undefined) query.withheld = true;
        query.displayName = note.chosen;
        query.event = row;
      } catch {
        query.withheld = true;
      }
    }
    decisions.set(id, note.chosen.length > 0);
    if (note.evidence) evidence[where.scope].set(id, note.evidence);
  }

  const deps = field(data, 'controlDeps');
  if (!plain(deps)) throw refuseRecord();
  if (query?.policy) query.recordedDeps = deps;
  const children = Object.keys(deps);
  spend(budget, children.length);
  for (const child of children) {
    const dep = field(deps, recordName(child));
    if (!plain(dep)) throw refuseRecord();
    const deciderId = recordName(field(dep, 'deciderId'));
    const parent = owner.get(deciderId);
    if (!parent || !decisions.get(deciderId)) throw refuseRecord();
    const target = owner.get(child);
    if (!target || target.scope !== parent.scope) {
      // Never synthesize a crossing into a child scope from the root recorder.
      gaps.push({ code: 'scope-boundary', address: scopes[parent.scope].address });
      continue;
    }
    if (target.index <= parent.index) throw refuseRecord();
    control[target.scope].set(child, Object.freeze({ deciderId }));
  }

  return scopes.map((scope, i) => {
    const old = scope.controlDeps;
    const map = control[i];
    if (old) {
      if (Object.keys(old).length !== map.size) throw refuseRecord('ambiguous');
      for (const [id, dep] of map)
        if (!Object.hasOwn(old, id) || old[id].deciderId !== dep.deciderId) throw refuseRecord('ambiguous');
    }
    return {
      ...scope,
      ...(map.size && { controlDeps: Object.freeze(Object.fromEntries(map)) }),
      ...(evidence[i].size && { decisionEvidence: Object.freeze(Object.fromEntries(evidence[i])) }),
    };
  });
}

/** Optional control has one bounded allowance. Its refusal cannot erase an otherwise readable value record. */
export function withRecordedControl(
  snapshot: unknown,
  scopes: readonly RecordScope[],
  ids: readonly ReadonlySet<string>[],
  gaps: Gap[],
  query?: import('./decision/match.js').DecisionQuery,
): readonly RecordScope[] {
  const budget = { left: MAX_WORK };
  const address = scopes[0].address;
  try {
    const row = findRecorder(snapshot, budget);
    if (!row) return scopes;
    if (query?.policy) query.snapshot = snapshot;
    return project(recorderData(snapshot, row, address), scopes, owners(scopes, ids, budget), budget, gaps, query);
  } catch (error) {
    gaps.push({ code: evidenceRefusalCode(error) ?? 'invalid-data', address });
    return scopes.map(({ controlDeps: _conflicted, ...rest }) => rest);
  }
}
