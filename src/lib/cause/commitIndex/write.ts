import { recordOptions } from '../recordScope.js';
import type { RecordGraphOptions, RecordScope } from '../recordTypes.js';
import { recordName } from '../recordValidation.js';
import { receipt, refused } from './admit.js';
import { produce } from './produce.js';
import { seal } from './proof.js';
import { insert, remove } from './sql.js';
import type { CommitIndexRef, SqliteCommitDatabase } from './types.js';

/** Build from native commits once. Never overwrites an existing address and revision. */
export async function writeSqliteCommitIndex(
  db: SqliteCommitDatabase,
  scope: RecordScope,
  revision: string,
  options: RecordGraphOptions = {},
): Promise<CommitIndexRef> {
  const limits = recordOptions(options);
  try {
    const { ref, entries } = produce(scope, recordName(revision), limits);
    const sealed = await seal(ref, entries);
    const result = Object.freeze({ ...ref, digest: sealed.digest });
    insert(db, result, entries, sealed);
    return result;
  } catch (error) {
    return refused(error);
  }
}

/** Host retention operation. A stale or different receipt cannot remove the current revision. */
export function deleteSqliteCommitIndex(db: SqliteCommitDatabase, ref: CommitIndexRef): boolean {
  try {
    return remove(db, receipt(ref));
  } catch (error) {
    return refused(error);
  }
}
