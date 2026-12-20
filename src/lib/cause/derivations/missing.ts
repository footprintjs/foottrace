import { relation } from '../../memory/keyPaths.js';
import type { TraceEntry } from '../../memory/types.js';
import type { DerivationKey } from '../../memory/derivation.js';
import type { ExactRecordRead, ReadPosition } from '../recordSources.js';
import type { PreparedRecordScope } from '../recordTypes.js';

export interface PartialRead {
  commit: number;
  key: string;
  source: ExactRecordRead;
  other: ReadPosition;
}

/** For a null result already checked by ruleFor. A failed numeric bind alone
 * cannot distinguish a missing operand from a bad or withheld receipt. */
export function survivingRead(
  scope: PreparedRecordScope,
  commit: number,
  entry: TraceEntry,
  reads: ReadonlyMap<string, ExactRecordRead>,
): PartialRead | undefined {
  const { left, right } = entry.derivation!;
  if (
    !('key' in right) ||
    left.key === right.key ||
    left.segment !== right.segment ||
    left.ordinal === undefined ||
    right.ordinal === undefined ||
    left.ordinal >= right.ordinal
  )
    return;
  function at(input: DerivationKey) {
    const { ordinal, segment, key } = input;
    if (
      ordinal === undefined ||
      segment === undefined ||
      relation(key, entry.path) !== undefined ||
      !entry.readKeys?.includes(key)
    )
      return;
    const exact = reads.get(segment + ':' + ordinal);
    const point = exact ?? scope.readSources?.unavailable?.get(ordinal);
    if (
      !point ||
      point.segment !== segment ||
      point.readerCommitIdx !== commit ||
      !point.winner ||
      point.path !== key ||
      (input.value !== undefined && input.value !== exact?.numeric)
    )
      return;
    if (!exact || exact.isNull) return { point };
    if (exact.commitIdx === undefined || exact.numeric === undefined || !Number.isFinite(exact.numeric)) return;
    return { point, source: exact };
  }
  const a = at(left),
    b = at(right);
  if (
    !a ||
    !b ||
    a.point.occurrence.frame !== b.point.occurrence.frame ||
    a.point.occurrence.attemptId !== b.point.occurrence.attemptId ||
    Boolean(a.source) === Boolean(b.source)
  )
    return;
  return { commit, key: entry.path, source: (a.source ?? b.source)!, other: a.source ? b.point : a.point };
}
