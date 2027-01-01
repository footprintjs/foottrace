import { describe, expect, it, vi } from 'vitest';
import { foldLegsFrom, readSource } from '../time-travel/stateAt.js';
import { findLastWriter, findReadSources, findUnchangedWrites, stateAt } from '../../index.js';
import type { CommitBundle } from './types.js';

const saved = { source: 'saved' } as const;
const sep = '\u001f';
const sibling = 'items' + sep + '1';
const first = 'items' + sep + '0';
function step(idx: number, redactedPaths: string[] = []): CommitBundle {
  return {
    idx,
    runtimeStageId: 's#' + idx,
    stageId: 's',
    stage: 's',
    trace: [],
    updates: {},
    overwrite: {},
    redactedPaths,
  };
}

function set(idx: number, items: unknown, masks: string[] = []): CommitBundle {
  return { ...step(idx, masks), trace: [{ path: 'items', verb: 'set' }], overwrite: { items } };
}
const address = { logRunId: 'sale', drillPath: [] as string[] };
function capture(status = 'collected', reasons: string[] = []) {
  const unknown = { mode: 'unknown', status: 'unknown', reasons: ['unverified'] };
  const channels = Object.fromEntries(
    [
      'reads',
      'commitWrites',
      'writePrefixes',
      'nestedReads',
      'readSources',
      'inputHandoff',
      'outputHandoff',
      'fanoutHandoff',
      'attention',
      'control',
    ].map((name) => [name, unknown]),
  );
  return {
    version: 3,
    scope: 'log',
    runId: 'sale',
    logAddress: { ...address },
    commits: { from: 0, to: 2 },
    boundary: { status: 'completed' },
    persistence: 'memory-only',
    channels: { ...channels, writes: { status, mode: 'full', reasons } },
  };
}
function input(note = capture()) {
  return {
    runId: 'sale',
    logAddress: address,
    commitLog: [step(0), step(1)],
    executionTree: [0, 1].map((i) => ({
      id: 's',
      runtimeStageId: 's#' + i,
      stageWrites: { units: 4 } as Record<string, number>,
      stageReads: { sku: 5 },
    })),
    capture: note,
    captureWitness: {
      source: 'live',
      runId: 'sale',
      logAddress: address,
      commits: { from: 0, to: 2 },
      boundary: 'completed',
    },
  };
}
const redacted = (commitIdx: number) => ({ code: 'redacted', reason: 'redacted', commitIdx });
const unknownAt = (commitIdx: number) => ({ code: 'not-collected', reason: 'tracking-unverified', commitIdx });
const observed = (commitIdx: number) => ({
  commitIdx,
  readKeys: ['sku'],
  stageId: 's',
  runtimeStageId: 's#' + commitIdx,
});

describe('saved unchanged writes require readable commits', () => {
  const gap = { writes: [], gaps: [{ code: 'incomplete-record', reason: 'commit-gap' }] };
  const retained = { writes: [observed(1)], gaps: [] };
  function seeded() {
    const record = input();
    record.commitLog[0] = { ...step(0), trace: [{ path: 'units', verb: 'set' }], overwrite: { units: 4 } };
    return { ...record, initialState: { items: [3] } };
  }

  it('distinguishes a conflicting mark, a missing operand, a saved clear and null', () => {
    const record = seeded();
    const ask = () => findUnchangedWrites(record, 'units', 2, saved);
    const seed = record.commitLog[0];
    expect(ask()).toEqual(retained);
    Object.assign(seed.trace[0], { cleared: true });
    expect(ask()).toEqual(gap);
    expect(findUnchangedWrites(record, 'units')).toEqual(retained);
    Reflect.deleteProperty(seed, 'overwrite');
    expect(ask()).toEqual(gap);
    seed.overwrite = {};
    expect(ask()).toEqual(retained);
    expect(seed.overwrite).toStrictEqual({});
    Object.assign(seed.trace[0], { cleared: false });
    expect(ask()).toEqual(gap);
    Reflect.deleteProperty(seed.trace[0], 'cleared');
    expect(ask()).toEqual(gap);
    seed.overwrite = { units: null };
    expect(ask()).toEqual(retained);
  });

  it('rejects malformed operands anywhere, including after the question', () => {
    const record = seeded();
    const ask = () => findUnchangedWrites(record, 'units', 2, saved);
    const late = set(2, 1);
    record.commitLog.push(late);
    expect(ask()).toEqual(retained);
    Object.assign(late.trace[0], { cleared: true });
    expect(ask()).toEqual(gap);
    late.trace = [{ path: 'items', verb: 'append' }];
    expect(ask()).toEqual(gap);
    late.trace = [{ path: 'items', verb: 'merge' }];
    expect(ask()).toEqual(gap);
  });

  it('checks list edits against the starting state only inside the requested prefix', () => {
    const record = seeded();
    const ask = () => findUnchangedWrites(record, 'units', 2, saved);
    const edit = { path: 'items' + sep + '3', verb: 'set' } as const;
    const items = { 3: 4 };
    record.commitLog.push({ ...step(2), trace: [edit], overwrite: { items } });
    expect(ask()).toEqual(retained);
    record.commitLog[0].trace.push(edit);
    record.commitLog[0].overwrite = { units: 4, items };
    expect(ask()).toEqual(gap);
    record.initialState.items.push(2, 1);
    expect(ask()).toEqual(retained);
  });

  it('never executes a getter to validate a stored value or disclose it in an answer', () => {
    const record = seeded();
    const get = vi.fn(() => 'private');
    Object.defineProperty(record.commitLog[0].overwrite, 'units', { get, enumerable: true });
    expect(findUnchangedWrites(record, 'units', 2, saved)).toEqual(gap);
    expect(findUnchangedWrites(record, 'units')).toEqual(retained);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('saved tracking is a restriction, never a certificate', () => {
  it.each(['saved', 'live'])(
    'keeps independently supplied live evidence separate from a file labelled %s',
    (source) => {
      const record = input();
      record.executionTree[0].stageWrites = {};
      expect(findUnchangedWrites(record, 'units')).toEqual({ writes: [observed(1)], gaps: [] });
      const file = JSON.parse(JSON.stringify(record));
      file.captureWitness.source = source;
      expect(findUnchangedWrites(file, 'units', 2, saved)).toEqual({ writes: [observed(1)], gaps: [unknownAt(0)] });
      expect(findUnchangedWrites(record, 'units')).toEqual({ writes: [observed(1)], gaps: [] });
    },
  );
  it('reports absent evidence separately and never reads a saved witness', () => {
    const get = vi.fn(() => {
      throw new Error('do not consult');
    });
    const record = input();
    Reflect.deleteProperty(record.executionTree[1], 'stageWrites');
    Object.defineProperty(record, 'captureWitness', { get });
    expect(findUnchangedWrites(record, 'units', undefined, saved)).toEqual({
      writes: [observed(0)],
      gaps: [{ code: 'not-collected', reason: 'write-bag-missing', commitIdx: 1 }],
    });
    expect(get).not.toHaveBeenCalled();
  });
  it('withholds all examples including names for a matching saved notice, even if the covered stage was empty', () => {
    const record = input(capture('partial', ['redacted']));
    record.capture.commits.from = 1;
    record.executionTree[1].stageWrites = {};
    Reflect.deleteProperty(record, 'captureWitness');
    expect(findUnchangedWrites(record, 'units', 2, saved)).toEqual({ writes: [], gaps: [redacted(1)] });
    expect(findUnchangedWrites(record, 'units', 1, saved)).toEqual({ writes: [observed(0)], gaps: [] });
  });
  it('accepts an implicit log scope and extra address metadata without trusting that metadata', () => {
    const note = capture('disabled', ['redacted']);
    Reflect.deleteProperty(note, 'scope');
    Object.assign(note.logAddress, { tag: 'ignored' });
    const record = input(note);
    expect(findUnchangedWrites(record, 'units', 2, saved)).toEqual({ writes: [], gaps: [redacted(0)] });
  });
  it('reports the earliest matching restriction after the last change', () => {
    const record = input(capture('partial', ['redacted']));
    record.commitLog[0] = { ...step(0), trace: [{ path: 'units', verb: 'set' }], overwrite: { units: 4 } };
    expect(findUnchangedWrites(record, 'units', 2, saved)).toEqual({ writes: [], gaps: [redacted(1)] });
    record.capture.commits.to = 1;
    expect(findUnchangedWrites(record, 'units', 2, saved)).toEqual({ writes: [observed(1)], gaps: [] });
  });
  it('disabled recording hides one stage while preserving observations outside its interval', () => {
    const note = capture('disabled');
    note.commits.to = 1;
    expect(findUnchangedWrites(input(note), 'units', 2, saved)).toEqual({
      writes: [observed(1)],
      gaps: [{ code: 'not-collected', reason: 'tracking-disabled', commitIdx: 0 }],
    });
  });
  it.each(['different run', 'different address', 'child', 'scope', 'negative', 'fraction', 'outside', 'empty'])(
    'ignores %s and keeps tracking unverified',
    (kind) => {
      const n = capture('partial', ['redacted']);
      if (kind === 'different run') n.runId = 'other';
      if (kind === 'different address') n.logAddress.logRunId = 'other';
      if (kind === 'child') n.logAddress.drillPath = ['child'];
      if (kind === 'scope') n.scope = 'child';
      if (kind === 'negative') n.commits.from = -1;
      if (kind === 'fraction') n.commits.from = 0.5;
      if (kind === 'outside') n.commits.to = 3;
      if (kind === 'empty') n.commits.to = 0;
      const r = input(n);
      r.executionTree[1].stageWrites = {};
      expect(findUnchangedWrites(r, 'units', 2, saved)).toEqual({ writes: [observed(0)], gaps: [unknownAt(1)] });
    },
  );
});

describe('effective masks in a read window', () => {
  const masked = step(0, [first]);
  const array = { initialState: { items: ['REDACTED', 2] } };
  it.each([array.initialState.items, 3, 'text', false, null].map((value) => ({ value })))(
    'widens a mask through $value',
    ({ value }) => {
      expect(findReadSources([masked, step(1)], 1, sibling, { initialState: { items: value } }).absenceReason).toBe(
        'redacted',
      );
    },
  );
  it('keeps object siblings and absent parents separate', () => {
    for (const items of [{ 0: 'REDACTED', 1: 2 }, { 1: 2 }, {}]) {
      expect(findReadSources([masked, step(1)], 1, sibling, { initialState: { items } }).absenceReason).toBe(
        'never-written',
      );
    }
    expect(findReadSources([masked, step(1)], 1, sibling, { initialState: {} }).absenceReason).toBe('never-written');
  });
  it('keeps an enclosing object out of a nested array mask and preserves the recorded path', () => {
    const field = 'box' + sep + 'items';
    const path = field + sep + '0' + sep + 'value';
    const commitLog = [step(0, [path]), step(1)];
    const options = { initialState: { box: { items: [{ value: 'REDACTED' }, {}], free: 1 } } };
    expect(findReadSources(commitLog, 1, field + sep + '1', options).absenceReason).toBe('redacted');
    expect(findReadSources(commitLog, 1, 'box' + sep + 'free', options).absenceReason).toBe('never-written');
    expect(stateAt({ ...options, commitLog }, 0).redactedPaths).toEqual([path]);
    expect(options.initialState.box.items).toHaveLength(2);
  });
  it('uses shape after the marked commit, preserving visible writer positions and excluding future masks', () => {
    const a = set(0, [1, 2]);
    const b = step(1, [first]);
    const c = set(2, { 0: 'new', 1: 3 });
    const reader = step(3);
    expect(findReadSources([a, b, c, reader], 3, sibling)).toMatchObject({ before: 2, redacted: true });
    expect(findReadSources([a, b, c, { ...reader, beganAt: 1 }], 3, sibling)).toEqual({
      before: 0,
      during: [],
      initialStatePresence: 'unknown',
    });
    expect(findReadSources([a, b, c, { ...reader, beganAt: 1, sawUntil: 3 }], 3, sibling)).toMatchObject({
      before: 0,
      during: [2],
      redacted: true,
    });
    expect(
      findReadSources([a, { ...c, idx: 1, redactedPaths: [first] }, step(2)], 2, sibling).redacted,
    ).toBeUndefined();
    // Masking occurs in the same commit as the parent set. The child
    // was absent before and is hidden afterwards, so there is no change.
    expect(findReadSources([{ ...a, redactedPaths: [first] }, step(1)], 1, sibling)).toEqual({
      before: -1,
      during: [],
      initialStatePresence: 'unknown',
      absenceReason: 'redacted',
    });
  });
  it('carries a redaction independently of a gap and does not infer absence', () => {
    const damaged = { ...step(1), trace: null } as unknown as CommitBundle;
    expect(findReadSources([masked, damaged, step(2)], 2, sibling, array)).toEqual({
      before: -1,
      during: [],
      redacted: true,
      initialStatePresence: 'present',
    });
  });
  it('never reads an unrelated getter to learn the masked container shape', () => {
    const get = vi.fn(() => {
      throw new Error('accessed');
    });
    const items = Object.defineProperty([0, 2], 'extra', { enumerable: true, get });
    expect(findReadSources([masked, step(1)], 1, sibling, { initialState: { items } }).absenceReason).toBe('redacted');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('malformed saved redaction paths', () => {
  it.each([{}, 'name', [3], null].map((paths) => ({ paths })))(
    'skips the whole invalid commit with paths $paths',
    ({ paths }) => {
      const commitLog = [{ ...set(0, [2]), redactedPaths: paths } as unknown as CommitBundle, step(1)];
      expect(stateAt({ commitLog }, 0)).toMatchObject({ state: {}, skipped: [{ index: 0 }], redactedPaths: [] });
      expect(findReadSources(commitLog, 1, 'items')).toEqual({
        before: -1,
        during: [],
        initialStatePresence: 'unknown',
      });
      expect(findUnchangedWrites({ ...input(), commitLog }, 'units', 2, saved).gaps[0].reason).toBe('commit-gap');
    },
  );
  it('keeps historical commits that omit the field and later valid writes', () => {
    const row = set(0, [2]);
    Reflect.deleteProperty(row, 'redactedPaths');
    expect(stateAt({ commitLog: [row] }, 0)).toMatchObject({ state: { items: [2] }, redactedPaths: [] });
  });
});
describe('saved reader boundaries', () => {
  it('reads the declared scope without invoking a proxy getter', () => {
    const note = capture('partial', ['redacted']);
    const get = vi.fn(() => 1);
    note.logAddress.drillPath = new Proxy([] as string[], { get });
    expect(findUnchangedWrites(input(note), 'units', 2, saved)).toEqual({ writes: [], gaps: [redacted(0)] });
    expect(get).not.toHaveBeenCalled();
  });
  it('refuses an unreadable source option rather than switching to live mode', () => {
    const get = vi.fn(() => {
      throw new Error('unexpected getter');
    });
    const option = Object.defineProperty({}, 'source', { get }) as typeof saved;
    for (const bad of [option, {} as typeof saved]) {
      expect(findUnchangedWrites(input(), 'units', 2, bad)).toEqual({
        writes: [],
        gaps: [{ code: 'invalid-data', reason: 'malformed' }],
      });
    }
    expect(get).not.toHaveBeenCalled();
  });
  it('retains a known masked container even if the queried leaf is inherited or an accessor', () => {
    const get = vi.fn(() => 1);
    const item = Object.defineProperty({}, 'other', { get });
    const initialState = { items: [0, item] };
    for (const key of [sibling + sep + 'toString', sibling + sep + 'other', 'items' + sep + 'map']) {
      expect(findReadSources([step(0, [first]), step(1)], 1, key, { initialState })).toMatchObject({
        absenceReason: 'redacted',
        initialStatePresence: 'unknown',
      });
    }
    expect(get).not.toHaveBeenCalled();
  });
  it('does not walk or report masks for an invalid read position', () => {
    const log = [step(0, [first])];
    expect(findReadSources(log, 20, first)).toEqual({ before: -1, during: [], initialStatePresence: 'unknown' });
    const get = vi.fn((target: CommitBundle[], key: PropertyKey) => Reflect.get(target, key));
    findReadSources(new Proxy([step(0)], { get }), 100, 'field');
    expect(get.mock.calls.length).toBeLessThan(20);
  });
});
describe('saved state and attribution use the same visible value', () => {
  const array = { initialState: { items: [1, 2] } };
  it('masks the enclosing array after applying every row and leaves the source untouched', () => {
    const same = set(0, ['REDACTED', 2], [first]);
    const record = { ...array, commitLog: [same, step(1)] };
    expect(stateAt(record, 0)).toMatchObject({ state: { items: 'REDACTED' }, redactedPaths: [first] });
    expect(stateAt(record, -1).state.items).toEqual([1, 2]);
    expect(same.overwrite.items).toEqual(['REDACTED', 2]);
    expect(findReadSources(record.commitLog, 1, sibling, array)).toMatchObject({ before: 0, redacted: true });
    expect(findLastWriter(record.commitLog, sibling, 1)).toBeUndefined();
  });
  it('treats a later restored child as a change even when it equals the earlier raw value', () => {
    const log = [step(0, [first]), set(1, [1, 2]), step(2)];
    expect(findReadSources(log, 2, sibling, array)).toMatchObject({ before: 1, redacted: true });
    expect(stateAt({ ...array, commitLog: log }, 1).state.items).toEqual([1, 2]);
    const withSeed = [set(0, [1, 2]), step(1, [first]), set(2, [1, 2]), step(3)];
    expect(findLastWriter(withSeed, sibling, 2)).toBe(withSeed[0]);
    expect(findLastWriter(withSeed, sibling, 3)).toBe(withSeed[2]);
  });
  it('keeps an explicit write under a masked array even though the payload is hidden', () => {
    const log = [{ ...set(0, [7, 8], [first]), trace: [{ verb: 'set' as const, path: sibling }] }, step(1)];
    expect(findReadSources(log, 1, sibling, array)).toMatchObject({ before: 0, redacted: true });
    expect(stateAt({ ...array, commitLog: log }, 0).state).toEqual({ items: 'REDACTED' });
  });
  it('applies plain markers without changing aliases or unrelated object fields', () => {
    const shared = { private: 37, other: 3 };
    const mask = 'x' + sep + 'private';
    const record = { initialState: { x: shared, y: shared }, commitLog: [step(0, [mask])] };
    expect(stateAt(record, 0).state).toEqual({ x: { private: 'REDACTED', other: 3 }, y: { private: 37, other: 3 } });
    expect(shared.private).toBe(37);
    const row = set(0, 37, ['items']);
    expect(stateAt({ commitLog: [row] }, 0).state).toEqual({ items: 'REDACTED' });
  });
  it.each([null, 17, 'text', false])(
    'stops a deeper mask at scalar %s and never manufactures missing values',
    (value) => {
      const record = { initialState: { items: value }, commitLog: [step(0, [first, 'other'])] };
      expect(stateAt(record, 0).state).toEqual({ items: 'REDACTED' });
    },
  );
  it('handles overlapping and absent masks, literal dotted fields and repeated cursor reads', () => {
    const initialState = { 'item.box': { prices: [1, 2], label: 'a' }, ok: 3 };
    const exact = 'item.box' + sep + 'prices',
      nested = exact + sep + '0';
    for (const masks of [
      [nested, exact],
      [exact, nested],
    ]) {
      const record = { initialState, commitLog: [step(0, masks), step(1, ['unknown' + sep + '0'])] };
      const expected = { 'item.box': { prices: 'REDACTED', label: 'a' }, ok: 3 };
      const source = readSource(record);
      const firstStop = foldLegsFrom([source], 0, 0);
      expect(firstStop.folded.state).toEqual(expected);
      expect(firstStop.folded.redactedPaths).toEqual([exact, nested]);
      expect(foldLegsFrom([source], 0, 1, firstStop.memo).folded).toEqual(stateAt(record, 1));
      expect(initialState['item.box'].prices).toEqual([1, 2]);
    }
  });
});
