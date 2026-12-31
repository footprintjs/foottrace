/**
 * stateAt — the fold at a stop.
 *
 * The commit log stores DIFFS. Replaying them onto the run's fold base
 * reproduces the state as it stood after any commit — byte-for-byte the state
 * the next stage saw, in both `commitValues` encodings, because the replay
 * runs through `applySmartMergeInto`, the one verb law (`memory/verbs.ts`) the
 * live commit itself uses. There is deliberately no second implementation of
 * the verbs here.
 */

import { deepFreeze, freezeReplayState } from '../capture/freeze.js';
import { applyReplayMasks, maskPaths } from '../memory/replayMasks.js';
import type { CommitBundle, MemoryPatch } from '../memory/types.js';
import { applySmartMergeInto } from '../memory/utils.js';
import { replayRows } from './replayRows.js';
import { readLog } from './bundles.js';
import type { FoldBasis, FoldedState, FoldSource, LogGap } from './types.js';

/** One source, read: its log (gaps held in place) and its fold base. */
export interface ReadSource {
  readonly log: readonly CommitBundle[];
  readonly gaps: readonly LogGap[];
  readonly base: Record<string, unknown> | undefined;
}

/**
 * Read whichever shape the caller handed us — `commitLog` (a run snapshot) or
 * `history` (a subflow's own log) — narrowing the rows to commit bundles as it
 * goes (see `bundles.ts`: a row that is not one becomes an index-holding gap).
 */
function sourceParts(source: FoldSource | undefined) {
  const base = (source as { initialState?: Record<string, unknown> } | undefined)?.initialState;
  if (!source) return { raw: [], base };
  const withLog = source as { commitLog?: readonly unknown[] };
  const raw = Array.isArray(withLog.commitLog)
    ? withLog.commitLog
    : Array.isArray((source as { history?: readonly unknown[] }).history)
    ? (source as { history: readonly unknown[] }).history
    : undefined;
  return { raw: raw ?? [], base };
}

export function readSource(source: FoldSource | undefined, through = Infinity): ReadSource {
  const { raw, base } = sourceParts(source);
  const prefix = through < raw.length - 1 ? raw.slice(0, Math.max(0, through + 1)) : raw;
  return { ...readLog(prefix, base), base };
}

// Runs without a new seed continue the previous state. Validate those
// commits together so list lengths carry over, then restore local indices.
export function readChain(sources: readonly FoldSource[]): ReadSource[] {
  if (sources.length === 1) return [readSource(sources[0])];
  const parts = sources.map(sourceParts);
  const result: ReadSource[] = [];
  for (let first = 0; first < parts.length; ) {
    let end = first + 1;
    while (end < parts.length && !parts[end].base) end++;
    const group = parts.slice(first, end);
    const raw = group.length === 1 ? group[0].raw : group.flatMap((p) => Array.from(p.raw));
    const { log, gaps } = readLog(raw, group[0].base);
    let start = 0,
      nextGap = 0;
    for (const part of group) {
      const stop = start + part.raw.length;
      const local: LogGap[] = [];
      while (nextGap < gaps.length && gaps[nextGap].index < stop) {
        const gap = gaps[nextGap++];
        local.push({ ...gap, index: gap.index - start });
      }
      result.push({
        base: part.base,
        log: group.length === 1 ? log : log.slice(start, stop),
        gaps: Object.freeze(local),
      });
      start = stop;
    }
    first = end;
  }
  return result;
}

/**
 * Fold one chain of legs: every leg BEFORE `legIdx` in full, then `legIdx`
 * through `through`.
 *
 * THE LEG RULE. A leg that carries its own `initialState` RESTARTS the
 * accumulation from it — on a pause/resume that base IS the state at the
 * pause, recorded by the engine, and is authoritative over anything the
 * previous leg's log rebuilt. A leg with no base (a pre-9.17 snapshot, a
 * hand-built log) CONTINUES from what the earlier legs folded, which is the
 * best honest answer available and is exactly what `basis` then reports.
 *
 * With a single leg this is the 9.17.0 fold, unchanged.
 */
export function foldLegs(legs: readonly ReadSource[], legIdx: number, through: number): FoldedState {
  const work = foldToStop(legs, legIdx, through);
  // The seed is cloned, set and append use cloned operands, merge uses cloned updates, and delete
  // removes a key. No object in this working state belongs to the caller's seed or log.
  // Before the first bundle, out is already the native clone of the seed, even for a Date or view.
  const state = legIdx === 0 && work.through === -1 ? deepFreeze(work.out) : freezeReplayState(work.out);
  return describeFold(work, state);
}

/**
 * What a fold leaves behind for the NEXT one (9.25.0): the private working
 * copy and the facts accumulated so far. A cursor stepping forward on the
 * same leg hands it back and only the bundles after `through` are applied —
 * one bundle per step instead of a replay from the base. Any other ask (an
 * earlier stop, another leg) folds from scratch; the memo is never a claim.
 */
export interface FoldMemo {
  readonly legIdx: number;
  readonly through: number;
  readonly out: Record<string, unknown>;
  readonly based: boolean;
  readonly redactedPaths: ReadonlySet<string>;
  readonly skipped: readonly LogGap[] | undefined;
}

/** Apply `log[from + 1 .. end]` of one leg into `out`, collecting the leg's facts. */
function applyLeg(
  out: Record<string, unknown>,
  leg: ReadSource,
  from: number,
  end: number,
  redactedPaths: Set<string>,
  skipped: LogGap[] | undefined,
): LogGap[] | undefined {
  for (const gap of leg.gaps) {
    if (gap.index > from && gap.index <= end) (skipped ??= []).push(gap);
  }
  for (let i = from + 1; i <= end; i++) {
    const bundle = leg.log[i];
    if (!bundle) continue;
    for (const path of maskPaths(bundle.redactedPaths)) redactedPaths.add(path);
    applySmartMergeInto(out, bundle.updates as MemoryPatch, bundle.overwrite as MemoryPatch, replayRows(bundle.trace));
    applyReplayMasks(out, bundle.redactedPaths);
  }
  return skipped;
}

/** A cursor retains the mutable work and gives the caller a separate frozen snapshot. */
export function foldLegsFrom(
  legs: readonly ReadSource[],
  legIdx: number,
  through: number,
  memo?: FoldMemo,
): { readonly folded: FoldedState; readonly memo: FoldMemo } {
  const work = foldToStop(legs, legIdx, through, memo);
  return { folded: describeFold(work, deepFreeze(structuredClone(work.out))), memo: work };
}

/** Replay the selected bundles into private working state using the live verb law. */
function foldToStop(legs: readonly ReadSource[], legIdx: number, through: number, memo?: FoldMemo): FoldMemo {
  const last = legs[legIdx];
  const endOnLeg = last ? Math.min(through, last.log.length - 1) : -1;
  const lastThrough = endOnLeg < -1 ? -1 : endOnLeg;
  const resumable = memo !== undefined && memo.legIdx === legIdx && lastThrough >= memo.through;

  let based = resumable ? memo.based : false;
  let out: Record<string, unknown> = resumable ? memo.out : {};
  const redactedPaths = new Set<string>(resumable ? memo.redactedPaths : []);
  let skipped: LogGap[] | undefined = resumable && memo.skipped ? [...memo.skipped] : undefined;

  if (resumable) {
    if (last) skipped = applyLeg(out, last, memo.through, lastThrough, redactedPaths, skipped);
  } else {
    for (let leg = 0; leg <= legIdx && leg < legs.length; leg++) {
      const source = legs[leg];
      if (source.base && typeof source.base === 'object') {
        out = structuredClone(source.base);
        based = true;
      }
      const end = leg === legIdx ? lastThrough : source.log.length - 1;
      skipped = applyLeg(out, source, -1, end, redactedPaths, skipped);
    }
  }

  return { legIdx, through: lastThrough, out, based, redactedPaths, skipped };
}

function describeFold(work: FoldMemo, state: Record<string, unknown>): FoldedState {
  const basis: FoldBasis = work.based ? 'initial+log' : 'log-only';
  return {
    state,
    basis,
    redacted: work.redactedPaths.size > 0,
    redactedPaths: Object.freeze([...work.redactedPaths].sort()),
    throughCommitIdx: work.through,
    ...(work.skipped ? { skipped: Object.freeze(work.skipped) } : {}),
  };
}

/**
 * Everything that was there after one entry of the record. It plays the entries again, from the first up to that
 * one.
 *
 * Fold `source`'s log from its base up to and including `commitIdx`.
 *
 * @param source    The record: `{ initialState, commitLog }`.
 *
 *                  A run snapshot (`commitLog` + `initialState`) or a subflow
 *                  subtree (`history` + `initialState`). Both spellings work,
 *                  and the rows may be unvalidated (`unknown[]`) — a row that
 *                  is not a commit bundle is skipped and REPORTED, by index,
 *                  in {@link FoldedState.skipped}, never crashed on.
 * @param commitIdx The position of the entry, from 0. With `-1` you get what was there before the first one.
 *
 *                  ARRAY INDEX of the last bundle to fold, inclusive. `-1`
 *                  (or any negative) folds nothing and returns the base —
 *                  the state before the run's first commit. Past the end
 *                  clamps to the end; the result's `throughCommitIdx` reports
 *                  where the fold actually stopped.
 *
 * @returns A detached, deeply frozen state plus how it was derived: `basis`
 *   says whether the real fold base was available, `redacted` /
 *   `redactedPaths` say where the log was scrubbed at write time, and
 *   `skipped` says which rows could not be read. The engine redacts values as
 *   it records them. Replay enforces the declared paths after each commit
 *   as well. Crossing an array or scalar masks that whole value. The list
 *   records the original declarations.
 *
 * @example
 * ```typescript
 * const snapshot = executor.getSnapshot();
 * const { state, basis } = stateAt(snapshot, 3);   // after the 4th commit
 * console.log(basis, state);                        // 'initial+log' { ... }
 *
 * // A subflow's own log folds identically:
 * const inner = getSubtreeSnapshot(snapshot, 'sf-payment')!;
 * stateAt(inner, 0).state;                          // after the subflow's first commit
 *
 * // A STORED recording needs no cast — its rows are `unknown[]`:
 * const stored = JSON.parse(await fs.readFile(path, 'utf8'));
 * stateAt(stored, 3).skipped;                       // undefined, or the bad rows
 * ```
 */
export function stateAt(source: FoldSource | undefined, commitIdx: number): FoldedState {
  // `NaN` is out of contract; treat it as "fold nothing" rather than letting
  // it flow through the arithmetic into `throughCommitIdx`, where it would
  // serialize as `null` and tell a consumer nothing about where the fold
  // stopped. (±Infinity needs no special case: it clamps like any index past
  // either end.)
  const asked = Number.isNaN(commitIdx) ? -1 : Math.floor(commitIdx);
  return foldLegs([readSource(source, asked)], 0, asked);
}
