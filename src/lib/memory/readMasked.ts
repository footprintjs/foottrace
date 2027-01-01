import { DELIM, pathSegments } from '../record-paths/codec.js';
import { queryWork, relation } from './keyPaths.js';
import { isArrayIndexKey, nativeGet, ownChild } from './pathOps.js';
import { LEGACY_SCOPE_MARK, LOG_PLACEHOLDER } from './placeholders.js';
import { applyReplayMasks } from './replayMasks.js';
import type { CommitBundle } from './types.js';
import { foldKeyState, type Touch } from './verbs.js';

export interface MaskedHistory {
  readonly parents: number[];
  readonly value: unknown;
  readonly lastMask: number;
  readonly lastHidden: number;
}

// A live string has characters. A masked ancestor is opaque, even on a live log.
function child(state: unknown, parts: readonly string[], saved: boolean, hidden: boolean): unknown {
  for (const part of parts) {
    if (saved && Array.isArray(state) && !isArrayIndexKey(part)) return undefined;
    if (!saved && typeof state === 'string') {
      if (hidden && state === LOG_PLACEHOLDER) return undefined;
      state = nativeGet(state, [part]);
    } else state = ownChild(state, part);
  }
  return state;
}

// An unrelated merge keeps the old mask. A merge that supplies the
// marker as data owns that string just like a set does.
function replacesMarker(row: Touch, key: string, parts: readonly string[]): boolean {
  if (relation(row.path, key) !== 'around') return false;
  // A nested delete is a no-op through the hidden scalar. An append
  // over that scalar replaces it with a new list.
  if (row.verb === 'set' || row.verb === 'append') return true;
  if (row.verb !== 'merge') return false;
  let delta: unknown = row.bundle.updates;
  for (let i = 0; i < parts.length - 1; i++) {
    delta = ownChild(delta, parts[i]);
    if (delta === LOG_PLACEHOLDER) return true;
  }
  return false;
}

// A live character can disappear when a sibling write turns its string
// into an object. A mask alone or a write on another branch earns no credit.
function writesThroughString(state: unknown, parts: readonly string[], row: Touch): boolean {
  if (row.verb === 'delete') return false;
  for (let i = 0; i < parts.length - 1; i++) {
    state = ownChild(state, parts[i]);
    if (typeof state === 'string') return relation(row.path, parts.slice(0, i + 1).join(DELIM)) === 'inside';
  }
  return false;
}

/** Merge the ordered write and mask positions for just this root.
 * A mask alone can change the visible state, but cannot be a writer.
 * Direct writes remain indexed separately by the ordinary writer rule. */
export function maskedHistory(
  log: readonly CommitBundle[],
  rows: readonly Touch[],
  masks: readonly number[],
  key: string,
  end: number,
  initial: { readonly value: unknown } | undefined,
  equal: (a: unknown, b: unknown) => boolean,
  copyValue?: <T>(value: T) => T,
  saved = false,
): MaskedHistory {
  const parts = pathSegments(key),
    root = parts[0];
  // A missing root stays missing. Both null and an own undefined are present.
  const state: Record<string, unknown> = Object.create(null);
  if (initial) state[root] = initial.value;
  let lastMask = -1,
    lastHidden = -1,
    row = 0,
    mark = 0;
  // A direct value lookup historically re-serves an already scrubbed
  // scope marker. Replay and parent comparisons always use the log marker.
  let legacy = false;
  let hidden = false;
  const parents: number[] = [];
  while (row < rows.length || mark < masks.length) {
    const at = Math.min(rows[row]?.commitIdx ?? Infinity, masks[mark] ?? Infinity);
    if (at >= end) break;
    const start = row;
    let parent = false;
    while (row < rows.length && rows[row].commitIdx === at) {
      const match = relation(rows[row].path, key);
      if (
        match === 'around' ||
        (!saved && !parent && match === undefined && writesThroughString(state, parts, rows[row]))
      )
        parent = true;
      if (match !== undefined) legacy = false;
      row++;
    }
    const before = parent ? child(state, parts, saved, hidden) : undefined;
    // A complete replacement can contain the literal marker as ordinary data.
    for (let i = start; hidden && i < row; i++) {
      if (replacesMarker(rows[i], key, parts)) hidden = false;
    }
    queryWork.units += row - start + 1;
    if (row > start) {
      const next = foldKeyState(rows.slice(start, row), [root], {
        start: state[root],
        startPresent: Object.hasOwn(state, root),
        copyValue,
      });
      if (Object.hasOwn(next, root)) state[root] = next[root];
      else delete state[root];
    }
    if (masks[mark] === at) {
      const impact = applyReplayMasks(state, log[at].redactedPaths, key);
      if (impact) lastMask = at;
      if (impact === 'hidden' || impact === 'legacy') {
        hidden = true;
        lastHidden = at;
        legacy = impact === 'legacy';
      }
      mark++;
    }
    if (parent && !equal(before, child(state, parts, saved, hidden))) parents.push(at);
  }
  const value = child(state, parts, saved, hidden);
  return { parents, value: legacy && value === LOG_PLACEHOLDER ? LEGACY_SCOPE_MARK : value, lastMask, lastHidden };
}
