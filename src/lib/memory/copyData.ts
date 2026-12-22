/**
 * copyData — a private deep copy of committed data: what `structuredClone` gives, made faster for the data a record
 * mostly holds.
 *
 * Almost all committed state is plain objects, arrays and primitives. For those this walks the tree itself and
 * gives the value the clone gives: holes and named properties of an array, an own `__proto__` key, a value
 * reached twice (one copy, reached twice) and a cycle. The objects it makes are plain ones of this realm. (A clone's
 * belong to the realm `structuredClone` came from, which is another one in a `vm` context.)
 *
 * A typed array or a `DataView` gets a buffer of its own with the bytes it sees. Its clone carries the whole buffer
 * below it: a list of vectors cut from one buffer, taken item by item, would copy that buffer once for each.
 *
 * Anything else in the tree (a `Date`, a `Map`, a class instance, a function, two views of one buffer) sends the
 * WHOLE value to `structuredClone`. Copying such a part alone would lose what it shares with the rest of the tree.
 *
 * Two kinds of part cannot be compared with their original by content: a value this library cannot read (a `Blob`),
 * and an object used as the key of a `Map`. For those the caller can ask what each was copied from
 * ({@link CopiedFrom}).
 */
import { isPlainObject, kindOf } from '../capture/valueKinds.js';
import type { CopiedFrom } from './equality.js';
import { shallowCopy } from './pathOps.js';

export function copyData<T extends object>(value: T, originals?: CopiedFrom): T {
  const plain = (isData(value) ? copyPlain(value) : copyLeaf(value, new Set())) as T | undefined;
  if (plain !== undefined) return plain;
  const copy = structuredClone(value);
  if (originals !== undefined) noteOriginals(value, copy, originals);
  return copy;
}

/** The copy when the whole tree is plain data and views, else `undefined`. */
function copyPlain(value: object): object | undefined {
  const root = shallowCopy(value);
  const copies = new Map<object, object>([[value, root]]);
  const buffers = new Set<ArrayBufferLike>();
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
        const data = isData(child);
        copy = data ? shallowCopy(child) : copyLeaf(child, buffers);
        if (copy === undefined) return undefined;
        copies.set(child, copy);
        if (data) open.push(copy);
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

type ViewType = new (buffer: ArrayBuffer) => ArrayBufferView;

/**
 * A copy of a view, of the type its clone has (a `Buffer` becomes a `Uint8Array`). `undefined` for anything else, and
 * for a view the clone has to make: of a buffer another part of the value sees too, or of one that is shared between
 * threads, can change its size, or is gone.
 */
function copyLeaf(value: object, buffers: Set<ArrayBufferLike>): object | undefined {
  if (!ArrayBuffer.isView(value)) return undefined;
  const { buffer, byteOffset, byteLength } = value;
  const fixed = tagOf(buffer) === 'ArrayBuffer' && !(buffer as { resizable?: boolean }).resizable;
  const View = (globalThis as unknown as Record<string, ViewType | undefined>)[tagOf(value)];
  if (!fixed || buffer.byteLength === 0 || buffers.has(buffer) || View === undefined) return undefined;
  buffers.add(buffer);
  return new View((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
}

/** `Float32Array`, `DataView`, `ArrayBuffer` … — the built-in type, whatever class was made from it. */
function tagOf(value: object): string {
  return Object.prototype.toString.call(value).slice(8, -1);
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
