/**
 * RecordFrame — law 8: a value handed out to be EDITED.
 *
 * `read` is for looking. `own` hands out the step's private copy, `editedKeys` names what was edited in place and
 * not written, and the caller stages those keys (`stage` below is that caller). Committed state is frozen in every
 * case, so an edit that reached it would throw.
 */
import { describe, expect, it } from 'vitest';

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
