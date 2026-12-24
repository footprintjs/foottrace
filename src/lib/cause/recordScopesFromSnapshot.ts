import { carryOutsideInputs, readOutsideInputs } from '../evidence/outsideInputs.js';
import { RECORD_ADDRESS_MAX_DEPTH, recordRefusalCode, refuseRecord, spend } from '../evidence/recordData.js';
import type { LogAddress } from '../memory/eventPosition.js';
import { admitUnchanged } from './derivations/unchanged.js';
import { computationBoundary, rootCapture, rootSources, withheldExport } from './recordScopesFromSnapshot/capture.js';
import { withRecordedControl } from './recordScopesFromSnapshot/control.js';
import { admittedChildCuts } from './recordScopesFromSnapshot/coverage.js';
import {
  field,
  list,
  MAX_DISCOVERY_DEPTH,
  MAX_LOG,
  MAX_SCOPES,
  MAX_WORK,
  plain,
  sameAddress,
  snapshotAddress,
  type Budget,
} from './recordScopesFromSnapshot/read.js';
import {
  decisionQuery,
  matchDecision,
  unknownMatch,
  type BooleanDecisionPolicy,
  type DecisionMatch,
  type DecisionQuery,
} from './recordScopesFromSnapshot/decision/match.js';
import { snapshotTree } from './recordScopesFromSnapshot/tree.js';
import type { RecordFanoutCollection, RecordSubflowMount } from './recordSubflows.js';
import type { RecordScope, RecordGraphOptions } from './recordTypes.js';
import { configuredFieldLimit } from './recordLimits.js';
import { dataCopy, recordName } from './recordValidation.js';
import type { GapCode } from './types.js';

export interface SnapshotScopeGap {
  readonly code: GapCode;
  readonly address?: LogAddress;
  readonly depth?: number;
  readonly channel?: 'reads' | 'writes' | 'readSources';
}

export interface SnapshotRecordScopes {
  /** Only when a Boolean decision policy was supplied. Never interpret absence as a negative answer. */
  readonly decisionMatch?: DecisionMatch;
  readonly scopes: readonly RecordScope[];
  readonly gaps: readonly SnapshotScopeGap[];
}

interface ScopeInput {
  readonly raw: unknown;
  readonly history: unknown;
  readonly address: LogAddress;
  readonly coveredUntil?: number;
  readonly mountBound?: boolean;
  readonly withheld?: boolean;
}

interface Projection {
  readonly query?: DecisionQuery;
  readonly scopes: RecordScope[];
  readonly executionIds: ReadonlySet<string>[];
  readonly gaps: SnapshotScopeGap[];
  readonly budget: Budget;
  readonly outsideBudget: Budget;
  readonly evaluationBudget: Budget;
  readonly payloadBudget: Budget;
  readonly results: unknown;
  visited: number;
}

function handoff(value: unknown, budget: Budget): unknown {
  const status = field(value, 'status');
  if (status === 'partial' && field(field(value, 'limitations'), 'length') === 0) return undefined;
  return dataCopy(value, budget);
}

function controlMap(value: unknown, ids: ReadonlySet<string>, budget: Budget): RecordScope['controlDeps'] {
  if (value === undefined) return undefined;
  if (!plain(value)) throw refuseRecord();
  const rows: [string, { deciderId: string }][] = [];
  for (const id of ids) {
    spend(budget, 1);
    const row = field(value, id);
    if (row === undefined) continue;
    const deciderId = recordName(field(row, 'deciderId'));
    if (ids.has(deciderId)) rows.push([id, { deciderId }]);
  }
  return Object.freeze(Object.fromEntries(rows));
}

function childInput(state: Projection, parent: LogAddress, id: string) {
  const result = field(state.results, id);
  const raw = field(result, 'treeContext');
  const expected = { logRunId: parent.logRunId, drillPath: Object.freeze([...parent.drillPath, id]) };
  const childAddress = field(raw, 'logAddress');
  const history = field(raw, 'history');
  if (
    childAddress === undefined ||
    !Array.isArray(history) ||
    !sameAddress(snapshotAddress(childAddress, state.budget), expected)
  ) {
    state.gaps.push({ code: 'scope-boundary', address: expected });
    return undefined;
  }
  return { result, raw, history, address: Object.freeze(expected) };
}

function nextScopes(state: Projection, address: LogAddress, mounts: readonly string[], retain: boolean) {
  const children: ScopeInput[] = [];
  const records: RecordSubflowMount[] = [];
  for (const id of mounts) {
    spend(state.budget, 1);
    const child = childInput(state, address, id);
    if (child === undefined) continue;
    const input = retain
      ? (handoff(field(child.result, 'inputHandoff'), state.budget) as RecordSubflowMount['inputHandoff'])
      : undefined;
    const output = retain
      ? (handoff(field(child.result, 'outputHandoff'), state.budget) as RecordSubflowMount['outputHandoff'])
      : undefined;
    if (retain) {
      if (input === undefined || output === undefined)
        state.gaps.push({ code: 'scope-boundary', address: child.address });
      records.push({
        runtimeStageId: id,
        child: child.address,
        ...(input === undefined ? {} : { inputHandoff: input }),
        ...(output === undefined ? {} : { outputHandoff: output }),
      });
    }
    children.push({ raw: child.raw, history: child.history, address: child.address });
  }
  return { children, records };
}

/**
 * Copy the optional channel under a separate allowance shared by all scopes.
 * A refused row leaves the entire list absent, never an empty coverage claim.
 * This also keeps an invalid annotation out of the computation boundary checks.
 */
function projectEvaluations(raw: unknown, bundle: object, budget: Budget): void {
  if (!raw || typeof raw !== 'object') return;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(raw, 'unchangedSets');
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) return;
    const rows = dataCopy(descriptor.value, budget);
    const unchangedSets = rows === null ? null : admitUnchanged({ unchangedSets: rows }, budget);
    Object.assign(bundle, { unchangedSets });
  } catch {
    // recordEvaluations refuses a missing list. Ordinary state and its writers remain available.
  }
}

/** Copy the value record and admit optional outside evidence independently on the first owning row. */
function snapshotLog(
  history: unknown,
  { budget, outsideBudget, payloadBudget, evaluationBudget }: Projection,
): readonly unknown[] {
  const owners = new Set<string>();
  return list(history, budget, MAX_LOG).map((raw) => {
    const bundle = dataCopy(raw, budget, {
      separatelyReadKeys: ['outsideInputs', 'unchangedSets'],
      operandBudget: payloadBudget,
    });
    if (bundle === null || typeof bundle !== 'object') return bundle;
    projectEvaluations(raw, bundle, evaluationBudget);
    const id = field(bundle, 'runtimeStageId');
    if (typeof id !== 'string' || id === '' || owners.has(id)) return bundle;
    owners.add(id);
    if (field(bundle, 'phase') !== undefined) return bundle;

    const outside = readOutsideInputs(raw, (count) => spend(outsideBudget, count));
    // Keep valid names available for the graph's own configured allowance. An invalid annotation has no public
    // value to copy, so pass its refusal through the existing private admission.
    if (outside.outsideInputs !== undefined) Object.assign(bundle, { outsideInputs: outside.outsideInputs });
    else carryOutsideInputs(bundle, outside);
    return bundle;
  });
}

// Optional evidence can only narrow what is disclosed. Malformed optional
// metadata must not remove an otherwise usable walk.
function decisionCoverage(raw: unknown, capture: ReturnType<typeof rootCapture>, runId: string): boolean {
  try {
    const sources = field(raw, 'readSources');
    if (field(raw, 'runId') !== runId || field(sources, 'status') !== 'captured') return false;
    for (const row of [sources, field(sources, 'ownership')]) {
      const flags = field(row, 'limitations');
      if (!Array.isArray(flags) || flags.length) return false;
    }
    const note = field(raw, 'capture');
    if (note === undefined) return true;
    // The native envelope may leave control unverified. Only the independent
    // recorder can supply the positive selection. An explicit failure vetoes it.
    const marker = field(field(note, 'channels'), 'control');
    if (marker !== 'unknown' && marker !== 'captured') return false;
    return (
      !!capture?.completed &&
      (capture.channels.control.status === 'collected' ||
        (capture.channels.control.status === 'unknown' &&
          capture.channels.control.reasons.every((r) => r === 'unverified'))) &&
      capture.channels.reads.mode === 'full' &&
      capture.channels.reads.status === 'collected' &&
      capture.channels.readSources.status === 'collected' &&
      capture.channels.writes.status === 'collected'
    );
  } catch {
    return false;
  }
}

function visit(input: ScopeInput, state: Projection): void {
  const { raw, address } = input,
    { budget } = state;
  const depth = address.drillPath.length;
  if (++state.visited > MAX_SCOPES) throw refuseRecord('node-limit');
  spend(budget, 1);
  if (depth > RECORD_ADDRESS_MAX_DEPTH) state.gaps.push({ code: 'depth-limit', address, depth });
  if (depth > MAX_DISCOVERY_DEPTH) return;
  const projection = snapshotTree(
    field(raw, depth ? 'stageContexts' : 'executionTree'),
    budget,
    depth ? undefined : state.query,
  );
  const { children, records } = nextScopes(state, address, projection.mounts, depth < RECORD_ADDRESS_MAX_DEPTH);
  const withheld = input.withheld || withheldExport(raw, budget);
  if (!depth && state.query && withheld) state.query.withheld = true;
  const mounts = new Map<string, number>();
  let cuts: ReadonlyMap<string, number> | undefined;
  if (depth <= RECORD_ADDRESS_MAX_DEPTH) {
    const log = snapshotLog(input.history, state);
    if (children.length)
      for (const item of log) {
        const id = field(item, 'runtimeStageId');
        if (typeof id === 'string' && field(item, 'phase') === undefined) mounts.set(id, 1 + (mounts.get(id) ?? 0));
      }
    const capture = rootCapture(raw, address, log.length, budget);
    if (!depth && state.query && !decisionCoverage(raw, capture, address.logRunId)) state.query.withheld = true;
    for (const channel of ['reads', 'writes', 'readSources'] as const) {
      const observed = capture?.channels[channel];
      if (observed?.status === 'disabled') state.gaps.push({ code: 'not-collected', address, channel });
      if (observed?.status === 'partial' || observed?.status === 'failed')
        state.gaps.push({ code: 'unavailable', address, channel });
    }
    const complete =
      input.coveredUntil === log.length ||
      (capture?.completed === true &&
        capture.channels.reads.mode === 'full' &&
        capture.channels.reads.status === 'collected' &&
        capture.channels.writes.status === 'collected' &&
        capture.channels.writePrefixes.mode === 'reads-prefix' &&
        log.every((bundle, index) => {
          const id = field(bundle, 'runtimeStageId');
          return typeof id === 'string' && ((index === 0 && id === '') || projection.ids.has(id));
        }));
    const initialState = dataCopy(field(raw, 'initialState'), budget, {
      allowShared: true,
    }) as RecordScope['initialState'];
    let readSources = dataCopy(rootSources(raw, address, log.length, budget), budget, {
      allowShared: true,
    }) as RecordScope['readSources'];
    let derivationSources: unknown;
    if (
      log.some((bundle) =>
        ['trace', 'unchangedSets'].some((channel) => {
          const rows = field(bundle, channel);
          return Array.isArray(rows) && rows.some((row) => field(row, 'derivation') !== undefined);
        }),
      )
    ) {
      try {
        if (withheld) throw refuseRecord('redacted');
        const witness = field(raw, 'readSources');
        const resumed = field(raw, 'derivationSources');
        if (!depth && !computationBoundary(raw, address, log, budget, resumed !== undefined))
          throw refuseRecord('unavailable');
        if (depth && witness !== undefined) {
          if (!input.mountBound) throw refuseRecord('scope-boundary');
          derivationSources = dataCopy({ runId: address.logRunId, legs: [witness] }, budget, { allowShared: true });
        } else if (!depth && resumed !== undefined) {
          if (
            field(witness, 'version') !== 1 ||
            field(witness, 'status') !== 'unknown' ||
            field(witness, 'runId') !== field(raw, 'runId') ||
            field(witness, 'persistence') !== 'memory-only' ||
            !list(field(witness, 'limitations'), budget, 1).includes('resumed-source-ownership')
          )
            throw refuseRecord();
          derivationSources = dataCopy(
            { runId: field(raw, 'runId'), legs: resumed, tail: field(witness, 'commits') },
            budget,
            { allowShared: true },
          );
        }
      } catch (error) {
        readSources = undefined;
        state.gaps.push({ code: recordRefusalCode(error) ?? 'invalid-data', address, channel: 'readSources' });
      }
    }
    const inventory = field(raw, 'fanoutCollections'),
      status = field(inventory, 'status');
    const collections =
      field(inventory, 'version') === 1 && (status === 'captured' || status === 'partial')
        ? (list(field(inventory, 'collections'), budget).map((row) =>
            dataCopy(row, budget),
          ) as RecordFanoutCollection[])
        : [];
    const controlDeps = controlMap(field(raw, 'controlDeps'), projection.ids, budget);
    const subflows = { version: 1, status: 'partial', mounts: records, collections } as const;
    state.executionIds.push(projection.ids);
    state.scopes.push({
      address,
      commitLog: Object.freeze(log),
      initialState,
      reads: projection.reads,
      complete,
      subflows,
      ...(readSources === undefined ? {} : { readSources }),
      ...(derivationSources === undefined ? {} : { derivationSources }),
      ...(controlDeps === undefined ? {} : { controlDeps }),
    });
    const admission = admittedChildCuts(subflows, address, log, budget, state.payloadBudget);
    cuts = admission?.cuts;
    if (admission?.refusal) {
      for (const mount of records) {
        if (mount.outputHandoff !== undefined) state.gaps.push({ code: admission.refusal, address: mount.child });
      }
    }
  }
  for (const child of children) {
    visit(
      {
        ...child,
        withheld,
        mountBound: input.mountBound !== false && mounts.get(child.address.drillPath[depth]) === 1,
        coveredUntil: cuts?.get(child.address.drillPath[depth]),
      },
      state,
    );
  }
}

/**
 * Takes the snapshot of a footprintjs run, and gives you what `createRecordGraph()` needs. Its `gaps` say what was
 * missing.
 *
 * Project bounded plain-data engine snapshots for `createRecordGraph`. Use the returned gaps
 * when showing what could not be projected. Pass the graph's explicit maxFields to bound commit operands
 * across scopes separately from discovery. Omission preserves the original shared allowance. This function never calls an accessor body.
 * Reflective operations can execute Proxy traps; parse inert JSON first when no caller code may run.
 *
 * @param snapshot What `executor.getSnapshot()` gave you, or the same as plain data from a file.
 * @param options The most fields to read, `maxFields`.
 */
export function recordScopesFromSnapshot(
  snapshot: unknown,
  options: Pick<RecordGraphOptions, 'maxFields'> & {
    /**
     * For one yes-or-no decision: its step, the value it looked at, and which rule was for `true`. Then `decisionMatch`
     * says which rule won. Leave it out when that value is private, because the answer gives it away.
     */
    readonly decisionPolicy?: BooleanDecisionPolicy;
  } = {},
): SnapshotRecordScopes {
  const query = decisionQuery(options);
  const unknown = query ? { decisionMatch: unknownMatch } : {};
  const maxFields = configuredFieldLimit(options);
  const budget = { left: MAX_WORK };
  try {
    if (!plain(snapshot)) throw refuseRecord();
    const rawAddress = field(snapshot, 'logAddress');
    if (rawAddress === undefined) return { ...unknown, scopes: [], gaps: [{ code: 'not-collected' }] };
    const address = snapshotAddress(rawAddress, budget);
    if (address.drillPath.length !== 0) throw refuseRecord();
    const state = {
      query,
      scopes: [],
      executionIds: [],
      gaps: [],
      budget,
      outsideBudget: { left: MAX_WORK },
      evaluationBudget: { left: MAX_WORK },
      payloadBudget: maxFields === undefined ? budget : { left: maxFields },
      results: field(snapshot, 'subflowResults'),
      visited: 0,
    };
    visit({ raw: snapshot, history: field(snapshot, 'commitLog'), address }, state);
    const scopes = withRecordedControl(snapshot, state.scopes, state.executionIds, state.gaps, query);
    return {
      scopes,
      gaps: state.gaps,
      ...(query && { decisionMatch: state.gaps.length ? unknownMatch : matchDecision(query, scopes[0], maxFields) }),
    };
  } catch (error) {
    return { ...unknown, scopes: [], gaps: [{ code: recordRefusalCode(error) ?? 'invalid-data' }] };
  }
}
