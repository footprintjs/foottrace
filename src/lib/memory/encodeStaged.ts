import { type Lossy, type Rows, lossyFamilies } from './admission.js';
import { deltaRows } from './deltaRows.js';
import { attachDerivations, hiddenDerivedOutputs, type StagedDerivation } from './derivedWrites.js';
import { changeOnlyRows, fullRowsValue } from './fullRows.js';
import { type Staged, survivingRedactedPaths } from './staged.js';
import type { CommitBundle, CommitValuesMode } from './types.js';

export type Encoded = Rows & { redactedPaths: Set<string> } & Pick<CommitBundle, 'unchangedSets'>;

type Layout = (lossy: Lossy | undefined) => Rows;

/**
 * Encode staged mutations for the commit bundle — recording the
 * stage's NET CHANGE, not its raw write log.
 *
 * ── WHY (the defect this fixes) ─────────────────────────────────────────
 * Previously every `set`/`merge` was recorded verbatim, so the commit bundle
 * was a log of *operations* rather than *changes*. Two operations produce no
 * net change yet were still committed as "mutations":
 *
 *   1. No-op write   — writing a key the value it already holds (e.g. an
 *                      agent context slot re-emitting identical content every
 *                      turn). base K=1, stage writes K=1.
 *   2. Write-revert  — changing then restoring a key within one stage.
 *                      base K=1, stage writes K=2 then K=1.
 *
 * Recording these as mutations (a) bloated causal slicing / backtracking with
 * spurious dependencies on intermediate values that never reach final state,
 * and (b) made downstream "what changed here?" consumers light up stages that
 * changed nothing — most visibly the lens highlight flagging every slot.
 *
 * ── HOW ─────────────────────────────────────────────────────────────────
 * At commit we hold BOTH `baseSnapshot` (state when the stage began) and
 * `workingCopy` (state after all its writes). For each path the stage touched
 * we keep it in the bundle ONLY if its final value differs from the base
 * value (`deepEqual`, asked by `staged.ts · changedSinceBase`). No-op AND write-revert paths drop out, because
 * both compare equal to base. This is a single net-delta diff at commit time
 * — one deep compare per touched path, O(changed state), paid once per stage
 * (NOT per write). A naive per-write deep-equal skip would be more expensive
 * and would still miss write-revert (the intermediate write differs from the
 * value present at the moment of writing).
 *
 * ── TWO HONEST TIERS (by design — do not "unify" them) ──────────────────
 *   • commit (here)   = CHANGE-level — truthful net delta. Feeds the commit
 *                       log, causal chain, narrative, and the lens highlight.
 *   • `onWrite` event = OP-level — fires on EVERY write attempt regardless of
 *                       net change. Feeds metrics / behavioural observability
 *                       (a debugger wants to see "wrote 2, then reverted").
 * `onWrite` is unchanged by this method; only the COMMIT becomes change-only.
 *
 * ── EMPTY COMMITS ARE INTENTIONAL ───────────────────────────────────────
 * A stage that nets no change commits an EMPTY patch — NOT nothing.
 * `StageContext.commit` still records the bundle unconditionally, so
 * every executed stage remains a time-travel cursor stop (its `runtimeStageId`
 * marker is preserved); only its PATCH is empty. This is what keeps the
 * commit-indexed slider stable while making the highlight truthful.
 *
 * ── KNOWN LIMITATIONS / FUTURE ──────────────────────────────────────────
 *   • Explicit key DELETION under the default 'full' mode is still
 *     flattened to set-of-`undefined` (a removed key cannot be expressed
 *     in MemoryPatch alone). CLOSED under `commitValues: 'delta'` (#13c-B):
 *     `TransactionBuffer.delete` stages a distinct op and the bundle carries a real
 *     `delete` trace verb whose replay removes the key.
 *   • Array-merge dedup in `deepSmartMerge` still uses reference equality
 *     (`new Set`), so deep-equal *objects* in a merged array are not deduped.
 *     Orthogonal to this change; tracked separately.
 *
 * The buffer resets to empty state after commit.
 */

/**
 * The DEFAULT (`commitValues: 'full'`) payload: the stage's net change, one row per surviving op,
 * ADMITTED ({@link encodeStaged}). The layout is `fullRows.ts · changeOnlyRows`.
 */
function full(staged: Staged): Layout {
  return (lossy) => changeOnlyRows(staged, lossy);
}

/**
 * The delta-encoded payload (`commitValues: 'delta'`, #13c-B): one row per surviving path, its verb
 * chosen per path, ADMITTED ({@link encodeStaged}) like the 'full' payload. The layout is
 * `deltaRows.ts · deltaRows`; the values it encodes come from the one replay of the stage's 'full'
 * rows (`fullRows.ts · fullRowsValue`), taken once and shared by both layouts of an admission.
 */
function delta(staged: Staged): Layout {
  const fullValueAt = fullRowsValue(staged);
  return (lossy) => deltaRows(staged, lossy, fullValueAt);
}

// ── The admitted record (9.30.0) ───────────────────────────────────────

/**
 * THE ADMISSION — a commit is admitted only if its bundle folds back to the
 * stage's read-your-writes view at every path the stage touched. `build`
 * lays the rows out (one encoder: `'full'` or `'delta'`); the candidate is
 * checked ({@link lossyFamilies}), and when some family's rows do not fold
 * back the rows are laid out again with those families written as what the
 * stage read (`readBack.ts · emitReadBack`) — every other family's bytes
 * exactly as the first layout made them.
 */
export function encodeStaged(
  staged: Staged,
  mode: CommitValuesMode,
  address: readonly string[],
  proofs?: ReadonlyMap<string, StagedDerivation>,
  captureEvaluations = false,
): Encoded {
  const count = staged.ops.length;
  const build = mode === 'delta' ? delta(staged) : full(staged);
  const candidate = build(undefined);
  const lossy = checkFold(staged, address, candidate);
  const rows = lossy === undefined ? candidate : build(lossy);
  const hidden = hiddenDerivedOutputs(proofs, staged.redactedPaths);
  const marks = hidden.length ? new Set([...staged.redactedPaths, ...hidden]) : staged.redactedPaths;
  const redactedPaths = survivingRedactedPaths(marks, new Set(rows.trace.map((t) => t.path)));
  // The bundle's key order is `recordCommit`'s. A direct caller keeps this same order.
  const encoded: Encoded = { overwrite: rows.overwrite, updates: rows.updates, redactedPaths, trace: rows.trace };
  // Encoding can invoke a getter. Withhold attribution if it changed the input ops.
  if (proofs?.size || captureEvaluations) {
    const equal =
      count === staged.ops.length
        ? attachDerivations(staged, proofs, marks, rows.trace, lossy, captureEvaluations)
        : null;
    if (captureEvaluations) encoded.unchangedSets = equal;
  }
  return encoded;
}

/**
 * The families whose rows do not fold back to what the stage read —
 * `undefined` when there are none (`admission.ts · lossyFamilies`: the
 * candidate replayed onto the diff base by `dryFold`, every family of
 * touched paths compared with the working copy at its root and on the way
 * down to it).
 *
 * Without a fold, when the stage staged no `merge` and no nested op: its
 * rows are `set` / `delete` of keys directly under its address, each
 * writing the SAME value into `workingCopy` and `overwritePatch` — the
 * record is the read-back by construction (the property's ROOT-ONLY arm
 * pins this). That keeps the commit of the typed scope's root-key writes
 * exactly as cheap as it was.
 */
function checkFold(staged: Staged, address: readonly string[], candidate: Rows): Lossy | undefined {
  if (!staged.needsFold) return undefined;
  return lossyFamilies(candidate, staged.base, staged.final, staged.ops, address);
}
