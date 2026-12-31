import { mayIndexList } from '../time-travel/replayRows.js';
import { replayRefusal, readLog } from '../time-travel/bundles.js';
import { putOwn } from '../capture/ownData.js';
import { isPlainObject } from '../capture/valueKinds.js';
import { pathSegments } from '../record-paths/codec.js';
import { isContainer, isDeniedSegment } from './pathOps.js';
import { maskPaths } from './replayMasks.js';
import { rootOf } from './keyPaths.js';
import { LogModel, writerVerdict } from './logModel.js';
import { type ReadWindow, readSourcesOf } from './readWindow.js';
import type { CommitBundle } from './types.js';

/**
 * Work backwards only as far as the read needs. A refused bundle breaks
 * attribution even when its apparently valid rows name a different key.
 * The last look and all returned indices stay in the original coordinate system.
 */
export function readSourceWriters(
  log: readonly CommitBundle[],
  key: string,
  window: ReadWindow,
  initialRoot: unknown,
  base?: Readonly<Record<string, unknown>>,
) {
  let gap = -1;
  let history: LogModel | undefined;
  const root = rootOf(key);

  // A parent edit or a mask needs the visible value across the whole commit.
  // Preserve the positions of gaps and exclude all attribution through the last one.
  function prepare(end: number): LogModel {
    const admitted = readLog(
      Array.from({ length: end }, (_, at) => log[at]),
      base,
      initialData,
    );
    gap = admitted.gaps.at(-1)?.index ?? -1;
    const value = isDeniedSegment(root) ? undefined : initialData(initialRoot, key);
    return new LogModel(admitted.log, undefined, { root, value });
  }

  // A later writer cannot erase an earlier warning. An ordinary unmasked
  // question still needs no value fold or reads of unrelated payloads.
  for (let i = 0; i < window.end; i++) {
    const masks = log[i]?.redactedPaths;
    if (
      (Array.isArray(log[i]?.trace) &&
        log[i].trace.every((t) => typeof t?.path === 'string') &&
        mayIndexList(log[i])) ||
      maskPaths(masks).some((p) => typeof p === 'string' && rootOf(p) === root)
    ) {
      history = prepare(window.end);
      break;
    }
  }

  function preceding(path: string, end: number): number {
    if (!history) {
      for (let i = end - 1; i >= 0; i--) {
        const bundle = log[i];
        if (replayRefusal(bundle) !== undefined) {
          gap = i;
          return -1;
        }
        const verdict = writerVerdict(bundle, path, root !== key);
        if (verdict === 'writer') return i;
        if (verdict === 'skip') continue;

        history = prepare(end);
        break;
      }
    }
    const writer = history?.lastWriterBefore(path, end) ?? -1;
    return writer > gap ? writer : -1;
  }

  const sources = readSourcesOf(key, window, preceding);
  return { sources, interrupted: gap >= 0, masked: (history?.visibleHistory(key, window.end)?.lastMask ?? -1) >= 0 };
}

// A merge or a deep comparison can read more than the selected slot. Give
// the fold data descriptors only. Ordinary object ancestors need just the
// selected branch. Arrays need all members because a union can move a slot.
// Iteration and shared copies preserve aliases without following cycles.
export function initialData(root: unknown, key: string): unknown {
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
