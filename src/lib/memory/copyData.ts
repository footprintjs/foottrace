/**
 * copyData — a private deep copy of committed data: what `structuredClone` gives, several times faster for the
 * data a record mostly holds.
 *
 * Almost all committed state is plain objects, arrays and primitives. For those this walks the tree itself and
 * gives the value the clone gives: holes and named properties of an array, an own `__proto__` key, a value
 * reached twice (one copy, reached twice) and a cycle. Every object it makes has this realm's
 * `Object.prototype`, as a clone's has.
 *
 * Anything else in the tree (a `Date`, a `Map`, a class instance, a function) sends the WHOLE value to
 * `structuredClone`. Copying such a part alone would lose what it shares with the rest of the tree.
 */
import { isPlainObject } from '../capture/valueKinds.js';
import { shallowCopy } from './pathOps.js';

export function copyData<T extends object>(value: T): T {
  return (copyPlain(value) as T | undefined) ?? structuredClone(value);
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
