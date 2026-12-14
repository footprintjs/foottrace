import { readerLimits } from '../../evidence/readerLimits.js';
import { relation } from '../../memory/keyPaths.js';
import type { CommitBundle } from '../../memory/types.js';
import { bundleOf, recordList, recordOwn, RecordRefusal, type RecordBudget } from '../recordValidation.js';

/** Admit the normal bundle grammar minus operands and provenance. Only the addressed write
 * loads its read prefix. Empty maps here are private placeholders and never enter value replay. */
export function commitHeader(raw: unknown, position: number, budget: RecordBudget): CommitBundle {
  const idx = recordOwn(raw, 'idx');
  if (idx !== undefined && idx !== position) throw new RecordRefusal('invalid-data');
  const trace = recordList(recordOwn(raw, 'trace'), readerLimits.traceRows.maximum).map((row) => ({
    path: recordOwn(row, 'path'),
    verb: recordOwn(row, 'verb'),
    builtOnView: recordOwn(row, 'builtOnView'),
  }));
  const redactedPaths = recordOwn(raw, 'redactedPaths');
  if (redactedPaths === null) throw new RecordRefusal();
  return bundleOf(
    {
      runtimeStageId: recordOwn(raw, 'runtimeStageId'),
      stageId: recordOwn(raw, 'stageId'),
      phase: recordOwn(raw, 'phase'),
      idx: position,
      beganAt: recordOwn(raw, 'beganAt'),
      sawUntil: recordOwn(raw, 'sawUntil'),
      viewAt: recordOwn(raw, 'viewAt'),
      untrackedSources: recordOwn(raw, 'untrackedSources'),
      redactedPaths,
      trace,
      overwrite: {},
      updates: {},
    },
    position - 1,
    budget,
    { left: 2 },
  );
}

/** A payload-free path cannot establish a changed child of a container write.
 * Refuse overlapping or duplicate paths instead of picking a convenient row. */
export function exactRow(bundle: CommitBundle, key: string): number {
  if (bundle.redactedPaths.some((path) => relation(path, key) !== undefined)) throw new RecordRefusal('redacted');
  let found = -1;
  for (const [index, row] of bundle.trace.entries()) {
    const match = relation(row.path, key);
    if (match === undefined) continue;
    if (match !== 'exact' || found !== -1) throw new RecordRefusal('ambiguous');
    found = index;
  }
  if (found === -1) throw new RecordRefusal();
  return found;
}
