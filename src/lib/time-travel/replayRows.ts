import type { CommitIdx } from '../ids/runtimeStageId.js';
import { applyReplayMasks } from '../memory/replayMasks.js';
import type { CommitBundle, TraceEntry } from '../memory/types.js';
import { foldKeyState, isVerb, type Touch } from '../memory/verbs.js';
import { DELIM } from '../record-paths/codec.js';

// A nonempty union may preserve any existing position. Compare decimal
// strings so signed 64-bit offsets do not round at JS number precision.
function portableIndex(key: string): boolean {
  return /^(0|[1-9][0-9]*)$/.test(key) && (key.length < 19 || (key.length === 19 && key <= '9223372036854775807'));
}

// A single updates tree can lose an earlier merge delta. Skip that row
// only if its own operand is absent and a later ancestor proves it was
// replaced. An object with no such field may leave the old field intact.
function replacedMerge(updates: unknown, path: string, later: ReadonlySet<string>): boolean {
  let delta = updates;
  let covered = false;
  let offset = 0;
  for (const segment of path.split(DELIM)) {
    if (offset && later.has(path.slice(0, offset - 1))) covered = true;
    if (delta === null || typeof delta !== 'object') return covered && delta !== undefined;
    if (Array.isArray(delta)) {
      if (!delta.length || !portableIndex(segment)) return covered;
      // A union can move an element. Only a later, closer ancestor
      // could prove a replacement inside this list.
      covered = false;
    }
    const field = Object.getOwnPropertyDescriptor(delta, segment);
    if (!field || !Object.hasOwn(field, 'value')) return false;
    delta = field.value;
    offset += segment.length + 1;
  }
  return false;
}

// An overwrite tree contains the last recorded values. A later total write
// to a strict parent replaces the child's slot. Keep the original trace
// for writer evidence, but never apply a value borrowed from that parent.
export function replayRows(bundle: CommitBundle): TraceEntry[] {
  const { trace } = bundle;
  if (trace.length < 2) return trace;
  let merges: Set<string> | undefined;
  let parents: Set<string> | undefined;
  let skip: Set<number> | undefined;
  for (let i = trace.length - 1; i >= 0; i--) {
    const { path, verb } = trace[i];
    if (verb === 'merge') {
      if (merges && path.includes(DELIM) && replacedMerge(bundle.updates, path, merges)) (skip ??= new Set()).add(i);
      if (i) (merges ??= new Set()).add(path);
    }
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

// Names and numeric strings are both legal object keys. The parent
// present at this row decides whether a segment must be a list index.
const nested = (row: TraceEntry) => typeof row?.path === 'string' && row.path.includes(DELIM);
export function mayIndexList(bundle: CommitBundle): boolean {
  return bundle.trace.some(nested);
}
const sparse = Symbol('invalid array edit');

function checkIndex(row: Touch, state: Readonly<Record<string, unknown>>): void {
  const parts = row.path.split(DELIM);
  let parent: unknown = state;
  for (let i = 0; i < parts.length; i++) {
    const name = parts[i];
    if (Array.isArray(parent)) {
      if (!portableIndex(name)) throw sparse;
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
export function listGaps(
  log: readonly CommitBundle[],
  base?: Readonly<Record<string, unknown>>,
  seedData?: (value: unknown, root: string) => unknown,
  beforeCopy?: (touch: Touch, state: Readonly<Record<string, unknown>>, root: string) => void,
): number[] {
  const roots = new Set<string>();
  // A two-part write can only address a list if the root was supplied
  // as one. Creating a container through a string path creates an object.
  // This avoids copying a growing object on every sibling write.
  const topLists = new Set<string>();
  let last = -1;
  for (const [i, bundle] of log.entries()) {
    for (const row of bundle.trace) {
      if (!nested(row)) {
        if (row.verb === 'delete') continue;
        const patch = row.verb === 'merge' ? bundle.updates : bundle.overwrite;
        if (patch && Array.isArray(Object.getOwnPropertyDescriptor(patch, row.path)?.value)) topLists.add(row.path);
        continue;
      }
      const cut = row.path.indexOf(DELIM);
      const root = row.path.slice(0, cut);
      if (
        row.path.indexOf(DELIM, cut + 1) === -1 &&
        !topLists.has(root) &&
        !(base && Array.isArray(Object.getOwnPropertyDescriptor(base, root)?.value))
      )
        continue;
      roots.add(root);
      last = i;
    }
  }
  if (!roots.size) return [];
  const state: Record<string, unknown> = Object.create(null);
  if (base)
    for (const root of roots) {
      const slot = Object.getOwnPropertyDescriptor(base, root);
      if (slot && Object.hasOwn(slot, 'value')) state[root] = seedData ? seedData(slot.value, root) : slot.value;
    }
  const gaps: number[] = [];
  for (const [index, bundle] of log.entries()) {
    if (index > last) break;
    if (!bundle.trace.every((row) => isVerb(row.verb))) continue;
    const byRoot = new Map<string, Touch[]>();
    for (const { verb, path } of replayRows(bundle)) {
      const root = path.split(DELIM, 1)[0];
      if (!roots.has(root)) continue;
      let rows = byRoot.get(root);
      if (!rows) byRoot.set(root, (rows = []));
      rows.push({ verb, path, bundle, commitIdx: index as CommitIdx });
    }
    const next = new Map<string, Record<string, unknown>>();
    try {
      for (const [root, rows] of byRoot) {
        next.set(
          root,
          foldKeyState(rows, [root], {
            start: state[root],
            startPresent: Object.hasOwn(state, root),
            beforeRow: beforeCopy
              ? (touch, state) => {
                  checkIndex(touch, state);
                  beforeCopy(touch, state, root);
                }
              : checkIndex,
          }),
        );
      }
    } catch (error) {
      if (error !== sparse) throw error;
      gaps.push(index);
      continue;
    }
    for (const [root, folded] of next) {
      if (Object.hasOwn(folded, root)) state[root] = folded[root];
      else delete state[root];
    }
    applyReplayMasks(state, bundle.redactedPaths);
  }
  return gaps;
}
