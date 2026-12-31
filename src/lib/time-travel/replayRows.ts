import type { CommitIdx } from '../ids/runtimeStageId.js';
import { isArrayIndexKey } from '../memory/pathOps.js';
import { applyReplayMasks } from '../memory/replayMasks.js';
import type { CommitBundle, TraceEntry } from '../memory/types.js';
import { foldKey, isVerb, type Touch } from '../memory/verbs.js';
import { DELIM } from '../record-paths/codec.js';

// An overwrite tree contains the last recorded values. A later total write
// to a strict parent replaces the child's slot. Keep the original trace
// for writer evidence, but never apply a value borrowed from that parent.
export function replayRows(trace: TraceEntry[]): TraceEntry[] {
  if (trace.length < 2) return trace;
  let parents: Set<string> | undefined;
  let skip: Set<number> | undefined;
  for (let i = trace.length - 1; i >= 0; i--) {
    const { path, verb } = trace[i];
    if (parents && (verb === 'set' || verb === 'append')) {
      for (let n = path.lastIndexOf(DELIM); n >= 0; n = n > 0 ? path.lastIndexOf(DELIM, n - 1) : -1) {
        if (parents.has(path.slice(0, n))) {
          (skip ??= new Set()).add(i);
          break;
        }
      }
    }
    if (i && (verb === 'set' || verb === 'delete')) (parents ??= new Set()).add(path);
  }
  return skip ? trace.filter((_, i) => !skip!.has(i)) : trace;
}

// A numeric field is a list index only if its parent is actually a list.
// Most logs have no indexed paths and need no extra fold.
const indexed = (row: TraceEntry) => typeof row?.path === 'string' && /\u001f(?:0|[1-9]\d*)(?:\u001f|$)/.test(row.path);
export function mayIndexList(bundle: CommitBundle): boolean {
  return bundle.trace.some(indexed);
}
const sparse = Symbol('non-contiguous array edit');

function checkIndex(row: Touch, state: Readonly<Record<string, unknown>>): void {
  const parts = row.path.split(DELIM);
  let parent: unknown = state;
  for (let i = 0; i < parts.length; i++) {
    const name = parts[i];
    if (Array.isArray(parent) && isArrayIndexKey(name)) {
      if (row.verb === 'delete') {
        if (i === parts.length - 1 && Object.hasOwn(parent, name)) throw sparse;
      } else if (Number(name) > parent.length) throw sparse;
    }
    if (parent === null || typeof parent !== 'object') return;
    parent = Object.getOwnPropertyDescriptor(parent, name)?.value;
  }
}

/** Check only roots with a possible indexed edit. Use the same copy-on-write
 * fold as lookup, checking each row against the result of earlier rows.
 * Publish those roots and masks together, only after every row passes. */
export function sparseGaps(
  log: readonly CommitBundle[],
  base?: Readonly<Record<string, unknown>>,
  seedData?: (value: unknown, root: string) => unknown,
): number[] {
  const roots = new Set<string>();
  let last = -1;
  for (const [i, bundle] of log.entries()) {
    for (const row of bundle.trace)
      if (indexed(row)) {
        roots.add(row.path.split(DELIM, 1)[0]);
        last = i;
      }
  }
  if (!roots.size) return [];
  const state: Record<string, unknown> = Object.create(null);
  if (base)
    for (const root of roots) {
      const value = Object.getOwnPropertyDescriptor(base, root)?.value;
      state[root] = seedData ? seedData(value, root) : value;
    }
  const gaps: number[] = [];
  for (const [index, bundle] of log.entries()) {
    if (index > last) break;
    if (!bundle.trace.every((row) => isVerb(row.verb))) continue;
    const byRoot = new Map<string, Touch[]>();
    for (const { verb, path } of replayRows(bundle.trace)) {
      const root = path.split(DELIM, 1)[0];
      if (!roots.has(root)) continue;
      let rows = byRoot.get(root);
      if (!rows) byRoot.set(root, (rows = []));
      rows.push({ verb, path, bundle, commitIdx: index as CommitIdx });
    }
    const next = new Map<string, unknown>();
    try {
      for (const [root, rows] of byRoot) {
        next.set(root, foldKey(rows, [root], { start: state[root], beforeRow: checkIndex }));
      }
    } catch (error) {
      if (error !== sparse) throw error;
      gaps.push(index);
      continue;
    }
    for (const [root, value] of next) state[root] = value;
    applyReplayMasks(state, bundle.redactedPaths);
  }
  return gaps;
}
