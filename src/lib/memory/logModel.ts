/**
 * logModel.ts — the read model of ONE commit log: the writer rule and the value rule of `keyPaths.ts`,
 * answered at a cost proportional to the answer, not to the log (F3, 9.33.0).
 *
 * WHY THIS FILE EXISTS. The rules are simple to state and expensive to apply naively: a key's writers
 * include the commits AROUND it whose change reached it, and deciding that needs the value at the key
 * before and after such a commit — a fold of its top-level key. Folding once per KEY made a causal walk
 * over nested keys cubic in the log (every key re-scanned the log and re-folded its root). Here:
 *
 *   - the log is indexed ONCE (`keyPaths · buildWriterIndex`, a path trie): a key's candidates cost
 *     O(depth + matches) — its node, its ancestors, its subtree — and the rows under a top-level key are
 *     reached through the index, never a scan;
 *   - each top-level key is folded ONCE (`verbs · foldKey`, copy-on-write), keeping its value before and
 *     after every commit a verdict can ask about: a commit with a row on a path that has written paths
 *     below it (it can be AROUND a written key), and a commit that writes THROUGH a string-valued
 *     container (`nativeSet` replaces the string, and the characters a key read from it vanish — the one
 *     way a row BESIDE a key moves it). A key's verdict is then two `nativeGet`s and a `deepEqual`;
 *   - the last writer before a point is found LAZILY: the last write on or inside the key, then only the
 *     around-candidates after it — most questions need no verdict at all.
 *
 * One shape keeps a per-key fold (memoised per key): a key that was never written, under a container that
 * was only ever written WHOLE (its node has no written children, so no generation is kept there).
 *
 * A model of a FROZEN log (every engine log since F3: `EventLog · record` freezes each bundle and
 * `getSnapshot` freezes the array) is memoised on the log — the record cannot change under it. A log that
 * is not frozen (hand-built, parsed from JSON) gets a fresh model per question.
 */

import { replayRows, listGaps } from '../time-travel/replayRows.js';
import { GAP_BUNDLE, queryBundle, isTraceGap } from '../time-travel/bundles.js';
import { maskPaths } from './replayMasks.js';
import type { CommitIdx } from '../ids/runtimeStageId.js';
import { deepEqual } from './equality.js';
import {
  type PathNode,
  type WriterIndex,
  ancestorNodes,
  ascendingUnion,
  between,
  buildWriterIndex,
  lastBefore,
  nodeAt,
  queryWork,
  relation,
  rootOf,
  subtreePositions,
} from './keyPaths.js';
import { maskedHistory, type MaskedHistory } from './readMasked.js';
import { nativeGet } from './pathOps.js';
import { DELIM } from '../record-paths/codec.js';
import type { CommitBundle } from './types.js';
import { type Touch, foldKey, isVerb, UnknownVerbError } from './verbs.js';

/** The rows under one top-level key, in commit order — up to the first row the verb law refuses. */
interface RootRows {
  readonly rows: Touch[];
  /** The first row under the key whose verb is none of the four — every answer that reaches it is refused. */
  readonly refused?: UnknownVerbError;
  readonly refusedAt: number;
}

/** One top-level key folded once: its value before and after every commit a verdict can ask about. */
interface RootHistory {
  readonly kept: Map<number, { readonly before: unknown; readonly after: unknown }>;
  /** The kept commits, ascending. */
  readonly keptAt: readonly number[];
  /** Commits that wrote THROUGH a string-valued container, by the node of that container. */
  readonly replaced: Map<PathNode, number[]>;
}

const MODELS = new WeakMap<readonly CommitBundle[], LogModel>();

interface ValueReader {
  readonly copyValue: <T>(value: T) => T;
  readonly equal: (left: unknown, right: unknown) => boolean;
}

/** Scope the existing model to one synchronous admitted-record read, without retaining its work budget. */
export function withLogValueReader<T>(log: readonly CommitBundle[], reader: ValueReader, read: () => T): T {
  const prior = MODELS.get(log);
  MODELS.set(log, new LogModel(log, reader));
  try {
    return read();
  } finally {
    if (prior) MODELS.set(log, prior);
    else MODELS.delete(log);
  }
}

/** Is the log immutable — the array and every bundle and trace frozen (an engine snapshot's log)? */
function isFrozenLog(log: readonly CommitBundle[]): boolean {
  if (!Object.isFrozen(log)) return false;
  // The shape `EventLog · record` leaves: the bundle, its payloads and its rows. A hand-built log
  // frozen less deeply than that could change after a query, so it is never memoised.
  for (const bundle of log) {
    if (!Object.isFrozen(bundle) || !Array.isArray(bundle?.trace) || !Object.isFrozen(bundle.trace)) return false;
    // Freezing a Set does not freeze its contents. Mutable array masks are
    // watched separately so a shallow snapshot can reuse an unchanged index.
    if (bundle.redactedPaths !== undefined && !Array.isArray(bundle.redactedPaths)) return false;
    if (!Object.isFrozen(bundle.overwrite) || !Object.isFrozen(bundle.updates)) return false;
    if (!bundle.trace.every((row) => Object.isFrozen(row))) return false;
  }
  return true;
}

/** The read model of `log` — memoised when the log is frozen, fresh otherwise. */
export function logModel(log: readonly CommitBundle[]): LogModel {
  const memo = currentModel(log);
  if (memo !== undefined) return memo;
  const model = new LogModel(log);
  if (isFrozenLog(log)) MODELS.set(log, model);
  return model;
}

/** The memoised model of a frozen log (built on first ask), or undefined for a log that is not frozen. */
export function memoisedModel(log: readonly CommitBundle[]): LogModel | undefined {
  return currentModel(log) ?? (isFrozenLog(log) ? logModel(log) : undefined);
}

function currentModel(log: readonly CommitBundle[]): LogModel | undefined {
  const model = MODELS.get(log);
  return model?.masksUnchanged() ? model : undefined;
}

/** Does the commit hold a non-`delete` row on `key` or inside it? (A `delete` cannot replace a string container.) */
export function writesAtOrInside(bundle: CommitBundle, key: string): boolean {
  for (const t of bundle.trace) {
    if (t.verb === 'delete') continue;
    const r = relation(t.path, key);
    if (r === 'exact' || r === 'inside') return true;
  }
  return false;
}

/**
 * Can this commit leave a STRING-valued container above `key` — a row around the key whose recorded value
 * holds a string at the row's path or anywhere between it and the key? Only then can a later write beside the
 * key move it (`nativeSet` replaces the string). A conservative, payload-only check: no fold.
 */
export function leavesStringAbove(bundle: CommitBundle, key: string): boolean {
  const keySegs = key.split(DELIM);
  for (const t of bundle.trace) {
    if (t.verb === 'delete' || relation(t.path, key) !== 'around') continue;
    const segs = t.path.split(DELIM);
    let value: unknown = nativeGet(t.verb === 'merge' ? bundle.updates : bundle.overwrite, segs);
    for (let depth = segs.length; depth < keySegs.length; depth++) {
      if (typeof value === 'string') return true;
      if (value === null || typeof value !== 'object') break;
      value = nativeGet(value, [keySegs[depth]]);
    }
  }
  return false;
}

/** A nested delete cannot replace a string container. A later sibling
 * can replace it and change the queried character without naming it. */
export function writerVerdict(bundle: CommitBundle, key: string, nested: boolean): 'writer' | 'history' | 'skip' {
  let write = false;
  let needsHistory = false;
  queryWork.units += bundle.trace.length;
  for (const row of bundle.trace) {
    const match = relation(row.path, key);
    if (match === 'around') needsHistory = true;
    else if (match !== undefined) {
      if (row.verb !== 'delete' || !nested) write = true;
      else needsHistory = true;
    }
  }
  if (write && (!needsHistory || !leavesStringAbove(bundle, key))) return 'writer';
  return needsHistory ? 'history' : 'skip';
}

export class LogModel {
  readonly index: WriterIndex;
  private readonly roots = new Map<string, RootRows>();
  private readonly histories = new Map<string, RootHistory>();
  private readonly masks = new Map<string, number[]>();
  private visible?: { key: string; history: MaskedHistory };
  private readonly gaps: number[] = [];
  private replay?: LogModel;

  /** A trace index can describe a value-free projection (e.g. provenance).
   * Only replay and value queries require stored operands. Reuse the index
   * on a complete log and build a filtered view only when it has a gap. */
  forReplay(base?: Readonly<Record<string, unknown>>, seedData?: Parameters<typeof listGaps>[2]): LogModel {
    if (!base && this.replay) return this.replay;
    let admitted: CommitBundle[] | undefined;
    for (const [at, bundle] of this.log.entries()) {
      const next = queryBundle(bundle);
      if (next !== bundle) {
        admitted ??= this.log.slice();
        admitted[at] = next;
      }
    }
    for (const at of listGaps(admitted ?? this.log, base, seedData)) {
      admitted ??= this.log.slice();
      admitted[at] = GAP_BUNDLE;
    }
    const replay = admitted ? new LogModel(admitted, this.reader, this.initial) : this;
    if (!base) this.replay = replay;
    return replay;
  }
  private readonly mutableMasks: { paths: readonly string[]; saved: readonly string[] }[] = [];

  masksUnchanged(): boolean {
    for (const { paths, saved } of this.mutableMasks) {
      if (paths.length !== saved.length) return false;
      for (let i = 0; i < paths.length; i++) if (paths[i] !== saved[i]) return false;
    }
    return true;
  }
  private readonly changesByKey = new Map<string, number[]>();
  private readonly writersByKey = new Map<string, number[]>();

  constructor(
    readonly log: readonly CommitBundle[],
    private readonly reader?: ValueReader,
    // Input to a single read or writer question. Never store a seeded model in MODELS.
    private readonly initial?: {
      readonly root: string;
      readonly value: unknown;
      readonly present?: boolean;
      readonly saved?: boolean;
    },
  ) {
    // The older typed log lookups can also receive a decoded saved record.
    // Keep rejected positions, including gaps in already-admitted logs.
    let admitted: CommitBundle[] | undefined;
    const watch = !reader && !initial && Object.isFrozen(log);
    for (const [at, bundle] of log.entries()) {
      const paths = bundle?.redactedPaths;
      if (watch && Array.isArray(paths) && !Object.isFrozen(paths))
        this.mutableMasks.push({ paths, saved: paths.slice() });
      if (isTraceGap(bundle)) {
        if (bundle !== GAP_BUNDLE) {
          admitted ??= log.slice();
          admitted[at] = GAP_BUNDLE;
        }
        this.gaps.push(at);
        continue;
      }
      queryWork.units += bundle.trace.length;
      for (const path of maskPaths(bundle.redactedPaths)) {
        const root = rootOf(path);
        const positions = this.masks.get(root);
        if (!positions) this.masks.set(root, [at]);
        else if (positions.at(-1) !== at) positions.push(at);
      }
    }
    this.log = admitted ?? log;
    this.index = buildWriterIndex(this.log);
  }

  /** Mask-only positions matter even though the writer index has no row there.
   * A seeded read model contains exactly the prefix visible to that read. */
  visibleHistory(key: string, before: number, base?: Readonly<Record<string, unknown>>): MaskedHistory | undefined {
    const root = rootOf(key);
    // Saved JSON needs the same whole-commit comparison even without a mask.
    // A live selector may also address intrinsic JS values, such as a character.
    const positions = this.masks.get(root);
    if ((!this.initial?.saved || key === root) && (!positions || positions[0] >= before)) return undefined;
    const end = this.initial ? this.log.length : Math.min(before, this.log.length);
    // Only a single-use seeded read can reuse this projection. Never retain
    // a caller's base or a returned value in a shared log model.
    if (this.initial && this.visible?.key === key) return this.visible.history;
    const initial =
      base && Object.hasOwn(base, root)
        ? { value: this.copyValue(base[root]) }
        : this.initial?.root === root && (this.initial.value !== undefined || this.initial.present)
        ? this.initial
        : undefined;
    const view = maskedHistory(
      this.log,
      this.refuseThrough(root, end - 1).rows,
      positions ?? [],
      key,
      end,
      initial,
      (a, b) => this.equal(a, b),
      this.reader?.copyValue,
      this.initial?.saved,
    );
    if (this.initial) this.visible = { key, history: view };
    return view;
  }

  copyValue<T>(value: T): T {
    return (this.reader?.copyValue ?? structuredClone)(value);
  }

  private equal(left: unknown, right: unknown): boolean {
    return this.reader?.equal(left, right) ?? deepEqual(left, right, 'copies');
  }

  // ── rows ─────────────────────────────────────────────────────────────────

  private rootRows(root: string): RootRows {
    let entry = this.roots.get(root);
    if (entry !== undefined) return entry;
    const node = this.index.roots.get(root);
    const rows: Touch[] = [];
    let refused: UnknownVerbError | undefined;
    let refusedAt = Number.POSITIVE_INFINITY;
    if (node !== undefined) {
      for (const c of subtreePositions(node)) {
        const trace = replayRows(this.log[c]);
        queryWork.units += trace.length;
        for (let row = 0; row < trace.length && refused === undefined; row++) {
          const { path, verb } = trace[row];
          if (path !== root && relation(path, root) !== 'inside') continue;
          if (!isVerb(verb)) {
            refused = new UnknownVerbError(verb, { path, row: this.log[c].trace.indexOf(trace[row]), commit: c });
            refusedAt = c;
            // the refused commit and everything after it are left out: an answer that reaches them is refused
            while (rows.length > 0 && rows[rows.length - 1].commitIdx === c) rows.pop();
          } else rows.push({ verb, bundle: this.log[c], commitIdx: c as CommitIdx, path });
        }
        if (refused !== undefined) break;
      }
    }
    entry = { rows, ...(refused !== undefined && { refused }), refusedAt };
    this.roots.set(root, entry);
    return entry;
  }

  /** Refuse an answer that reaches a row whose verb the law does not know (one in commits `after` < c ≤ `end`). */
  private refuseThrough(root: string, end: number, after = -1): RootRows {
    const rr = this.rootRows(root);
    if (rr.refused !== undefined && rr.refusedAt <= end && rr.refusedAt > after) throw rr.refused;
    return rr;
  }

  /** Every row under `key`'s top-level key up to `end`, with its relation to `key` — through the index. */
  rowsUnderRoot(key: string, end: number): Touch[] {
    const rr = this.refuseThrough(rootOf(key), end);
    const out: Touch[] = [];
    for (const t of rr.rows) {
      if (t.commitIdx > end) break;
      const r = relation(t.path, key);
      out.push(r === undefined ? t : { ...t, relation: r });
    }
    return out;
  }

  // ── the root fold, once per top-level key ───────────────────────────────

  private history(root: string): RootHistory {
    let h = this.histories.get(root);
    if (h !== undefined) return h;
    const kept = new Map<number, { before: unknown; after: unknown }>();
    const replaced = new Map<PathNode, number[]>();
    const rr = this.rootRows(root);
    queryWork.units += rr.rows.length;
    foldKey(rr.rows, [root], {
      start: this.initial?.root === root ? this.initial.value : undefined,
      copyValue: this.reader?.copyValue,
      generations: {
        at: (c, state) => {
          let keep = false;
          queryWork.units += this.log[c].trace.length;
          for (const t of this.log[c].trace) {
            if (t.path !== root && relation(t.path, root) !== 'inside') continue;
            if ((nodeAt(this.index, t.path)?.children.size ?? 0) > 0) keep = true;
            const segs = t.path.split(DELIM);
            for (let j = 1; j < segs.length; j++) {
              if (typeof nativeGet(state, segs.slice(0, j)) !== 'string') continue;
              const container = nodeAt(this.index, segs.slice(0, j).join(DELIM));
              if (container !== undefined) {
                const list = replaced.get(container) ?? [];
                if (list[list.length - 1] !== c) list.push(c);
                replaced.set(container, list);
              }
              keep = true;
            }
          }
          return keep;
        },
        keep: (c, before, after) => {
          kept.set(c, { before, after });
        },
      },
    });
    h = { kept, keptAt: [...kept.keys()].sort((a, b) => a - b), replaced };
    this.histories.set(root, h);
    return h;
  }

  /** A key never written, under a container only ever written whole: no generation is kept for it. */
  private needsOwnFold(key: string, ancestors: readonly PathNode[]): boolean {
    return nodeAt(this.index, key) === undefined && ancestors[ancestors.length - 1].children.size === 0;
  }

  /** Every commit across which the value at `key` changed — one fold for this key (the fallback shape). */
  private ownChanges(key: string, before: number): number[] {
    // A reader with a value allowance may only compare the prefix this question asks about.
    const memoKey = this.reader ? JSON.stringify([key, before]) : key;
    let changes = this.changesByKey.get(memoKey);
    if (changes !== undefined) return changes;
    const segs = key.split(DELIM);
    const verdict = new Map<number, boolean>();
    let commit = -1;
    let start: unknown;
    const rows = this.rootRows(segs[0]).rows;
    const included = this.reader ? rows.slice(0, historyPrefix(rows, before)) : rows;
    queryWork.units += included.length;
    foldKey(included, segs, {
      start: this.initial?.root === segs[0] ? this.initial.value : undefined,
      copyValue: this.reader?.copyValue,
      everyRow: true,
      observe: (touch, before, after) => {
        if (touch.commitIdx !== commit) {
          commit = touch.commitIdx;
          start = before;
        }
        verdict.set(commit, !this.equal(start, after));
      },
    });
    changes = [...verdict].filter(([, changed]) => changed).map(([c]) => c);
    this.changesByKey.set(memoKey, changes);
    return changes;
  }

  /**
   * The commits in the OPEN range (`after`, `before`) with no row on or inside `key` across which the value
   * at `key` changed — the AROUND half of the writer rule (and the string-container case beside it).
   */
  private changedAround(key: string, after: number, before: number): readonly number[] {
    const ancestors = ancestorNodes(this.index, key);
    if (ancestors.length === 0 || ancestors.every((a) => a.positions.length === 0)) return [];
    const root = ancestors[0].path;
    // The answer reads the rows of the window: refuse it when one of them is a verb the law does not know.
    this.refuseThrough(root, before - 1, after);
    const visible = this.visibleHistory(key, before);
    if (visible) return between(visible.parents, after, before);
    if (this.needsOwnFold(key, ancestors)) return between(this.ownChanges(key, before), after, before);
    const h = this.history(root);
    const candidates = ascendingUnion([
      ...ancestors.map((a) => between(a.positions, after, before)),
      ...ancestors.map((a) => between(h.replaced.get(a) ?? [], after, before)),
    ]);
    const rest = key.split(DELIM).slice(1);
    queryWork.units += candidates.length;
    return candidates.filter((c) => {
      const g = h.kept.get(c);
      return g !== undefined && !this.equal(nativeGet(g.before, rest), nativeGet(g.after, rest));
    });
  }

  // ── the writer rule ──────────────────────────────────────────────────────

  /** Every commit that WROTE `key`, ascending (memoised per key). */
  writersOf(key: string): readonly number[] {
    let writers = this.writersByKey.get(key);
    if (writers !== undefined) return writers;
    const node = nodeAt(this.index, key);
    const atOrInside = node === undefined ? [] : subtreePositions(node);
    const around = this.changedAround(key, -1, Number.POSITIVE_INFINITY);
    writers = around.length === 0 ? atOrInside.slice() : ascendingUnion([atOrInside, around]);
    this.writersByKey.set(key, writers);
    return writers;
  }

  /** Last refused position in the exclusive prefix, or -1 on a clean prefix. */
  lastGapBefore(before: number): number {
    return this.gaps.length ? lastBefore(this.gaps, before) : -1;
  }

  /** The ARRAY position of the last commit before `before` that wrote `key`, or -1. */
  lastWriterBefore(key: string, before: number): number {
    const writer = this.lastCandidate(key, before);
    return writer > this.lastGapBefore(before) ? writer : -1;
  }

  private lastCandidate(key: string, before: number): number {
    queryWork.units += 1;
    const node = nodeAt(this.index, key);
    const lastAI = node === undefined ? -1 : lastBefore(subtreePositions(node), before);
    const ancestors = ancestorNodes(this.index, key);
    queryWork.units += ancestors.length; // the scans over them below
    if (ancestors.length === 0) return lastAI;
    // A row around the key in the last write's OWN commit counts when it can leave a string container above
    // the key (a later write beside the key then replaces it).
    const aroundInWindow =
      ancestors.some((a) => between(a.positions, lastAI, before).length > 0) ||
      (lastAI !== -1 && leavesStringAbove(this.log[lastAI], key));
    // A `delete` cannot replace a string container, so a character read through one can still move after it.
    const deleteOnly = lastAI !== -1 && !writesAtOrInside(this.log[lastAI], key);
    if (!aroundInWindow && !(deleteOnly && ancestors.some((a) => a.positions.length > 0))) return lastAI;
    const changed = this.changedAround(key, lastAI, before);
    return changed.length > 0 ? changed[changed.length - 1] : lastAI;
  }

  // ── the value rule ───────────────────────────────────────────────────────

  /**
   * Did a `delete` on `key` in commit `at` leave nothing there? Not when a container above it is a string: a
   * `delete` cannot replace one, so the key still reads a character of it. Asked of the last commit that wrote each
   * container; one with a row there that builds on what was before (a `merge`, an `append`) is not judged: no.
   */
  private deleteStands(key: string, ancestors: readonly PathNode[], at: number): boolean {
    return ancestors.every((a) => {
      const last = lastBefore(a.positions, at);
      if (last === -1) return true;
      const { trace } = this.log[last];
      queryWork.units += trace.length;
      const replaced = trace.every(({ path, verb }) => path !== a.path || verb === 'set' || verb === 'delete');
      return replaced && !leavesStringAbove(this.log[last], key);
    });
  }

  /**
   * The value of `key` after commit `idx` (inclusive). The fold of the rows under its top-level key — but
   * when its last total row up to `idx` is ON the key and nothing around it was written since, only the rows
   * on and inside the key from that row on can move it, and only they are folded. A `delete` there needs one
   * thing more: no string above the key (`deleteStands`). The same holds from the start of the log for a nested
   * key with no total row (one a branch only ever updated) when nothing around it was written at all. A top-level
   * key has no other rows to leave out, and the fold below keeps generations of it.
   */
  valueAt(key: string, idx: number): unknown {
    const segs = key.split(DELIM);
    this.refuseThrough(segs[0], idx);
    const visible = this.visibleHistory(key, idx + 1);
    if (visible) return visible.value;
    const node = nodeAt(this.index, key);
    const ancestors = ancestorNodes(this.index, key);
    if (node === undefined && ancestors.length === 0) return undefined;
    if (node !== undefined) {
      const anchor = lastBefore(node.totals, idx + 1);
      const beforeFirst = anchor === -1 ? -1 : anchor - 1;
      if (
        ancestors.every((a) => between(a.positions, beforeFirst, idx + 1).length === 0) &&
        (anchor === -1
          ? ancestors.length > 0
          : lastTotalIsSet(this.log[anchor], key) || this.deleteStands(key, ancestors, anchor))
      ) {
        const rows: Touch[] = [];
        for (const c of between(subtreePositions(node), beforeFirst, idx + 1)) {
          const trace = replayRows(this.log[c]);
          for (let row = 0; row < trace.length; row++) {
            const r = relation(trace[row].path, key);
            if (r === 'exact' || r === 'inside') {
              rows.push({
                verb: trace[row].verb as Touch['verb'],
                bundle: this.log[c],
                commitIdx: c as CommitIdx,
                path: trace[row].path,
                relation: r,
              });
            }
          }
        }
        queryWork.units += rows.length;
        return foldKey(rows, segs, { copyValue: this.reader?.copyValue });
      }
    }
    const rows = this.rowsUnderRoot(key, idx);
    queryWork.units += rows.length;
    if (!rows.some((row) => row.relation !== undefined)) return undefined;
    // A memoised model folds from the last generation it keeps at or before `idx` — the rows after it only.
    if (!this.reader && MODELS.get(this.log) === this) {
      const h = this.history(segs[0]);
      const kept = lastBefore(h.keptAt, idx + 1);
      if (kept !== -1) {
        const after = rows.filter((row) => row.commitIdx > kept);
        // Folded FROM the kept generation, the answer can BE it (no row after it) or share its parts, and
        // the memo answers every later question: detach it, as the value rule promises (until 9.44.2 an
        // edit of one answer changed the next).
        return detached(foldKey(after, segs, { anchored: true, start: h.kept.get(kept)?.after }));
      }
    }
    return foldKey(rows, segs, { anchored: true, copyValue: this.reader?.copyValue });
  }
}

/** First row at or beyond an exclusive commit cutoff in the already ordered root rows. */
function historyPrefix(rows: readonly Touch[], cutoff: number): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (rows[middle].commitIdx < cutoff) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A value the caller owns: a container is cloned, a primitive is itself. */
function detached(value: unknown): unknown {
  return value !== null && typeof value === 'object' ? structuredClone(value) : value;
}

/** Is the last `set` / `delete` row ON `key` in this commit a `set`? */
function lastTotalIsSet(bundle: CommitBundle, key: string): boolean {
  for (let i = bundle.trace.length - 1; i >= 0; i--) {
    const t = bundle.trace[i];
    if (t.path === key && (t.verb === 'set' || t.verb === 'delete')) return t.verb === 'set';
  }
  return false;
}
