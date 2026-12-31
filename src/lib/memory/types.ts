/**
 * types.ts — the record's types: a bundle, its rows, its patches, its encoding, and the
 * execution tree as the record's readers read it.
 *
 * Imports only leaf types for recorded evidence. The record names nothing outside itself: the engine's frame
 * types — the stage snapshot, flow messages and retention dials — remain in FootPrint's
 * `frameTypes.ts`. The closed record graph is enforced by scripts/check-layering.mjs.
 */

import type { Derivation } from './derivation.js';
import type { Attention } from '../cause/types.js';
import type { OutsideInputs } from '../evidence/outsideInputs.js';

// ── Patch & Trace ──────────────────────────────────────────────────────────

/** A flat key-value bag representing a state patch (overwrite or merge). */
export interface MemoryPatch {
  [key: string]: any;
}

/** A single entry in the chronological operation trace. */
export interface TraceEntry {
  /** A set whose final own value was undefined before JSON encoding. Absent for delete and null. */
  cleared?: true;
  /** Canonical path string (segments joined by DELIM). */
  path: string;
  /**
   * Per-write read provenance (#P1) — the keys this stage had TRACKED-READ at
   * the moment this path was (last) written: the temporal-prefix attribution
   * that lets slices link a specific write to only the reads that could have
   * fed it (a stage reading `a,b` and writing `x,y` no longer implies x←b).
   * ABSENT unless the `writeProvenance: 'reads-prefix'` dial is on — charts
   * that never enable it keep byte-identical commit logs. Read prefixes only
   * grow during a stage, so under delta mode's one-entry-per-path dedup the
   * LAST write's prefix == the union across all of that path's writes.
   * Honest ceiling: a write with NO tracked reads before it records `[]` —
   * "depended on no tracked reads" is information, not absence.
   */
  readKeys?: string[];
  /** Numeric rule for the final surviving set. No result or attempt log is duplicated here. */
  derivation?: Derivation;
  /** Up to 32 most-recent distinct delivered canonical call IDs, oldest retained to newest.
   * A conservative may-have-used window, not proof of semantic use or complete ancestry.
   * Whole IDs are retained; membership is bounded, arbitrary identity bytes are not.
   * Separate from state paths. Absent when empty or writeProvenance is off. */
  readAttempts?: readonly string[];
  /** Cumulative window evictions since discard, not distinct missing ancestors. Zero is omitted.
   * Saturates at Number.MAX_SAFE_INTEGER (at least that many); positive means incomplete.
   * Paired with this write's retained window. Absence on legacy rows means no cap recorded. */
  readAttemptsOmitted?: number;
  /**
   * - `'set'`    — hard overwrite; `overwrite[path]` holds the full final value.
   * - `'merge'`  — deep union merge; `updates[path]` holds the accumulated delta.
   * - `'append'` — (#13c-B, produced only under {@link CommitValuesMode}
   *   `'delta'`) the path's final value is its base value plus a tail of new
   *   trailing elements; `overwrite[path]` holds ONLY the tail. Replay
   *   reconstructs by concatenation. NOT idempotent — delta-mode bundles
   *   carry exactly one trace entry per surviving path.
   * - `'delete'` — (#13c-B, produced only under `'delta'`; absorbs backlog
   *   B8) the key was explicitly removed via `deleteValue()`. Replay removes
   *   the key. `overwrite[path]` still ENUMERATES the path (value
   *   `undefined`) so key-set consumers keep seeing the changed key.
   *
   * `overwrite` values are therefore VERB-QUALIFIED: consumers that read
   * `bundle.overwrite[key]` as "the full value written" must use
   * `commitValueAt(commitLog, idx, key)` (from `foottrace`) when the
   * log may contain delta-mode bundles.
   */
  verb: 'set' | 'merge' | 'append' | 'delete';
  /**
   * Present (`true`) only on a `set` row that the WRITER made out of writes that only ADDED to the
   * path. The step merged into the path or wrote paths inside it, and the row holds the whole value
   * because compact rows could not: the `'delta'` encoding does it when rows of one commit overlap,
   * and either encoding does it for rows that would not fold back to what the step read. The value is
   * what the path held in the step's VIEW (the state it pinned at its first touch) with the step's
   * own writes folded in.
   *
   * WHY IT IS SAID. The row says `set`, and a `set` replaces: a reader that takes it at its word ends
   * its walk here, and the steps whose writes are still in the value are left out with no note. The
   * writer is the only one who knows the value was built on what was there, so it says so, and the
   * commit counts as having READ this path from its view: a reader follows that read like any other
   * (`memory/builtOn.ts · readFromView`), dated by the moment the view was pinned
   * (`CommitBundle.viewAt` of the commit that carries the row).
   *
   * ABSENT on a `set` the step made itself (it set or deleted the path, or a container around it),
   * so such a row keeps its bytes. Never on another verb: a `merge`, an `append` and a row inside a
   * key say by themselves that they added.
   */
  builtOnView?: true;
}

/**
 * RFC-003 D2 — read paths that BYPASS read tracking:
 * - `'args'`   — the stage called `getArgs()` / `$getArgs()` with non-empty
 *   run input (frozen, untracked by design)
 * - `'env'`    — the stage called `getEnv()` / `$getEnv()` with a non-empty
 *   execution environment (frozen, untracked by design)
 * - `'silent'` — the stage performed a silent read (`getValueSilent` /
 *   `getValueDirect`) of a key it never tracked-read in the same stage.
 *   Silent reads SHADOWED by a tracked read of the same key in the same
 *   stage (TypedScope array-proxy internals, `$batchArray`) are NOT
 *   flagged — their read→write edge is already captured.
 */
export type UntrackedSource = 'args' | 'env' | 'silent';

/**
 * Final set whose result matched the frame's pinned value. A plain assignment
 * carries only a path and an empty prefix. It supersedes any earlier explanation
 * without asserting any dependency. A comparison retains its own result and rule.
 */
export interface UnchangedSet {
  readonly path: string;
  readonly readKeys: readonly string[];
  readonly result?: boolean | null;
  readonly derivation?: Derivation;
}

/**
 * One entry of the record: which step it was, and what it changed.
 *
 * The atomic bundle produced by TransactionBuffer.commit().
 */
export interface CommitBundle {
  /** Its position in the record, from 0 (set by `EventLog.record`). */
  idx?: number;
  /** The name of the step, for people. */
  stage: string;
  /** The id of the step, the same each time it runs (matches the node id of the spec). */
  stageId: string;
  /** The id of this one run of the step, such as `load#4`. Format: [subflowPath/]stageId#executionIndex */
  runtimeStageId: string;
  /** Each change in its order: which value, how, and what the step had read before it, when that was kept. */
  trace: TraceEntry[];
  /**
   * The writes that changed nothing, when the writer kept them.
   *
   * Opt-in evidence beside the change rows. An empty list covers a commit
   * without equal assignments. Null withholds unsafe or incomplete evidence.
   * Absence gives no coverage. Replay and change queries use only the trace.
   */
  unchangedSets?: readonly UnchangedSet[] | null;
  /** The paths of the values that are hidden. The entry holds `REDACTED` in their place. */
  redactedPaths: string[];
  /** The values that were set, each with its new value. With `commitValues: 'delta'`, only the new items of a list that grew. */
  overwrite: MemoryPatch;
  /** What was merged into a value, in place of setting it. */
  updates: MemoryPatch;
  /**
   * What the step used that leaves no read in the record, as its writer marked it: its input, its environment, or a read
   * without a note.
   *
   * RFC-003 D2 honesty markers — untracked read paths this stage consumed
   * (see {@link UntrackedSource}). ABSENT when the stage used none, so
   * charts that never touch those paths keep byte-identical commit logs.
   * Causal-slice consumers (`causalChain`/`formatCausalChain`) surface this
   * as "slice may be incomplete here". Residual limitation (by design):
   * values smuggled through JS closures are undetectable.
   */
  untrackedSources?: ReadonlyArray<UntrackedSource>;
  /**
   * The names of what the step took from outside, such as a call to a service.
   *
   * Public outside-input evidence stamped on the execution's first bundle.
   */
  outsideInputs?: OutsideInputs;
  /**
   * The tags of the step. `tagStops()` looks for them.
   *
   * Declared tags (9.21.0) — the names the author put on this stage at build
   * time (`FlowChartBuilder.tag` / `options.tags`), stamped here by the
   * traverser so a stored recording carries its own milestones without a
   * consumer's id conventions. ABSENT when the stage declares none, so an
   * untagged chart's log is byte-identical to 9.20.0 (the law
   * `untrackedSources` keeps). Recorded on the FIRST bundle of each execution
   * of the stage — the stage's own bundle, the one without a `phase` — so
   * retry attempts stamp it once, a continuation (a fork child's `'repeat'`,
   * a mount's `'exit'` after its merge-back) carries none, and a mount whose
   * exit is its only bundle (no `outputMapper`) carries them on that bundle. Free strings: footprintjs assigns
   * them no meaning; `tagStops` (foottrace) keeps a stop when any of
   * them matches.
   */
  tags?: readonly string[];
  /**
   * Only on a second entry of the same step: why there is one.
   *
   * Which CONTINUATION of a stage's execution this bundle is (9.39.0) —
   * stamped by the WRITER. THE LAW: the FIRST bundle per `runtimeStageId` is
   * the stage's own and carries NO `phase`; only a bundle after it can:
   *
   * - `'exit'` — a subflow mount's exit commit (`SubflowExecutor`) after its
   *   merge-back bundle (`outputMapper`). A mount without a merge-back (a lazy
   *   mount, every `parallelForEach` branch, any mount with no mapper) has
   *   its exit as its ONLY bundle — its own, so no `phase`; the execution
   *   tree names it a mount.
   * - `'repeat'` — the fan-out's settle commit of a fork child's frame
   *   (`ChildrenExecutor`), after the child's own bundle.
   *
   * A reader groups a stage's bundles by `runtimeStageId` and reads this
   * field to know what each continuation is; it never infers it from the
   * log's shape. A log written before 9.39.0 carries no `phase` anywhere —
   * see `inferLegacyPhases` (foottrace) for how it is still read.
   */
  phase?: CommitPhase;
  /**
   * The reads of this step saw the state after so many entries, or a later one. Only for a step that ran beside others.
   *
   * How many commits the log held at the EARLIEST moment one of this step's reads saw — stamped by
   * the writer (`RecordFrame`). A read answered from the view the step pinned saw the moment the view
   * was pinned; a read of live state saw the moment it was made. ABSENT when the step read nothing,
   * or when nothing was committed between that moment and this commit: then the step saw every
   * commit before its own, which is every step of a run whose steps go one after another, so such a
   * log keeps its bytes.
   *
   * PRESENT means other steps committed while this one ran, and it DATES THE STEP'S READS: what the
   * step read is state as it stood at `beganAt`, not as it stood at this commit, unless
   * {@link sawUntil} says it looked again later. A reader must never date such a read at the step's
   * own commit: a sibling that committed first would be named as its source although the read
   * happened earlier (`readWindow.ts · readSourcesOf`, the one rule).
   *
   * A log written before this field existed carries it nowhere; for such a log a read is dated at
   * the step's first commit, as before.
   */
  beganAt?: number;
  /**
   * The latest state that a read of this step saw: the one after so many entries. Only when it is later than `beganAt`.
   *
   * How many commits the log held at the LATEST moment one of this step's reads saw. Present only
   * together with `beganAt` and only when greater: a read of the step saw state as it stood after
   * another step had committed. Commits `beganAt` to `sawUntil - 1` are the step's READ WINDOW: the
   * ones such a read may have seen and the earliest did not. The record keeps which keys a step
   * read, not when it read each, so a read of a key saw the last write before `beganAt` or one of
   * the writes of that key in the window.
   *
   * ABSENT with `beganAt` present: every read of the step saw state as it stood at `beganAt`.
   */
  sawUntil?: number;
  /**
   * How many entries the record had when this step took its view of the state. Only for a step that ran beside
   * others.
   *
   * How many commits the log held when the step's VIEW of state was pinned — stamped by the writer
   * (`RecordFrame`) on a bundle that holds a `set` row it built on that view
   * (`TraceEntry.builtOnView`), and only when another step committed between that moment and this
   * commit. It DATES THOSE ROWS: what such a row holds of its path is state as it stood at `viewAt`,
   * with the step's own writes folded in. ABSENT on a bundle with such a row: nothing was committed
   * since the view was pinned, so the view was the state just before this commit. Never on a bundle
   * without such a row.
   *
   * WHY A STAMP OF ITS OWN, beside `beganAt` / `sawUntil`. Those two date the READS of the step's
   * code, and they sit on its first bundle. The view is pinned by the frame's first touch of state,
   * which may be a write, and every commit of a step has a view of its own. The first form of this
   * field folded the pin into the read window. Two things went wrong: a read the step made later was
   * dated as if it could have seen older writes (a certain source became a possible one), and a
   * row's own source was only "possible" whenever the step had looked at state twice. Said on its
   * own, a row has one exact source and the stamps of the reads are what they were. (Found by the
   * second reader of this change.)
   */
  viewAt?: number;
}

/** The continuation a bundle records — see {@link CommitBundle.phase}. */
export type CommitPhase = 'exit' | 'repeat';

/**
 * Per-write read-provenance policy (#P1) — the fourth dial of the
 * readTracking/writeTracking/commitValues family, same 6-site propagation
 * pattern (executor option → ExecutionRuntime.use* → root StageContext →
 * createNext/createChild inheritance → SubflowExecutor duck-push).
 *
 * - `'off'` (default) — zero cost, byte-identical commit logs.
 * - `'reads-prefix'` — every committed {@link TraceEntry} carries
 *   `readKeys`: the keys tracked-read BEFORE that write (temporal-prefix
 *   attribution). Cost: one Set-to-array copy per write. Consumed by
 *   `causalChain`'s `edgeAttribution: 'per-write'` and the slice layer.
 *   Delivered call-answer sources use a separate optional bounded `readAttempts` window
 *   and cumulative `readAttemptsOmitted` eviction count;
 *   the producer records delivery, never transport settlement or semantic use.
 */
export type WriteProvenanceMode = 'off' | 'reads-prefix';

/**
 * Policy for how commit-bundle VALUES are encoded into the commit log
 * (#13c-B) — completes the `readTracking`/`writeTracking` dial family.
 * Unlike those two (which gate lossy snapshot bookkeeping), this dial is
 * **lossless in both modes** — it changes the commit log's *encoding*,
 * never its *information*; any step's full state stays exactly
 * reconstructable by replay.
 *
 * - `'full'` (default) — every surviving `set` path stores the full final
 *   value, one trace entry per operation. Byte-identical to the historical
 *   behavior.
 * - `'delta'` — two changes, both replay-covered by `applySmartMerge`:
 *   1. **`append` detection**: when a path's net change is "the base array
 *      plus new trailing elements" (strict prefix), the bundle records ONLY
 *      the tail under a `verb: 'append'` trace entry — the growing-history
 *      commit log becomes linear in tail size instead of O(N²) retained.
 *      A real `verb: 'delete'` entry replaces the `set: undefined` flattening
 *      for `deleteValue()` (closes the documented MemoryPatch limitation).
 *   2. **One trace entry per surviving path** (append is not idempotent on
 *      replay): the verb is resolved from the path's base→final relationship
 *      and op mix; entries are ordered by each path's LAST touch.
 *
 * Honest cost note: append detection is NEW wall work — an O(|base|)
 * structural prefix compare per array-set path per commit (today's
 * `deepEqual` fast-fails on length in O(1) for a grown array). On a hit the
 * commit gets cheaper in both wall and heap (the O(|final|) clone shrinks to
 * O(|tail|)); on a miss it pays compare + full clone. `'full'` pays zero —
 * the detection branch is mode-gated.
 *
 * Set via `new FlowChartExecutor(chart, { commitValues })` or
 * `executor.setCommitValues(mode)` (before `run()`). The active mode is
 * surfaced as the snapshot discriminant `RuntimeSnapshot.commitValues`.
 */
export type CommitValuesMode = 'full' | 'delta';

// ── The execution tree, as the record's readers read it ────────────────────

/**
 * The execution tree as the record's readers read it (C6): the fields a reader touches and
 * nothing else. `commitStops` (and so `tagStops` and every strategy built on it) reads the mount
 * marker (`subflowId`) and the first stage's `id`; `keysReadFromExecutionTree` reads the keys of
 * `stageReads` and the names in `undefinedReadKeys`; both key on `runtimeStageId`.
 *
 * Two forms, both read by every reader. The LIST form (footprintjs 12): a tree is an
 * {@link ExecutionChain}, the stages in the order they ran, and a fork's children are `branches`,
 * one chain each, so a tree is only as deep as its forks nest, never as long as the run. The
 * LINKED form (footprintjs 11 and older, and stored recordings): a node, each stage holding the
 * next in `next` and a fork's children in `children`, one level deeper per stage.
 *
 * A structural type the record owns, so the readers name nothing of the engine. The engine's
 * `StageSnapshot` (`getSnapshot().executionTree`) is one — a supertype of it, so every caller
 * that hands a snapshot's tree over compiles unchanged — and so is a stored recording's parsed
 * JSON with these fields. Every field is optional: a reader that finds one absent reads on.
 *
 * @example
 * ```typescript
 * import { type ExecutionChain, keysReadFromExecutionTree } from 'foottrace';
 *
 * const tree: ExecutionChain = [
 *   { runtimeStageId: 'seed#0' },
 *   { runtimeStageId: 'decide#1', stageReads: { creditTier: 'A' } },
 * ];
 * keysReadFromExecutionTree(tree).lookup('decide#1'); // ['creditTier']
 * ```
 */
export interface ExecutionTree {
  /** Optional recorded business attention; absence does not assert health. */
  readonly attention?: readonly Attention[];
  /** The stage's id (prefixed inside a subflow). `commitStops` reads the root's to place a subflow's seed. */
  readonly id?: string;
  /** `[subflowPath/]stageId#executionIndex` — what a reader keys on. A node without one is not a stage. */
  readonly runtimeStageId?: string;
  /** Present on a subflow mount: the stop there says `kind: 'mount'`. */
  readonly subflowId?: string;
  /** What the stage tracked-read, by key. Only the KEYS are read: a `'summary'` marker serves as well as a value. */
  readonly stageReads?: Readonly<Record<string, unknown>>;
  /** Tracked reads with an undefined value, whose entries JSON drops from `stageReads`. */
  readonly undefinedReadKeys?: readonly string[];
  /** List form: the chains that ran as this stage's children, one per branch (a fork's branches). */
  readonly branches?: readonly ExecutionChain[];
  /** Linked form only: the stage that ran next. */
  readonly next?: ExecutionTree;
  /** Linked form only: the stages that ran as this one's children, each the head of its own `next` links. */
  readonly children?: readonly ExecutionTree[];
}

/** The list form of an execution tree: stages in the order they ran (see {@link ExecutionTree}). */
export type ExecutionChain = readonly ExecutionTree[];
