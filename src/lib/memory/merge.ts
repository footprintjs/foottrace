/**
 * merge.ts — the union merge the `merge` verb applies. A leaf (L0, imports
 * only the own-slot writer and the value kinds): `deepSmartMerge`, the law every
 * replay, fold and reader of a recorded `merge` row runs. Re-exported from
 * `utils.ts`, so no importer moved.
 */

import { putOwn } from '../capture/ownData.js';
import { type ValueKind, kindOf } from '../capture/valueKinds.js';

/**
 * Deep union merge helper.
 * - Arrays (non-empty): union without duplicates (encounter order preserved)
 * - Arrays (empty):     replace — src `[]` clears the destination array.
 *   Rationale: writing `scope.tags = []` means "clear tags", not "append nothing".
 *   Without this rule, an empty-array write silently becomes a no-op which is
 *   impossible to distinguish from a bug.
 * - Objects: recursive merge of own enumerable string keys, including special keys;
 *   inherited destination values and setters never participate.
 * - Primitives: source wins
 * - Everything else that is an object (Date, Map, Set, bytes, RegExp, Error, …): source
 *   wins. Such a value is one value: it has no fields to merge. Until 4.4.0 it was
 *   merged field by field, which made a `Date` or a `Map` an empty object.
 *
 * The result holds parts of `src` BY REFERENCE: such a value (`src` itself, when it
 * is one) and the items of a list. The objects and lists around them are new. A
 * writer edits only what it made, so it copies such a part before it writes below it
 * (`pathOps · ownSpine`).
 *
 * Terminates on a CYCLIC `src` (9.18.1, same law as {@link deepEqual}: a
 * state value survives `structuredClone`, which preserves cycles). A `src`
 * object re-entered while it is still being merged higher up the stack hands
 * back the output being built for it, so the merged value mirrors the cycle
 * instead of unrolling it forever. Only the ancestors on the stack are
 * guarded — a shared (acyclic) `src` reference met again at a different
 * `dst` merges against THAT `dst`, exactly as before.
 */
export function deepSmartMerge(dst: any, src: any): any {
  return mergeGuarded(dst, src, undefined);
}

const WITH_FIELDS: ReadonlySet<ValueKind> = new Set(['plain', 'array']);

/** Does `value` have fields a merge can go into? A `Date` or a `Map` has none: a merge replaces it. */
export function hasFields(value: unknown): value is object {
  return value !== null && typeof value === 'object' && WITH_FIELDS.has(kindOf(value));
}

function mergeGuarded(dst: any, src: any, inFlight: WeakMap<object, any> | undefined): any {
  if (src === null || typeof src !== 'object') return src;

  if (Array.isArray(src)) {
    if (src.length === 0) return []; // empty src = clear, not no-op
    if (Array.isArray(dst)) return [...new Set([...dst, ...src])];
    return [...src];
  }

  if (kindOf(src) !== 'plain') return src;
  if (inFlight?.has(src)) return inFlight.get(src); // cycle — re-enter the value being built

  const out: any = hasFields(dst) ? { ...dst } : {};
  (inFlight ??= new WeakMap()).set(src, out);
  for (const k of Object.keys(src)) {
    const owns = Object.prototype.hasOwnProperty.call(out, k);
    const value = mergeGuarded(owns ? out[k] : undefined, src[k], inFlight);
    putOwn(out, k, value);
  }
  inFlight.delete(src);
  return out;
}
