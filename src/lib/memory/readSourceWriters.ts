import { bundleRefusal, readLog } from '../time-travel/bundles.js';
import { putOwn } from '../capture/ownData.js';
import { isPlainObject } from '../capture/valueKinds.js';
import { pathSegments } from '../record-paths/codec.js';
import { isContainer, isDeniedSegment } from './pathOps.js';
import { rootOf } from './keyPaths.js';
import { LogModel, writerVerdict } from './logModel.js';
import { type ReadWindow, readSourcesOf } from './readWindow.js';
import type { CommitBundle } from './types.js';

/**
 * Work backwards only as far as the read needs. A refused bundle breaks
 * attribution even when its apparently valid rows name a different key.
 * The last look and all returned indices stay in the original coordinate system.
 */
export function readSourceWriters(log: readonly CommitBundle[], key: string, window: ReadWindow, initialRoot: unknown) {
  let gap = -1;
  let history: LogModel | undefined;
  const root = rootOf(key);

  function preceding(path: string, end: number): number {
    if (!history) {
      for (let i = end - 1; i >= 0; i--) {
        const bundle = log[i];
        if (bundleRefusal(bundle) !== undefined) {
          gap = i;
          return -1;
        }
        const verdict = writerVerdict(bundle, path, root !== key);
        if (verdict === 'writer') return i;
        if (verdict === 'skip') continue;

        // A parent edit requires the actual child value before and after
        // the entire commit. Replay keeps earlier values across holes, but
        // those earlier writes cannot be credited as sources past a hole.
        // Later siblings can replace a string above the requested key.
        // Keep the whole remaining prefix, including holes as explicit gaps.
        const prefix = Array.from({ length: end }, (_, at) => log[at]);
        const admitted = readLog(prefix);
        gap = admitted.gaps.at(-1)?.index ?? -1;
        const value = isDeniedSegment(root) ? undefined : initialData(initialRoot, key);
        history = new LogModel(admitted.log, undefined, { root, value });
        break;
      }
    }
    const writer = history?.lastWriterBefore(path, end) ?? -1;
    return writer > gap ? writer : -1;
  }

  const sources = readSourcesOf(key, window, preceding);
  return { sources, interrupted: gap >= 0 };
}

// A merge or a deep comparison can read more than the selected slot. Give
// the fold data descriptors only. Ordinary object ancestors need just the
// selected branch. Arrays need all members because a union can move a slot.
// Iteration and shared copies preserve aliases without following cycles.
function initialData(root: unknown, key: string): unknown {
  const parts = pathSegments(key);
  const seen = new WeakMap<object, object>();
  const pending: { source: object; target: Record<string, unknown>; depth: number }[] = [];
  function copy(value: unknown, depth: number): unknown {
    if (!isContainer(value)) return value;
    if (seen.has(value)) return seen.get(value);
    const array = Array.isArray(value);
    if (!array && !isPlainObject(value)) return undefined;
    const target: Record<string, unknown> = array
      ? (new Array(Object.getOwnPropertyDescriptor(value, 'length')?.value) as unknown as Record<string, unknown>)
      : Object.create(null);
    seen.set(value, target);
    pending.push({ source: value, target, depth: array ? parts.length : depth });
    return target;
  }
  try {
    const seed = copy(root, 1);
    while (pending.length) {
      const { source, target, depth } = pending.pop()!;
      const names = depth < parts.length ? [parts[depth]] : Object.keys(source);
      for (const name of names) {
        const slot = Object.getOwnPropertyDescriptor(source, name);
        if (slot && Object.hasOwn(slot, 'value')) putOwn(target, name, copy(slot.value, depth + 1));
      }
    }
    return seed;
  } catch {
    // A proxy can refuse descriptor inspection. Never fall back to property access.
    return undefined;
  }
}
