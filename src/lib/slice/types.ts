/**
 * slice/types.ts — data shapes of the variable-first slicing layer.
 *
 * WHY THIS LIBRARY EXISTS (context for future readers, human or LLM):
 * `causalChain()` (memory/backtrack.ts) answers "what influenced this STEP?"
 * — its address space is runtimeStageIds. But every triage consumer starts
 * from a VARIABLE: a human clicks the key `creditTier` in a UI; an LLM tool
 * call asks "where did history[7] come from?". This library is the address
 * translation layer: variable in → slice out. It deliberately adds NO new
 * capture and NO new graph algorithm — it composes the commit-log primitives
 * (findLastWriter / causalChain / the per-key verb fold) so every surface
 * (UI panel, LLM tool, offline autopsy agent) asks the question the same way
 * and gets the same, honestly-labeled answer.
 *
 * Both directions live here: BACKWARD ("why is `key` what it is" —
 * {@link VariableSlice}) and FORWARD ("who read it, and what did it feed" —
 * {@link ForwardSlice}, {@link KeyTimeline}). Same anchor idiom, same
 * `KeysReadSource` strategies, same honesty vocabulary.
 *
 * DAG position: memory ← slice. This module may import ONLY from memory/.
 * Recorders, engine, and runner must never be imported here — that is what
 * keeps it a tiny, separately-evolvable library (see README.md).
 */

import type { CausalNode, KeysReadLookup } from '../memory/backtrack.js';
import type { AbsentReads } from '../memory/backtrackTypes.js';
import type { ValueBasis } from '../memory/commitLogUtils.js';
import type { RegisteredCode } from '../memory/honesty.js';
import type { SourceOverlap } from '../memory/parentEdges.js';
import type { CommitBundle, TraceEntry, UntrackedSource } from '../memory/types.js';
import type { OutsideInputAdmission } from '../evidence/outsideInputs.js';

// ── Keys ───────────────────────────────────────────────────────────────────

/**
 * A state key as consumers know it: either the plain top-level key string, or
 * a path array for nested keys (`['customer', 'address']`). Path arrays are
 * normalised internally — the engine's path delimiter never appears in this
 * public contract.
 */
export type { StateKey } from '../record-paths/codec.js';

// ── KeysRead sourcing (strategy interface) ─────────────────────────────────

/**
 * STRATEGY INTERFACE: where per-stage read keys come from. THE canonical
 * strategy list lives here (implementations in keysReadSources.ts):
 *
 * Reads are deliberately NOT in the commit log (CommitBundle carries only the
 * `untrackedSources` honesty flags), so a slice needs a reads provider. There
 * are several legitimate providers with different trade-offs, and new ones
 * will appear — hence an interface rather than a hardcoded path:
 *
 * - `keysReadFromExecutionTree` — post-hoc, ZERO setup: reads live in the
 *   snapshot's `StageSnapshot.stageReads` whenever `readTracking` ≠ 'off'
 *   (default 'full'; 'summary' still keeps the keys). Use when you have a
 *   finished run's snapshot.
 * - `keysReadFromMap` — a prebuilt Map/object, e.g. collected live from
 *   `ScopeRecorder.onRead` events or deserialized from a stored trace.
 * - a bare `KeysReadLookup` function — anything else (e.g. QualityRecorder:
 *   `(id) => rec.getByKey(id)?.keysRead ?? []`). Wrapped as kind 'custom-fn'.
 *
 * `kind` is a debugging/honesty breadcrumb: `VariableSlice.keysReadKind`
 * records which strategy produced the slice, so a surprising slice can be
 * traced back to its reads provider.
 */
export interface KeysReadSource {
  /** Discriminator surfaced on {@link VariableSlice.keysReadKind}. */
  readonly kind: string;
  /** The lookup `causalChain` will call per visited node. */
  readonly lookup: KeysReadLookup;
  /**
   * OPTIONAL honesty telemetry a strategy can compute while it builds:
   * how many execution steps it saw, and how many actually had read entries.
   * `stepsWithReads === 0` over a multi-step run is the machine-detectable
   * signature of `readTracking: 'off'` — WITHOUT this, a reads-less slice is
   * indistinguishable from "genuinely no upstream dependencies", which is a
   * lie a triage tool must never tell. Copied onto
   * {@link VariableSlice.readsCoverage}.
   */
  readonly coverage?: ReadsCoverage;
}

/** See {@link KeysReadSource.coverage}. */
export interface ReadsCoverage {
  /** Execution steps the strategy saw (nodes with a runtimeStageId). */
  readonly steps: number;
  /** Of those, steps that had at least one recorded read key. */
  readonly stepsWithReads: number;
}

// ── Variable slice ─────────────────────────────────────────────────────────

/**
 * Why a slice could not be produced. Honest absence is a first-class result:
 * - 'log-gap' means a skipped step prevents a reliable answer.
 * - `'empty-log'`     — there are no commits at all (run never executed, or
 *   snapshot came from elsewhere).
 * - `'never-written'` — no commit in range wrote `key`: none wrote it whole,
 *   none wrote a path inside it, none changed it by writing a container around
 *   it (the writer rule, `memory/keyPaths.ts` — since 9.33.0 a subflow seed or
 *   an outputMapper merge-back of `cfg␟b` IS a write of `cfg`). The value (if
 *   any) came from the run's INITIAL state, run `input` (frozen args channel),
 *   or a closure — none of which the commit log can see. Same blind spot as
 *   `findLastWriter`.
 *
 * Each member is registered, with the one sentence that says what it means,
 * in `memory/honesty.ts · HONESTY_CODES` (served on `foottrace`); the
 * union declares its members through `RegisteredCode`, so a member the
 * registry does not hold does not compile.
 */
export type MissingSliceReason = RegisteredCode<'empty-log' | 'never-written' | 'log-gap'>;

/**
 * The result of a variable-first backward slice: "why is `key` what it is?".
 *
 * Anchoring rule: the slice is rooted at the LAST writer of `key` (before
 * `before`, when given) — the commit that made the value what it currently
 * is. Everything upstream of that writer is reached through the causal DAG.
 *
 * SERIALIZATION WARNING: `root` is an in-memory DAG — nodes appear in BOTH
 * `parents` and `parentEdges[].parent`, and shared ancestors (diamonds) are
 * the same object reached through many paths. `JSON.stringify(slice)`
 * duplicates every shared subtree per path and explodes combinatorially.
 * Never stringify it: use `sliceToJSON()` (flat, id-referenced, linear) for
 * wire transfer or `formatSlice()` (bounded string) for LLM tools.
 */
export interface VariableSlice {
  /** The state key that was asked about (normalised string form). */
  key: string;
  /**
   * Exclusive commit-array-index upper bound the writer search was anchored
   * at ("as it stood before this idx"). Undefined = the whole log (current
   * value).
   */
  before?: number;
  /**
   * The commit that last wrote `key` — the slice anchor. Absent when missing.
   * Under the writer rule (9.33.0) it may have written only a path INSIDE the
   * key (a subflow seed, an outputMapper merge-back): it then made part of the
   * value, and earlier writers may account for the rest. An outputMapper's
   * merge-back bundle is the MOUNT's commit and carries the mount's
   * runtimeStageId. Only a recording made through 9.33.0 names the stage
   * before the mount (or the branching decider) there; a reader answers with
   * the names the recording holds (slice/README.md, "Who a merge-back names").
   */
  writer?: CommitBundle;
  /**
   * The backward causal DAG rooted at the writer (same `CausalNode` shape as
   * `causalChain` — parentEdges carry keyed data/control edges, honesty via
   * `incompleteSources`/`truncated`). Absent when missing. See the
   * serialization warning on this interface before stringifying.
   */
  root?: CausalNode;
  /** Present ONLY when `root` is absent — why there is no slice. */
  missing?: MissingSliceReason;
  /**
   * F4b (9.33.0) — what the anchor rests on, when it is not an exact write: a `'nested-rows'` note when
   * the writer reached the key only through rows inside it; a `'redacted'` note when the value it explains
   * holds (or lost the key under) the log's placeholder; a `'from-initial-state'` note when no `set` /
   * `delete` of the key or around it is in range, so the value rests on the pre-run state the log cannot
   * see (the codes of `commitValueAtWithBasis` at the slice's point). ABSENT when there is nothing to say, so a
   * slice anchored at a write on or around the key keeps its 9.32.0 shape. Each causal edge says the
   * same per link (`CausalEdge.basis`).
   */
  notes?: HonestyNote[];
  /** Which {@link KeysReadSource} strategy resolved reads (honesty/debug). */
  keysReadKind: string;
  /**
   * Honesty telemetry copied from the strategy when it provides one — see
   * {@link KeysReadSource.coverage}. A root with no parents AND
   * `stepsWithReads === 0` means "reads were not recorded", NOT "no
   * dependencies"; triage tools must say so.
   */
  readsCoverage?: ReadsCoverage;
}

// ── Forward slice (the forward half: "what did this value FEED?") ─────────

/**
 * How a `fed` edge was attributed — the honesty axis of the FORWARD walk,
 * the mirror of {@link AttributionBasis} for the backward one. The first two
 * words are deliberately `causalChain`'s `edgeAttribution` values, because
 * they name the same two mechanisms:
 *
 * - `'per-write'` — EXACT. The child's write carries per-write read
 *   provenance (`TraceEntry.readKeys`, recorded under the executor's
 *   `writeProvenance: 'reads-prefix'` dial) and this key is IN it: the value
 *   was read before that write, so it could feed it. The same provenance
 *   also EXCLUDES exactly: a write whose `readKeys` omit this key gets no
 *   edge at all.
 * - `'stage'` — CONSERVATIVE. The child's write carries no `readKeys` (the
 *   dial was off, or the log is mixed), so all that is known is stage-level
 *   co-occurrence: the stage read this key and wrote that one, in some order
 *   this log cannot see. A sound over-approximation — the edge may not be
 *   real. Never presented as exact: every conservative edge is stamped here
 *   AND summarised once on the slice as a `'conservative-fed-edges'`
 *   {@link HonestyNote}.
 * - `'built-on-view'` — EXACT, and no read by the step is behind it. The
 *   child is a `set` row the WRITER built on its step's view
 *   (`TraceEntry.builtOnView`): the row holds what the view held of this
 *   key, so the value is in it. WHY ITS OWN WORD: `'per-write'` promises a
 *   recorded read before the write, and here the step's code read nothing.
 *   A reader that shows "who read this key" must be able to tell the two
 *   apart (`ForwardRead.builtOnView` marks the read the same way).
 *
 * Each member is registered, with the one sentence that says what it means,
 * in `memory/honesty.ts · HONESTY_CODES` (served on `foottrace`); the
 * union declares its members through `RegisteredCode`, so a member the
 * registry does not hold does not compile.
 */
export type FedBasis = RegisteredCode<'per-write' | 'stage' | 'built-on-view'>;

/**
 * The code of a {@link HonestyNote} — a machine-readable honesty statement about a forward query's
 * answer. A consumer BRANCHES on `code`; `detail` is the sentence to show.
 *
 * What each code means is registered ONCE, with the other honesty signals, in
 * `memory/honesty.ts · HONESTY_CODES` (served as `HONESTY_CODES` on `foottrace`); this
 * union declares its members through `RegisteredCode`, so a code the registry does not hold does
 * not compile.
 */
export type HonestyNoteCode = RegisteredCode<
  | 'conservative-fed-edges'
  | 'concurrent-write'
  | 'nested-rows'
  | 'partial-write'
  | 'pre-run-origin'
  | 'reads-not-recorded'
  | 'unknown-key'
  | 'truncated'
  | 'redacted'
  | 'from-initial-state'
  | 'pre-run-view'
  | 'view-not-placed'
>;

/** One honesty statement — see {@link HonestyNoteCode}. */
export interface HonestyNote {
  code: HonestyNoteCode;
  /** One human/LLM-readable sentence. Rendered by the formatters as `⚠ …`. */
  detail: string;
}

/**
 * ONE recorded read of a key inside a value's live range: which execution
 * step read it, and where that step sits in the commit log. Both join keys
 * are carried (`runtimeStageId` for recorders/UIs, `commitIdx` for the log).
 */
export interface ForwardRead {
  runtimeStageId: string;
  stageId: string;
  stageName: string;
  /** Commit ARRAY position of the READING stage's own commit bundle. */
  commitIdx: number;
  /**
   * Present when the key was written inside the reading step's window (`CommitBundle.beganAt` /
   * `sawUntil`: steps side by side, and the step looked at state again after a sibling committed; or
   * an array that does not show where that window sits, so that a write which could lie in it is
   * taken to). The
   * step may have read this value or another one written in that time, so it is a possible reader of
   * this value, not a certain one (`memory/readWindow.ts`):
   *   - `'replaced-while-running'`: this value is the one the key held when the step began;
   *   - `'written-while-running'`: this value was written inside the step's window.
   * A commit that holds the value through its view alone (`builtOnView`) is only a possible reader
   * for another reason, with a word of its own:
   *   - `'view-not-placed'`: the array does not show where that view sits, so this value is one of
   *     those it could have held (`memory/builtOn.ts · ViewOverlap`).
   * Absent on a certain read, which is every read of a step with no window, and every row built on
   * a view in a log as its writer wrote it.
   */
  overlap?: SourceOverlap;
  /**
   * Present (`true`) when no read by the step's code is behind this entry AT THIS COMMIT: the commit
   * holds a `set` row the WRITER built on the step's view (`TraceEntry.builtOnView`), and that row
   * holds this value. The value went on into that row and into nothing else the commit wrote (the fed
   * edge to it says `basis: 'built-on-view'`). Absent where the step's code read this value at this
   * commit, also when the commit holds such a row too.
   *
   * It speaks of the COMMIT, not of the step: a step's own reads belong to its first commit, so a
   * later commit of a step whose code did read the key is listed with this mark when its row holds
   * the value. WHY SAID: a list of "who read this key" that counts this entry names a read no code
   * made.
   */
  builtOnView?: true;
}

/**
 * A `fed` edge: the parent node's value was live and read by a stage, and
 * that same stage wrote `child`. The reader IS the child's writer — that is
 * why the edge carries no separate "via" step.
 */
export interface ForwardEdge {
  child: ForwardNode;
  /**
   * Exact (`'per-write'`, `'built-on-view'`) or conservative (`'stage'`) — see {@link FedBasis}.
   */
  basis: FedBasis;
}

/**
 * ONE LIFE of one key's value — the forward mirror of {@link CausalNode}.
 *
 * A value's life starts at a write and ends at the key's NEXT write
 * (`nextWriteIdx`). Reads inside that window saw THIS value; the writes
 * those readers made are this value's `fedEdges`.
 *
 * SERIALIZATION WARNING (same as {@link VariableSlice}): `fedEdges` form an
 * in-memory DAG with SHARED nodes — two different values read by one stage
 * feed the same child write. `JSON.stringify` re-serializes shared subtrees
 * per path. Use `forwardSliceToJSON()` / `formatForwardSlice()`.
 */
export interface ForwardNode extends OutsideInputAdmission {
  /** The state key whose value this is (normalised string form). */
  key: string;
  /**
   * - `'write'` — a commit in this log started this life.
   * - `'pre-run'` — the value was already there before the log's first write
   *   of the key (initial state / frozen `input` / a closure). The
   *   identity/verb fields below are ABSENT: the commit log genuinely does
   *   not know who put it there.
   */
  origin: 'write' | 'pre-run';
  /** Execution step that wrote it. Absent for a `'pre-run'` origin. */
  runtimeStageId?: string;
  /** Stable stage identifier of the writer. Absent for `'pre-run'`. */
  stageId?: string;
  /** Human-readable stage name of the writer. Absent for `'pre-run'`. */
  stageName?: string;
  /** Commit ARRAY position of the write. Absent for `'pre-run'`. */
  commitIdx?: number;
  /** The trace verb of that write. Absent for `'pre-run'`. */
  verb?: TraceEntry['verb'];
  /**
   * Commit ARRAY position of the key's NEXT write — where this value's life
   * ends. Absent = still live at the end of the log. Reads AT this index
   * still belong to THIS life: reads fire before their stage's commit.
   */
  nextWriteIdx?: number;
  /** BFS depth from the anchor (0 = the anchor value). */
  depth: number;
  /** Recorded reads of `key` inside this life, in commit order. */
  reads: ForwardRead[];
  /** What this value fed — one edge per downstream write. */
  fedEdges: ForwardEdge[];
  /**
   * Honesty marker copied from the writer's `CommitBundle.untrackedSources`
   * — identical meaning to {@link CausalNode.incompleteSources}.
   */
  incompleteSources?: ReadonlyArray<UntrackedSource>;
  /**
   * Set on the ROOT only, and only when a budget actually cut the walk. Carries
   * no code: what it means is registered as `'truncated'` in `HONESTY_CODES`.
   */
  truncated?: { byDepth: boolean; byNodes: boolean };
}

/**
 * The result of a forward slice: "who READ this value, and what did it
 * FEED?" — the mirror of {@link VariableSlice}.
 *
 * Anchoring rule is the backward one, unchanged: the LAST write of `key`
 * (before `before`, when given). What differs is the direction of the walk —
 * `before` bounds the ANCHOR search only; the walk then runs forward past it,
 * because "what did the value at step 12 go on to feed?" is the question.
 *
 * ABSENCE, split by what the recording affords (a typo must never read as
 * "this variable has no history"):
 * - `'empty-log'` — nothing executed.
 * - `'never-written'` — no write (the writer rule) AND no recorded read on,
 *   inside or around the key, in a log
 *   that DOES carry recorded reads. The log can see readers and this key has
 *   none, so "no history" is a finding, not a blind spot: no root node, and
 *   an `'unknown-key'` {@link HonestyNote} names the keys the log does know.
 * - otherwise a key with no write still gets a `'pre-run'` origin life —
 *   the value came from initial state / `input` / a closure and stages read
 *   it. When the log carries NO recorded reads at all, that pre-run node is
 *   the only honest answer and always ships the `'reads-not-recorded'` note:
 *   a typo and an unread seeded key are genuinely indistinguishable then.
 */
export interface ForwardSlice {
  /** The state key that was asked about (normalised string form). */
  key: string;
  /** Exclusive commit-array-index bound the ANCHOR search used. */
  before?: number;
  /** The commit that wrote the anchor value. Absent for a pre-run origin. */
  writer?: CommitBundle;
  /** The forward DAG rooted at the anchor value. Absent when `missing`. */
  root?: ForwardNode;
  /** Present ONLY when `root` is absent — see {@link MissingSliceReason}. */
  missing?: MissingSliceReason;
  /** Which {@link KeysReadSource} strategy resolved reads (honesty/debug). */
  keysReadKind: string;
  /** Honesty telemetry from the strategy — see {@link KeysReadSource.coverage}. */
  readsCoverage?: ReadsCoverage;
  /** Always present (possibly empty) — see {@link HonestyNote}. */
  notes: HonestyNote[];
}

/** One moment in a key's life: a write, or a recorded read. */
export interface KeyMoment {
  kind: 'write' | 'read';
  /**
   * Commit ARRAY position — for a `'write'` its own commit, for a `'read'`
   * the READING stage's commit. With `runtimeStageId` these are the two
   * universal join keys (to the commit log, and to recorders/UIs).
   */
  commitIdx: number;
  runtimeStageId: string;
  stageId: string;
  stageName: string;
  /** `'write'` moments only: the trace verb of the write. */
  verb?: TraceEntry['verb'];
  /**
   * `'read'` moments only: the `commitIdx` of the write whose live range
   * this read sits in — which value it saw. ABSENT when the read precedes
   * every write of the key (pre-run origin: initial state / `input` /
   * closure). For a step whose read window holds writes of the key it is the
   * last write BEFORE the step began, and {@link orWriteIdxs} lists the rest.
   */
  fromWriteIdx?: number;
  /**
   * `'read'` moments only, and only for a step whose read window holds
   * writes of the key (`CommitBundle.beganAt` / `sawUntil`): the `commitIdx`
   * of each of them, ascending. The read saw the value of `fromWriteIdx` (or
   * the value from before the run when that is absent) or of one of these;
   * the record does not say which (`memory/readWindow.ts`).
   */
  orWriteIdxs?: number[];
  /**
   * `'write'` moments only, and only when the write did not replace the
   * value (it merged into it, appended to it, or wrote a path inside it):
   * the `commitIdx` of the write it was folded onto, which is the write
   * moment just before it in this timeline, whichever step made it (an
   * earlier commit of the same step included; `memory/builtOn.ts`). A read
   * that saw this write also saw that one, and so on back to a write that
   * carries none of the links (this field, `builtOnPreRun`,
   * `builtOnViewIdx`, `builtOnViewPreRun`): that one replaced the value and
   * holds nothing older.
   * One number per write: follow it from the write a read names
   * (`fromWriteIdx`, `orWriteIdxs`).
   */
  builtOnWriteIdx?: number;
  /**
   * `'write'` moments only: the write did not replace the value and no
   * commit before it wrote the key, so it was folded onto what the key held
   * before the run, which the log cannot see. The timeline then carries a
   * `'from-initial-state'` note that names the commit. It speaks of the FOLD
   * only: a row the writer built on a view that held no write says so in
   * `builtOnViewPreRun`.
   */
  builtOnPreRun?: true;
  /**
   * `'write'` moments only, and only for a commit with a `set` row the
   * WRITER built on its step's view (`TraceEntry.builtOnView`): the
   * `commitIdx` of the write that view held, the last write of the key
   * before the moment the view was pinned (`CommitBundle.viewAt`). What the
   * row holds of the key is that write's value with the step's own writes
   * folded in, so a read that saw this write also saw that one. Absent when
   * no commit before the view wrote the key (`builtOnViewPreRun` says so).
   *
   * It is a link of its own beside `builtOnWriteIdx`, and the two can name
   * different writes: a commit with such a row INSIDE the key was folded
   * onto the write just before it, and its row was built on a view that may
   * have been pinned before that write. Follow both.
   */
  builtOnViewIdx?: number;
  /**
   * `'write'` moments only, for a commit with such a row: no commit before
   * the moment its view was pinned wrote the key, so what the row holds of
   * the key was built on the value from before the run (or on nothing),
   * which the log cannot see. The timeline then carries a `'pre-run-view'`
   * note that names the commit. WHY NOT `builtOnPreRun` and its
   * `'from-initial-state'` note: those say the commit was FOLDED onto the
   * pre-run value, with no write of the whole value before it, so that the
   * value there may be partial. A marked `set` of the key is folded onto
   * nothing (it replaced whatever a sibling had committed) and holds the
   * whole value, and a marked row inside the key can be folded onto a
   * commit while its view held none. The two say different things and can
   * both be there.
   */
  builtOnViewPreRun?: true;
  /**
   * `'write'` moments only: the OTHER writes the view of such a commit could
   * have held, ascending. Present only when the reader cannot place the view
   * at one position of the array it was handed (`windowPlacement.ts` has the
   * cases: bundles around the commit that say no index, as in a slice or a
   * log with rows taken out; an array of several logs; a `viewAt` that
   * cannot be one). The view then held `builtOnViewIdx` (or the value from
   * before the run, `builtOnViewPreRun`) or one of these, and the record
   * cannot say which: each is a possible source, none the certain one. The
   * timeline then carries a `'view-not-placed'` note. Absent for a log as
   * its writer wrote it, where a view has one source.
   */
  orViewIdxs?: number[];
}

/**
 * The whole life of one key in commit order — every write and every recorded
 * read. The flat, chronological companion to {@link ForwardSlice}: no graph,
 * no budgets, no live references (already JSON-safe by construction).
 */
export interface KeyTimeline {
  /** The state key that was asked about (normalised string form). */
  key: string;
  /** Exclusive commit-array-index bound: only moments before this index. */
  before?: number;
  /** Writes and reads in commit order. Absent when `missing`. */
  moments?: KeyMoment[];
  /**
   * Present ONLY when `moments` is absent — same split as
   * {@link ForwardSlice}: `'empty-log'` when nothing executed,
   * `'never-written'` when a log that DOES carry recorded reads has neither
   * a write nor a read of this key (an `'unknown-key'` note then names the
   * keys it knows).
   */
  missing?: MissingSliceReason;
  /** Which {@link KeysReadSource} strategy resolved reads (honesty/debug). */
  keysReadKind: string;
  /** Honesty telemetry from the strategy — see {@link KeysReadSource.coverage}. */
  readsCoverage?: ReadsCoverage;
  /** Always present (possibly empty) — see {@link HonestyNote}. */
  notes: HonestyNote[];
}

/**
 * Flat, id-referenced, JSON-safe projection of a {@link ForwardSlice} — the
 * forward twin of {@link SliceJSON}, and for the same reason (shared nodes;
 * see the serialization warning on {@link ForwardNode}).
 *
 * Node ids differ from `SliceJSON`'s deliberately: a forward node is a
 * (key, write) pair, so one `runtimeStageId` can host several nodes (a stage
 * writing two keys). Ids are therefore OPAQUE, assigned in BFS order —
 * never parse them; join on `runtimeStageId` / `commitIdx` / `key`, which
 * every node carries.
 */
export interface ForwardSliceJSON {
  key: string;
  before?: number;
  missing?: MissingSliceReason;
  keysReadKind: string;
  readsCoverage?: ReadsCoverage;
  notes: HonestyNote[];
  /** Opaque id of the anchor node. Absent when `missing`. */
  rootId?: string;
  /** Every DAG node exactly once, in BFS order. */
  nodes?: Array<
    {
      id: string;
      key: string;
      origin: 'write' | 'pre-run';
      runtimeStageId?: string;
      stageId?: string;
      stageName?: string;
      commitIdx?: number;
      verb?: TraceEntry['verb'];
      nextWriteIdx?: number;
      depth: number;
      reads: ForwardRead[];
      incompleteSources?: ReadonlyArray<UntrackedSource>;
    } & OutsideInputAdmission
  >;
  /** Id-referenced edges: parent (`from`) fed child (`to`). */
  edges?: Array<{ from: string; to: string; basis: FedBasis }>;
  /** Copied from the root when a budget cut the walk — registered as `'truncated'` in `HONESTY_CODES`. */
  truncated?: { byDepth: boolean; byNodes: boolean };
}

// ── Element provenance (append-fold) ───────────────────────────────────────

/**
 * How an element's birth commit was determined — the honesty axis of
 * append-fold provenance. Ordered strongest → weakest:
 *
 * - `'append-verb'`      — the engine RECORDED this tail append
 *   (`commitValues: 'delta'`). Exact by construction.
 * - `'prefix-inference'` — a full-value write preserved the previous array as
 *   a strict prefix, so the new tail is attributed to this commit. Heuristic:
 *   a writer that REPLACED the array with one that happens to share the old
 *   prefix is indistinguishable from an append. Right in practice (push-style
 *   growth), labeled honestly so consumers can tell.
 * - `'whole-value'`      — the array was (re)placed wholesale; every
 *   element's provenance resets to this commit. Exact but coarse.
 *
 * Each member is registered, with the one sentence that says what it means,
 * in `memory/honesty.ts · HONESTY_CODES` (served on `foottrace`); the
 * union declares its members through `RegisteredCode`, so a member the
 * registry does not hold does not compile.
 */
export type AttributionBasis = RegisteredCode<'append-verb' | 'prefix-inference' | 'whole-value'>;

/**
 * The birth record of ONE array element: which commit (and therefore which
 * stage execution) first put it there. This is what turns the agent
 * mega-key problem ("everything depends on `history`") into element-level
 * answers ("history[7] was appended by tool-calls#41 in iteration 3").
 *
 * @see elementProvenance — the query that returns this record.
 */
export interface ElementBirth {
  /** Element index in the reconstructed array at query time. */
  index: number;
  /** Commit ARRAY position (the `CommitBundle.idx` space) of the birth. */
  commitIdx: number;
  /** Execution step that wrote it — joins to slices, recorders, UIs. */
  runtimeStageId: string;
  /** Stable stage identifier of the writer. */
  stageId: string;
  /** Human-readable stage name of the writer. */
  stageName: string;
  /** The trace verb of the birth commit's entry for this key. */
  verb: TraceEntry['verb'];
  /** How the attribution was determined — see {@link AttributionBasis}. */
  basis: AttributionBasis;
  /**
   * F4b (9.33.0) — set only by `elementProvenance`: the `basis` of the array this element sits in
   * (`ArrayProvenance.basis` — e.g. `'from-initial-state'`, `'redacted'`). Absent when that basis is empty.
   */
  valueBasis?: ValueBasis[];
  /**
   * The element's value as of the fold (detached clone). Redaction note:
   * values are re-served exactly as the commit log stored them — a redacted
   * key's `'REDACTED'` placeholder (`memory/placeholders.ts ·
   * LOG_PLACEHOLDER`, the log's string) stays redacted; this layer never
   * resurrects originals.
   */
  value: unknown;
}

/**
 * Why element provenance could not be produced (mirrors
 * {@link MissingSliceReason} — one honest-absence pattern module-wide):
 * - `'empty-log'`     — no commits at all.
 * - 'log-gap' means a skipped step could have supplied the list.
 * - `'never-written'` — no commit in range wrote the key (the writer rule:
 *   a row on it, inside it, or around it that changed it).
 * - `'not-an-array'`  — the key WAS written but its folded value is not an
 *   array at the queried point: a scalar/object key, a deleted key, or a
 *   merge that degraded it. Element provenance is an array concept — for
 *   scalar keys the right query is `sliceForKey`.
 *
 * Each member is registered, with the one sentence that says what it means,
 * in `memory/honesty.ts · HONESTY_CODES` (served on `foottrace`); the
 * union declares its members through `RegisteredCode`, so a member the
 * registry does not hold does not compile.
 */
export type MissingProvenanceReason = RegisteredCode<'empty-log' | 'never-written' | 'not-an-array' | 'log-gap'>;

/**
 * Element-level provenance for one array-valued key. Mirrors
 * {@link VariableSlice}'s honest-absence shape: on success `atIdx`/`length`/
 * `births` are set; otherwise `missing` says why (present ONLY when `births`
 * is absent).
 *
 * @see arrayProvenance — the query that returns this.
 * @see ElementBirth — one record per element, index-aligned.
 */
export interface ArrayProvenance {
  /** The state key (normalised string form). */
  key: string;
  /** Inclusive commit array idx the fold ran to. Absent when missing. */
  atIdx?: number;
  /** Length of the reconstructed array (births.length === length). */
  length?: number;
  /** One birth per element, index-aligned with the reconstructed array. */
  births?: ElementBirth[];
  /** Present ONLY when `births` is absent — why there is no provenance. */
  missing?: MissingProvenanceReason;
  /**
   * F4b (9.33.0) — the codes `commitValueAtWithBasis` gives the key's value at `atIdx` (or at the end of
   * the log): `'nested-rows'`, `'from-initial-state'` (elements seeded before the run are invisible to the
   * fold), `'redacted'`, `'deleted'`. A code `missing` already says is left out (`'never-written'`, and the
   * initial-state caveat that sentence already states). ABSENT when empty, so an exact answer keeps its
   * 9.32.0 shape.
   */
  basis?: ValueBasis[];
}

// ── JSON-safe serialization (for wire transfer / LLM tools) ────────────────

/**
 * Flat, id-referenced, JSON-safe projection of a {@link VariableSlice} —
 * linear in node count (each node serialized exactly once; edges reference
 * ids). THE shape to persist, send over the wire, or hand to structured
 * consumers. See the serialization warning on {@link VariableSlice}.
 */
export interface SliceJSON {
  key: string;
  before?: number;
  missing?: MissingSliceReason;
  keysReadKind: string;
  readsCoverage?: ReadsCoverage;
  /** runtimeStageId of the anchor writer. Absent when missing. */
  writerId?: string;
  /** Every DAG node exactly once, keyed by runtimeStageId. */
  nodes?: Record<
    string,
    {
      stageId: string;
      stageName: string;
      keysWritten: string[];
      depth: number;
      incompleteSources?: ReadonlyArray<UntrackedSource>;
      /** Copied from `CausalNode.preRunReads` (9.33.0); absent when every read had a writer. */
      preRunReads?: { code: RegisteredCode<'pre-run-origin'>; keys: string[] };
      /** Copied from `CausalNode.preRunBase`; absent unless a write of the node was folded onto a pre-run value. */
      preRunBase?: { code: RegisteredCode<'from-initial-state'>; keys: string[] };
      /** Copied from `CausalNode.preRunView`; absent unless a `set` row the writer built on the node's view held no write of a key. */
      preRunView?: { code: RegisteredCode<'pre-run-view'>; keys: string[] };
      /** Copied from `CausalNode.absentReads`; absent when every read had a value or the recording cannot say. */
      absentReads?: AbsentReads;
    } & OutsideInputAdmission
  >;
  /** Id-referenced edges: child (`from`) depends on parent (`to`). */
  edges?: Array<{
    from: string;
    to: string;
    kind: 'data' | 'control';
    key?: string;
    weight: number;
    /** Copied from `CausalEdge.basis` (9.33.0); absent for an exact edge. */
    basis?: RegisteredCode<'nested-rows'>;
    /** Why this edge is a possible source and not a certain one (`CausalEdge.overlap`). Absent on a certain edge. */
    overlap?: SourceOverlap;
    /**
     * An edge no read by the child's code made: the child's write of `key` kept part of what the parent
     * wrote, because it did not replace the value (`'partial-write'`) or because the writer built it on
     * the step's view (`'built-on-view'`). See `CausalEdge.builtOn`.
     */
    builtOn?: RegisteredCode<'partial-write' | 'built-on-view'>;
  }>;
  /** Copied from the root when a budget cut the slice — registered as `'truncated'` in `HONESTY_CODES`. */
  truncated?: { byDepth: boolean; byNodes: boolean };
  /** Copied from {@link VariableSlice.notes} (9.33.0); absent when the slice has none. */
  notes?: HonestyNote[];
}
