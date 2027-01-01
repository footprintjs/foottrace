import { decodeRecordCapture } from '../evidence/recordCapture/decode.js';
import { witness } from '../evidence/recordCapture/shape.js';
import type { CaptureObservation } from '../evidence/recordCapture/types.js';
import { addressOf, recordList, recordName, recordOwn, spend } from '../evidence/recordData.js';
import { ownJson } from '../owned-json/admit.js';
import { DELIM } from '../record-paths/codec.js';
import { admitBundle, isPlainish } from '../time-travel/bundles.js';
import { listGaps } from '../time-travel/replayRows.js';
import { lastWriterPosition } from './commitLogUtils.js';
import type { LogAddress } from './eventPosition.js';
import { between, lowerBound, relation, rootOf } from './keyPaths.js';
import { savedWriteRestriction, type WriteRestriction } from './savedWriteRestriction.js';
import { trackedReadNames } from './stageReadNames.js';
import type { CommitBundle, TraceEntry } from './types.js';
import type {
  UnchangedWrite,
  UnchangedWriteGap,
  UnchangedWriteGapReason,
  UnchangedWriteRecording,
  UnchangedWriteResult,
} from './unchangedWriteTypes.js';
import { isVerb } from './verbs.js';

const MAX_RECORD_FIELDS = 1_000_000;
const EMPTY_RESULT: UnchangedWriteResult = Object.freeze({ writes: Object.freeze([]), gaps: Object.freeze([]) });
const GAP_CODES = {
  'ambiguous-key': 'invalid-data',
  'child-namespace': 'scope-mismatch',
  'repeated-stage': 'invalid-data',
  'scope-mismatch': 'scope-mismatch',
  redacted: 'redacted',
  'tracking-unverified': 'not-collected',
  'write-bag-missing': 'not-collected',
  'tracking-disabled': 'not-collected',
  malformed: 'invalid-data',
  'commit-gap': 'incomplete-record',
  'window-incomplete': 'incomplete-record',
  'undefined-write': 'not-collected',
} as const satisfies Record<UnchangedWriteGapReason, UnchangedWriteGap['code']>;

type Budget = { left: number };
type Positions = Map<string, number[]>;
type Stage = { readonly node: object; readonly id: unknown; readonly child: boolean };
type Prepared = {
  read(key: string, beforeIdx?: number): UnchangedWriteResult;
  observedBefore(key: string, beforeIdx: number, fromIdx?: number): readonly string[];
};

function gap(reason: UnchangedWriteGapReason, commitIdx?: number): UnchangedWriteGap {
  return Object.freeze({ code: GAP_CODES[reason], reason, ...(commitIdx === undefined ? {} : { commitIdx }) });
}

function missing(reason: UnchangedWriteGapReason, commitIdx?: number): UnchangedWriteResult {
  return Object.freeze({ writes: EMPTY_RESULT.writes, gaps: Object.freeze([gap(reason, commitIdx)]) });
}

function unavailable(reason: UnchangedWriteGapReason): Prepared {
  const result = missing(reason);
  return { read: () => result, observedBefore: () => [] };
}

function list(value: unknown, budget: Budget): readonly unknown[] {
  const items = recordList(value, budget.left);
  spend(budget, items.length);
  return items;
}

// Replay needs the actual operands. Copy only the saved data fields through
// descriptors, under one limit for the entire log. Never walk unrelated metadata.
function savedEvidence(recording: unknown, items: readonly unknown[]) {
  const initial = recordOwn(recording, 'initialState');
  const patches = items.map((item) => {
    const overwrite = recordOwn(item, 'overwrite');
    const updates = recordOwn(item, 'updates');
    // An absent overwrite cannot attest to a clear, even when {} could.
    return { ...(overwrite === undefined ? {} : { overwrite }), ...(updates === undefined ? {} : { updates }) };
  });
  const data = ownJson([initial === undefined ? {} : initial, ...patches], {
    maxDepth: 512,
    maxNodes: MAX_RECORD_FIELDS,
    maxFields: MAX_RECORD_FIELDS,
    maxStringBytes: Number.MAX_SAFE_INTEGER,
    maxBytes: Number.MAX_SAFE_INTEGER,
    maxSortWork: 0,
  });
  if (!Array.isArray(data) || !isPlainish(data[0])) throw new TypeError();
  return { base: data[0], patches: data.slice(1) };
}

function admitLog(raw: unknown, budget: Budget, saved?: unknown) {
  const emptyPatch = Object.freeze({});
  const items = list(raw, budget);
  const evidence = saved === undefined ? undefined : savedEvidence(saved, items);
  const replay: CommitBundle[] = [];
  const log = Object.freeze(
    items.map((item, position) => {
      const idx = recordOwn(item, 'idx');
      if (idx !== undefined && idx !== position) throw new TypeError();
      const runtimeStageId = recordName(recordOwn(item, 'runtimeStageId'));
      const stageId = recordName(recordOwn(item, 'stageId'));
      const phase = recordOwn(item, 'phase');
      if (phase !== undefined && phase !== 'repeat' && phase !== 'exit') throw new TypeError();
      const trace = list(recordOwn(item, 'trace'), budget).map((row): TraceEntry => {
        const path = recordName(recordOwn(row, 'path'), true);
        const verb = recordOwn(row, 'verb');
        if (!isVerb(verb)) throw new TypeError();
        if (evidence && Object.hasOwn(row as object, 'cleared')) {
          if (recordOwn(row, 'cleared') !== true) throw new TypeError();
          return Object.freeze({ path, verb, cleared: true });
        }
        return Object.freeze({ path, verb });
      });
      const paths = recordOwn(item, 'redactedPaths');
      const redactedPaths = list(paths === undefined ? [] : paths, budget).map((path) => recordName(path, true));
      Object.freeze(trace);
      Object.freeze(redactedPaths);
      if (evidence) {
        const checked = admitBundle({ runtimeStageId, trace, redactedPaths, ...evidence.patches[position] });
        if (typeof checked === 'string') throw new TypeError();
        replay.push(checked);
      }
      // The writer index only needs names. Keep data out of the index and the result.
      return Object.freeze({
        idx,
        runtimeStageId,
        stageId,
        stage: stageId,
        phase,
        trace,
        redactedPaths,
        overwrite: emptyPatch,
        updates: emptyPatch,
      });
    }),
  );
  // Broken commits invalidate the join. Whether a list edit is possible
  // depends on state, so replay only the prefix the caller asks about.
  return { log, prefix: evidence && ((end: number) => listGaps(replay.slice(0, end), evidence.base).length === 0) };
}

function admitStages(tree: unknown, budget: Budget): ReadonlyMap<string, Stage | null> {
  const stages = new Map<string, Stage | null>();
  if (tree === undefined) return stages;
  const pending: Array<{ node: unknown; child: boolean }> = [];
  const push = (items: readonly unknown[], child: boolean) => {
    for (const node of items) pending.push({ node, child });
  };
  push(Array.isArray(tree) ? list(tree, budget) : [tree], false);
  const seen = new Set<object>();
  while (pending.length) {
    const { node, child } = pending.pop()!;
    spend(budget, 1);
    if (node === null || typeof node !== 'object' || Array.isArray(node) || seen.has(node)) throw new TypeError();
    seen.add(node);
    const runtimeStageId = recordOwn(node, 'runtimeStageId');
    if (runtimeStageId !== undefined) {
      const id = recordName(runtimeStageId);
      const stage = { node, id: recordOwn(node, 'id'), child: child || recordOwn(node, 'subflowId') !== undefined };
      stages.set(id, stages.has(id) ? null : stage);
    }
    const next = recordOwn(node, 'next');
    const children = recordOwn(node, 'children');
    const branches = recordOwn(node, 'branches');
    if (next !== undefined) pending.push({ node: next, child });
    if (children !== undefined) push(list(children, budget), true);
    if (branches !== undefined) for (const chain of list(branches, budget)) push(list(chain, budget), true);
  }
  return stages;
}

function captureOf(
  recording: unknown,
  address: LogAddress,
  runId: string,
  log: readonly CommitBundle[],
): CaptureObservation | undefined {
  try {
    const reference = witness(recordOwn(recording, 'captureWitness'));
    if (reference?.runId !== runId) return undefined;
    return decodeRecordCapture({ captureWitness: reference, capture: recordOwn(recording, 'capture') }, address, log);
  } catch {
    return undefined;
  }
}

function addPosition<K extends string>(index: Map<K, number[]>, key: K, position: number): void {
  const entries = index.get(key);
  if (entries) entries.push(position);
  else index.set(key, [position]);
}

function ownKeys(value: unknown, budget: Budget): readonly string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError();
  const keys = Object.getOwnPropertyNames(value);
  spend(budget, keys.length);
  return keys;
}

function storedReads(node: object, budget: Budget): readonly string[] {
  const bag = recordOwn(node, 'stageReads');
  const names: Record<string, null> | undefined = bag === undefined ? undefined : Object.create(null);
  if (names)
    for (const name of ownKeys(bag, budget)) {
      const slot = Object.getOwnPropertyDescriptor(bag, name);
      if (!slot || !Object.hasOwn(slot, 'value')) throw new TypeError();
      if (slot.enumerable) names[name] = null;
    }
  return Object.freeze(trackedReadNames(node, names, (count) => spend(budget, count)));
}

function stageGap(
  stage: Stage | null | undefined,
  bundle: CommitBundle,
  stageCount: number | undefined,
  treeMissing: boolean,
): UnchangedWriteGapReason | undefined {
  if (bundle.phase !== undefined || stageCount !== 1 || stage === null) return 'repeated-stage';
  if (treeMissing) return 'write-bag-missing';
  if (stage === undefined || stage.id !== bundle.stageId) return 'scope-mismatch';
  if (stage.child) return 'child-namespace';
  return undefined;
}

function indexRecording(
  log: readonly CommitBundle[],
  stages: ReadonlyMap<string, Stage | null>,
  capture: CaptureObservation | WriteRestriction | undefined,
  treeMissing: boolean,
  budget: Budget,
  includeObserved: boolean,
  prefix?: (end: number) => boolean,
): Prepared {
  const counts = new Map<string, number>();
  for (const bundle of log) counts.set(bundle.runtimeStageId, (counts.get(bundle.runtimeStageId) ?? 0) + 1);
  const writes: Positions = new Map();
  const undefinedWrites: Positions = new Map();
  const redactions: Positions = new Map();
  const observations = new Map<number, UnchangedWrite>();
  const verified = includeObserved ? new Set<number>() : undefined;
  const stageGaps = new Map<UnchangedWriteGapReason, number[]>();
  for (const [position, bundle] of log.entries()) {
    for (const path of bundle.redactedPaths) addPosition(redactions, rootOf(path), position);
    const covered = capture && position >= capture.commits.from && position < capture.commits.to ? capture : undefined;
    const live = covered && 'channels' in covered ? covered : undefined;
    const channel = live?.channels.writes;
    const stage = stages.get(bundle.runtimeStageId);
    const reason =
      covered && 'reason' in covered
        ? covered.reason
        : channel?.reasons.includes('redacted')
        ? 'redacted'
        : channel?.status === 'disabled'
        ? 'tracking-disabled'
        : stageGap(stage, bundle, counts.get(bundle.runtimeStageId), treeMissing);
    if (reason !== undefined) {
      addPosition(stageGaps, reason, position);
      continue;
    }
    try {
      const node = stage!.node;
      const bag = recordOwn(node, 'stageWrites');
      const tracked = channel?.status === 'collected' && live?.boundary === 'completed';
      if (!tracked) {
        addPosition(
          stageGaps,
          channel && live?.boundary !== 'completed'
            ? 'window-incomplete'
            : bag === undefined
            ? 'write-bag-missing'
            : 'tracking-unverified',
          position,
        );
      }
      if (bag === undefined) continue;
      const present: string[] = [];
      const omitted: string[] = [];
      for (const name of ownKeys(bag, budget)) {
        const slot = Object.getOwnPropertyDescriptor(bag, name);
        if (!slot || !Object.hasOwn(slot, 'value') || !slot.enumerable) throw new TypeError();
        if (name.includes(DELIM) || name.includes('.')) continue;
        if (slot.value !== undefined) present.push(name);
        // Bare JSON drops these slots. Neither bare form establishes they were retained.
        else if (tracked) omitted.push(name);
      }
      if (present.length) {
        const readKeys = storedReads(node, budget);
        observations.set(
          position,
          Object.freeze({
            commitIdx: position,
            runtimeStageId: bundle.runtimeStageId,
            stageId: bundle.stageId,
            readKeys,
          }),
        );
        for (const name of present) addPosition(writes, name, position);
        if (tracked) verified?.add(position);
      }
      for (const name of omitted) addPosition(undefinedWrites, name, position);
    } catch {
      addPosition(stageGaps, 'malformed', position);
    }
  }

  return {
    observedBefore(key, beforeIdx, fromIdx = 0) {
      if (
        !verified ||
        key.includes(DELIM) ||
        key.includes('.') ||
        !Number.isSafeInteger(beforeIdx) ||
        beforeIdx < 0 ||
        beforeIdx > log.length
      )
        return [];
      if ((redactions.get(key)?.[0] ?? beforeIdx) < beforeIdx) return [];
      const positions = writes.get(key) ?? [];
      const observed = new Set<string>();
      for (let index = lowerBound(positions, fromIdx); index < positions.length; index++) {
        const position = positions[index];
        if (position >= beforeIdx) break;
        spend(budget, 1);
        if (!verified.has(position)) continue;
        const committed = log[position].trace.some(({ path }) => {
          spend(budget, 1 + path.length);
          return relation(path, key) !== undefined;
        });
        const retained = observations.get(position);
        if (!committed && retained) observed.add(retained.stageId);
      }
      return [...observed];
    },
    read(key, beforeIdx = log.length) {
      if (typeof key !== 'string' || !Number.isSafeInteger(beforeIdx) || beforeIdx < 0 || beforeIdx > log.length) {
        return missing('malformed');
      }
      if (key.includes(DELIM) || key.includes('.')) return missing('ambiguous-key');
      if (prefix && !prefix(beforeIdx)) return missing('commit-gap');
      const lastChange = lastWriterPosition(log, key, beforeIdx);
      const redacted = redactions.get(key) ?? [];
      const redactedAt = redacted[lowerBound(redacted, lastChange)];
      if (redactedAt !== undefined && redactedAt < beforeIdx) {
        return missing('redacted', redactedAt);
      }
      const omitted = between(undefinedWrites.get(key) ?? [], lastChange, beforeIdx);
      const observed = between(writes.get(key) ?? [], lastChange, beforeIdx);
      const hasEvidence = new Set([...observed, ...omitted]);
      const gaps: UnchangedWriteGap[] = omitted.length ? [gap('undefined-write', omitted[0])] : [];
      for (const [reason, positions] of stageGaps) {
        let i = lowerBound(positions, lastChange + 1);
        if (reason === 'tracking-unverified') while (hasEvidence.has(positions[i])) i++;
        const pos = positions[i];
        if (pos !== undefined && pos < beforeIdx) gaps.push(gap(reason, pos));
      }
      gaps.sort((a, b) => (a.commitIdx ?? -1) - (b.commitIdx ?? -1));
      const examples = gaps.some((entry) => entry.reason === 'redacted')
        ? []
        : observed
            .filter((at) => !log[at].trace.some((row) => relation(row.path, key) !== undefined))
            .map((at) => observations.get(at)!);
      return examples.length || gaps.length
        ? Object.freeze({ writes: Object.freeze(examples), gaps: Object.freeze(gaps) })
        : EMPTY_RESULT;
    },
  };
}

/** Prepare one same-scope tree/log join for all questions in an opt-in causal walk. */
export function prepareUnchangedWrites(
  recording: unknown,
  expectedLog?: readonly CommitBundle[],
  sharedBudget?: Budget,
  options?: {
    /** Choose 'saved' when the record came from a file. */
    readonly source: 'saved';
  },
): Prepared {
  try {
    if (options !== undefined && recordOwn(options, 'source') !== 'saved') return unavailable('malformed');
    const rawLog = recordOwn(recording, 'commitLog');
    if (expectedLog !== undefined && rawLog !== expectedLog) return unavailable('scope-mismatch');
    const runId = recordName(recordOwn(recording, 'runId'));
    const address = addressOf(recordOwn(recording, 'logAddress'));
    if (address.drillPath.length) return unavailable('child-namespace');
    if (address.logRunId !== runId) return unavailable('scope-mismatch');
    const budget = sharedBudget ?? { left: MAX_RECORD_FIELDS };
    let admitted: ReturnType<typeof admitLog>;
    try {
      admitted = admitLog(rawLog, budget, options && recording);
    } catch {
      return unavailable('commit-gap');
    }
    const { log, prefix } = admitted;
    const tree = recordOwn(recording, 'executionTree');
    return indexRecording(
      log,
      admitStages(tree, budget),
      options !== undefined
        ? savedWriteRestriction(recording, runId, log.length, budget)
        : captureOf(recording, address, runId, log),
      tree === undefined,
      budget,
      sharedBudget !== undefined,
      prefix,
    );
  } catch {
    return unavailable('malformed');
  }
}

/** Find retained writes after the last recorded change and strictly before the given commit position.
 * Pass {source:'saved'} when the file itself supplied the capture witness.
 * Live callers supply their own witness independently of the capture note. */
export function findUnchangedWrites(
  recording: UnchangedWriteRecording,
  key: string,
  beforeIdx?: number,
  options?: {
    /** Choose 'saved' when the record came from a file. */
    readonly source: 'saved';
  },
): UnchangedWriteResult {
  return prepareUnchangedWrites(recording, undefined, undefined, options).read(key, beforeIdx);
}
