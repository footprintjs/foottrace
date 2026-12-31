import { putOwn } from '../capture/ownData.js';
import { isPlainObject } from '../capture/valueKinds.js';
import { DELIM, pathSegments } from '../record-paths/codec.js';
import { relation, rootOf } from './keyPaths.js';
import { shallowCopy } from './pathOps.js';
import { LOG_PLACEHOLDER } from './placeholders.js';

export function maskRefusal(paths: unknown): string | undefined {
  if (paths !== undefined) {
    if (!Array.isArray(paths)) return 'redactedPaths is not an array';
    for (let i = 0; i < paths.length; i++) {
      if (typeof paths[i] !== 'string') return 'redactedPaths[' + i + '] is not a string';
    }
  }
  return undefined;
}

// Only own fields participate. Copy the path so an alias elsewhere in the
// state and any values kept for the previous position remain unchanged.
function mask(state: Record<string, unknown>, path: string, owned: WeakSet<object>): string {
  const segments = pathSegments(path);
  let parent = state;
  for (let i = 0; i < segments.length; i++) {
    const name = segments[i];
    const slot = Object.getOwnPropertyDescriptor(parent, name);
    if (!slot) return path;
    const value: unknown = slot.value;
    if (i === segments.length - 1 || !isPlainObject(value)) {
      putOwn(parent, name, LOG_PLACEHOLDER);
      return i === segments.length - 1 ? path : segments.slice(0, i + 1).join(DELIM);
    }
    if (owned.has(value)) parent = value;
    else {
      const child = shallowCopy(value);
      putOwn(parent, name, child);
      owned.add(child);
      parent = child;
    }
  }
  return path;
}

/** Apply masks after the last row. A path through an array or a scalar
 * hides that whole container. Keep declared paths separate from effective
 * ones. When folding a single root, ignore masks on other roots. */
export function applyReplayMasks(
  state: Record<string, unknown>,
  paths: readonly string[] | undefined,
  query?: string,
): 'hidden' | 'partial' | undefined {
  if (!paths?.length) return undefined;
  const root = query === undefined ? undefined : rootOf(query);
  const owned = new WeakSet<object>();
  let affected: 'hidden' | 'partial' | undefined;
  for (const path of paths) {
    if (root !== undefined && rootOf(path) !== root) continue;
    const hidden = mask(state, path, owned);
    if (query !== undefined) {
      const match = relation(hidden, query);
      if (match === 'inside') affected ??= 'partial';
      else if (match !== undefined) affected = 'hidden';
    }
  }
  return affected;
}
