/**
 * absentReads.ts: the reads of a step that found nothing, as the recording names them.
 *
 * WHY: a step that reads `taxRate` before anything wrote it gets `undefined` and carries on. The walk back then
 * has no edge for that key, and a missing edge reads as "no dependency". The engine does keep the name
 * (`undefinedReadKeys`), so the walk can say it. The usual cause is a value written under a branch's own
 * namespace (`runs › tax › taxRate`) and read by its bare name, so the same name held elsewhere is said too.
 *
 * WHAT IS LEFT OUT. The engine keeps one entry a key, for the LAST read. A step that read 20, used it, cleared
 * the key and looked again is on the list although it had the value. So a key is not said when it held a value as
 * the step began, or when the step wrote it and left it without one. What the recording does not hold still gets
 * through: the step had a value the log does not show (from before the run, or its own), cleared it and looked, and
 * then wrote one again, or left no row and a tree that cannot tell (saved as JSON, which drops a cleared key, or
 * without write tracking). Without write tracking, a branch that puts back the value of its own earlier pass is said
 * too: the log holds that value, but nothing says the step cleared it. The text says "last read", which is true of
 * all of these.
 *
 * The names travel with the lookup made from a tree (`keysReadFromExecutionTree`), because every caller already
 * hands that function to the walk. A lookup from any other source has none, and the walk says nothing: an unknown
 * is not reported as an absence.
 */
import { pathSegments } from '../record-paths/codec.js';
import type { AbsentReads, KeysReadLookup } from './backtrackTypes.js';
import { queryWork } from './keyPaths.js';
import { type LogModel, logModel } from './logModel.js';
import type { LastWriterBefore } from './readWindow.js';
import type { CommitBundle } from './types.js';

/** The other paths named for one key, and how many are asked for a value to find them. */
const MAX_ELSEWHERE = 3;
const MAX_ASKED = 12;

/** Where a branch writes: `runs › <branch> › <key>`. */
const BRANCHES = 'runs';

/** One step's reads whose last answer was no value, as the tree holds them. */
export interface UnsetReads {
  readonly keys: readonly string[];
  /** Those the tree says the step wrote too. A key missing here may still have been written: see the header. */
  readonly written: readonly string[];
}

const absentNames = new WeakMap<KeysReadLookup, ReadonlyMap<string, UnsetReads>>();

/** Attach a tree's unset reads, by step, to the lookup built from the same tree. */
export function withAbsentNames(lookup: KeysReadLookup, byStep: ReadonlyMap<string, UnsetReads>): KeysReadLookup {
  if (byStep.size > 0) absentNames.set(lookup, byStep);
  return lookup;
}

interface NestedPath {
  readonly segments: readonly string[];
  readonly path: string;
  /** The first commit that wrote it. */
  readonly since: number;
}

/** Every path of more than one segment that was written, once each, by its last segment. */
function nestedPaths(commitLog: readonly CommitBundle[]): Map<string, NestedPath[]> {
  const byName = new Map<string, NestedPath[]>();
  const seen = new Set<string>();
  for (const [since, { trace }] of commitLog.entries()) {
    queryWork.units += 1 + trace.length;
    for (const { path } of trace) {
      if (seen.has(path)) continue;
      seen.add(path);
      const segments = pathSegments(path);
      if (segments.length < 2) continue;
      const name = segments[segments.length - 1];
      const paths = byName.get(name);
      if (paths) paths.push({ segments, path, since });
      else byName.set(name, [{ segments, path, since }]);
    }
  }
  return byName;
}

const endsWith = (path: readonly string[], key: readonly string[]): boolean =>
  path.length > key.length && key.every((segment, i) => path[path.length - key.length + i] === segment);

/** One step of the walk: its id, where its first commit sits, and how many commits it began after. */
export interface ReadingStep {
  readonly id: string;
  readonly at: number;
  readonly began: number;
}

/**
 * One walk's question: which of the `keys` this step read had no value? The log is indexed once, and only for a
 * walk that meets such a read of a key no commit had written.
 */
export function absentReadsOf(
  lookup: KeysReadLookup,
  commitLog: readonly CommitBundle[],
  lastWriter: LastWriterBefore,
): ((step: ReadingStep, keys: readonly string[]) => AbsentReads | undefined) | undefined {
  const names = absentNames.get(lookup);
  if (!names) return undefined;
  // Both are built once a walk, on the first question that needs them.
  let nested: Map<string, NestedPath[]> | undefined;
  let model: LogModel | undefined;

  /** Whether `path` held a value once the first `count` commits had landed. A log it cannot fold says neither. */
  const held = (path: string, count: number): boolean | undefined => {
    try {
      model ??= logModel(commitLog);
      return model.valueAt(path, count - 1) !== undefined;
    } catch {
      return undefined;
    }
  };
  /** Where the step's own commit wrote the key: by its name, or by its name under the step's branch. */
  const ownPaths = (key: string, at: number): string[] => {
    const { trace } = commitLog[at];
    queryWork.units += trace.length;
    const branchDepth = 2 + pathSegments(key).length;
    return trace
      .map(({ path }) => path)
      .filter((path) => {
        if (path === key) return true;
        const segments = pathSegments(path);
        return segments[0] === BRANCHES && segments.length === branchDepth && endsWith(segments, pathSegments(key));
      });
  };
  /** The step may have had the value and cleared it: see the header. */
  const mayHaveHadIt = (key: string, { at, began }: ReadingStep, written: UnsetReads['written']): boolean => {
    if (held(key, began) !== false) return true;
    const own = ownPaths(key, at);
    if (own.length === 0) return written.includes(key);
    return own.some((path) => held(path, began) !== false) || !own.some((path) => held(path, at + 1) === true);
  };

  /** The same name on longer paths that held a value when the step began, the newest paths first. */
  const heldElsewhere = (key: string, began: number) => {
    const segments = pathSegments(key);
    nested ??= nestedPaths(commitLog);
    const paths = nested.get(segments[segments.length - 1]) ?? [];
    const found: { key: string; path: string; writer: string }[] = [];
    let end = firstSince(paths, began);
    for (let asked = 0; end > 0 && found.length < MAX_ELSEWHERE && asked < MAX_ASKED; asked++) {
      queryWork.units++;
      const place = paths[--end];
      if (endsWith(place.segments, segments) && held(place.path, began) === true)
        found.push({ key, path: place.path, writer: commitLog[lastWriter(place.path, began)].runtimeStageId });
    }
    return { found, more: end > 0 };
  };

  return (step, keys) => {
    const unset = names.get(step.id);
    if (!unset) return undefined;
    const recorded = new Set(unset.keys);
    const absent = keys.filter((key) => recorded.has(key) && !mayHaveHadIt(key, step, unset.written));
    if (absent.length === 0) return undefined;
    const unwritten = absent.filter((key) => lastWriter(key, step.began) < 0);
    const places = unwritten.map((key) => ({ key, ...heldElsewhere(key, step.began) }));
    return absentReads(
      absent,
      places.flatMap(({ found }) => found),
      places.filter(({ more }) => more).map(({ key }) => key),
    );
  };
}

/** How many of `paths` (in log order) were first written before `began`. */
function firstSince(paths: readonly NestedPath[], began: number): number {
  let low = 0;
  let high = paths.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (paths[mid].since < began) low = mid + 1;
    else high = mid;
  }
  return low;
}

const absentReads = (
  keys: readonly string[],
  elsewhere: NonNullable<AbsentReads['elsewhere']>,
  moreElsewhere: readonly string[],
): AbsentReads => ({
  keys,
  ...(elsewhere.length > 0 && { elsewhere }),
  ...(moreElsewhere.length > 0 && { moreElsewhere }),
});

/** A later link can bring more keys of a step already told (per-write walks): one entry per key. */
export function mergeAbsentReads(kept: AbsentReads | undefined, more: AbsentReads): AbsentReads {
  if (!kept) return more;
  return absentReads(
    [...kept.keys, ...more.keys],
    [...(kept.elsewhere ?? []), ...(more.elsewhere ?? [])],
    [...(kept.moreElsewhere ?? []), ...(more.moreElsewhere ?? [])],
  );
}
