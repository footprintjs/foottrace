/**
 * copyData — a private deep copy of committed data: what `structuredClone` gives, made faster for the data a record
 * mostly holds.
 *
 * Almost all committed state is plain objects, arrays and primitives. For those this walks the tree itself and
 * gives the value the clone gives: holes and named properties of an array, an own `__proto__` key, a value
 * reached twice (one copy, reached twice) and a cycle. The objects it makes are plain ones of this realm. (A clone's
 * belong to the realm `structuredClone` came from, which is another one in a `vm` context.)
 *
 * Anything else in the tree (a `Date`, a `Map`, a class instance, a function) sends the WHOLE value to
 * `structuredClone`. Copying such a part alone would lose what it shares with the rest of the tree.
 *
 * Two kinds of part cannot be compared with their original by content: a value this library cannot read (a `Blob`),
 * and an object used as the key of a `Map`. For those the caller can ask what each was copied from
 * ({@link CopiedFrom}).
 */
import { isPlainObject, kindOf } from '../capture/valueKinds.js';
import type { CopiedFrom } from './equality.js';
import { shallowCopy } from './pathOps.js';

export function copyData<T extends object>(value: T, originals?: CopiedFrom): T {
  const plain = copyPlain(value) as T | undefined;
  if (plain !== undefined) return plain;
  const copy = structuredClone(value);
  if (originals !== undefined) noteOriginals(value, copy, originals);
  return copy;
}

/** The copy when the whole tree is plain data, else `undefined`. */
function copyPlain(value: object): object | undefined {
  if (!isData(value)) return undefined;
  const root = shallowCopy(value);
  const copies = new Map<object, object>([[value, root]]);
  // Each entry is a shallow copy whose children are still the originals.
  const open: object[] = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    const slots = node as Record<string | number, unknown>;
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const child = slots[keys[i]];
      if (typeof child === 'function' || typeof child === 'symbol') return undefined;
      if (typeof child !== 'object' || child === null) continue;
      let copy = copies.get(child);
      if (copy === undefined) {
        if (!isData(child)) return undefined;
        copy = shallowCopy(child);
        copies.set(child, copy);
        open.push(copy);
      }
      // The copy owns every key it lists, so this is never an inherited setter.
      slots[keys[i]] = copy;
    }
  }
  return root;
}

function isData(value: object): boolean {
  return Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || isPlainObject(value);
}

/** Walk a value and its clone side by side. The clone keeps the order of fields, entries and members. */
function noteOriginals(value: object, copy: object, originals: CopiedFrom): void {
  const seen = new Set<object>();
  const open: [unknown, unknown][] = [[value, copy]];
  for (let pair = open.pop(); pair !== undefined; pair = open.pop()) {
    const [from, to] = pair;
    if (typeof from !== 'object' || from === null || typeof to !== 'object' || to === null || seen.has(to)) continue;
    seen.add(to);
    const kind = kindOf(to);
    if (kind === 'opaque') originals.set(to, from);
    else if (kind === 'map') {
      const entries = (from as Map<unknown, unknown>).entries();
      for (const [key, held] of to as Map<unknown, unknown>) {
        const [fromKey, fromHeld] = entries.next().value as [unknown, unknown];
        if (typeof key === 'object' && key !== null) originals.set(key, fromKey as object);
        open.push([fromKey, key], [fromHeld, held]);
      }
    } else if (kind === 'set') {
      const members = (from as Set<unknown>).values();
      for (const member of to as Set<unknown>) open.push([members.next().value, member]);
    } else if (kind === 'error') open.push([(from as Error).cause, (to as Error).cause]);
    else if (kind === 'plain' || kind === 'array') {
      for (const name of Object.keys(to)) {
        open.push([(from as Record<string, unknown>)[name], (to as Record<string, unknown>)[name]]);
      }
    }
  }
}
