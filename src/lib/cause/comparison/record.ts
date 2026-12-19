import { relation } from '../../memory/keyPaths.js';
import { admitDecisionEvidence } from '../../run-evidence/admit.js';
import { RUN_EVIDENCE_LIMITS } from '../../run-evidence/kinds.js';
import { mapOf, recordOwn, RecordRefusal, recordRefusalCode, spend } from '../recordValidation.js';
import type { PreparedRecordScope, RecordScope } from '../recordTypes.js';
import type { GraphEdge } from '../types.js';
import { comparison, type Comparison } from './edge.js';

type ByKey = Map<string, Comparison[]>;
/** One bounded pass per scope. Never re-run application conditions on saved input. */
export function indexDecisions(
  scope: PreparedRecordScope,
  value: RecordScope,
  maximum: number,
  budget: { left: number },
  includeValues: boolean,
): void {
  try {
    const index = mapOf(
      recordOwn(value, 'decisionEvidence'),
      maximum,
      (raw) => {
        const decision = admitDecisionEvidence(raw, recordOwn(raw, 'selected') === undefined ? 'decide' : 'select', {
          limits: RUN_EVIDENCE_LIMITS,
          budget,
        });
        if ('chosen' in decision) {
          const winner = decision.rules.find((rule) => rule.matched);
          if ((winner?.branch ?? decision.default) !== decision.chosen) throw new RecordRefusal();
        } else {
          const matched = decision.rules.filter((rule) => rule.matched);
          if (
            matched.length !== decision.selected.length ||
            matched.some((rule, i) => rule.branch !== decision.selected[i])
          )
            throw new RecordRefusal();
        }
        const byKey: ByKey = new Map();
        for (const [index, rule] of decision.rules.entries()) {
          if (
            rule.ruleIndex !== index ||
            (rule.matched &&
              (rule.matchError !== undefined ||
                (rule.type === 'filter' && (!rule.conditions.length || rule.conditions.some((item) => !item.result)))))
          )
            throw new RecordRefusal();
          if (rule.type === 'filter' && rule.matchError === undefined) {
            for (const [i, condition] of rule.conditions.entries()) {
              const item = comparison(condition, rule.ruleIndex, i, includeValues);
              if (!item) continue;
              const items = byKey.get(condition.key) ?? [];
              items.push(item);
              byKey.set(condition.key, items);
            }
          }
          if ('chosen' in decision && rule.matched) break;
        }
        for (const items of byKey.values()) Object.freeze(items);
        return byKey;
      },
      budget,
    );
    if (!index) return;
    const ids = new Set<string>();
    for (const bundle of scope.log) {
      const id = bundle.runtimeStageId;
      if (!index.has(id)) continue;
      if ((bundle.phase === undefined) === ids.has(id)) throw new RecordRefusal();
      ids.add(id);
      // Without occurrence evidence a decider can read a staged write before its commit.
      // Order is unknown, so its earlier committed source cannot claim this comparison.
      if (!scope.readSources) {
        const keys = index.get(id)!;
        for (const row of bundle.trace) {
          spend(budget, keys.size);
          for (const key of keys.keys()) if (relation(row.path, key) !== undefined) keys.delete(key);
        }
      }
    }
    for (const [id, keys] of index) {
      if (!ids.has(id)) throw new RecordRefusal();
      // Conditions have keys, not read ordinals. Distinct sources for one key cannot be disambiguated.
      if (scope.readSources) {
        const versions = new Map<string, number | undefined>();
        for (const read of scope.readSources.byOwner.get(id) ?? []) {
          if (read.occurrence.disposition === 'discarded') continue;
          const key = read.occurrence.key;
          if (versions.has(key) && versions.get(key) !== read.commitIdx) keys.delete(key);
          versions.set(key, read.commitIdx);
        }
        if (scope.readSources.gaps.length) keys.clear();
      }
    }
    scope.comparisons = index;
  } catch (error) {
    // Refusing the optional table leaves independent reads and controls available.
    scope.comparisonGap = recordRefusalCode(error) ?? 'invalid-data';
  }
}
export function comparisonFields(
  scope: PreparedRecordScope,
  id: string,
  key: string | undefined,
): Pick<GraphEdge, 'comparisons'> {
  const comparisons = key && scope.comparisons?.get(id)?.get(key);
  return comparisons ? { comparisons } : {};
}
