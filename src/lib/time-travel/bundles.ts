/**
 * bundles.ts — reading a log whose rows are not typed yet.
 *
 * WHY THIS FILE EXISTS. A LIVE snapshot hands time travel real
 * {@link CommitBundle}s. A STORED recording hands it parsed JSON, and a
 * careful consumer will not claim that what came back off disk is a
 * `CommitBundle` — so it either casts (a lie with a comment on it) or cannot
 * call the library at all. Since 9.18.0 the source takes `readonly unknown[]`
 * and the narrowing happens here, per row, at the one place that actually
 * reads one.
 *
 * A row that is not a bundle becomes a GAP rather than an exception: it KEEPS
 * ITS INDEX — so every `commitIdx` in the axis still addresses the same
 * position — contributes no state, gets no stop, and is reported with its
 * index and a reason. One corrupt row in a stored recording loses that row,
 * not the recording.
 */

import { isPlainObject } from '../capture/valueKinds.js';
import { clearPayload } from '../memory/clearEvidence.js';
import { DELIM, pathSegments } from '../record-paths/codec.js';
import { maskPaths, maskRefusal } from '../memory/replayMasks.js';
import type { CommitBundle, ExecutionChain, ExecutionTree } from '../memory/types.js';
import { isVerb, VERBS } from '../memory/verbs.js';
import { replayRows, listGaps } from './replayRows.js';
import type { LogGap } from './types.js';

/**
 * The stand-in a gap leaves at its index: a commit that belongs to no stage
 * and carries nothing.
 *
 * It is NOT invented evidence — every field is the empty value, and an id-less
 * bundle is a shape the log already has (a root-context commit made before any
 * stage ran). `commitStops` gives it no stop for exactly that reason, the fold
 * folds nothing from it, and `changedSince` reads no keys off it. What it does
 * is hold the index, so the arithmetic downstream never has to know.
 */
export const GAP_BUNDLE: CommitBundle = Object.freeze({
  stage: '',
  stageId: '',
  runtimeStageId: '',
  trace: Object.freeze([]) as unknown as CommitBundle['trace'],
  redactedPaths: Object.freeze([]) as unknown as string[],
  overwrite: Object.freeze({}),
  updates: Object.freeze({}),
});

/** A plain object — not null, not an array, not a primitive. */
export function isPlainish(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Rows that hold an index for a commit the record does not have (1.1.0) — what a STORED log could not
 * supply at a position: no readable commit entry (`storedRecord.ts`). Each
 * carries the reason every reader then reports for its index, so the fold, the cursor and the stored
 * log say the same thing about it. Kept by identity (a JSON copy of one is an ordinary unreadable row).
 */
const ABSENT_ROWS = new WeakMap<object, string>();

/** A row every reader refuses with `reason` — a gap that keeps its index. */
export function absentRow(reason: string): object {
  const row = Object.freeze({});
  ABSENT_ROWS.set(row, reason);
  return row;
}

/**
 * Read a source's `executionTree` as an {@link ExecutionTree}, or as absent.
 *
 * The tree is only ever WALKED for mount ids (`subflowId` + `runtimeStageId`
 * on each node), so the honest narrowing a reader can do is "a plain object";
 * a chain (the list form) is read as a chain; anything else — a stored field
 * that came back as a string or a number — is read as no tree at all, which sends `commitStops` down the same
 * shape-heuristic path a log handed over without its tree already takes.
 */
export function readTree(value: unknown): ExecutionTree | ExecutionChain | undefined {
  if (Array.isArray(value)) return value as ExecutionChain;
  return isPlainish(value) ? (value as unknown as ExecutionTree) : undefined;
}

/** The stage a tree starts at: a chain's first, or the linked form's root. Absent when it is not a plain object. */
export function firstStageOf(tree: ExecutionTree | ExecutionChain | undefined): ExecutionTree | undefined {
  const first: unknown = Array.isArray(tree) ? tree[0] : tree;
  return isPlainish(first) ? (first as ExecutionTree) : undefined;
}

/**
 * Why `row` cannot be read as a commit bundle, or `undefined` when it can.
 *
 * DELIBERATELY LENIENT — but exactly as lenient as the readers are. It checks
 * what the fold, the axis and `changedSince` actually touch:
 *
 * - `runtimeStageId` must be a string — the axis keys on it.
 * - `trace` must be an ARRAY, and it must be PRESENT. It is the one field
 *   every reader WALKS (`applySmartMerge` iterates it verb by verb;
 *   `changedSince` reads its paths), so a row without one is not a bundle the
 *   fold can survive — it is the crash a gap exists to prevent. `CommitBundle`
 *   declares it required, so no live log is affected.
 * - Each trace entry needs a known verb and a string `path`. Readers use
 *   string path operations; accepting a number can silently lose a causal
 *   writer in a short log and crash the indexed lookup in a longer one.
 *   Empty strings and historical path spellings remain valid strings.
 * - `updates` / `overwrite`, when present, must be plain objects. They are
 *   checked separately for replay. Structural consumers can deliberately
 *   omit the values. An optional `redactedPaths` must be a list of strings.
 *
 * Being stricter than that — demanding `stage`, `stageId`, `idx` — would
 * reject hand-built logs that have folded correctly since 9.17.0, which is a
 * compatibility break dressed up as validation.
 */
export function bundleRefusal(row: unknown): string | undefined {
  const absent = typeof row === 'object' && row !== null ? ABSENT_ROWS.get(row) : undefined;
  if (absent !== undefined) return absent;
  if (!isPlainish(row)) {
    return `not an object (${row === null ? 'null' : Array.isArray(row) ? 'array' : typeof row})`;
  }
  if (typeof row.runtimeStageId !== 'string') {
    return `runtimeStageId is ${
      row.runtimeStageId === undefined ? 'missing' : `a ${typeof row.runtimeStageId}`
    }, not a string`;
  }
  if (!Array.isArray(row.trace)) {
    return `trace is ${row.trace === undefined ? 'missing' : `a ${typeof row.trace}`}, not an array`;
  }
  if (row.updates !== undefined && !isPlainish(row.updates)) return 'updates is not a plain object';
  if (row.overwrite !== undefined && !isPlainish(row.overwrite)) return 'overwrite is not a plain object';
  const problem = maskRefusal(row.redactedPaths);
  if (problem) return problem;
  // The four verbs are the contract (9.27.0). The replay's switch used to
  // treat anything else as `merge` — a silent coercion of a row a foreign
  // producer got wrong; the readers now refuse it (`UnknownVerbError`), and
  // this reader turns the same refusal into a gap that says which row.
  for (let i = 0; i < row.trace.length; i++) {
    const entry: unknown = row.trace[i];
    const verb = isPlainish(entry) ? entry.verb : undefined;
    if (!isVerb(verb)) {
      return `trace[${i}].verb is ${verb === undefined ? 'missing' : JSON.stringify(verb)}, not ${VERBS.join(' | ')}`;
    }
    const path = isPlainish(entry) ? entry.path : undefined;
    if (typeof path !== 'string') {
      const kind =
        path === undefined ? 'missing' : path === null ? 'null' : Array.isArray(path) ? 'an array' : `a ${typeof path}`;
      return `trace[${i}].path is ${kind}, not a string`;
    }
  }
  return undefined;
}

/**
 * Can this be read as an entry of a record? For data that comes from a file, or from somebody else.
 *
 * Checks the envelope only. A value-free projection can have this shape.
 * Replay also checks required set, append and merge operands.
 *
 * @param row Anything.
 */
export function isCommitBundle(row: unknown): row is CommitBundle {
  return bundleRefusal(row) === undefined;
}

// A live full-mode deletion has its own slot containing undefined. After a
// JSON round trip the slot may be gone. Its absence cannot prove deletion.
// Read descriptors so an inherited field or an accessor cannot supply data.
function invalidPayload(bundle: CommitBundle): string | undefined {
  const rows = replayRows(bundle);
  for (const row of rows) {
    if (row.verb === 'delete' || !isVerb(row.verb)) continue;
    const bag = row.verb === 'merge' ? 'updates' : 'overwrite';
    let current: unknown = bundle[bag];
    if (current == null) return `trace[${bundle.trace.indexOf(row)}] lacks a ${row.verb} value in ${bag}`;
    const parts = pathSegments(row.path);
    for (const name of parts) {
      const object = current !== null && typeof current === 'object';
      // In JSON an array has only indexed items. Its intrinsic length also has an
      // own descriptor in JS, but supplies no operand. Keep real live data slots
      // until serialization, which drops any extra named fields on an array.
      const field =
        object && !(name === 'length' && Array.isArray(current))
          ? Object.getOwnPropertyDescriptor(current, name)
          : undefined;
      // A structured clone may drop custom fields on native JS containers.
      if (
        !field &&
        bag === 'overwrite' &&
        object &&
        !Array.isArray(current) &&
        !isPlainObject(current) &&
        bundle.trace.some((other) => other.verb !== 'merge' && row.path.startsWith(other.path + DELIM))
      )
        break;
      if (!field || !Object.hasOwn(field, 'value')) {
        return `trace[${bundle.trace.indexOf(row)}] lacks a ${row.verb} value in ${bag}`;
      }
      current = field.value;
    }
    if (
      row.verb === 'append' &&
      !Array.isArray(current) &&
      !maskPaths(bundle.redactedPaths).some((mask) => mask === row.path || row.path.startsWith(mask + DELIM))
    ) {
      return `trace[${bundle.trace.indexOf(row)}] requires an array tail in overwrite`;
    }
  }
  return undefined;
}

function decoded(bundle: CommitBundle): CommitBundle | string {
  const overwrite = clearPayload(bundle.trace, bundle.overwrite);
  if (typeof overwrite === 'string') return overwrite;
  if (overwrite === bundle.overwrite) return bundle;
  // Other metadata may have accessors. Restoring a field never needs to read it.
  const descriptors = Object.getOwnPropertyDescriptors(bundle);
  descriptors.overwrite = { value: overwrite, enumerable: true, writable: true, configurable: true };
  return Object.defineProperties({}, descriptors) as CommitBundle;
}

/** Validate and restore a single commit without applying it to any starting state. */
export function admitBundle(row: unknown): CommitBundle | string {
  if (row === GAP_BUNDLE) return 'unreadable commit';
  const next = bundleRefusal(row) ?? decoded(row as CommitBundle);
  return typeof next === 'string' ? next : invalidPayload(next) ?? next;
}

/** Check the whole commit before admitting any operation or writer. */
export function replayRefusal(row: unknown): string | undefined {
  const next = admitBundle(row);
  return typeof next === 'string' ? next : undefined;
}

/** Typed queries retain their own UnknownVerbError and do not require
 * stage labels. An already-admitted gap must never look like a no-op. */
export function isTraceGap(bundle: CommitBundle): boolean {
  if (bundle === GAP_BUNDLE || !Array.isArray(bundle?.trace) || maskRefusal(bundle.redactedPaths) !== undefined)
    return true;
  // Check the entire commit before any path is split or added to a writer index.
  // Iteration also sees holes in a caller-supplied trace.
  for (const row of bundle.trace) if (typeof row?.path !== 'string') return true;
  return false;
}

export function isQueryGap(bundle: CommitBundle): boolean {
  return queryBundle(bundle) === GAP_BUNDLE;
}

export function queryBundle(bundle: CommitBundle): CommitBundle {
  if (isTraceGap(bundle)) return GAP_BUNDLE;
  const next = decoded(bundle);
  if (typeof next === 'string') return GAP_BUNDLE;
  return invalidPayload(next) !== undefined && next.trace.every((row) => isVerb(row.verb)) ? GAP_BUNDLE : next;
}

/** A log read row by row: the bundles, index-aligned, plus what was refused. */
export interface ReadLog {
  /** Same length and order as the input; a refused row holds a GAP stand-in. */
  readonly log: readonly CommitBundle[];
  /** The refused rows, in index order. Empty when the log was clean. */
  readonly gaps: readonly LogGap[];
}

/** Nothing to read — shared, so the clean path allocates nothing extra. */
const NO_GAPS: readonly LogGap[] = Object.freeze([]);

/**
 * Read an unvalidated array as a commit log.
 *
 * The clean case (a live snapshot, or a stored recording that round-tripped
 * intact without encoded clears) returns the SAME array reference and no gaps: nothing is copied,
 * nothing is allocated, and the fold behaves byte for byte as it did in
 * 9.17.0. A refused or restored row keeps its original position.
 *
 * @example
 * ```typescript
 * const { log, gaps } = readLog(JSON.parse(stored).commitLog);
 * gaps; // [{ index: 3, reason: 'not an object (null)' }]
 * ```
 */
export function readLog(
  raw: readonly unknown[] | undefined,
  base?: Readonly<Record<string, unknown>>,
  seedData?: (value: unknown, root: string) => unknown,
  beforeCopy?: Parameters<typeof listGaps>[3],
): ReadLog {
  if (!raw || raw.length === 0) return { log: [], gaps: NO_GAPS };

  let gaps: LogGap[] | undefined;
  let log = raw as CommitBundle[];
  for (let i = 0; i < raw.length; i++) {
    const next = admitBundle(raw[i]);
    if (typeof next !== 'string' && next === raw[i]) continue;
    if (log === raw) log = log.slice();
    if (typeof next === 'string') {
      (gaps ??= []).push({ index: i, reason: next });
      log[i] = GAP_BUNDLE;
    } else log[i] = next;
  }

  // Reuse the first admission decision, including for sparse inputs.
  const sparse = listGaps(log, base, seedData, beforeCopy);
  if (sparse.length) {
    if (log === raw) log = log.slice();
    for (const index of sparse) {
      (gaps ??= []).push({ index, reason: 'invalid list field or non-contiguous array edit' });
      log[index] = GAP_BUNDLE;
    }
    gaps!.sort((a, b) => a.index - b.index);
  }
  return { log, gaps: gaps ? Object.freeze(gaps) : NO_GAPS };
}
