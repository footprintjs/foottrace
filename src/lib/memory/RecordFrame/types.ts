import type { OpVerb } from '../deltaEncoding.js';
import type { CommitValuesMode, WriteProvenanceMode } from '../types.js';

/**
 * Encoding policy held by reference and swapped whole (`useEncoding`).
 * The engine hands the run's frozen policy itself. The frame captures
 * nested-read mode and evaluation capture when the policy is selected.
 * Defaults to full values with neither read prefixes nor evaluation capture.
 */
export interface RecordEncoding {
  readonly commitValues: CommitValuesMode;
  readonly writeProvenance: WriteProvenanceMode;
  /** With reads-prefix, retain final unchanged assignments beside each commit's trace. Default false. */
  readonly captureEvaluations?: boolean;
  /**
   * Canonical, addressed read prefixes from `readTracked` / `readWithSource`.
   * Default false keeps historical user-level dotted `noteRead` keys. Silent
   * `read` calls stay silent; this dial does not inspect objects or collect reads.
   */
  readonly nestedReadTracking?: boolean;
  /**
   * What a read hands out once the step has written. Default false: a private copy, made once per value, in
   * case the caller edits it. True: the value as it is, with no copy. The caller then promises never to edit
   * what a read returned, and asks `RecordFrame.own` for a value it hands on to be edited, for one it writes under
   * another key and may edit there, and for a list item it merges back into its own list (a merge tells items
   * apart by identity). Some results can differ from the default; `RecordFrame/README.md` lists them.
   */
  readonly borrowedReads?: boolean;
}

/**
 * What a stage can stage (law 7) — the transaction buffer's op verbs (`deltaEncoding.ts · OpVerb`), one
 * union. `append` is not one: it is how the log encodes a grown array (`'delta'`).
 */
export type WriteVerb = OpVerb;

/**
 * The bytes of a redaction verdict for one write (law 7): which of it the commit log and the redacted
 * mirror must not show. The engine decides it (`redaction.ts · decideWrite`); the frame only writes it.
 */
export interface WriteScrub {
  /** `true` hides the whole value: the record holds `REDACTED` (`LOG_PLACEHOLDER`) in its place. */
  readonly whole?: boolean;
  /** Hides only these parts of the value. Each is a path inside it, such as `card.number` (`LOG_PLACEHOLDER` at each one that holds a value). */
  readonly fields?: readonly string[];
}

/** A value the step had under a key (`RecordFrame.keep`), still there once a write has taken it away. */
export interface KeptValue {
  /** The value, or the place `inside` it, to look at. */
  peek(inside?: readonly (string | number)[]): unknown;
  /** The same as the step's own copy, with the edits it made there: to edit, or to write under another key. */
  own(inside?: readonly (string | number)[]): unknown;
}
