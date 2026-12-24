/**
 * slice/keysReadSources.ts — the shipped {@link KeysReadSource} strategies.
 *
 * The canonical strategy list and rationale live on the KeysReadSource type
 * (types.ts) — the doc consumers hover. This file holds the implementations.
 *
 * Deliberately NOT here: a QualityRecorder adapter. Importing recorder/ would
 * drag this leaf library up the dependency DAG. The adapter is a one-liner at
 * the call site instead: `(id) => recorder.getByKey(id)?.keysRead ?? []`.
 */

import { kindOf } from '../capture/valueKinds.js';
import type { KeysReadLookup } from '../memory/backtrack.js';
import type { ExecutionTree } from '../memory/types.js';
import { type UnsetReads, withAbsentNames } from '../memory/absentReads.js';
import { mergeTrackedReadNames, unsetReadNames, writtenAmong } from '../memory/stageReadNames.js';
import type { KeysReadSource } from './types.js';

/** Narrow only the object shape this reader uses; stored values stay opaque. */
function isReadTreeObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * What each step had read, from a run of footprintjs: its record has the reads already, unless you turned them off.
 *
 * Post-hoc reads from a finished run's execution tree — ZERO setup.
 *
 * WHY this works: a stage's `stageReads` records the keys it
 * tracked-read whenever the `readTracking` dial ≠ 'off' ('full' is the
 * engine default; 'summary' replaces VALUES with markers but keeps the
 * KEYS — and keys are all a slice needs). The optional `undefinedReadKeys`
 * list preserves those names when JSON drops their undefined values. Its own
 * string data entries are merged with the read-map keys. Under 'off' this source returns
 * empty read-sets — detectable via `coverage.stepsWithReads === 0`, which
 * `sliceForKey` copies onto the slice so tools can say "reads were not
 * recorded" instead of the lie "no dependencies".
 *
 * SUBFLOW PAIRING (important): a subflow runs in an ISOLATED runtime — its
 * commits live in `snapshot.subflowResults[sfId].commitLog`, its reads in
 * `snapshot.subflowResults[sfId].executionTree`. Trees and logs must be
 * paired from the SAME scope: to slice a key inside a subflow, re-anchor
 * there —
 *
 * ```ts
 * const sf = snapshot.subflowResults['sf-tools'];
 * sliceForKey(sf.commitLog, key, keysReadFromExecutionTree(sf.executionTree));
 * ```
 *
 * Passing multiple trees widens READ resolution only (useful when one log
 * genuinely spans them); it does not let a root-log slice cross a subflow
 * mount — see README.md § Subflow boundaries.
 *
 * A live {@link ExecutionTree} or unknown saved JSON uses this same traversal.
 * Malformed reader fields throw a TypeError naming their source path; no partial
 * reads strategy is returned. Optional fields may be absent or undefined, but
 * null nodes, sparse arrays and wrongly shaped fields are not missing evidence
 * to silently skip. Only read-map KEYS are inspected, never their stored values.
 * Cycles/shared objects are visited once; existing traversal order is retained.
 * Coverage counts observed nodes and nonempty read sets, not capture completeness.
 * This is an ordinary-data boundary, not a sandbox for hostile proxies/accessors.
 *
 * @param tree The `executionTree` of the run.
 */
export function keysReadFromExecutionTree(tree: unknown): KeysReadSource {
  const byStep = new Map<string, string[]>();
  const unsetByStep = new Map<string, UnsetReads>();
  let steps = 0;
  // The tree is acyclic by construction (next/children), but this walker is
  // also handed CONSUMER-provided data — a visited set makes a cycle in a
  // hand-built tree a non-event instead of an infinite loop.
  const visited = new Set<object>();
  const stack: { node: unknown; path: string }[] = [];
  if (Array.isArray(tree)) {
    // Indexing retains holes as invalid evidence, unlike flat()/map().
    for (let i = 0; i < tree.length; i++) stack.push({ node: tree[i], path: `$[${i}]` });
  } else {
    stack.push({ node: tree, path: '$' });
  }
  while (stack.length > 0) {
    const { node, path } = stack.pop()!;
    if (!isReadTreeObject(node)) throw new TypeError(`keysReadFromExecutionTree: ${path} must be an object`);
    if (visited.has(node)) continue;
    visited.add(node);
    const { runtimeStageId, stageReads, next, children, branches } = node;
    if (runtimeStageId !== undefined && typeof runtimeStageId !== 'string') {
      throw new TypeError(`keysReadFromExecutionTree: ${path}.runtimeStageId must be a string when present`);
    }
    if (stageReads !== undefined && !isReadTreeObject(stageReads)) {
      throw new TypeError(`keysReadFromExecutionTree: ${path}.stageReads must be an object when present`);
    }
    if (children !== undefined && !Array.isArray(children)) {
      throw new TypeError(`keysReadFromExecutionTree: ${path}.children must be an array when present`);
    }
    if (branches !== undefined) {
      if (!Array.isArray(branches)) {
        throw new TypeError(`keysReadFromExecutionTree: ${path}.branches must be an array when present`);
      }
      // Indexed, not every(): every() skips holes, and a hole is invalid evidence.
      for (let b = 0; b < branches.length; b++) {
        if (!Array.isArray(branches[b])) {
          throw new TypeError(`keysReadFromExecutionTree: ${path}.branches[${b}] must be an array`);
        }
      }
    }
    if (runtimeStageId) {
      steps++;
      const unset = unsetReadNames(node);
      const keys = mergeTrackedReadNames(stageReads === undefined ? [] : Object.keys(stageReads), unset);
      if (keys.length > 0) byStep.set(runtimeStageId, keys);
      if (unset.length > 0) unsetByStep.set(runtimeStageId, { keys: unset, written: writtenAmong(node, unset) });
    }
    if (next !== undefined) stack.push({ node: next, path: `${path}.next` });
    if (children !== undefined) {
      for (let i = 0; i < children.length; i++) stack.push({ node: children[i], path: `${path}.children[${i}]` });
    }
    if (branches !== undefined) {
      // Pushed in the same order as a root list (and `children`), so a duplicated id resolves the same way in both.
      for (let b = 0; b < branches.length; b++) {
        const chain = branches[b] as unknown[];
        for (let i = 0; i < chain.length; i++) stack.push({ node: chain[i], path: `${path}.branches[${b}][${i}]` });
      }
    }
  }
  return {
    kind: 'execution-tree',
    lookup: withAbsentNames((runtimeStageId) => byStep.get(runtimeStageId) ?? [], unsetByStep),
    coverage: { steps, stepsWithReads: byStep.size },
  };
}

/**
 * What each step had read, from a list that you kept: the id of a step, and the names that it read.
 *
 * Reads from a prebuilt map — e.g. collected live from
 * `ScopeRecorder.onRead` events, or deserialized from a stored trace.
 *
 * @param map For each step its id, and the names of the values that it had read.
 */
export function keysReadFromMap(
  map: ReadonlyMap<string, readonly string[]> | Readonly<Record<string, readonly string[]>>,
): KeysReadSource {
  // Own-property guard on the object form: runtimeStageIds are consumer-
  // influenced strings; without it, an id like 'constructor' would read
  // through the prototype chain (the same hardening posture as the engine's
  // nativeGet/prototype-pollution guards).
  // `instanceof` keeps a Map behind a proxy that forwards its methods (a framework's reactive Map); the brand adds
  // a Map from another realm (`structuredClone`'s under Jest).
  const get: (id: string) => readonly string[] | undefined =
    map instanceof Map || kindOf(map) === 'map'
      ? (id) => (map as ReadonlyMap<string, readonly string[]>).get(id)
      : (id) =>
          Object.prototype.hasOwnProperty.call(map, id) ? (map as Record<string, readonly string[]>)[id] : undefined;
  return {
    kind: 'map',
    lookup: (runtimeStageId: string) => [...(get(runtimeStageId) ?? [])],
  };
}

/**
 * Normalize the ergonomic union: callers may pass a full strategy object or
 * a bare lookup function (wrapped as kind 'custom-fn' so the honesty
 * breadcrumb still says where reads came from).
 */
export function resolveKeysReadSource(src: KeysReadSource | KeysReadLookup): KeysReadSource {
  return typeof src === 'function' ? { kind: 'custom-fn', lookup: src } : src;
}
