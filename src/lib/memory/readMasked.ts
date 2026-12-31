import { pathSegments } from '../record-paths/codec.js';
import { queryWork, relation } from './keyPaths.js';
import { isArrayIndexKey, ownChild } from './pathOps.js';
import { LEGACY_SCOPE_MARK, LOG_PLACEHOLDER } from './placeholders.js';
import { applyReplayMasks } from './replayMasks.js';
import type { CommitBundle } from './types.js';
import { foldKey, type Touch } from './verbs.js';

export interface MaskedHistory {
  readonly parents: number[];
  readonly value: unknown;
  readonly lastMask: number;
  readonly lastHidden: number;
}

// The placeholder is a scalar, never a list of addressable characters.
function child(state: unknown, parts: readonly string[], saved: boolean): unknown {
  for (const part of parts) {
    if (saved && Array.isArray(state) && !isArrayIndexKey(part)) return undefined;
    state = ownChild(state, part);
  }
  return state;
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
  initial: unknown,
  equal: (a: unknown, b: unknown) => boolean,
  copyValue?: <T>(value: T) => T,
  saved = false,
): MaskedHistory {
  const parts = pathSegments(key),
    root = parts[0];
  // Missing is distinct from a JSON null, which is a scalar and must be masked.
  const state: Record<string, unknown> = Object.create(null);
  if (initial !== undefined) state[root] = initial;
  let lastMask = -1,
    lastHidden = -1,
    row = 0,
    mark = 0;
  // A direct value lookup historically re-serves an already scrubbed
  // scope marker. Replay and parent comparisons always use the log marker.
  let legacy = false;
  const parents: number[] = [];
  while (row < rows.length || mark < masks.length) {
    const at = Math.min(rows[row]?.commitIdx ?? Infinity, masks[mark] ?? Infinity);
    if (at >= end) break;
    const start = row;
    let parent = false;
    while (row < rows.length && rows[row].commitIdx === at) {
      const match = relation(rows[row].path, key);
      if (match === 'around') parent = true;
      if (match !== undefined) legacy = false;
      row++;
    }
    const before = parent ? child(state, parts, saved) : undefined;
    queryWork.units += row - start + 1;
    if (row > start) {
      const value = foldKey(rows.slice(start, row), [root], { start: state[root], copyValue });
      if (value === undefined) delete state[root];
      else state[root] = value;
    }
    if (masks[mark] === at) {
      const impact = applyReplayMasks(state, log[at].redactedPaths, key);
      if (impact) lastMask = at;
      if (impact === 'hidden' || impact === 'legacy') {
        lastHidden = at;
        legacy = impact === 'legacy';
      }
      mark++;
    }
    if (parent && !equal(before, child(state, parts, saved))) parents.push(at);
  }
  const value = child(state, parts, saved);
  return { parents, value: legacy && value === LOG_PLACEHOLDER ? LEGACY_SCOPE_MARK : value, lastMask, lastHidden };
}
