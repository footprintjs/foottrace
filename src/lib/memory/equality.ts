/**
 * equality.ts — structural equality of committed-state values: THE owner of
 * "what counts as a change". What `TransactionBuffer`'s net-change filter, the
 * admitted record's compare, the read model's writer rule and the
 * borrowed-mutation guard all ask. Its one import is the classifier of value
 * kinds (`capture/valueKinds.ts`, a leaf); re-exported from `utils.ts`, so no
 * importer moved.
 */

import { type ValueKind, kindOf } from '../capture/valueKinds.js';

/**
 * Structural deep equality for committed-state values.
 *
 * Used by {@link TransactionBuffer} to decide whether a stage actually CHANGED
 * a path or merely re-wrote / reverted it to the value it already held (a
 * "no-op write"), and by `borrowedMutation.firstDifferingPath` to find where a
 * borrowed read moved. Committed state must survive `structuredClone`, so the
 * values it can hold are the kinds the clone keeps, and two values are equal
 * when a record holds the same thing for both. Every kind has ONE arm below
 * (`equalPairs`' switch over `ValueKind` — a kind added to the union does not
 * compile until it is compared). Before 9.22.0 a Date, Map or Set was compared
 * as an object with no own keys, and until 9.44.2 so were a RegExp, an Error,
 * a boxed primitive, an ArrayBuffer, a DataView and a Blob: any two of a kind
 * were "equal", so `$setValue('re', /y/g)` over `/x/g` committed no row and
 * live state kept the OLD value.
 *
 * Semantics:
 *   - reference / identical-primitive short-circuits first (cheap fast path)
 *   - `NaN` equals `NaN` (primitive compare falls back to `Object.is`)
 *   - two values of different KINDS are never equal (a `Date` is never `{}`,
 *     an array never `{ 0: … }`)
 *   - `Date`: same `getTime()` (two invalid dates are equal)
 *   - `RegExp`: same `source` and `flags` (the clone resets `lastIndex`)
 *   - `Error`: the same restored kind (one of the six built-in error names,
 *     else `Error`), own `message`, `stack` and own `cause` (deep) — what the
 *     clone keeps; any other own field is dropped by it, so it never counts
 *     (the admitted record's law)
 *   - a boxed primitive: the same wrapper type and the same primitive inside
 *   - an `ArrayBuffer`: length, resizability and bytes; a typed array or a
 *     `DataView`: its type and the bytes IT views — never the rest of its
 *     buffer (a Node `Buffer` views a slice of a shared pool, and the record
 *     keeps the view's bytes only: `capture/freeze.ts · freezeRecord`)
 *   - `Map`: the same entries in the same ORDER. Code reads that order (a
 *     "least recently used" cache lives by it), so a new order is a change.
 *     A value is compared deep, a key as a `Map` finds it: an object key is
 *     itself or nothing, unless both sides are copies ({@link OpaqueRule})
 *   - `Set`: the same members in the same order, each compared deep
 *   - an OPAQUE value (a Blob, a `DOMException` — content this library cannot
 *     read): by the caller's {@link OpaqueRule} — equal only to itself by
 *     default (replacing one is always a change), or, when both sides are
 *     copies of one record, equal to any other of its kind
 *   - arrays: equal length AND deep-equal element-wise (order-sensitive; an
 *     array's expando keys are out of contract and not compared)
 *   - objects: identical set of keys that HOLD a value AND deep-equal per key.
 *     The order of the keys does not count, as it does not in JSON.
 *     An own key whose value is `undefined` counts as ABSENT: it is this
 *     library's other spelling of a deleted key (`'full'` mode flattens
 *     `delete` into `key: undefined`; `'delta'` mode's `delete` verb removes
 *     the key), and every consumer — JSON, the fold, `commitValueAt`, the
 *     mirror — reads the two spellings as one state. So must the net-change
 *     filter (9.19.1): `{}` and `{ k: undefined }` are not a change. Arrays
 *     are untouched — a slot holding `undefined` is still a slot.
 *
 * Cost & safety:
 *   - Allocates only transient `Object.keys` arrays, an error's property
 *     descriptors and a byte view per compared buffer — no clones (but one
 *     probe clone per class prototype, remembered: `capture/valueKinds.ts ·
 *     kindOf`). It is strictly cheaper than the `structuredClone` the commit
 *     already performs.
 *   - Primitive comparisons (the bulk of state) are O(1) via the `===` /
 *     `Object.is` fast paths; only nested objects/arrays incur a walk, bounded
 *     by the value's own size.
 *   - Terminates on CYCLIC values (9.18.1): a state value must survive
 *     `structuredClone`, and `structuredClone` preserves cycles — so a
 *     self-referencing value is a legal value, not an out-of-contract one. A
 *     pair of objects already under comparison is treated as equal (the
 *     structural answer, lodash `isEqual` semantics); acyclic inputs see no
 *     change. Dev mode still warns about cycles at write time
 *     (`ScopeFacade.setValue`) because they surprise narrative and JSON.
 */
export function deepEqual(a: any, b: any, opaque: OpaqueRule = 'identity'): boolean {
  return equalPairs(a, b, undefined, opaque);
}

/** Reader-only hook: account for a potentially content-dependent string comparison first. */
export function equalWithTextWork(a: unknown, b: unknown, spendText: (units: number) => void): boolean {
  return equalPairs(a, b, newSeen(spendText), 'copies');
}

/**
 * How {@link deepEqual} compares two OPAQUE values (a Blob, a `DOMException` —
 * content this library cannot read):
 *
 *   - `'identity'` (the default) — equal only to itself. The answer when one
 *     side is a value a stage handed in: the net-change filter
 *     (`TransactionBuffer`), the append check (`deltaEncoding`). A new object
 *     is a change, because nothing can say it is not.
 *   - `'copies'` — equal to any other of its kind. The answer when BOTH sides
 *     are copies of one recorded value — a fold's generations (`logModel`,
 *     `elementProvenance`), a retained read against live state
 *     (`borrowedMutation`), the record replayed against the read-back
 *     (`admission`): copies never share identity, so identity would call every
 *     opaque value changed.
 *   - a map `copy → original` — `b` is a private copy of `a` that a step may
 *     have edited (`ownValues`): a copied part is equal to the part it was
 *     copied from, and a new object to nothing. It also says which object KEY
 *     of a `Map` stands for which, since a copy never has the original's.
 */
export type OpaqueRule = 'identity' | 'copies' | CopiedFrom;

/** The copy of a part that has no content to compare by → the part it is a copy of (`copyData.ts` fills it). */
export type CopiedFrom = WeakMap<object, object>;

/**
 * The object pairs a comparison has met. Created lazily by the first one, so primitive compares allocate nothing.
 *
 * A pair that is met again is taken as equal, whether it is still being compared (a cycle) or done. That is safe
 * because the first difference anywhere ends the whole comparison: while it goes on, every pair met is equal so far.
 * And it keeps a part that is shared in many places from being compared once for each.
 */
interface SeenPairs {
  readonly spendText?: (units: number) => void;
  readonly pairs: WeakMap<object, WeakSet<object>>;
}

function newSeen(spendText?: (units: number) => void): SeenPairs {
  return { pairs: new WeakMap(), spendText };
}

function equalPairs(a: any, b: any, seen: SeenPairs | undefined, opaque: OpaqueRule): boolean {
  if (seen?.spendText && typeof a === 'string' && typeof b === 'string') {
    if (a.length !== b.length) return false;
    seen.spendText(a.length);
  }
  if (a === b) return true; // same reference or identical primitive
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b; // one is null, the other isn't
  if (typeof a !== 'object') return Object.is(a, b); // NaN-safe primitive compare

  const kind = kindOf(a);
  if (kind !== kindOf(b)) return false;
  switch (kind) {
    // Atoms: their content is a slot, not their keys.
    case 'date':
      return Object.is(Date.prototype.getTime.call(a), Date.prototype.getTime.call(b));
    case 'regexp':
      return a.source === b.source && a.flags === b.flags;
    case 'boxed':
      return tagOf(a) === tagOf(b) && equalPairs(a.valueOf(), b.valueOf(), seen, opaque);
    case 'buffer':
      return equalBuffers(a, b);
    case 'view':
      return equalViews(a, b);
    case 'opaque':
      // `a === b` was answered above
      return typeof opaque === 'object' ? opaque.get(b) === a : opaque === 'copies' && tagOf(a) === tagOf(b);
    case 'plain':
    case 'array':
    case 'map':
    case 'set':
    case 'error':
      return equalContainers(a, b, kind, seen, opaque);
    default:
      return unknownKind(kind);
  }
}

/** The kinds whose content is other values: compared part by part, each pair once ({@link SeenPairs}). */
function equalContainers(a: any, b: any, kind: ValueKind, seen: SeenPairs | undefined, opaque: OpaqueRule): boolean {
  seen ??= newSeen();
  let partners = seen.pairs.get(a);
  if (partners?.has(b)) return true;
  if (!partners) seen.pairs.set(a, (partners = new WeakSet()));
  partners.add(b);
  return equalParts(a, b, kind, seen, opaque);
}

/** The parts of two containers of one kind, compared in order; the first difference ends it. */
function equalParts(a: any, b: any, kind: ValueKind, seen: SeenPairs, opaque: OpaqueRule): boolean {
  if (kind === 'map') return equalMaps(a, b, seen, opaque);
  if (kind === 'set') return equalSets(a, b, seen, opaque);
  if (kind === 'error') return equalErrors(a, b, seen, opaque);
  if (kind === 'array') {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!equalPairs(a[i], b[i], seen, opaque)) return false;
    }
    return true;
  }

  // Objects: only keys that HOLD a value take part — an own `undefined` is a
  // deleted key, the same state as an absent one (see the contract above).
  let aHeld = 0;
  for (const key of Object.keys(a)) {
    if (a[key] === undefined) continue;
    aHeld++;
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!equalPairs(a[key], b[key], seen, opaque)) return false;
  }
  let bHeld = 0;
  for (const key of Object.keys(b)) if (b[key] !== undefined) bHeld++;
  return aHeld === bHeld;
}

function unknownKind(kind: never): never {
  throw new TypeError(`deepEqual: no comparison for the value kind '${String(kind)}'`);
}

/** `[object Number]`, `[object Uint8Array]` … — the built-in type a boxed value or a view carries. */
function tagOf(value: object): string {
  return Object.prototype.toString.call(value);
}

/** The same view type over the same bytes — the bytes the view sees, wherever they sit in its buffer. */
function equalViews(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (tagOf(a) !== tagOf(b) || a.byteLength !== b.byteLength) return false;
  if (a.buffer === b.buffer && a.byteOffset === b.byteOffset) return true;
  const p = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const q = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

/** The same length, resizability and bytes. */
function equalBuffers(a: ArrayBufferLike, b: ArrayBufferLike): boolean {
  if (a === b) return true;
  const x = a as ArrayBufferLike & { resizable?: boolean; maxByteLength?: number };
  const y = b as typeof x;
  if (x.byteLength !== y.byteLength || x.resizable !== y.resizable || x.maxByteLength !== y.maxByteLength) {
    return false;
  }
  const p = new Uint8Array(a);
  const q = new Uint8Array(b);
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

/** The six error names `structuredClone` restores; any other name comes back an `Error`. */
const ERROR_NAMES = new Set(['EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError']);

/**
 * Two errors as the clone keeps them: the restored kind, the own `message`,
 * the `stack` and the own `cause` (deep). Any other own field is dropped by
 * the clone, so it never counts.
 */
function equalErrors(a: Error, b: Error, seen: SeenPairs, opaque: OpaqueRule): boolean {
  if (errorKindOf(a) !== errorKindOf(b) || stackOf(a) !== stackOf(b)) return false;
  const aMessage = ownData(a, 'message');
  const bMessage = ownData(b, 'message');
  if (String(aMessage?.value) !== String(bMessage?.value) || !aMessage !== !bMessage) return false;
  const aCause = ownData(a, 'cause');
  const bCause = ownData(b, 'cause');
  if (!aCause || !bCause) return !aCause === !bCause;
  return equalPairs(aCause.value, bCause.value, seen, opaque);
}

function errorKindOf(error: Error): string {
  const name = String(error.name);
  return ERROR_NAMES.has(name) ? name : 'Error';
}

function stackOf(error: Error): string | undefined {
  const stack = error.stack;
  return typeof stack === 'string' ? stack : undefined;
}

/** An own DATA property, boxed — how the clone reads an error's `message` and `cause`. */
function ownData(value: object, key: string): { value: unknown } | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, 'value')
    ? { value: descriptor.value }
    : undefined;
}

function equalMaps(a: Map<unknown, unknown>, b: Map<unknown, unknown>, seen: SeenPairs, opaque: OpaqueRule): boolean {
  if (a.size !== b.size) return false;
  // The slots, as the clone reads them: a subclass may have methods of its own.
  const others = Map.prototype.entries.call(b);
  for (const [key, value] of Map.prototype.entries.call(a)) {
    const [otherKey, other] = others.next().value as [unknown, unknown];
    if (!equalKeys(key, otherKey, seen, opaque) || !equalPairs(value, other, seen, opaque)) return false;
  }
  return true;
}

/** Two keys at the same place of two maps. An object key finds its entry by identity, and a copy of it is another key. */
function equalKeys(a: unknown, b: unknown, seen: SeenPairs, opaque: OpaqueRule): boolean {
  if (a !== b && isObject(a) && isObject(b)) {
    if (opaque === 'identity') return false;
    // `b` is a private copy that a step may have edited: its key stands for the one it was copied from.
    if (opaque !== 'copies' && opaque.get(b) !== a) return false;
  }
  return equalPairs(a, b, seen, opaque);
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function equalSets(a: Set<unknown>, b: Set<unknown>, seen: SeenPairs, opaque: OpaqueRule): boolean {
  if (a.size !== b.size) return false;
  const others = Set.prototype.values.call(b);
  for (const member of Set.prototype.values.call(a))
    if (!equalPairs(member, others.next().value, seen, opaque)) return false;
  return true;
}
