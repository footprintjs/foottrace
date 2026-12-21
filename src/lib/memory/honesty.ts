/**
 * honesty.ts — the ONE vocabulary for what a reader cannot see.
 *
 * WHY THIS FILE EXISTS. A recording cannot always answer what it is asked, and the library says
 * so in several places, each in its own words: a slice carries `HonestyNote`s and, when it has no
 * answer, a `missing` reason; a fed edge and an element birth carry a `basis`; a fold carries a
 * `basis` and its `redacted` paths; a stored log reports `LogGap`s; a causal node carries
 * `incompleteSources` and `truncated`. A reader that wants to EXPLAIN any of them to a person (a
 * why-panel, an agent tool) kept its own table of code → sentence, and tables kept apart drift.
 * This file is that table, once.
 *
 * WHAT IT HOLDS.
 *   - `HONESTY_CODES` — a frozen, closed registry: code → the ONE sentence that says what the code
 *     means. The shape of rustc's `--explain` and LSP's `Diagnostic.code`: the code is the stable
 *     key a consumer BRANCHES on; the sentence is for whoever reads the screen. It is not the
 *     per-instance `detail` a note carries (that names the key, the budget, the rows).
 *   - `HonestyCode` / `RegisteredCode` — what makes the registry the owner and not a suggestion:
 *     each public union of these codes (`HonestyNoteCode`, `MissingSliceReason`,
 *     `MissingProvenanceReason`, `FedBasis`, `AttributionBasis`, `FoldBasis`, and since 9.33.0 `ValueBasis` /
 *     `WriterBasis` — the basis twins of `commitValueAt` / `findLastWriter`) declares its members
 *     through `RegisteredCode`, so a member the registry does not hold fails to COMPILE. And
 *     `test/architecture/honesty-vocabulary.test.ts` asks the type checker for every exported type
 *     alias of `foottrace` that is a union of string literals: each one is inside the
 *     registry or is named, with its reason, as not an honesty vocabulary.
 *
 * NO OBJECT GAINS A FIELD from being registered. Four signals carry no code of their own — a
 * `LogGap` (`'log-gap'`), `CausalNode.incompleteSources` (`'incomplete-sources'`),
 * `FoldedState.redacted` / `redactedPaths` (`'redacted'`) and an entry of `StoredRecord.unread`
 * (`'unread-entry'`, 1.1.0) — and a `truncated: { byDepth, byNodes }` field means `'truncated'`; they
 * are registered so a reader explains them from the same place.
 *
 * NOT HERE: the two strings a redaction leaves where a value was. The engine writes those on every
 * redacted run; the log's lives in its own leaf, `memory/placeholders.ts` (the scope channel's with
 * the verdict, in FootPrint's `memory/redaction.ts`), so that an app which only runs charts does not carry these
 * sentences in its bundle (`HONESTY_CODES` is a pure expression, so a bundler drops it wherever
 * nothing reads it).
 *
 * WHY L0. This file imports NOTHING, and `slice/` and `time-travel/` (L3) type their codes through
 * it, so it sits below them — the layer table is `scripts/layers.json`.
 *
 * @example
 * ```typescript
 * import { HONESTY_CODES } from 'foottrace';
 *
 * for (const { code } of forwardSlice.notes) console.log(code, '→', HONESTY_CODES[code]);
 * // reads-not-recorded → This log carries no recorded read at all (the readTracking: 'off' signature), …
 * HONESTY_CODES[foldedState.basis]; // 'log-only' → No initialState travelled with this log (…), …
 * ```
 */

/**
 * Every honesty code the trace readers (`foottrace`) speak, with the one sentence that says
 * what it means.
 *
 * Frozen and closed: the keys are exactly the codes below, and {@link HonestyCode} is derived from
 * them. A new code is one new line here: a union declared through {@link RegisteredCode} cannot hold
 * a code that is not on it, and `test/architecture/honesty-vocabulary.test.ts` fails on an exported
 * type alias of `foottrace` that is a union of string literals neither inside the registry
 * nor named there as not an honesty vocabulary. The values are typed `string`, not literal types,
 * on purpose: the sentences are for a screen and may be reworded; a consumer branches on the KEY.
 */
export const HONESTY_CODES = /* @__PURE__ */ Object.freeze({
  // ── optional host observation gaps and omissions, never proof of remote events ─────
  'not-collected':
    'No supported matching observation opening was admitted, so the requested local observations are unknown rather than absent.',
  'unsupported-version':
    'An observation declaration uses an unsupported format version, so that part of the local observation cut cannot be interpreted.',
  'invalid-data':
    'Observation data or metadata could not be admitted as the supported bounded own-data shape, so the refused evidence remains unknown.',
  'scope-mismatch':
    'The observation address or subject does not match the tuple supplied by the host, so those observations cannot answer this request.',
  'incomplete-record':
    'The observation cut lacks an admitted complete close or its generic record has gaps, so it cannot establish a complete local observation history.',
  'missing-note':
    'The retained observation sequence does not match the expected local note order, so some notes may be missing or reordered.',
  'duplicate-sequence':
    'Two observation notes claim the same local sequence number, so the duplicate is refused and the observation cut is partial.',
  'count-mismatch':
    'The admitted observation rows do not match a supported declared final count, so the local observation cut cannot be treated as complete.',
  omitted:
    'The observation close reports one or more refused notes, so those missing observations keep the saved cut partial.',
  'row-limit':
    'A configured observation row limit refused or stopped admission of more notes, so evidence beyond that bound remains unknown.',
  'byte-limit':
    'A configured observation byte limit refused or stopped admission of more data, so the unadmitted evidence remains unknown.',
  // ── a slice's notes — `HonestyNote.code` (slice/) ─────────────────────────
  'conservative-fed-edges':
    "At least one 'fed' edge is stage-level (conservative): its write carries no per-write read provenance, so the edge may not be real — turn on writeProvenance: 'reads-prefix' for exact edges.",
  'nested-rows':
    "A write this answer rests on reached the key only through paths inside it (a subflow's input seed, an outputMapper merge-back, a fork child's namespace), so it changed part of the key's value, not the whole: earlier writes account for the rest (a walk back follows them), and a reader of the key may not have read the part that write changed.",
  'pre-run-origin':
    'The value being followed was absent or already there before the first write this log can see (initial state, frozen run input or a closure), so who put it there is outside the commit log.',
  'absent-read':
    'The step read this key and got no value, as the recording states by name, because nothing had written it or its last write left no value; the step may still have acted on the value being missing, and the same name written on another path is a different key.',
  'concurrent-write':
    "A step read a key that another step committed while it was running, and it looked at state again after that commit (steps side by side), or the array handed over does not show where the step's reads sit among its commits, so the record cannot say which value the read saw: each writer shown for the key is a possible source, not a certain one, and the real source is among them or is the value from before the run when the key is listed as read from there.",
  'reads-not-recorded':
    "This log carries no recorded read at all (the readTracking: 'off' signature), so 'nothing read this value' is unknowable here, not true.",
  'unknown-key':
    "This log has no write and no recorded read of the key, which is most likely a typo or the wrong run's log rather than a variable with no history.",
  truncated:
    'A budget (maxDepth or maxNodes) cut the walk, so more of the answer exists beyond the horizon it stopped at.',
  // ── why a slice has no answer — `missing` (slice/: MissingSliceReason, MissingProvenanceReason) ─
  'empty-log':
    'The commit log holds no commit at all (nothing has executed, or the log handed in is empty), so there is no history to answer from.',
  'never-written':
    'No commit in the range asked about wrote the key — not its whole value, not a path inside it, and not a container around it in a way that changed it (a forward slice or a timeline also found no recorded read on, inside or around it) — so there is no write to start from: any value it has came from the initial state, the frozen run input or a closure, none of which the commit log can see.',
  'not-an-array':
    'The key was written, but its value at the point asked about is not an array (a scalar or object key, a deleted key, or a merge that degraded it), so element provenance does not apply: sliceForKey is the query for it.',
  // ── how a fed edge was attributed — `ForwardEdge.basis` (slice/: FedBasis) ─
  'per-write':
    "This fed edge is exact: the downstream write carries per-write read provenance (TraceEntry.readKeys, recorded under writeProvenance: 'reads-prefix') and that list names the key, so the value was read before the write it feeds.",
  stage:
    'This fed edge is conservative: the downstream write carries no per-write read provenance (the writeProvenance dial was off, or the log is mixed), so all that is known is that its stage read this key and wrote that path in some order, and the edge may not be real.',
  // ── why a source of a read is only possible — `CausalEdge.overlap`, `ForwardRead.overlap` (readWindow.ts: ReadOverlap) ─
  'replaced-while-running':
    'This write is the value the key held when the reading step began, and another step committed the key, in whole or in part, before the reading step last looked at state (or the array handed over does not show whether one did), so the step may have read that later value instead: this is a possible source, not a certain one.',
  'written-while-running':
    'This write was committed while the reading step was running and before the step last looked at state (or the array handed over does not show whether it was), so the step may have read the key before or after it: this is a possible source, not a certain one.',
  // ── why a source of a set row built on a view is only possible — `CausalEdge.overlap`, `ForwardRead.overlap`, a slice note (builtOn.ts: ViewOverlap) ─
  'view-not-placed':
    "The array handed to the reader does not show where the view of a set row the writer built on it (TraceEntry.builtOnView) sits among its commits (bundles around that commit say no index, the array holds several logs, or the bundle's viewAt cannot be one), so each write the view could have held is named as a possible source of the row, not a certain one: the real one is among them, or is the value from before the run where that is said.",
  // ── a write that did not replace a value — a slice note, and `CausalEdge.builtOn` (builtOn.ts) ─
  'partial-write':
    "A write this answer rests on did not replace the key's value but merged into it or appended to it, so the value is made of that write and of what the earlier writes had left: a walk back goes on to the commit that wrote the key before it (an edge marked builtOn, which no read by the step is behind), and a reader after it read all of them.",
  // ── a set row the writer built on its step's view — `ForwardEdge.basis`, `ForwardRead.builtOnView`, `CausalEdge.builtOn` (builtOn.ts) ─
  'built-on-view':
    "No read by the step's code is behind this link, and the record's own row says it: the write is a set row the writer built on its step's view (TraceEntry.builtOnView), so it holds what the view held of the key with the step's own writes folded in, and the write the view held is under it (one of the writes it could have held, where the record does not show where that view sits).",
  // ── such a row, when its view held no write of the key — a timeline note, and `CausalNode.preRunView` (builtOn.ts) ─
  'pre-run-view':
    "A set row the writer built on its step's view (TraceEntry.builtOnView) holds the key, in whole or in part, as that view held it, and no commit had written the key before the view was pinned (or before the earliest moment it could have been pinned, where the record does not show the moment), so what the row holds beyond the step's own writes was absent or came from the state before the run: who put it there is outside the commit log, and no read by the step's code is behind it.",
  // ── how an element's birth was attributed — `ElementBirth.basis` (slice/: AttributionBasis) ─
  'append-verb':
    "The engine recorded the element in an append row's tail (how commitValues: 'delta' records an array's growth), so the commit that added it is known exactly, not inferred.",
  'prefix-inference':
    'A whole-value write (a set or a merge) kept the previous array as its prefix, so the new tail is attributed to that commit by inference: a write that replaced the array with one that happens to begin the same way looks identical.',
  'whole-value':
    "This commit placed the array wholesale (there was no earlier array, or the new one does not begin with it), so every element's birth resets to this commit: exact, but coarse.",
  // ── how a fold was derived — `FoldedState.basis` (time-travel/) ───────────
  'initial+log':
    'The fold started from the fold base that travelled with the log (initialState) and replayed the commit log onto it, so nothing seeded before the run is missing; rows it could not read are listed apart, in skipped.',
  'log-only':
    'No initialState travelled with this log (a snapshot stored before 9.17, a redacted snapshot or a hand-built log), so the fold started from an empty object: a key seeded before the run is whole only once a commit since wrote its whole value, and until then it holds just what its merges, appends and nested writes added, or nothing.',
  // ── a row of a stored log that is not a commit bundle — `LogGap` ──────────
  'log-gap':
    'A row of the stored log could not be read as a commit bundle, so it keeps its index but contributes no state, and any fold that crosses it is missing whatever that row wrote.',
  // ── an entry a sink stored that no log could hold — `StoredRecord.unread` (1.1.0) ─
  'unread-entry':
    "An entry a sink stored was not read into any log (it could not be read as an opened, commit, note or closed entry, it lay past one of the reader's limits, or another entry holds its place), so whatever it said (a base, a commit, a note or how the log ended) is not in the record read back.",
  // ── untracked reads a stage also consumed — `CausalNode.incompleteSources` ─
  'incomplete-sources':
    'The stage also consumed read paths that bypass read tracking (args, env or an unshadowed silent read), so a slice through it may be incomplete: those reads produce no read-to-write edge to follow.',
  // ── values scrubbed at write time — `FoldedState.redacted` / `redactedPaths`, a value basis ─
  redacted:
    "Values at the paths listed in redactedPaths (a fold's, or a commit's in the range a key's value rests on) were scrubbed when they were written (by a redaction policy, or a write marked redacted), so where the answer holds the log's placeholder 'REDACTED', or lost a key under a container the placeholder replaced, it stands in for a value the log never recorded.",
  // ── how one key's value was read off the log — `ValueBasis` (commitValueAtWithBasis) ─
  deleted:
    "The key's last write in the range asked about left it absent (a delete of the key or of a container around it, or a set of a container that no longer holds it), so the answer is undefined because the record says the key was gone at that point, not because nothing was recorded.",
  'from-initial-state':
    "No set or delete of the key, or of a container around it, comes before the point this is said of (the end of the range asked about, or the write a note or a node names), so the value there rests on the value the key had before the run: folded from the initialState passed in when there was one, and otherwise only what the log's merges, appends and nested writes added to it (or nothing), which is partial for a key seeded before the run.",
} satisfies Record<string, string>);

/** Any code in {@link HONESTY_CODES} — the key a reader looks an explanation up by. */
export type HonestyCode = keyof typeof HONESTY_CODES;

/**
 * A union of honesty codes a type DECLARES: `T` must be a subset of {@link HonestyCode}, or the
 * declaration fails to compile (TS2344).
 *
 * `RegisteredCode<T>` is `T` — an identity at the type level — so the union keeps exactly the
 * members it was written with and does NOT widen to every code:
 * `type FoldBasis = RegisteredCode<'initial+log' | 'log-only'>`.
 */
export type RegisteredCode<T extends HonestyCode> = T;
