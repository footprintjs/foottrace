import { putOwn } from '../capture/ownData.js';
import { hasFields } from './merge.js';
import { isContainer, isDeniedSegment, ownChild } from './pathOps.js';
import type { MemoryPatch } from './types.js';

/**
 * Set and merge store their operands in separate trees. A later write in the
 * other tree can turn a list into an object in the stage. A named child on
 * the stale patch array would disappear in JSON, or mutate its native length.
 * Only adjust the patch. Admission still verifies the resulting whole family.
 */
export function preparePatchParents(
  patch: MemoryPatch,
  current: unknown,
  path: (string | number)[],
  merge: boolean,
): void {
  if (path.length < 2 || path.some(isDeniedSegment)) return;
  let at: unknown = patch;
  let depth = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const next = ownChild(at, key);
    if (!isContainer(next)) return;
    if (merge && !hasFields(next)) {
      // A structured clone drops custom fields hung on a Date or Map.
      putOwn(at as Record<string, unknown>, String(key), {});
      return;
    }
    const parent = at;
    at = next;
    if (!Array.isArray(next)) continue;
    // Only inspect the stage if a list occurs in this patch. Walk each prefix once.
    while (depth <= i) current = ownChild(current, path[depth++]);
    if (!Array.isArray(current)) {
      const fields = { ...next };
      putOwn(parent as Record<string, unknown>, String(key), fields);
      at = fields;
    }
  }
}
