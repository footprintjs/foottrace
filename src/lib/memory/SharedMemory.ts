/**
 * SharedMemory — The shared state container for all flowchart execution
 *
 * Like a runtime heap with namespace isolation:
 * - A value is written at an ADDRESS — a path prefix the caller computed
 *   (C2: the engine's frame decides it, `runAddress.ts · runAddress`) — and read
 *   there first, then at the root
 * - Default values seed the root, and the container at an address when a
 *   write creates it
 * - Accepts commit bundles from TransactionBuffer
 *
 * COPY-ON-WRITE (9.29.0 — docs/design/2026-10-copy-on-write-commit.md):
 * `context` is a GENERATION, and a generation is never edited. Every write —
 * `applyPatch` (a stage commit), `setValue`, `updateValue` — builds the next
 * generation by copying the root and the containers on each written path,
 * shares every other subtree with the generation before it, and swaps. So a
 * generation a stage captured (its first-touch view, its transaction
 * buffer's diff base) stays exactly what it was, and a write costs O(what it
 * wrote), not O(state).
 */

import { resetLocationCandidate } from './readLocation.js';
import { mergeContextWins, ownedRootOf, ownSpine, type NativeReadObservation } from './pathOps.js';
import { captureFor } from '../read-sources/bindings.js';
import type { MemoryPatch, TraceEntry } from './types.js';
import { markCommitLanding, type CommitAttempt } from './commitObservation.js';

// Only the internal frame commit path can pass an attempt to the live owner.
export let applyObservedPatch: (
  state: SharedMemory,
  overwrite: MemoryPatch,
  updates: MemoryPatch,
  trace: TraceEntry[],
  attempt: CommitAttempt,
) => void;
import {
  getNestedValue,
  getRunAndGlobalPaths,
  isDeniedWritePath,
  nextGeneration,
  setNestedValue,
  updateNestedValue,
} from './utils.js';

export class SharedMemory {
  static {
    applyObservedPatch = (state, overwrite, updates, trace, attempt) => {
      state.#applyPatch(overwrite, updates, trace, trace.length > 0 ? attempt : undefined);
    };
  }

  private context: { [key: string]: any } = {};
  private _defaultValues?: unknown;
  /**
   * The state of a run, as it is right now. Each commit makes the next version of it, and changes no older one.
   *
   * @param defaultValues What to begin with where `initialContext` has nothing.
   * @param initialContext What is there before the first step. It is copied.
   */
  constructor(defaultValues?: unknown, initialContext?: unknown) {
    this._defaultValues = defaultValues;
    const seed = mergeContextWins(initialContext || {}, defaultValues || {});
    // Detached ONCE, here: `mergeContextWins` copies only the top level, so
    // the seed's nested values are the caller's own objects. Before 9.29.0
    // the first commit's whole-state clone detached them (and until then a
    // caller mutating its `initialContext` changed live state with no row);
    // nothing re-clones the state any more, so the seed is detached at
    // construction — one clone per runtime, not one per commit.
    this.context = Object.keys(seed).length > 0 ? structuredClone(seed) : seed;
  }

  /** Gets a clone of the default values. */
  getDefaultValues() {
    return this._defaultValues ? structuredClone(this._defaultValues) : undefined;
  }

  /** Updates a value at `address` + `path` using merge semantics, as a new generation (path copy + swap). */
  updateValue(address: readonly string[], path: string[], key: string, value: unknown) {
    const previous = this.context;
    const next = this.ownedPathTo(address, path, key);
    if (next === undefined) return;
    updateNestedValue(next, address, path, key, value, this.getDefaultValues());
    this.replaceGeneration(next, previous);
    captureFor(this)?.invalidate([...address, ...path, key]);
  }

  /** Sets a value at `address` + `path` using overwrite semantics, as a new generation (path copy + swap). */
  setValue(address: readonly string[], path: string[], key: string, value: unknown) {
    const previous = this.context;
    const next = this.ownedPathTo(address, path, key);
    if (next === undefined) return;
    setNestedValue(next, address, path, key, value, this.getDefaultValues());
    this.replaceGeneration(next, previous);
    captureFor(this)?.invalidate([...address, ...path, key]);
  }

  /**
   * A copy of the current generation's root whose containers on the way to
   * `key` are owned — the in-place helpers above then edit only copies.
   */
  private ownedPathTo(address: readonly string[], path: string[], key: string): { [key: string]: any } | undefined {
    if (isDeniedWritePath(address, path, key)) return undefined;
    const owned = new WeakSet<object>();
    const root = ownedRootOf(this.context, owned);
    const { runPath, globalPath } = getRunAndGlobalPaths(address, path);
    ownSpine(root, [...(runPath || globalPath), key], owned);
    return root;
  }

  /**
   * Reads a value from the store.
   * Looks up at `address` first, falls back to the root.
   */
  getValue(address?: readonly string[], path?: string[], key?: string, observation?: NativeReadObservation): any {
    const { globalPath, runPath } = getRunAndGlobalPaths(address, path);
    resetLocationCandidate(observation);
    const value = runPath ? getNestedValue(this.context, runPath, key, observation) : undefined;
    if (typeof value !== 'undefined') {
      if (observation) observation.selectedAddress = address;
      return value;
    }
    if (observation) observation.selectedAddress = [];
    resetLocationCandidate(observation);
    return getNestedValue(this.context, globalPath, key, observation);
  }

  /** Gets the entire state as a JSON object — the current generation, by reference. Never mutate it. */
  getState(): Record<string, unknown> {
    return this.context;
  }

  /** A callback can swap a newer generation while the native outer fold is still building its copy. */
  private replaceGeneration(
    next: Record<string, unknown>,
    previous: Record<string, unknown>,
    attempt?: CommitAttempt,
  ): void {
    const reentrant = this.context !== previous;
    this.context = next;
    if (attempt) markCommitLanding(attempt, this);
    if (reentrant) captureFor(this)?.poison();
  }

  /** Applies a commit bundle from TransactionBuffer: builds the next generation and swaps it in. */
  applyPatch(overwrite: MemoryPatch, updates: MemoryPatch, trace: TraceEntry[]): void {
    this.#applyPatch(overwrite, updates, trace);
  }

  #applyPatch(overwrite: MemoryPatch, updates: MemoryPatch, trace: TraceEntry[], attempt?: CommitAttempt): void {
    const previous = this.context;
    this.replaceGeneration(nextGeneration(previous, updates, overwrite, trace), previous, attempt);
    captureFor(this)?.invalidateRows(trace);
  }
}
