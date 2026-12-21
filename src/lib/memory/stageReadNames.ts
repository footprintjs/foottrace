function ownDataValue(holder: object, key: string): unknown {
  const slot = Object.getOwnPropertyDescriptor(holder, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
}

/** Retain insertion order except when the engine's unset list contributes names. */
export function mergeTrackedReadNames(keys: string[], unset: readonly string[]): string[] {
  return unset.length === 0 ? keys : [...new Set([...keys, ...unset])].sort();
}

/** Merge the engine's unset-read names into the existing read map. */
export function trackedReadNames(
  node: object,
  stageReads: Record<string, unknown> | undefined,
  spendSlots?: (count: number) => void,
): string[] {
  return mergeTrackedReadNames(
    stageReads === undefined ? [] : Object.keys(stageReads),
    unsetReadNames(node, spendSlots),
  );
}

/** The names of the reads that returned `undefined`, from the engine's own list on the stage. */
export function unsetReadNames(node: object, spendSlots?: (count: number) => void): string[] {
  let unset: unknown[];
  let names: string[];
  try {
    const value = ownDataValue(node, 'undefinedReadKeys');
    if (!Array.isArray(value)) return [];
    unset = value;
    names = Object.getOwnPropertyNames(unset);
  } catch {
    // An unreadable optional list supplies no evidence.
    return [];
  }
  spendSlots?.(names.length);
  try {
    const unsetKeys: string[] = [];
    // Enumerate actual array indices, without scanning holes or consulting a caller's iterator.
    for (const name of names) {
      const index = Number(name);
      if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32 - 1 || String(index) !== name) continue;
      const key = ownDataValue(unset, name);
      if (typeof key === 'string') unsetKeys.push(key);
    }
    return unsetKeys;
  } catch {
    // A throwing descriptor lookup or revoked optional list supplies no evidence.
    return [];
  }
}

/** Those of `keys` the step wrote, from the engine's `stageWrites`. `undefined` when the node has no such bag. */
export function writtenAmong(node: object, keys: readonly string[]): string[] | undefined {
  try {
    const bag = ownDataValue(node, 'stageWrites');
    if (typeof bag !== 'object' || bag === null) return undefined;
    return keys.filter((key) => Object.hasOwn(bag, key));
  } catch {
    return undefined;
  }
}
