import { setOwnValue } from '../capture/ownData.js';
import { isPlainObject } from '../capture/valueKinds.js';
import { DELIM, pathSegments } from '../record-paths/codec.js';
import { isArrayIndexKey, isDeniedSegment } from './pathOps.js';
import type { CommitBundle, MemoryPatch, TraceEntry } from './types.js';

// A clear is a set of an own undefined, never a missing parent, a hole or
// a delete. Inspect the final recorded patch after coalescing and masking.
function slotAt(patch: MemoryPatch, path: string): 'own' | 'omitted' | 'array-null' | undefined {
  const parts = pathSegments(path);
  let parent: unknown = patch;
  for (let i = 0; i < parts.length; i++) {
    const name = parts[i];
    if (isDeniedSegment(name)) return;
    const array = Array.isArray(parent);
    if (array ? !isArrayIndexKey(name) : !isPlainObject(parent)) return;
    const slot = Object.getOwnPropertyDescriptor(parent, name);
    if (!slot) return !array && i === parts.length - 1 ? 'omitted' : undefined;
    if (!Object.hasOwn(slot, 'value')) return;
    if (i === parts.length - 1) {
      if (slot.value === undefined) return 'own';
      if (array && slot.value === null) return 'array-null';
    }
    parent = slot.value;
  }
  return;
}

/** Only the writer can attest to a present undefined. Never infer it from
 * missing data when re-recording a file. The caller can supply frozen rows. */
export function markClears(bundle: CommitBundle): void {
  let trace: TraceEntry[] | undefined;
  for (let i = 0; i < bundle.trace.length; i++) {
    const row = bundle.trace[i];
    if (row.verb !== 'set' || Object.hasOwn(row, 'cleared')) continue;
    const path = row.path;
    if (!path.includes(DELIM) && Object.getOwnPropertyDescriptor(bundle.overwrite, path)?.value !== undefined) continue;
    if (slotAt(bundle.overwrite, path) !== 'own') continue;
    trace ??= bundle.trace.slice();
    trace[i] = { ...row, cleared: true };
  }
  if (trace) bundle.trace = trace;
}

// Copy only containers on a marked path. Each copy belongs to one edge,
// even when another part of a live log shares the original object.
function copySlots(source: MemoryPatch): MemoryPatch {
  const target: MemoryPatch = Array.isArray(source) ? new Array(source.length) : {};
  for (const key of Object.keys(source)) {
    const slot = Object.getOwnPropertyDescriptor(source, key);
    if (slot && Object.hasOwn(slot, 'value')) setOwnValue(target, key, slot.value);
  }
  return target;
}

/** JSON drops an undefined field and writes null for an undefined list item.
 * Only an own true mark on a set authorizes restoring that precise slot.
 * Leave the wire object and any shared containers untouched. */
export function clearPayload(trace: readonly TraceEntry[], overwrite: MemoryPatch): MemoryPatch | string {
  let copy: MemoryPatch | undefined;
  let owned: WeakSet<object> | undefined;
  for (let i = 0; i < trace.length; i++) {
    const row = trace[i];
    const mark = Object.getOwnPropertyDescriptor(row, 'cleared');
    if (!mark) continue;
    if (mark.value !== true || row.verb !== 'set') return 'invalid clear at trace[' + i + ']';
    const shape = slotAt(overwrite, row.path);
    if (!shape) return 'conflicting clear at trace[' + i + ']';
    if (shape === 'own') continue;
    const parts = pathSegments(row.path);
    let node = (copy ??= copySlots(overwrite));
    owned ??= new WeakSet<object>();
    for (let j = 0; j < parts.length - 1; j++) {
      const name = parts[j];
      const child = Object.getOwnPropertyDescriptor(node, name)?.value;
      if (child === null || typeof child !== 'object') return 'missing clear parent at trace[' + i + ']';
      if (owned.has(child)) node = child;
      else {
        const next = copySlots(child);
        owned.add(next);
        setOwnValue(node, name, next);
        node = next;
      }
    }
    setOwnValue(node, parts[parts.length - 1], undefined);
  }
  return copy ?? overwrite;
}
