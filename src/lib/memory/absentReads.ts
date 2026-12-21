/**
 * absentReads.ts: the reads of a step that found nothing, as the recording names them.
 *
 * WHY: a step that reads `taxRate` before anything wrote it gets `undefined` and carries on. The walk back then
 * has no edge for that key, and a missing edge reads as "no dependency". The engine does keep the name
 * (`undefinedReadKeys`), so the walk can say it. The usual cause is a value written under a branch's own
 * namespace (`runs › tax › taxRate`) and read by its bare name, so the same name written elsewhere is said too.
 *
 * The names travel with the lookup made from a tree (`keysReadFromExecutionTree`), because every caller already
 * hands that function to the walk. A lookup from any other source has none, and the walk says nothing: an unknown
 * is not reported as an absence.
 */
import { pathSegments } from '../record-paths/codec.js';
import type { AbsentReads, KeysReadLookup } from './backtrackTypes.js';
import { queryWork } from './keyPaths.js';
import type { CommitBundle } from './types.js';

/** The other paths named for one key. The rest are counted, so a wide fan-out stays bounded. */
const MAX_ELSEWHERE = 3;

const absentNames = new WeakMap<KeysReadLookup, ReadonlyMap<string, readonly string[]>>();

/** Attach a tree's unset-read names, by step, to the lookup built from the same tree. */
export function withAbsentNames(
  lookup: KeysReadLookup,
  byStep: ReadonlyMap<string, readonly string[]>,
): KeysReadLookup {
  if (byStep.size > 0) absentNames.set(lookup, byStep);
  return lookup;
}

interface NamedWrite {
  readonly segments: readonly string[];
  readonly path: string;
  readonly at: number;
}

/** Every written path of more than one segment, by its last segment. */
function nestedWrites(commitLog: readonly CommitBundle[]): Map<string, NamedWrite[]> {
  const byName = new Map<string, NamedWrite[]>();
  for (const [at, { trace }] of commitLog.entries()) {
    queryWork.units += 1 + trace.length;
    for (const { path } of trace) {
      const segments = pathSegments(path);
      if (segments.length < 2) continue;
      const name = segments[segments.length - 1];
      const rows = byName.get(name);
      if (rows) rows.push({ segments, path, at });
      else byName.set(name, [{ segments, path, at }]);
    }
  }
  return byName;
}

const endsWith = (path: readonly string[], key: readonly string[]): boolean =>
  path.length > key.length && key.every((segment, i) => path[path.length - key.length + i] === segment);

/**
 * One walk's question: which of the `keys` this step read had no value? `unwritten` says whether no commit
 * before the step wrote the key; only then is the same name on another path worth naming. The log is indexed
 * once, and only for a walk that meets such a read.
 */
export function absentReadsOf(
  lookup: KeysReadLookup,
  commitLog: readonly CommitBundle[],
):
  | ((
      id: string,
      keys: readonly string[],
      began: number,
      unwritten: (key: string) => boolean,
    ) => AbsentReads | undefined)
  | undefined {
  const names = absentNames.get(lookup);
  if (!names) return undefined;
  let nested: Map<string, NamedWrite[]> | undefined;
  return (id, keys, began, unwritten) => {
    const recorded = new Set(names.get(id));
    const absent = keys.filter((key) => recorded.has(key));
    if (absent.length === 0) return undefined;
    const elsewhere: { key: string; path: string; writer: string }[] = [];
    let omitted = 0;
    for (const key of absent.filter(unwritten)) {
      const segments = pathSegments(key);
      nested ??= nestedWrites(commitLog);
      // The last write of each path before the step began, latest path first.
      const last = new Map<string, number>();
      for (const row of nested.get(segments[segments.length - 1]) ?? []) {
        queryWork.units++;
        if (row.at < began && endsWith(row.segments, segments)) last.set(row.path, row.at);
      }
      const found = [...last].sort((a, b) => b[1] - a[1]);
      omitted += Math.max(0, found.length - MAX_ELSEWHERE);
      for (const [path, at] of found.slice(0, MAX_ELSEWHERE))
        elsewhere.push({ key, path, writer: commitLog[at].runtimeStageId });
    }
    return {
      code: 'absent-read',
      keys: absent,
      ...(elsewhere.length > 0 && { elsewhere }),
      ...(omitted > 0 && { elsewhereOmitted: omitted }),
    };
  };
}

/** A later link can bring more keys of a step already told (per-write walks): one entry per key. */
export function mergeAbsentReads(kept: AbsentReads | undefined, more: AbsentReads): AbsentReads {
  if (!kept) return more;
  const elsewhere = [...(kept.elsewhere ?? []), ...(more.elsewhere ?? [])];
  const omitted = (kept.elsewhereOmitted ?? 0) + (more.elsewhereOmitted ?? 0);
  return {
    code: kept.code,
    keys: [...kept.keys, ...more.keys],
    ...(elsewhere.length > 0 && { elsewhere }),
    ...(omitted > 0 && { elsewhereOmitted: omitted }),
  };
}
