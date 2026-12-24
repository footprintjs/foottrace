import type { LogAddress } from '../memory/eventPosition.js';
import type { RecordSink } from '../memory/sink.js';
import type { RegisteredCode } from '../memory/honesty.js';

/** Host-bound lookup identity, not producer authentication or authorization from file contents. */
export interface ObservationSubject {
  readonly nativeAddress: LogAddress;
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly attemptId?: string;
  readonly operationRef: string;
}
export interface ObservationInput {
  readonly event: string;
  readonly observedAt?: { readonly clock: string; readonly elapsedMs: number };
  readonly facts?: Readonly<Record<string, string | number | boolean | null>>;
}
export interface ObservationRow extends ObservationInput {
  readonly sequence: number;
  readonly evidenceRef: string;
}
export interface ObservationLimits {
  readonly maxRows?: number;
  readonly maxBytes?: number;
  readonly maxRowBytes?: number;
}
export type ObservationOmission = RegisteredCode<'invalid-data' | 'row-limit' | 'byte-limit'>;
export type ObservationGapCode = RegisteredCode<
  | 'not-collected'
  | 'unsupported-version'
  | 'invalid-data'
  | 'scope-mismatch'
  | 'incomplete-record'
  | 'missing-note'
  | 'duplicate-sequence'
  | 'count-mismatch'
  | 'omitted'
  | 'row-limit'
  | 'byte-limit'
  | 'unread-entry'
>;
export interface ObservationGap {
  readonly code: ObservationGapCode;
  readonly sequence?: number;
}
export interface ObservationEvidence {
  readonly status: 'collected' | 'partial' | 'not-collected';
  readonly authenticity: 'unverified';
  readonly subjectBinding: 'matched' | 'unmatched';
  readonly rows: readonly ObservationRow[];
  readonly gaps: readonly ObservationGap[];
}
export interface ObservationWriter {
  /**
   * Adds one thing that was seen. The answer says whether it was taken.
   *
   * Accepted for EventLog dispatch only; never a promise of durable storage or external delivery.
   *
   * @param input `{ event, observedAt, facts }`: what happened, when it was on which clock, and the details.
   */
  note(
    input: unknown,
  ):
    | { readonly status: 'noted'; readonly sequence: number }
    | { readonly status: 'omitted'; readonly reason: ObservationOmission | 'closed' };
  /**
   * Ends the list. Without it, a reader treats the list as not complete.
   *
   * Once only. A later callback cannot change the sealed observation cut.
   */
  close(): void;
}
export interface ObservationRecordOptions {
  /** Where the notes go, for example `memorySink()`. */
  readonly sink: RecordSink;
  /** The address of this list. It is a log of its own, beside the run. */
  readonly address: LogAddress;
  /** What was seen: which run, which step of it, and which call. */
  readonly subject: ObservationSubject;
  /** Smaller limits than those in `OBSERVATION_LIMITS`. */
  readonly limits?: ObservationLimits;
}
export interface ObservationReadRequest {
  /** The address of the list. */
  readonly address: LogAddress;
  /** What the list must be about. One about something else is not read. */
  readonly subject: ObservationSubject;
  /** Smaller limits than those in `OBSERVATION_LIMITS`. */
  readonly limits?: ObservationLimits;
}
export type ObservationErrorCode = 'invalid-options' | 'invalid-data' | 'byte-limit';
/** Fixed refusal text; never includes payloads, callback errors, private names or provider messages. */
export class ObservationError extends Error {
  constructor(readonly code: ObservationErrorCode) {
    super('Observation record refused: ' + code);
    this.name = 'ObservationError';
  }
}
