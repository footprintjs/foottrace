/**
 * RecordFrame — law 8: a value handed out to be EDITED.
 *
 * `read` is for looking. `own` hands out the step's private copy, `editedKeys` names what was edited in place and
 * not written, and the caller stages those keys (`stage` below is that caller). Committed state is frozen in every
 * case, so an edit that reached it would throw.
 */
import { describe, expect, it, vi } from 'vitest';

import { deepFreeze } from '../../../../src/lib/capture/freeze';
import { EventLog } from '../../../../src/lib/memory/EventLog';
import { RecordFrame, type RecordEncoding } from '../../../../src/lib/memory/RecordFrame';
import { SharedMemory } from '../../../../src/lib/memory/SharedMemory';
import type { CommitBundle } from '../../../../src/lib/memory/types';

type Loose = Record<string, any>;
const CHILD = ['runs', 'c1'];
const ENCODING: RecordEncoding = { commitValues: 'full', writeProvenance: 'reads-prefix', nestedReadTracking: true };

function setup(initial: Loose, address: string[] = [], encoding: Partial<RecordEncoding> = {}) {
  const state = new SharedMemory(undefined, initial);
  deepFreeze(state.getState());
  const log = new EventLog(state.getState());
  const frame = new RecordFrame(state, log, address);
  frame.useEncoding({ ...ENCODING, ...encoding });
  return { state, log, frame };
}

/** What the engine does at the end of a step: stage what was edited in place, then commit. */
function stage(frame: RecordFrame): string[] {
  const keys = frame.editedKeys();
  for (const key of keys) frame.write(frame.at([], key), frame.own(key), 'set');
  return keys;
}
function commit(frame: RecordFrame, id = 's'): void {
  frame.commit(() => ({ stage: id, stageId: id, runtimeStageId: `${id}#0` }));
  frame.release();
}
function commitElsewhere(state: SharedMemory, log: EventLog, key: string, value: unknown): void {
  const other = new RecordFrame(state, log);
  other.write([key], value, 'set');
  commit(other, 'other');
}
const last = (log: EventLog): CommitBundle => log.list()[log.list().length - 1];

describe.each([false, true])('own values, borrowedReads: %s', (borrowedReads) => {
  it('an edit in place is named, and recorded once the caller stages it', () => {
    const { state, log, frame } = setup({ items: [{ id: 1 }, { id: 2 }], n: 1 }, [], { borrowedReads });
    for (const item of frame.own('items') as Loose[]) item.done = true;
    expect(frame.read([], 'items')).toEqual([
      { id: 1, done: true },
      { id: 2, done: true },
    ]);
    expect(frame.hasStaged).toBe(false);
    expect(stage(frame)).toEqual(['items']);
    commit(frame);
    expect(last(log).trace.map(({ path, verb }) => [path, verb])).toEqual([['items', 'set']]);
    expect(state.getState()).toEqual({
      items: [
        { id: 1, done: true },
        { id: 2, done: true },
      ],
      n: 1,
    });
    expect(log.materialise()).toEqual(state.getState());
  });

  it('a value handed out and not edited leaves an empty commit, like a read', () => {
    const run = (hand: boolean) => {
      const { state, log, frame } = setup({ items: [{ id: 1 }] }, [], { borrowedReads });
      frame.readTracked([], 'items');
      if (hand) frame.own('items');
      expect(stage(frame)).toEqual([]);
      const before = state.getState();
      commit(frame);
      expect(state.getState()).toBe(before); // no new generation
      return last(log);
    };
    expect(run(true)).toEqual(run(false));
  });

  it('an edit that puts the old value back is no change', () => {
    const { frame } = setup({ cfg: { a: 1 } }, [], { borrowedReads });
    const cfg = frame.own('cfg') as Loose;
    cfg.a = 2;
    expect(frame.editedKeys()).toEqual(['cfg']);
    cfg.a = 1;
    expect(frame.editedKeys()).toEqual([]);
  });

  it.each<[string, Loose, (state: Loose) => void]>([
    [
      'a Map entry moved to the end',
      new Map([
        ['a', 1],
        ['b', 2],
      ]),
      (map) => {
        map.delete('a');
        map.set('a', 1);
      },
    ],
    [
      'a Set member moved to the end',
      new Set(['a', 'b']),
      (set) => {
        set.delete('a');
        set.add('a');
      },
    ],
  ])('an edit that only changes the order is a change: %s', (_name, value, move) => {
    const { state, frame } = setup({ recent: value }, [], { borrowedReads });
    move(frame.own('recent') as Loose);
    expect(stage(frame)).toEqual(['recent']);
    commit(frame);
    expect([...(state.getState() as Loose).recent.keys()]).toEqual(['b', 'a']);
  });

  it('the way inside a key gives that place only, and names the key', () => {
    const { state, frame } = setup({ order: { lines: [{ q: 1 }], note: { a: 1 } } }, [], { borrowedReads });
    const lines = frame.own('order', ['lines']) as Loose[];
    lines[0].q = 2;
    expect(frame.own('order', ['lines'])).toBe(lines);
    expect(frame.own('order', ['nothing', 'here'])).toBeUndefined();
    expect(stage(frame)).toEqual(['order']);
    commit(frame);
    expect(state.getState()).toEqual({ order: { lines: [{ q: 2 }], note: { a: 1 } } });
  });

  it('a place inside a key and then the key itself are one edit', () => {
    const { frame } = setup({ order: { lines: [1], b: {} } }, [], { borrowedReads });
    (frame.own('order', ['lines']) as number[]).push(2);
    (frame.own('order') as Loose).b.x = 1;
    expect(frame.editedKeys()).toEqual(['order']);
    expect(frame.own('order')).toEqual({ lines: [1, 2], b: { x: 1 } });
  });

  it('a value the step wrote comes back as it is, and a write already records its edits', () => {
    const { state, frame } = setup({ k: { a: 1 } }, [], { borrowedReads });
    const mine: Loose = { b: 1 };
    frame.write(['k'], mine, 'set');
    expect(frame.own('k')).toBe(mine);
    (frame.own('k') as Loose).c = 2;
    expect(frame.editedKeys()).toEqual([]);
    commit(frame);
    expect(state.getState()).toEqual({ k: { b: 1, c: 2 } });
  });

  it('edits before and after a merge of the same key are recorded with it', () => {
    const { state, log, frame } = setup({ k: { list: [{ n: 1 }] } }, [], { borrowedReads });
    const held = (frame.own('k') as Loose).list[0];
    held.before = true;
    frame.write(['k'], { x: 1 }, 'merge');
    (frame.own('k') as Loose).list[0].after = true;
    expect(frame.editedKeys()).toEqual([]);
    commit(frame);
    expect(state.getState()).toEqual({ k: { list: [{ n: 1, before: true, after: true }], x: 1 } });
    expect(log.materialise()).toEqual(state.getState());
  });

  it('a write below a handed-out value is not an edit in place; an edit beside it is', () => {
    const { frame } = setup({ k: { a: { n: 1 }, side: { m: 1 } } }, [], { borrowedReads });
    const k = frame.own('k') as Loose;
    frame.write(['k', 'a', 'n'], 2, 'set');
    expect(frame.editedKeys()).toEqual([]);
    k.side.m = 2; // not on the write's way: still in the step's view
    expect(frame.editedKeys()).toEqual(['k']);
  });

  it.each([
    ['at the root', []],
    ['at an address', ['runs', 'child']],
  ])('a write below a handed-out value leaves the value itself as it was handed, %s', (_where, address) => {
    const { frame } = setup({ profile: { auth: { token: 't-1' } } }, address, { borrowedReads });
    const held = frame.own('profile') as Loose;
    frame.write([...address, 'profile', 'auth', 'token'], 't-2', 'set');
    expect(held).toEqual({ auth: { token: 't-1' } });
    const now = frame.own('profile') as Loose;
    expect(now).toEqual({ auth: { token: 't-2' } });
    expect(now).not.toBe(held);
  });

  it('a write below a handed-out value replaces the objects on its way, and leaves the others in the view', () => {
    const { state, frame } = setup({ order: { lines: [{ q: 1 }, { q: 2 }] } }, [], { borrowedReads });
    const [first, second] = frame.own('order', ['lines']) as Loose[];
    frame.write(['order', 'lines', 0, 'q'] as unknown as string[], 5, 'set');
    first.gone = true; // replaced by the write: take it again to edit it
    second.seen = true;
    stage(frame);
    commit(frame);
    expect(state.getState()).toEqual({ order: { lines: [{ q: 5 }, { q: 2, seen: true }] } });
  });

  it('an object the step put into a handed-out value is never edited by a later write', () => {
    const { state, frame } = setup({ order: { lines: [] }, shared: { deep: { n: 1 } } }, [], { borrowedReads });
    const mine: Loose = { deep: { n: 1 } };
    const order = frame.own('order') as Loose;
    order.mine = mine;
    order.shared = state.getState().shared; // a committed object, frozen here: editing it would throw
    frame.write(['order', 'mine', 'deep', 'n'], 2, 'set');
    frame.write(['order', 'shared', 'deep', 'n'], 3, 'set');
    expect(mine).toEqual({ deep: { n: 1 } });
    stage(frame);
    commit(frame);
    expect(state.getState()).toEqual({
      order: { lines: [], mine: { deep: { n: 2 } }, shared: { deep: { n: 3 } } },
      shared: { deep: { n: 1 } },
    });
  });

  it('an object the caller wrote inside a copy is never edited by a later write', () => {
    const { state, frame } = setup({ order: { note: { a: 1 } } }, [], { borrowedReads });
    frame.own('order');
    const mine = { b: 1 };
    frame.write(['order', 'note'], mine, 'set');
    frame.write(['order', 'note', 'b'], 2, 'set');
    expect(mine).toEqual({ b: 1 });
    commit(frame);
    expect(state.getState()).toEqual({ order: { note: { b: 2 } } });
  });

  it('a deleted key gives nothing to edit', () => {
    const { frame } = setup({ k: { a: 1 } }, [], { borrowedReads });
    frame.write(['k'], undefined, 'delete');
    expect(frame.own('k')).toBeUndefined();
    expect(frame.editedKeys()).toEqual([]);
  });

  it('a primitive and a missing key come back as a read gives them, and build nothing', () => {
    const { frame } = setup({ n: 1, z: null }, [], { borrowedReads });
    expect([frame.own('n'), frame.own('z'), frame.own('none'), frame.own('n', ['x'])]).toEqual([
      1,
      null,
      undefined,
      undefined,
    ]);
    expect(frame.hasStaged).toBe(false);
  });

  it('a commit, a release and a discard end the hold: what was handed out before is edited in vain', () => {
    const { state, frame } = setup({ k: { a: 1 } }, [], { borrowedReads });
    const first = frame.own('k') as Loose;
    first.a = 2;
    frame.discard();
    expect(frame.editedKeys()).toEqual([]);
    expect(frame.own('k')).toEqual({ a: 1 });
    stage(frame);
    commit(frame);
    first.a = 3;
    expect(state.getState()).toEqual({ k: { a: 1 } });
    frame.own('k');
    frame.write(['x'], 1, 'set');
    frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#1' }));
    expect(frame.editedKeys()).toEqual([]);
    (frame.own('k') as Loose).a = 4; // no release: `own` starts a new round, as a write does
    expect(stage(frame)).toEqual(['k']);
  });
});

describe('own values of a step in its own namespace', () => {
  it('a key it has only from the root is copied whole to its address, and the root keeps its value', () => {
    const { state, log, frame } = setup({ order: { id: 7, lines: [1] } }, CHILD);
    (frame.own('order', ['lines']) as number[]).push(2);
    expect(frame.read([], 'order')).toEqual({ id: 7, lines: [1, 2] });
    expect(stage(frame)).toEqual(['order']);
    commit(frame);
    expect(state.getState()).toEqual({
      order: { id: 7, lines: [1] },
      runs: { c1: { order: { id: 7, lines: [1, 2] } } },
    });
    expect(log.materialise()).toEqual(state.getState());
  });

  it('a merge into a copied root value records the whole value', () => {
    const { state, frame } = setup({ order: { id: 7, lines: [1] } }, CHILD);
    frame.own('order');
    frame.write(frame.at([], 'order'), { x: 1 }, 'merge');
    commit(frame);
    expect((state.getState().runs as Loose).c1).toEqual({ order: { id: 7, lines: [1], x: 1 } });
  });

  it('a read of the copy is still a read of the root, until the step writes the key', () => {
    const { state, log, frame } = setup({ order: { id: 7 }, late: 1 }, CHILD);
    commitElsewhere(state, log, 'late', 2);
    frame.own('order');
    commitElsewhere(state, log, 'order', { id: 8 });
    const read = frame.readWithLocation([], 'order');
    expect(read.value).toEqual({ id: 7 }); // the copy, not the later root value
    expect(read.location).toEqual(['order']);
    expect(frame.readWithLocation(['order'], 'id').location).toEqual(['order', 'id']);
    frame.write(frame.at([], 'seen'), 1, 'set');
    frame.write(frame.at([], 'order'), { id: 9 }, 'set');
    expect(frame.readWithLocation([], 'order').location).toEqual([...CHILD, 'order']);
    commit(frame);
    // The step saw the log when it took the copy (one commit in), and nothing after that.
    expect(last(log).beganAt).toBe(1);
    expect(last(log).sawUntil).toBeUndefined();
    expect(last(log).trace[0].readKeys).toEqual(['order', 'order\u001fid']);
  });

  it('a value at its own address is not a root value', () => {
    const { frame } = setup({ k: { at: 'root' }, runs: { c1: { k: { at: 'child' } } } }, CHILD);
    expect(frame.own('k')).toEqual({ at: 'child' });
    expect(frame.readWithLocation([], 'k').location).toEqual([...CHILD, 'k']);
  });

  it('a frame that only took copies can still move, and takes new ones there', () => {
    const { frame } = setup({ runs: { c1: { k: { n: 1 } }, c2: { k: { n: 2 } } } }, CHILD);
    (frame.own('k') as Loose).n = 5;
    frame.useAddress(['runs', 'c2']);
    expect(frame.own('k')).toEqual({ n: 2 });
    expect(frame.editedKeys()).toEqual([]);
  });
});

it('borrowedReads: a read after a write is the value as it is, with no copy', () => {
  for (const borrowedReads of [false, true]) {
    const { state, frame } = setup({ cfg: { a: 1 } }, [], { borrowedReads });
    frame.write(['other'], 1, 'set');
    expect(frame.read([], 'cfg') === state.getState().cfg).toBe(borrowedReads);
    const own = frame.own('cfg');
    expect(own).not.toBe(state.getState().cfg);
    expect(frame.read([], 'cfg')).toBe(own);
  }
});

describe('what own hands out is never the committed value, and never changes under the caller', () => {
  it('a field a path may not name is copied too', () => {
    for (const name of ['constructor', 'prototype', '__proto__']) {
      const car = JSON.parse(`{"speed": 1, "${name}": {"made": 1}}`) as Loose;
      const { state, log, frame } = setup({ car });
      frame.write(['car', 'speed'], 2, 'set');
      const field = (value: unknown) => Object.getOwnPropertyDescriptor(value as object, name)?.value as Loose;
      field(frame.own('car')).made = 2;
      expect(stage(frame)).toEqual(['car']);
      commit(frame);
      expect(field(state.getState().car)).toEqual({ made: 2 });
      expect(field((log.materialise() as Loose).car)).toEqual({ made: 2 });
    }
  });

  it('a later write below it, the second one too, leaves it as it was handed out', () => {
    const { state, log, frame } = setup({ cfg: { a: { n: 1 } } });
    frame.write(['cfg', 'a', 'n'], 2, 'set');
    const old = frame.own('cfg', ['a']);
    frame.write(['cfg', 'a', 'n'], 3, 'set');
    expect(old).toEqual({ n: 2 });
    frame.write(['history'], [old], 'set');
    commit(frame);
    expect(state.getState()).toEqual({ cfg: { a: { n: 3 } }, history: [{ n: 2 }] });
    expect(log.materialise()).toEqual(state.getState());
  });

  it('a value taken with own may be written under another key and edited there', () => {
    const { state, log, frame } = setup({ draft: { title: 'a' } });
    frame.write(['published'], frame.own('draft'), 'set');
    (frame.own('published') as Loose).title = 'b';
    stage(frame);
    commit(frame);
    expect(log.materialise()).toEqual(state.getState());
  });
});

describe('editedKeys tells an edit from a copy, also for a value that cannot be compared by content', () => {
  const seats = () => new Map([[{ row: 1 }, 'ann']]);
  const odd: Record<string, () => unknown> = {
    'a Map with object keys': seats,
    'a Map with a Date key': () => new Map([[new Date(1), { n: 1 }]]),
    'a Set of such Maps': () => new Set([seats()]),
    'a Blob': () => ({ files: [new Blob(['old'])] }),
    'a Blob inside a Map key': () => new Map([[{ file: new Blob(['old']) }, 1]]),
    'an error whose cause is a Blob': () => new Error('x', { cause: new Blob(['old']) }),
  };
  it.each(Object.entries(odd))('%s that was only looked at is not an edit', (_name, make) => {
    const { log, frame } = setup({ k: make() });
    frame.own('k');
    expect(stage(frame)).toEqual([]);
    commit(frame);
    expect(last(log).trace).toEqual([]);
  });

  it('an edit inside such a value is one', () => {
    const edits: [unknown, (value: any) => void][] = [
      [{ file: new Blob(['old']) }, (doc) => (doc.file = new Blob(['a new one']))],
      [seats(), (map: Map<Loose, string>) => map.forEach((_, key) => (key.row = 2))],
      [seats(), (map: Map<Loose, string>) => map.forEach((_, key) => map.set(key, 'bob'))],
      [seats(), (map: Map<Loose, string>) => map.set({ row: 1 }, 'ann').delete([...map.keys()][0])],
    ];
    for (const [value, edit] of edits) {
      const { frame } = setup({ k: value });
      edit(frame.own('k'));
      expect(frame.editedKeys()).toEqual(['k']);
    }
  });

  it('a Map key put back beside its own copy does not hide the key that was removed', () => {
    const two = new Map([
      [{ row: 1 }, 'ann'],
      [{ row: 2 }, 'bob'],
    ]);
    const { state, log, frame } = setup({ k: two });
    const [first] = [...(frame.read([], 'k') as typeof two).keys()];
    const map = frame.own('k') as typeof two;
    map.delete([...map.keys()][1]);
    map.set(first, 'ann');
    expect(stage(frame)).toEqual(['k']);
    commit(frame);
    expect([...(state.getState().k as typeof two).keys()]).toEqual([{ row: 1 }, { row: 1 }]);
    expect(log.materialise()).toEqual(state.getState());
  });

  it('bytes the step replaced in place, with a write below what replaced them', () => {
    const { frame } = setup({ k: { b: new Uint8Array([5]) } });
    (frame.own('k') as Loose).b = {};
    frame.write(['k', 'b', '0', 'n'], 1, 'set');
    expect(frame.editedKeys()).toEqual(['k']);
  });
});

it('a live value at the frame’s own address is not a root value', () => {
  const { state, log, frame } = setup({ k: { v: 'root' } }, CHILD);
  frame.read([], 'first'); // the view is taken here
  const other = new RecordFrame(state, log, CHILD);
  other.write([...CHILD, 'k'], { v: 'child' }, 'set');
  commit(other, 'other');
  expect(frame.own('k')).toEqual({ v: 'child' });
  frame.readTracked([], 'k');
  frame.write([...CHILD, 'out'], 1, 'set');
  commit(frame);
  expect(last(log).trace[0].readKeys).toEqual(['runs\u001fc1\u001fk']);
});

describe('a read without own is what it was', () => {
  it('the copy a read made is edited by a later write, and an edit in it is recorded with that write', () => {
    const { state, frame } = setup({ k: { a: { deep: { n: 1 } } } });
    frame.write(['k', 'a'], { x: 1 }, 'merge');
    const held = frame.read(['k', 'a'], 'deep') as Loose;
    frame.write(['k', 'a', 'deep', 'n'], 2, 'set');
    expect(held.n).toBe(2);
    held.z = 9;
    commit(frame);
    expect(state.getState()).toEqual({ k: { a: { deep: { n: 2, z: 9 }, x: 1 } } });
  });

  it('a Date a merge took from a read is private when it is read again', () => {
    const { state, frame } = setup({ k: { d: new Date(0) } });
    frame.write(['k'], { d: (frame.read([], 'k') as Loose).d, x: 1 }, 'merge');
    (frame.read(['k'], 'd') as Date).setTime(5);
    expect(((state.getState().k as Loose).d as Date).getTime()).toBe(0);
  });
});

describe.each([
  [false, 2],
  [true, 1],
])('where borrowedReads can change a result (borrowedReads: %s)', (borrowedReads, seen) => {
  it('a value held from a read, and a later write below it', () => {
    const { log, frame } = setup({ order: { total: { n: 1 } } }, [], { borrowedReads });
    frame.write(['status'], 'open', 'set');
    const before = frame.read(['order'], 'total');
    frame.write(['order', 'total', 'n'], 2, 'set');
    frame.write(['audit'], { before }, 'set');
    commit(frame);
    expect((log.materialise() as Loose).audit).toEqual({ before: { n: seen } });
  });

  it('an object under two names in one value, and a write under one of them', () => {
    const shared = { n: 1 };
    const { frame } = setup({ k: { a: shared, b: shared } }, [], { borrowedReads });
    frame.write(['status'], 'open', 'set');
    frame.read([], 'k');
    frame.write(['k', 'a', 'n'], 2, 'set');
    expect(frame.read(['k'], 'b')).toEqual({ n: seen });
  });
});

it('borrowedReads: a live value read after a write is not copied for the comparison', () => {
  for (const borrowedReads of [false, true]) {
    const { state, frame } = setup({ k: { at: new Date(0) } }, [], { borrowedReads });
    frame.write(['k'], { at: undefined }, 'merge'); // the step's view has no answer, so state gives it
    const clone = vi.spyOn(globalThis, 'structuredClone');
    try {
      expect(frame.read(['k'], 'at')).toBe((state.getState().k as Loose).at);
      expect(clone).toHaveBeenCalledTimes(borrowedReads ? 0 : 1);
    } finally {
      clone.mockRestore();
    }
  }
});

it('own after a commit without a release starts from the state as it is now', () => {
  const { state, log, frame } = setup({ k: 1 });
  frame.write(['x'], 1, 'set');
  frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
  commitElsewhere(state, log, 'k', { n: 1 });
  expect(frame.own('k')).toEqual({ n: 1 });
  commitElsewhere(state, log, 'y', 1);
  frame.write(['x'], 2, 'set');
  commit(frame);
  // The step looked when the log held two commits, before the third.
  expect(last(log)).toMatchObject({ beganAt: 2 });
});

it('an item taken with own and merged back into its own list is not added again', () => {
  for (const borrowedReads of [false, true]) {
    const { state, log, frame } = setup({ list: [{ id: 1 }, { id: 2 }] }, [], { borrowedReads });
    frame.write(['x'], 1, 'set');
    const list = frame.own('list') as Loose[];
    frame.write(['list'], [list[0]], 'merge');
    expect(frame.read([], 'list')).toEqual([{ id: 1 }, { id: 2 }]);
    stage(frame);
    commit(frame);
    expect(state.getState().list).toEqual([{ id: 1 }, { id: 2 }]);
    expect(log.materialise()).toEqual(state.getState());
  }
});

describe.each([
  ['at the root', []],
  ['at its own address', CHILD],
])('a value kept from before the write that takes it away, %s', (_name, address) => {
  const publish = (frame: RecordFrame, key: string, value: unknown) => frame.write(frame.at([], key), value, 'set');

  it('has the edits made before and after the write', () => {
    const { log, frame } = setup({ draft: { lines: [{ id: 1 }, { id: 2 }] } }, address);
    const [first, second] = frame.own('draft', ['lines']) as Loose[];
    first.before = true;
    const kept = frame.keep('draft')!;
    frame.write(frame.at([], 'draft'), undefined, 'delete');
    second.after = true;
    expect(frame.own('draft')).toBeUndefined();
    expect(kept.peek(['lines', 1])).toBe(second);
    publish(frame, 'final', kept.own(['lines']));
    second.later = true; // the same object, as in plain JavaScript
    stage(frame);
    commit(frame);
    const written = log.materialise() as Loose;
    const mine = address.length === 0 ? written : written.runs.c1;
    expect(mine.final).toEqual([
      { id: 1, before: true },
      { id: 2, after: true, later: true },
    ]);
  });

  it('never gives committed state away', () => {
    const { state, frame } = setup({ draft: { lines: [{ id: 1 }], note: { by: 'x' } } }, address);
    const kept = frame.keep('draft')!;
    frame.write(frame.at([], 'draft'), 1, 'set');
    const committed = (state.getState() as Loose).draft;
    expect(kept.peek()).toBe(committed); // only looked at: no copy
    const lines = kept.own(['lines']) as Loose[];
    lines[0].id = 5; // frozen, had it been the committed one
    expect(kept.own(['lines'])).toBe(lines);
    expect(kept.own()).toEqual({ lines: [{ id: 5 }], note: { by: 'x' } });
    expect(committed).toEqual({ lines: [{ id: 1 }], note: { by: 'x' } });
  });

  it.each(['commit', 'commit and release', 'discard'])('gives none away after a %s either', (end) => {
    // A nested write leaves a value that is half the step's and half state's. The write that takes it away sets an
    // equal value, so there is nothing to commit, and state goes on holding the same objects.
    const seed = () => ({ order: { lines: [{ q: 1 }], note: { by: 'ann' } } });
    const { state, log, frame } = setup(seed(), address);
    const other = new RecordFrame(state, log, []);
    other.read([], 'order');
    frame.write([...address, 'order', 'lines'], [{ q: 1 }], 'set');
    const kept = frame.keep('order')!;
    frame.write(frame.at([], 'order'), seed().order, 'set');
    if (end === 'discard') frame.discard();
    else frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
    if (end === 'commit and release') frame.release();
    const late = kept.own() as Loose;
    if (address.length === 0) expect(late).toEqual(seed().order);
    (late.note ?? late.lines[0]).by = 'late';
    late.lines[0].q = 9;
    expect(JSON.stringify([state.getState(), log.materialise(), other.read([], 'order')])).not.toMatch(/late|9/);
  });

  it('of a place inside a key', () => {
    const { frame } = setup({ order: { meta: { a: 1 }, id: 7 } }, address);
    const meta = frame.own('order', ['meta']) as Loose;
    meta.a = 2;
    const kept = frame.keep('order', ['meta'])!;
    frame.write(frame.at([], 'order'), { id: 7 }, 'set');
    expect(kept.own()).toBe(meta);
  });

  it('is nothing where there is no object, and names no key as read', () => {
    const { frame, log } = setup({ n: 1, gone: { a: 1 } }, address);
    expect(frame.keep('n')).toBeUndefined();
    expect(frame.keep('missing')).toBeUndefined();
    expect(frame.keep('gone', ['a'])).toBeUndefined();
    expect(frame.keep('gone', ['no', 'way'])).toBeUndefined();
    frame.keep('gone');
    expect(frame.hasStaged).toBe(false);
    frame.write(frame.at([], 'gone'), undefined, 'delete');
    expect(frame.keep('gone')).toBeUndefined();
    publish(frame, 'n', 2);
    commit(frame);
    expect(last(log).trace.flatMap((row) => row.readKeys ?? [])).toEqual([]);
  });
});
