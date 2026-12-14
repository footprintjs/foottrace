import type { LogAddress } from '../../memory/eventPosition.js';
import { lastBefore, rootOf } from '../../memory/keyPaths.js';
import type { RecordScope, ResolvedRecordGraphOptions } from '../recordTypes.js';
import { addressKey, addressOf, recordList, recordOwn, RecordRefusal, type RecordBudget } from '../recordValidation.js';
import { commitHeader, exactRow } from './header.js';
import type { StoredCommitHost } from './types.js';

/**
 * A legacy array has no persistent writer index. Build its compact directory once for this
 * query, including tombstones and redactions. No initial state, value map or read prefix is
 * traversed. A store with a native index does not need this pass.
 */
export function snapshotHost(
  scope: RecordScope,
  limits: ResolvedRecordGraphOptions,
  budget: RecordBudget,
  requested: LogAddress,
) {
  const address = addressOf(recordOwn(scope, 'address'));
  if (addressKey(requested) !== addressKey(address)) throw new RecordRefusal('unavailable');
  // An exact read-occurrence inventory supersedes window-based attribution.
  if (recordOwn(scope, 'readSources') !== undefined) throw new RecordRefusal('unsupported');
  const raw = recordList(recordOwn(scope, 'commitLog'), limits.maxCommits);
  const writers = new Map<string, number[]>(),
    first = new Map<string, number>();
  const log = raw.map((row, i) => {
    const header = commitHeader(row, i, budget);
    const stage = header.runtimeStageId;
    if (first.has(stage) === (header.phase === undefined)) throw new RecordRefusal('ambiguous');
    if (!first.has(stage)) first.set(stage, i);
    for (const path of [...header.trace.map((entry) => entry.path), ...header.redactedPaths]) {
      const root = rootOf(path);
      const positions = writers.get(root) ?? [];
      if (positions.at(-1) !== i) positions.push(i);
      writers.set(root, positions);
    }
    return header;
  });
  const position = (commitIdx: number) => ({ commitIdx, runtimeStageId: log[commitIdx].runtimeStageId });
  return {
    revision: 'snapshot',
    permit: (request) => addressKey(request.address) === addressKey(address),
    listCommits: (request) => ({ ...request, positions: log.map((_, i) => position(i)) }),
    loadCommit(request) {
      const bundle = log[request.commitIdx];
      if (!bundle || bundle.runtimeStageId !== request.runtimeStageId) throw new RecordRefusal();
      const firstCommitIdx = first.get(request.runtimeStageId)!;
      if (bundle.stageId !== log[firstCommitIdx].stageId) throw new RecordRefusal();
      return { ...request, bundle, firstCommitIdx };
    },
    loadStage(request) {
      const reads = recordOwn(scope, 'reads');
      const keys = reads === undefined ? undefined : recordOwn(reads, request.runtimeStageId);
      return { ...request, reads: keys as readonly string[] | undefined };
    },
    loadField(request) {
      const i = request.commitIdx,
        row = exactRow(log[i], request.key);
      const trace = recordOwn(raw[i], 'trace'),
        entry = recordOwn(trace, String(row));
      if (recordOwn(entry, 'path') !== request.key || recordOwn(entry, 'verb') !== log[i].trace[row].verb)
        throw new RecordRefusal('stale');
      const readKeys = recordOwn(entry, 'readKeys') as readonly string[] | undefined;
      return { ...request, readKeys };
    },
    loadWriter(request) {
      const at = lastBefore(writers.get(rootOf(request.key)) ?? [], request.before);
      return { ...request, writer: at < 0 ? null : position(at) };
    },
  } satisfies StoredCommitHost;
}
