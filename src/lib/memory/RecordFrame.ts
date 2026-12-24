import { READ_ATTEMPT_LIMIT } from '../evidence/readAttempts.js';
import { parseAttemptId } from '../ids/attemptId.js';
import { normaliseStateKey } from '../record-paths/codec.js';
import { captureFor } from '../read-sources/bindings.js';
/**
 * RecordFrame — the record half of one stage's frame (C3, L3).
 *
 * What a stage's frame needs to READ and WRITE the record, and nothing about the stage inside a run:
 * where it writes (its address), what it read first (the first-touch base), what it staged (the lazy
 * transaction buffer) and which of it the log must not show (the scrub of each write), which keys it
 * read (the readKeys list), and where a commit lands (live state, the redacted mirror, the log —
 * through `recordCommit`). The engine's frame (`StageContext`, L4) composes one and keeps the rest:
 * retention, diagnostics, the dev-mode warnings, the commit observer and the redaction DECISION —
 * which value is secret (`redaction.ts · decideWrite`); the frame writes the bytes it is handed (C4).
 *
 * THE LAW:
 *   1. ADDRESS. The frame reads and writes at its address, a path prefix the engine computed and hands
 *      over as data (C2: `['runs', <id>]` or `[]`, the root). It moves only before the first write:
 *      the buffer keeps the address it was built at (the engine refuses a later move).
 *   2. FIRST TOUCH. The committed generation the frame first touched — its first read OR first write —
 *      is held by reference, never cloned: the read view before the first write and the buffer's
 *      net-change diff base after it.
 *   3. TWO TIERS. A read is served from the stage's own view (the buffer's working copy once the stage
 *      wrote, else the first-touch base). Hard sets/deletes own their path and descendants, even
 *      when undefined. Only unresolved, unshadowed reads use LIVE state (at the address, then root).
 *      After the first write, a live container's diff base is detached before it is returned.
 *   4. LAZY BUFFER. The buffer is built at the first write — on the first-touch base, at the address,
 *      under the encoding. A frame that never writes builds none, and its commit is the empty bundle.
 *   5. READ KEYS. Under `writeProvenance: 'reads-prefix'` every noted read puts its user-level key
 *      (dotted for a nested path) on the frame's list, once, in order. Opt-in `nestedReadTracking`
 *      instead uses `readTracked` to collect the canonical selected address during the native read.
 *      Each staged row carries the list as it stands when the row is staged.
 *   6. COMMIT, RELEASE, DISCARD. `commit` takes the buffer's payload (none = the empty commit), then
 *      the names, and hands both to `recordCommit`. `release` drops the buffer and the base; a frame
 *      touched again re-anchors on the state as it stands then. The readKeys list survives a release,
 *      and goes with `discard` (a failed attempt never happened).
 *   7. WRITE. `write` and `writeDerived` share one staging path: `set`, `merge` or `delete`
 *      at an absolute path (the address already joined — `at`), with the bytes of a redaction
 *      verdict. `whole` → the log and the mirror carry `LOG_PLACEHOLDER` at the path; `fields` → at
 *      each field inside the value (a literal key and, when dotted, the nested path) — wherever it
 *      holds a value at commit (`scrub.ts`). Derived sets also inherit protected inputs. A malformed
 *      rule withholds the served answer. Nothing outside this frame reaches its buffer.
 *   8. OWN. A read is for looking. `own` hands out the step's private copy for editing, and `editedKeys`
 *      names what was edited in place and not written. The caller stages those keys; the frame never
 *      stages on its own, because the caller decides what the log may show (law 7). `keep` holds a value for after
 *      the write that takes it out of the step's view.
 */

import { forDerivedSet, type Derivation } from './derivation.js';
import { locatedRead } from './RecordFrame/locatedRead.js';
import { isViewRow } from './builtOn.js';
import type { EventLog } from './EventLog.js';
import { isContainer, nativeGet, type NativeReadObservation } from './pathOps.js';
import type { SourceFrame } from '../read-sources/capture.js';
import type { ReadSourceOccurrence, ReadSourceOwner } from '../read-sources/types.js';
import { type CommitStamp, recordCommit } from './recordCommit.js';
import type { SharedMemory } from './SharedMemory.js';
import { TransactionBuffer } from './TransactionBuffer.js';

import type { KeptValue, RecordEncoding, WriteScrub, WriteVerb } from './RecordFrame/types.js';
export type { KeptValue, RecordEncoding, WriteScrub, WriteVerb } from './RecordFrame/types.js';
import { readSource, type SourceReadPort } from './RecordFrame/sourceRead.js';
import { trackedRead, type TrackedReadPort } from './RecordFrame/trackedRead.js';
import { absolutePath } from './RecordFrame/absolutePath.js';
import { observeFrameCommit, type CommitAttempt, type CommitObservation } from './commitObservation.js';
import { resetLocationCandidate, type LocatedRead } from './readLocation.js';

export class RecordFrame {
  static readonly supportsEvaluations = true;
  #captureEvaluations = false;
  /** Live committed state — the heap every frame of the run shares. */
  readonly state: SharedMemory;
  /** The log the frame's commits land on, when the run keeps one. */
  readonly log?: EventLog;
  /** The redacted mirror the frame's commits land on, when the run keeps one ({@link useMirror}). */
  private _mirror?: SharedMemory;
  /** Where the frame reads and writes (law 1). */
  private _address: readonly string[];
  /** Encoding policy (laws 4 and 5). */
  private encoding?: RecordEncoding;
  /** The caller reads values only to look at them ({@link RecordEncoding.borrowedReads}). */
  private borrowedReads = false;
  /** Selected name encoding, owned separately from the producer's policy reference. */
  private nestedReadTracking = false;
  /**
   * The committed generation at the frame's FIRST touch (law 2) — held by REFERENCE, never cloned.
   * See {@link firstTouch} for the algorithm and the immutability invariant that makes a bare
   * reference safe.
   */
  private base?: Record<string, unknown>;
  /** The stage's staged writes — built at its first write (law 4), released at commit. */
  private buffer?: TransactionBuffer;
  /**
   * Keys tracked-read so far, in order (law 5) — the source of each staged row's `readKeys`. Only
   * allocated under `'reads-prefix'`; insertion-ordered (a Set) and monotonic, which is what makes
   * "last write's prefix == union" hold in delta mode.
   */
  private readKeys?: Set<string>;
  /** A frame never mixes name encodings, including after release/discard. */
  private readKeysCanonical?: boolean;
  /** Bounded recency window, independent of the monotonic state readKeys prefix. */
  private readAttempts?: Set<string>;
  private readAttemptsOmitted?: number;
  #sourceFrame?: SourceFrame;
  /**
   * What this round of the frame has READ of committed state (law 2): the log's length at the
   * earliest moment one of its reads saw, and at the latest. Every read passes {@link sawAt}.
   * `commit` hands both to `recordCommit`, which puts them on the bundle when they say something a
   * reader needs (`CommitBundle.beganAt` / `sawUntil`).
   */
  #beganAt?: number;
  #sawUntil?: number;
  /** The log's length when the first-touch view was pinned: what a read answered from the view saw. */
  #pinnedAt?: number;
  /** A commit ended the round of staging: the next write starts a new one ({@link getTransactionBuffer}). */
  #committed = false;

  /**
   * What one step works with. It reads the state, collects what the step writes, and commits all of it at once.
   *
   * @param state The state of the run.
   * @param log The log that gets the entry. Without it, nothing is recorded.
   * @param address Where in the state this step writes. Without it, at the top.
   */
  constructor(state: SharedMemory, log?: EventLog, address: readonly string[] = []) {
    this.state = state;
    this.log = log;
    this._address = address;
  }

  /** Where the frame reads and writes (law 1). */
  get address(): readonly string[] {
    return this._address;
  }

  /**
   * Read and write at `address` from now on — before the frame's first write (law 1): the buffer keeps
   * the address it was built at. The engine's one caller, `StageContext · useAddressOf`, refuses a move
   * once the frame has staged.
   */
  useAddress(address: readonly string[]): void {
    this.dropUnwritten(); // the copies were taken at the old address
    this._address = address;
  }

  /**
   * How this step is written down: whole values or only what was added, and whether a write names what was read
   * before it.
   *
   * The dials the frame encodes under from its next buffer/read (law 4, 5).
   * Once a prefix name was captured, its encoding cannot change on this frame.
   * Clearing a failed attempt's reads does not change that encoding contract.
   *
   * @param encoding For example `{ commitValues: 'full', writeProvenance: 'reads-prefix' }`. Then each write names
   *   what was read before it.
   */
  useEncoding(encoding: RecordEncoding): void {
    const nestedReadTracking = encoding.nestedReadTracking === true;
    if (this.readKeysCanonical !== undefined && this.readKeysCanonical !== nestedReadTracking)
      throw new TypeError('Read-key encoding cannot change after prefix capture');
    const own = (name: keyof RecordEncoding) => Object.getOwnPropertyDescriptor(encoding, name)?.value;
    this.#captureEvaluations = own('captureEvaluations') === true && own('writeProvenance') === 'reads-prefix';
    this.encoding = encoding;
    this.borrowedReads = encoding.borrowedReads === true;
    this.nestedReadTracking = nestedReadTracking;
  }

  /** The redacted mirror, if the run keeps one. */
  get mirror(): SharedMemory | undefined {
    return this._mirror;
  }

  /** Land every commit from now on on `mirror` too, with the scrubbed rows the log takes (`recordCommit`). */
  useMirror(mirror: SharedMemory | undefined): void {
    this._mirror = mirror;
  }

  /**
   * The full path of a value, as `frame.write()` needs it.
   *
   * The absolute path of `key` under `path`: the frame's address, then the path, then the key.
   *
   * @param path The way to it when it lies inside another value, or `[]`.
   * @param key Its name.
   */
  at(path: readonly string[], key: string): string[] {
    return absolutePath(this._address, path, key);
  }

  /**
   * ── The first-touch base (#13) ───────────────────────────────────────────
   *
   * WHAT: returns the committed shared state as it was at this frame's FIRST touch (first read or
   * first write), capturing the reference on first call. Serves two consumers: reads before the first
   * write ({@link read}) and the transaction buffer's diff base ({@link getTransactionBuffer}).
   *
   * WHY A BARE REFERENCE IS SAFE — the invariant this rests on: committed state is
   * immutable-after-swap. Every write to `SharedMemory` builds the NEXT generation and swaps it in
   * (copy-on-write, 9.29.0: `applyPatch` via `nextGeneration`, and `setValue`/`updateValue` too) — it
   * copies the root and the containers on each written path, shares the rest, and never edits a
   * container of the generation a stage captured here. Holding the reference therefore gives this
   * stage a stable snapshot at zero cost — no clone, which is the entire point of #13. The transaction
   * buffer's net-change diff base rests on the same guarantee: it IS this view.
   *
   * WHY FIRST TOUCH, not first write: the pre-#13 eager engine cloned the state into the buffer at
   * the stage's first ACCESS, anchoring both its snapshot reads and its commit baseline (the
   * net-change diff base) there. #13's first cut anchored the lazy buffer at first WRITE — observably
   * different when something else commits in the gap between this stage's first read and its first
   * write. That gap is REACHABLE: fork siblings are namespace-isolated for run-scoped keys (each child
   * writes under `runs/<childId>/`), but ROOT-level keys are shared — written via `setGlobal` from
   * consumer scope code and, critically, by `SubflowInputMapper`'s output mapping
   * (`parentContext.setGlobal`), which is exactly what runs when a subflow is a fork branch. A
   * sibling's root-key commit landing in the gap would shift this stage's diff base, making its
   * CommitBundle record a phantom change (or swallow a real one) relative to the eager engine.
   * Anchoring the view at first touch restores the EXACT eager semantics — sequential AND parallel —
   * at zero clone cost.
   *
   * Read visibility is two-tier: first-touch values read repeatably unless overwritten. An unresolved
   * key falls back to LIVE state only when no staged hard set/delete owns its path or an ancestor.
   * Mid-flight sibling root-key writes remain visible at those unshadowed paths; the diff base stays
   * pinned at first touch.
   */
  private firstTouch(): Record<string, unknown> {
    if (!this.base) {
      this.base = this.state.getState();
      this.#pinnedAt = this.log?.length;
      const capture = captureFor(this.state);
      if (capture && capture === captureFor(this.log)) {
        try {
          capture.index.register(this._address);
        } catch {
          capture.poison();
        }
        try {
          this.#sourceFrame = capture.frame(this._address);
        } catch {
          capture.poison();
        }
      }
    }
    return this.base;
  }

  /**
   * The transaction buffer, created lazily on the frame's FIRST WRITE (#13).
   *
   * Reads NEVER construct it: read-your-writes only matters once a staged write exists, so before that
   * {@link read} serves from the first-touch base and {@link commit} records an empty bundle — all with
   * ZERO `structuredClone`s of the shared state.
   *
   * The buffer's base is the FIRST-TOUCH view, NOT the live state at write time: under parallel forks
   * a sibling may have committed between this frame's first read and this write, and the net-change
   * diff base must stay anchored at first touch to match the eager engine — see {@link firstTouch}.
   *
   * Private since C4: every write goes through {@link write}, so the scrub travels with the op.
   */
  private getTransactionBuffer(): TransactionBuffer {
    // Start a fresh round even if the caller skipped release. Reusing the old diff base
    // could drop a write that restores the value from before the previous commit.
    if (this.#committed) this.release();
    if (!this.buffer) {
      // Each staged op captures the read prefix as it stood at that write.
      const readKeysProvider =
        this.encoding?.writeProvenance === 'reads-prefix' ? () => [...(this.readKeys ?? [])] : undefined;
      const base = this.firstTouch();
      const source = this.#sourceFrame?.staging;
      source?.beginMutation();
      let succeeded = false;
      try {
        const buffer = new TransactionBuffer(
          base,
          this.encoding?.commitValues,
          readKeysProvider,
          this._address,
          source,
          readKeysProvider
            ? () =>
                this.readAttempts?.size
                  ? {
                      readAttempts: [...this.readAttempts],
                      ...(this.readAttemptsOmitted && { readAttemptsOmitted: this.readAttemptsOmitted }),
                    }
                  : undefined
            : undefined,
          this.#captureEvaluations,
        );
        // A getter may have constructed another buffer which this native assignment abandons.
        if (this.buffer || this.#sourceFrame?.staging !== source) {
          source?.fail();
          this.#sourceFrame?.staging.fail();
        }
        this.buffer = buffer;
        succeeded = true;
      } finally {
        source?.endMutation(succeeded);
      }
    }
    return this.buffer;
  }

  /**
   * Collects one write of this step. Nobody else sees it before `commit()`.
   *
   * Stage one write (law 7): `verb` at `path` — an absolute path, the address already joined
   * ({@link at}) — and the bytes of its redaction verdict. The first write builds the buffer (law 4).
   *
   * The scrub registers paths, never values: `whole` marks the op's own path, `fields` each field
   * inside the value (a literal key and, when dotted, the nested path); `recordCommit` puts the
   * log's placeholder wherever one of them holds a value at commit, for the mirror and the log only
   * (`scrub.ts`). Live state takes the value as it is. A path marked by a write that the net-change
   * filter drops goes with it.
   *
   * @param path Where to write, as `frame.at()` gives it.
   * @param value What to write.
   * @param verb `'set'` replaces the value, `'merge'` adds to it, and `'delete'` takes it away.
   * @param scrub What the record must not show. The program still works with the real value.
   */
  write(path: (string | number)[], value: unknown, verb: WriteVerb, scrub?: WriteScrub): void {
    this.#stage(path, value, verb, scrub);
  }

  /** True admits the descriptor for staging. False masks the served set. Neither claims a commit. */
  writeDerived(path: (string | number)[], value: boolean | null, derivation: Derivation, scrub?: WriteScrub): boolean {
    const verdict = scrub && { whole: scrub.whole, fields: scrub.fields };
    const proof = verdict?.whole || verdict?.fields?.length ? undefined : forDerivedSet(value, derivation);
    // Without an admitted descriptor, later operand marks cannot be checked safely.
    this.#stage(path, value, 'set', proof ? verdict : { whole: true }, proof);
    return proof !== undefined;
  }

  /** Canonical outputs covered by current input marks. Does not read state or finalize the frame. */
  hiddenDerivedOutputs(): readonly string[] {
    return this.buffer?.hiddenDerivedOutputs() ?? [];
  }

  /** Segment of this frame's bound native log. An absent or retired capture has no live coordinates. */
  sourceSegment(): number | undefined {
    const bound = captureFor(this.state);
    return bound && !bound.retired && bound === captureFor(this.log) ? bound.segment : undefined;
  }

  #stage(path: (string | number)[], value: unknown, verb: WriteVerb, scrub?: WriteScrub, proof?: Derivation): void {
    const buffer = this.getTransactionBuffer();
    const whole = scrub?.whole === true;
    if (verb === 'merge') buffer.merge(path, value, whole);
    else if (verb === 'delete') buffer.delete(path, whole);
    else buffer.set(path, value, whole, proof);
    if (scrub?.fields !== undefined) buffer.markRedactedFields(path, scrub.fields);
  }

  /** Has the frame staged a write since its last release? */
  get hasStaged(): boolean {
    // After a commit the ops are gone, and a buffer that is still there had some.
    return this.buffer !== undefined && (this.#committed || this.buffer.hasOps);
  }

  /** Let go of a buffer that {@link own} built and no write used. */
  private dropUnwritten(): void {
    if (!this.hasStaged) this.buffer = undefined;
  }

  /**
   * The value of state key `key`, or of the place `inside` it, for the step to EDIT.
   *
   * What {@link read} returns is there to be looked at. This returns the step's own copy: an edit made to it in
   * place (`own('items')[0].done = true`) reaches nobody else, and every later read of the step sees it. A later
   * write below it leaves it as it was handed out, so call `own` again after one.
   *
   * A value the step WROTE comes back as it is. So a value that is written under another key and may be edited there
   * has to come from `own` too: what `read` returned can be the committed value itself.
   *
   * THE CALLER OWES ONE THING. An edit in place passes no {@link write}, so before the commit it asks
   * {@link editedKeys} and stages each key it names. An edit that is not staged is not recorded.
   *
   * The key is resolved first (law 3: the address, then the root), then the way inside it. A key the step
   * has only from the root is copied WHOLE to its address, so an edit there never reaches the root value.
   * Counted as a read for the dates of the step (`sawAt`); no key name is noted.
   */
  own(key: string, inside: readonly (string | number)[] = []): unknown {
    if (this.#committed) this.release();
    const at = this.at([], key);
    const inView = this.peek(at) !== undefined;
    const answered: NativeReadObservation = { dataOnly: true };
    const value = this.readValue([], key, answered);
    if (value === null || typeof value !== 'object') return inside.length === 0 ? value : undefined;
    const buffer = this.getTransactionBuffer();
    if (!inView) buffer.adoptLive(at, value, answered.selectedAddress?.length !== this._address.length);
    return buffer.handOver(at, inside);
  }

  /**
   * The state keys the step edited in place through {@link own} and has not written. Stage each one before
   * the commit: `write(at([], key), own(key), 'set', scrub)`. In the order the keys were first handed out.
   */
  editedKeys(): string[] {
    return this.buffer?.editedPaths().map((path) => String(path[path.length - 1])) ?? [];
  }

  /**
   * What the step has now at state key `key`, or at the place `inside` it: for after the write that is about to take it
   * away. `undefined` when no object is there.
   *
   * WHY: code holds on to a value, removes it, and puts it elsewhere (`const items = …; delete …; other = items`). Its
   * edits are in the step's own copy, which the write drops from the step's view, so {@link own} no longer finds them.
   * Nothing is copied until {@link KeptValue.own} is asked, and nothing counts as a read until the kept value is asked
   * for: a write alone reads nothing.
   */
  keep(key: string, inside: readonly (string | number)[] = []): KeptValue | undefined {
    if (this.#committed) this.release();
    const at = this.at([], key);
    const inView = this.peek(at) !== undefined || (this.buffer?.hasHardWrite(at) ?? false);
    const whole = [...at, ...inside];
    // A copy of a root value was dated when `own` took it.
    const dated = this.buffer?.isFromRoot(at, at.length) ?? false;
    const seenAt = dated ? undefined : inView ? this.#pinnedAt : this.log?.length;
    const value = inView
      ? this.peek(whole)
      : nativeGet({ [key]: this.state.getValue(this._address, [], key) }, [key, ...inside]);
    if (!isContainer(value)) return undefined;
    const buffer = this.getTransactionBuffer();
    const kept = buffer.keep(value, inView ? this.baseAt(whole) : value);
    const read = (how: keyof KeptValue) => (place?: readonly (string | number)[]) => {
      // Asked after the commit or a discard, it is no read of what the frame does next.
      if (this.buffer === buffer && !this.#committed) this.sawAt(seenAt);
      return kept[how](place);
    };
    return { peek: read('peek'), own: read('own') };
  }

  /**
   * Reads a value as this step sees it, with its own writes. Only look at it: to change it, use `write()`.
   *
   * The frame's read order (law 3):
   *
   *    1. staged writes + first-touch snapshot — `buffer.get` over its workingCopy when the buffer
   *       exists, else `nativeGet` over the zero-clone first-touch base (the buffer's base IS that
   *       view). A defined value or a path covered by a hard set/delete returns from this tier,
   *       including undefined. Merges alone do not mask unresolved reads;
   *    2. LIVE state via `SharedMemory · getValue` for unresolved, unshadowed keys, including its
   *       address→root fallback. After the first write, a returned live container may share the diff
   *       base, so `TransactionBuffer · detachBase` protects that base before it goes out: a borrowed
   *       in-place edit (out of contract) written back is still recorded.
   *
   * At the root, deletion stays undefined in the next stage unless rewritten. In a namespace,
   * release ends the stage's mask and the next stage may read an existing global value. This is
   * the existing namespace fallback, not a persistent tombstone.
   *
   * Reads never construct the buffer (#13): a frame that never writes performs zero clones of the
   * shared state.
   *
   * @param path The way to it when it lies inside another value, or `[]`.
   * @param key Its name.
   */
  read(path: string[], key?: string): unknown {
    return this.readValue(path, key);
  }

  /**
   * Reads a value, and keeps its name for the writes that come after it. For that, set `writeProvenance` in
   * `useEncoding()`.
   *
   * Read once and retain its name in the per-write prefix. With
   * `nestedReadTracking`, the SAME traversal selects the canonical absolute
   * path, including address-to-root fallback. No second value read is needed.
   * Otherwise this is the historical `read` then `noteRead` sequence. A keyless
   * read has no precise key to retain. Internal/silent reads must use `read`.
   *
   * @param path The way to it when it lies inside another value, or `[]`.
   * @param key Its name.
   */
  readTracked(path: string[], key?: string): unknown {
    return trackedRead(this.#sourcePort(path, key), key);
  }

  /** One native read plus a bounded value-free descriptor. Existing string verdicts are unchanged.
   * An optional value-free verdict runs synchronously AFTER the read, once, even without capture.
   * Its exception is the caller's exception; collector failure must never swallow or replay it. */
  readWithSource(
    path: string[],
    key: string,
    owner: ReadSourceOwner,
    privacy: 'visible' | 'redacted' | (() => 'visible' | 'redacted') = 'visible',
  ): { value: unknown; occurrence: ReadSourceOccurrence | undefined } {
    const { value, occurrence } = readSource(this.#sourcePort(path, key), path, key, owner, privacy);
    return { value, occurrence };
  }

  /** One winning native traversal plus optional owned literal segments. No privacy-history or semantic-use claim. */
  readWithLocation(path: string[], key?: string): LocatedRead;
  readWithLocation(
    path: string[],
    key: string,
    owner: ReadSourceOwner,
    privacy?: 'visible' | 'redacted' | (() => 'visible' | 'redacted'),
  ): LocatedRead;
  readWithLocation(
    path: string[],
    key?: string,
    owner?: ReadSourceOwner,
    privacy: 'visible' | 'redacted' | (() => 'visible' | 'redacted') = 'visible',
  ): LocatedRead {
    return locatedRead(this.#sourcePort(path, key), path, key, arguments.length >= 3, owner, privacy);
  }

  #sourcePort(path: string[], key?: string): SourceReadPort & TrackedReadPort {
    return {
      capture: () => {
        const bound = captureFor(this.state);
        return bound && bound === captureFor(this.log) ? bound : undefined;
      },
      sourceFrame: () => this.#sourceFrame,
      touch: () => this.firstTouch(),
      read: (observation) => this.readValue(path, key, observation),
      tracks: () => this.nestedReadTracking,
      track: (observation) => this.noteCanonicalRead(path, key as string, observation),
      plainRead: () => this.read(path, key),
      legacyNote: () => this.noteRead(path, key as string),
      address: () => this._address,
    };
  }

  private readValue(path: string[], key?: string, observation?: NativeReadObservation): unknown {
    const address = this._address;
    const at = this.at(path, key as string);
    resetLocationCandidate(observation);
    if (this.buffer?.isFromRoot(at, address.length + 1)) return this.readInherited(at, observation);
    const fromSnapshot = this.buffer
      ? this.borrowedReads
        ? this.buffer.peek(at, observation)
        : this.buffer.get(at, undefined, observation)
      : nativeGet(this.firstTouch(), at, undefined, observation);
    if (typeof fromSnapshot !== 'undefined' || this.buffer?.hasHardWrite(at)) {
      if (observation) observation.selectedAddress = address;
      this.sawAt(this.#pinnedAt);
      return fromSnapshot;
    }
    if (observation) observation.live = true;
    resetLocationCandidate(observation);
    this.sawAt(this.log?.length);
    const live = this.state.getValue(this._address, path, key, observation);
    // Tier 2 after the first write: keep the diff base exact (see above).
    if (this.buffer && !this.borrowedReads && live !== null && typeof live === 'object') this.buffer.detachBase(at);
    return live;
  }

  /**
   * A read of a root value the step took its own copy of ({@link own}). The answer is the copy, with the step's
   * edits. It is still a read of the ROOT, and is observed as one; `own` dated it when it took the copy.
   */
  private readInherited(at: string[], observation?: NativeReadObservation): unknown {
    const [key, ...inside] = at.slice(this._address.length);
    const root = [...this._address, key];
    const copy = this.borrowedReads ? this.buffer?.peek(root) : this.buffer?.get(root);
    if (observation) observation.selectedAddress = [];
    return nativeGet({ [key]: copy }, [key, ...inside], undefined, observation);
  }

  /**
   * Put a tracked read's historical user-level key on the prefix (law 5).
   * Canonical mode uses the native `readTracked` / `readWithSource` traversal,
   * so this legacy notification is a no-op there: a name alone cannot select
   * an address without repeating the value read or guessing its source.
   */
  noteRead(path: readonly string[], key: string): void {
    if (this.encoding?.writeProvenance === 'reads-prefix' && !this.nestedReadTracking) {
      this.readKeysCanonical ??= false;
      (this.readKeys ??= new Set()).add(path.length > 0 ? [...path, key].join('.') : key);
    }
  }

  private noteCanonicalRead(path: readonly string[], key: string, observation: NativeReadObservation): void {
    if (this.encoding?.writeProvenance !== 'reads-prefix') return;
    // `readValue` always selects this from the actual native traversal. Never
    // invent the frame's address when no selection was observed.
    if (observation.selectedAddress === undefined) return;
    this.readKeysCanonical ??= true;
    (this.readKeys ??= new Set()).add(normaliseStateKey([...observation.selectedAddress, ...path, key]));
  }

  /** Record a delivered answer's native identity under the existing reads-prefix dial.
   * The producer owns live-stage/attempt attribution; this port checks canonical grammar only. */
  noteReadAttempt(attemptId: string): void {
    if (this.encoding?.writeProvenance !== 'reads-prefix') return;
    if (!parseAttemptId(attemptId)) throw new TypeError('noteReadAttempt requires a canonical attempt id');
    const window = (this.readAttempts ??= new Set());
    if (!window.delete(attemptId) && window.size === READ_ATTEMPT_LIMIT) {
      window.delete(window.values().next().value!);
      const omitted = this.readAttemptsOmitted ?? 0;
      this.readAttemptsOmitted = omitted < Number.MAX_SAFE_INTEGER ? omitted + 1 : omitted;
    }
    window.add(attemptId);
  }

  /**
   * Live committed state at `key`: at the frame's address, else at the root — never the stage's own
   * view. Typed as `SharedMemory · getValue` types it, which `StageContext · getRoot` hands on.
   */
  readLive(key: string) {
    this.sawAt(this.log?.length);
    return this.state.getValue(this._address, [], key);
  }

  /** Live committed state at `key` at the root — typed as `SharedMemory · getValue` (`StageContext · getGlobal`). */
  readGlobal(key: string) {
    this.sawAt(this.log?.length);
    return this.state.getValue([], [], key);
  }

  /**
   * Read live ROOT state once and retain that known root name. Mapper reads
   * use this port rather than the frame's pinned view or address fallback.
   * `readGlobal` remains silent. Failed reads retain no prefix.
   */
  readGlobalTracked(key: string) {
    const value = this.readGlobal(key);
    if (this.nestedReadTracking) this.noteCanonicalRead([], key, { dataOnly: true, selectedAddress: [] });
    else this.noteRead([], key);
    return value;
  }

  /**
   * Note what one READ of committed state saw: the log's length at the moment the value it was
   * answered with was current. For a read answered from the first-touch view that is the moment the
   * view was pinned, however much later the read is made; for a read of live state it is now.
   *
   * WHY ONE DOOR: a reader dates this step's reads from these two numbers alone (`readWindow.ts`).
   * A read that did not pass here could be of a commit the record says the step never saw, and the
   * walk back would leave out the step that really wrote what was read. So the places this frame
   * hands out a value of `state` to be read are the callers, and
   * `test/lib/memory/read-window-writer.test.ts` pins that there is no other.
   *
   * WHY A READ, NOT A TOUCH. The view is also pinned by the frame's first WRITE (the buffer diffs
   * against it) and by a report that only compares (`peek`, `baseAt`). Neither is a read of the
   * step. Counted as one, a step that read a key early and wrote late (a subflow mount: its input
   * mapping reads when it starts, its output mapping writes when the subflow has run) looked as if
   * it had read again at its write, and every sibling that committed in between became a possible
   * source of what it had read before. Counted as one, a report that runs only in development would
   * also change the bytes of the record.
   *
   * The reads are not always in the order of what they saw (a live read, then a read answered from
   * a view pinned earlier by a write), so the earliest and the latest are kept as such.
   */
  private sawAt(length: number | undefined): void {
    if (length === undefined) return;
    if (this.#beganAt === undefined || length < this.#beganAt) this.#beganAt = length;
    if (this.#sawUntil === undefined || length > this.#sawUntil) this.#sawUntil = length;
  }

  /** Did a staged op touch `path` — on it, above it or below it? (A report's question; never the hot path.) */
  wasStaged(path: (string | number)[]): boolean {
    return this.buffer !== undefined && this.buffer.wasStaged(path);
  }

  /**
   * The value at `path` in what the stage has seen — its working copy once it wrote, else its
   * first-touch base — WITHOUT taking a private copy: for a report that only compares.
   */
  peek(path: (string | number)[]): unknown {
    return this.buffer ? this.buffer.peek(path) : nativeGet(this.firstTouch(), path);
  }

  /** The value at `path` in the first-touch base — committed state as the frame first touched it. */
  baseAt(path: (string | number)[]): unknown {
    return nativeGet(this.firstTouch(), path);
  }

  /**
   * Ends the step: all that it wrote becomes part of the state at once, and the log gets one entry.
   *
   * Write the prepared rows and stamp through the record's ordinary commit path.
   *
   * @param stampOf A function that says which step it was: `{ stage, stageId, runtimeStageId }`.
   */
  commit(stampOf: () => CommitStamp): void {
    this.#commit(stampOf);
  }

  /** Prepare a one-use observation of a native commit on this frame and its live store. */
  observeCommit(): CommitObservation {
    return observeFrameCommit(this.state, (stampOf, attempt) => this.#commit(stampOf, attempt));
  }

  #commit(stampOf: () => CommitStamp, attempt?: CommitAttempt): void {
    const evaluationAt = this.#captureEvaluations ? this.#pinnedAt ?? this.log?.length : undefined;
    this.dropUnwritten(); // a step that was only handed copies commits like one that only read
    const payload = this.buffer?.commit();
    // View dating is independent of the step's reads. See RecordFrame/README.md.
    const viewAt = payload?.trace.some(isViewRow) ? this.#pinnedAt : undefined;
    const into = { state: this.state, mirror: this._mirror, log: this.log, evaluationAt };
    recordCommit(payload, stampOf(), into, this.#beganAt, this.#sawUntil, viewAt, attempt);
    this.#committed = true;
  }

  /**
   * Lets go of the state after `commit()`, so that its old versions do not fill the memory.
   *
   * End the frame's hold on state (#13b, law 6): drop the buffer (its working copy and whatever private
   * copies its reads took) and the first-touch base (a reference that pins one committed-state
   * GENERATION). Both re-create lazily: a later read re-anchors on the CURRENT committed state, and a
   * later write builds a fresh buffer on it — so a second commit diffs against the state after the
   * first. (A write after a commit releases first if the caller did not, so that holds either way;
   * what the caller's own release adds is WHEN the hold ends.) Without the release, the execution
   * tree — which retains every frame for the lifetime of the run — retains one state generation per
   * executed stage (measured O(N²) before copy-on-write; a 500-iteration agent OOMed a default Node
   * heap, backlog #18).
   */
  release(): void {
    if (this.#sourceFrame) {
      try {
        captureFor(this.log)?.end(this.#sourceFrame, 'released');
      } catch {
        captureFor(this.log)?.poison();
      }
      this.#sourceFrame = undefined;
    }
    this.buffer = undefined;
    this.base = undefined;
    this.#pinnedAt = undefined;
    this.#beganAt = undefined;
    this.#sawUntil = undefined;
    this.#committed = false;
  }

  /**
   * Throws away all that the step has read and written so far, for example before a second try. The log gets no
   * entry.
   *
   * Throw away everything the frame staged and read (law 6): the buffer, the first-touch base (the next
   * attempt re-anchors on committed state as it stands NOW) and the readKeys list — a discarded
   * attempt's reads must never reach the next attempt's `TraceEntry.readKeys`, or a backward slice
   * would follow an edge that no committed write ever had. Nothing is recorded.
   */
  discard(): void {
    const sourceFrame = this.#sourceFrame;
    this.release();
    try {
      if (sourceFrame) captureFor(this.log)?.end(sourceFrame, 'discarded');
    } catch {
      captureFor(this.log)?.poison();
    }
    this.readKeys = undefined;
    this.readAttempts = undefined;
    this.readAttemptsOmitted = undefined;
  }
}
