/**
 * copyData — a private deep copy of committed data: what `structuredClone` gives, made faster for the data a record
 * mostly holds.
 *
 * Almost all committed state is plain objects, arrays, dates, `Map`s, `Set`s and primitives. For those this walks the
 * tree itself and gives the value the clone gives: holes and named properties of an array, an own `__proto__` key, the
 * order of a `Map`, a value reached twice (one copy, reached twice) and a cycle. The objects it makes belong to this
 * realm. (A clone's belong to the realm `structuredClone` came from, which is another one in a `vm` context.)
 *
 * A typed array or a `DataView` gets a buffer of its own with the bytes it sees. Its clone carries the whole buffer
 * below it: a list of vectors cut from one buffer, taken item by item, would copy that buffer once for each.
 *
 * Anything else in the tree (a class instance, an error, a bare buffer, a function, two views of one buffer) sends the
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
  const own = new TreeCopy(originals).of(value) as T | undefined;
  if (own !== undefined) return own;
  const copy = structuredClone(value);
  if (originals !== undefined) noteOriginals(value, copy, originals);
  return copy;
}

/** One walk over a tree. What only some trees need is allocated when it is needed: most values are small. */
class TreeCopy {
  /** Each part met → its copy. */
  private readonly copies = new Map<object, object>();
  /** Made, and to be gone through: objects and arrays as shallow copies whose children are still the originals. */
  private readonly open: object[] = [];
  /** Made, and to be filled: a `Map` or a `Set`, and the empty one that is its copy. */
  private keyed?: [from: object, to: object][];
  /** The buffers copied so far, each for one view. */
  private buffers?: Set<ArrayBufferLike>;
  /** Was there a part that the clone has to make? */
  private foreign = false;

  constructor(private readonly originals?: CopiedFrom) {}

  /** The copy of `value` when this can make every part of it, else `undefined`. */
  of(value: object): object | undefined {
    const root = this.part(value) as object;
    while (!this.foreign) {
      const node = this.open.pop() as Record<string, unknown> | undefined;
      if (node !== undefined) this.children(node);
      else {
        const pair = this.keyed?.pop();
        if (pair === undefined) return root;
        this.fill(pair[0], pair[1]);
      }
    }
    return undefined;
  }

  private part(value: unknown): unknown {
    if (typeof value !== 'object' || value === null) {
      if (typeof value === 'function' || typeof value === 'symbol') this.foreign = true;
      return value;
    }
    let copy = this.copies.get(value);
    if (copy !== undefined) return copy;
    if (isData(value)) this.open.push((copy = shallowCopy(value)));
    else copy = this.builtIn(value);
    if (copy === undefined) this.foreign = true;
    else this.copies.set(value, copy);
    return copy;
  }

  private children(node: Record<string, unknown>): void {
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const child = node[keys[i]];
      // The copy owns every key it lists, so this is never an inherited setter.
      if (typeof child !== 'string' && typeof child !== 'number') node[keys[i]] = this.part(child);
    }
  }

  /** Put copies of the entries of `from` into `to`, in their order. By the slots: a subclass may have its own methods. */
  private fill(from: object, to: object): void {
    if (to instanceof Set) {
      Set.prototype.forEach.call(from, (member) => to.add(this.part(member)));
      return;
    }
    Map.prototype.forEach.call(from, (held, key) => {
      const own = this.part(key);
      if (typeof own === 'object' && own !== null) this.originals?.set(own, key as object);
      (to as Map<unknown, unknown>).set(own, this.part(held));
    });
  }

  /** `undefined` for a kind the clone has to make. */
  private builtIn(value: object): object | undefined {
    if (ArrayBuffer.isView(value)) return this.view(value);
    const kind = kindOf(value);
    if (kind === 'date') return new Date(Date.prototype.getTime.call(value));
    if (kind !== 'map' && kind !== 'set') return undefined;
    const copy = kind === 'map' ? new Map() : new Set();
    (this.keyed ??= []).push([value, copy]);
    return copy;
  }

  /**
   * A copy of a view, of the type its clone has (a `Buffer` becomes a `Uint8Array`). `undefined` for a view the clone
   * has to make: of a buffer another part of the value sees too, or of one that is shared between threads, can change
   * its size, or is gone.
   */
  private view(value: ArrayBufferView): object | undefined {
    const { buffer, byteOffset, byteLength } = value;
    const fixed = tagOf(buffer) === 'ArrayBuffer' && !(buffer as { resizable?: boolean }).resizable;
    const View = (globalThis as unknown as Record<string, ViewType | undefined>)[tagOf(value)];
    if (!fixed || buffer.byteLength === 0 || this.buffers?.has(buffer) || View === undefined) return undefined;
    (this.buffers ??= new Set()).add(buffer);
    return new View((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
  }
}

function isData(value: object): boolean {
  return Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || isPlainObject(value);
}

type ViewType = new (buffer: ArrayBuffer) => ArrayBufferView;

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
