import { forDerivedSet, type Derivation } from '../../memory/derivation.js';
import { nativeHas } from '../../memory/pathOps.js';
import { DELIM, pathSegments } from '../../record-paths/codec.js';
import { relation } from '../../memory/keyPaths.js';
import { type UnchangedSet, type CommitBundle } from '../../memory/types.js';
import {
  names,
  recordList,
  recordName,
  recordOwn,
  RecordRefusal,
  spend,
  type RecordBudget,
} from '../recordValidation.js';

/** The optional channel has its own allowance. A refusal never erases ordinary state evidence. */
export function admitUnchanged(raw: unknown, budget: RecordBudget): UnchangedSet[] {
  const fields = recordOwn(raw, 'unchangedSets');
  if (fields === undefined || fields === null) throw new RecordRefusal('unavailable');
  const rows = recordList(fields, Math.min(1024, budget.left));
  spend(budget, 1 + rows.length * 3);
  const seen = new Set<string>();
  return rows.map((item) => {
    const path = recordName(recordOwn(item, 'path'), true);
    if (seen.has(path)) throw new RecordRefusal();
    seen.add(path);
    const readKeys = names(recordOwn(item, 'readKeys'), 128, true);
    spend(budget, path.length + readKeys.length);
    const proof = recordOwn(item, 'derivation');
    const result = recordOwn(item, 'result');
    if (proof === undefined && result === undefined && !readKeys.length) return { path, readKeys };
    if (result !== null && typeof result !== 'boolean') throw new RecordRefusal();
    spend(budget, 16);
    const derivation = forDerivedSet(result, proof as Derivation);
    if (!derivation) throw new RecordRefusal();
    return { path, readKeys, result, derivation };
  });
}

/** A position cannot establish two assignments, including across the two channels. */
export function checkClaims(log: CommitBundle[], equal: UnchangedSet[][], budget: RecordBudget) {
  const claimed = new Set<string>();
  function claim(proof?: Derivation) {
    if (!proof) return;
    const inputs =
      'key' in proof.right && proof.right.key !== proof.left.key ? [proof.left, proof.right] : [proof.left];
    for (const input of inputs) {
      if (input.ordinal === undefined || input.segment === undefined) continue;
      const coordinate = input.segment + ':' + input.ordinal;
      if (claimed.has(coordinate)) throw new RecordRefusal();
      claimed.add(coordinate);
    }
  }
  log.forEach((bundle, index) => {
    if (bundle.idx !== index) throw new RecordRefusal('unavailable');
    for (const row of bundle.trace) {
      if ('invalidDerivation' in row) throw new RecordRefusal();
      claim(row.derivation);
    }
    const rows = equal[index];
    spend(budget, rows.length * (rows.length + bundle.trace.length));
    for (const row of rows) {
      const path = pathSegments(row.path);
      if (nativeHas(bundle.overwrite, path) || nativeHas(bundle.updates, path)) throw new RecordRefusal();
      if (
        rows.some((other) => other !== row && relation(row.path, other.path) !== undefined) ||
        bundle.trace.some((entry) => relation(entry.path, row.path) !== undefined)
      )
        throw new RecordRefusal();
      claim(row.derivation);
    }
  });
}

/** Track assignments in either channel to a path, ancestor or descendant without invalidating siblings. */
export function assignmentTouches(budget: RecordBudget) {
  const exact = new Map<string, number>(),
    descendants = new Map<string, number>();
  return {
    observe(key: string, index: number) {
      exact.set(key, index);
      for (let pos = key.indexOf(DELIM); pos >= 0; pos = key.indexOf(DELIM, pos + 1)) {
        spend(budget, pos + 1);
        descendants.set(key.slice(0, pos), index);
      }
    },
    superseded(key: string, index: number) {
      if ((descendants.get(key) ?? -1) > index) return true;
      for (let pos = key.indexOf(DELIM); pos >= 0; pos = key.indexOf(DELIM, pos + 1))
        if ((exact.get(key.slice(0, pos)) ?? -1) > index) return true;
      return false;
    },
  };
}
