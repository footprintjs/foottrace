import { bindCapture, captureFor, nextSourceSegment } from '../read-sources/bindings.js';
import type { LogAddress } from '../memory/eventPosition.js';
import { EventLog } from '../memory/EventLog.js';
import type { RecordSink } from '../memory/sink.js';
import type { SharedMemory } from '../memory/SharedMemory.js';
import { sourceAddress, sourceLimits, sourceOwn, sourceNamespaces } from '../read-sources/admission.js';
import { ReadSourceCapture } from '../read-sources/capture.js';
import type { ReadSourceLimits, ReadSourceSnapshot } from '../read-sources/types.js';
import type { LogCollects } from '../run-evidence/kinds.js';

export interface ReadSourceRecordOptions {
  readonly limits?: Partial<ReadSourceLimits>;
  readonly sink?: RecordSink;
  /** Run evidence beside this log; requires a sink. Omit to keep evidence off. */
  readonly collects?: Pick<LogCollects, 'reads'>;
  /** Native heap namespaces known before base cloning. Undeclared late namespaces have no exact base. */
  readonly stateAddresses?: readonly (readonly string[])[];
}
export interface ReadSourceRecord {
  readonly log: EventLog;
  snapshot(): ReadSourceSnapshot;
  /** End source ownership without deleting history or changing the native log's outcome. */
  retire(): void;
  /** Start a fresh observation segment on this same retired heap/log cut once, or withhold. */
  continueSegment?(): ReadSourceRecord | undefined;
}

/** Admit only own data; the same EventLog still validates and versions the declaration. */
function sourceCollects(given: unknown): Pick<LogCollects, 'reads'> | undefined {
  if (given === undefined) return undefined;
  let array: boolean;
  try {
    array = Array.isArray(given);
  } catch {
    throw new TypeError('read sources: invalid collects');
  }
  if (given === null || typeof given !== 'object' || array) {
    throw new TypeError('read sources: invalid collects');
  }
  return { reads: sourceOwn(given, 'reads') as LogCollects['reads'] };
}

/** Open a NEW opted-in log from this heap's current state; never retrofit or relabel an existing log. */
export function createReadSourceRecord(
  state: SharedMemory,
  addressInput: LogAddress,
  options?: ReadSourceRecordOptions,
): ReadSourceRecord {
  const address = sourceAddress(addressInput);
  const limits = sourceLimits(options === undefined ? undefined : sourceOwn(options, 'limits'));
  const namespaces = sourceNamespaces(options === undefined ? undefined : sourceOwn(options, 'stateAddresses'), limits);
  const collects = sourceCollects(options === undefined ? undefined : sourceOwn(options, 'collects'));
  if (captureFor(state) && !captureFor(state)!.retired) throw new TypeError('read sources: heap already bound');
  const before = state.getState();
  const sink = options === undefined ? undefined : (sourceOwn(options, 'sink') as RecordSink | undefined);
  if (collects !== undefined && !sink) throw new TypeError('read sources: collects requires a sink');
  const capture = new ReadSourceCapture(address, nextSourceSegment(state), limits);
  // Inspect descriptors before base cloning can turn an accessor result into an apparent data slot.
  try {
    capture.index.seed(before);
    for (const namespace of namespaces) capture.index.seed(before, namespace);
  } catch {
    capture.poison();
  }
  bindCapture(state, capture); // reserve binding before clone/opened-sink callbacks can re-enter.
  let log: EventLog;
  try {
    log = new EventLog(before, sink ? { sink, address, ...(collects === undefined ? {} : { collects }) } : undefined);
  } catch (error) {
    capture.retire();
    throw error;
  }
  log.bindAddress(address.logRunId, address.drillPath);
  if (state.getState() !== before) capture.poison(); // clone/opened-sink reentrancy is not an exact base.
  bindCapture(log, capture);
  return sourceRecord(new WeakRef(state), log, capture);
}

/** The book must never keep a heap or any of its generations alive. */
function sourceRecord(heap: WeakRef<SharedMemory>, log: EventLog, capture: ReadSourceCapture): ReadSourceRecord {
  let through: number | undefined;
  return Object.freeze({
    log,
    snapshot: () => capture.snapshot(),
    retire() {
      if (capture.retired) return;
      through = log.length;
      capture.retire();
    },
    continueSegment(): ReadSourceRecord | undefined {
      const state = heap.deref();
      if (
        !state ||
        !log.address ||
        through !== log.length ||
        captureFor(state) !== capture ||
        captureFor(log) !== capture
      )
        return undefined;
      // No callbacks, sink calls, state enumeration or prefix reconstruction between
      // the native binding check and transfer. A fresh book cannot claim this log.
      try {
        const next = capture.continuation();
        if (!next || nextSourceSegment(state) !== next.segment) return undefined;
        bindCapture(state, next);
        bindCapture(log, next);
        return sourceRecord(heap, log, next);
      } catch {
        return undefined;
      }
    },
  });
}
