/**
 * A step that edits its values in place, checked against plain JavaScript.
 *
 * THE LAW: a step is handed its own values (`RecordFrame · own`), edits them in place, writes others, and stages the
 * keys `editedKeys` names. Then the state after the commit, and the log folded onto its base, are what the same
 * program gives when it runs on a plain object. A key nobody changed is not in the record, and committed state
 * (frozen here) is never edited.
 *
 * THE ORACLE is the program run on a `structuredClone` of the base, with the language's own operations. It shares no
 * code with the library.
 *
 * Programs: 1 to 10 steps over the keys below. An edit picks a container inside a key's value and changes it the way
 * an app does (`x.f = v`, `delete x.f`, `push`, `splice`, `sort`, `length = 0`). A reference may be held and edited
 * again later. A write at the key or a merge into it ends the hold, and a write below the key ends it for the
 * containers on its way: the writer replaces those, and leaves each held one as it was. Writes are a `set` of a key,
 * a `set` inside one, a `merge` of plain fields and a `delete`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { deepFreeze } from '../../../../src/lib/capture/freeze';
import { EventLog } from '../../../../src/lib/memory/EventLog';
import { RecordFrame } from '../../../../src/lib/memory/RecordFrame';
import { SharedMemory } from '../../../../src/lib/memory/SharedMemory';

type Loose = Record<string, any>;
const RUNS = 1_000;
const KEYS = ['order', 'rows', 'deep', 'n'] as const;
const CHILD = ['runs', 'c1'];

const base = (): Loose => ({
  order: {
    id: 1,
    lines: [
      { sku: 'a', q: 1 },
      { sku: 'b', q: 2 },
    ],
    note: { by: 'x' },
  },
  rows: [{ v: 3 }, { v: 1 }, { v: 2, tags: ['p', 'q'] }],
  deep: { a: { b: { c: [1, 2, 3] } }, list: [] },
  n: 7,
});

const small = fc.oneof(fc.integer({ min: 0, max: 3 }), fc.constantFrom('s', '', true, null));
const value = fc.oneof(
  small,
  fc.record({ v: small, w: fc.array(small, { maxLength: 2 }) }),
  fc.array(fc.record({ v: small }), { maxLength: 3 }),
);

const change = fc.oneof(
  fc.record({ op: fc.constant('field' as const), name: fc.constantFrom('v', 'q', 'extra'), value }),
  fc.record({ op: fc.constant('drop' as const), name: fc.constantFrom('v', 'q', 'note', 'a') }),
  fc.record({ op: fc.constant('push' as const), value }),
  fc.record({ op: fc.constant('splice' as const), at: fc.nat(3), count: fc.nat(2), value }),
  fc.record({ op: fc.constantFrom('reverse' as const, 'clear' as const, 'pop' as const, 'sort' as const) }),
);
type Change = typeof change extends fc.Arbitrary<infer T> ? T : never;

const anyKey = fc.constantFrom('order', 'order', 'rows', 'rows', 'deep', 'n' as const);
const step = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      do: fc.constant('edit' as const),
      key: anyKey,
      way: fc.array(fc.nat(5), { maxLength: 4 }),
      change,
      hold: fc.boolean(),
      inside: fc.boolean(),
    }),
  },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('editHeld' as const), which: fc.nat(5), change }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('set' as const), key: anyKey, value }) },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('setInside' as const),
      key: anyKey,
      way: fc.array(fc.nat(5), { maxLength: 3 }),
      value,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant('merge' as const),
      key: anyKey,
      patch: fc.record({ v: small, extra: small }),
    }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('delete' as const), key: anyKey }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('read' as const), key: anyKey }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('move' as const), key: anyKey, to: anyKey, late: small }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

/** One change, made with the language's own operations. The same function edits both sides. */
function apply(target: any, made: Change): void {
  if (made.op === 'field') {
    if (!Array.isArray(target)) target[made.name] = structuredClone(made.value);
    else if (target.length > 0) target[0] = structuredClone(made.value);
  } else if (made.op === 'drop') {
    if (!Array.isArray(target)) delete target[made.name];
  } else if (Array.isArray(target)) {
    if (made.op === 'push') target.push(structuredClone(made.value));
    else if (made.op === 'splice') target.splice(made.at, made.count, structuredClone(made.value));
    else if (made.op === 'reverse') target.reverse();
    else if (made.op === 'pop') target.pop();
    else if (made.op === 'clear') target.length = 0;
    else target.sort((x: any, y: any) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  }
}

const isContainer = (x: unknown): x is Loose => x !== null && typeof x === 'object';

/** Follow `way` down the containers of `from`; the names taken, which are the same on both sides. */
function walk(from: unknown, way: readonly number[]): (string | number)[] {
  const names: (string | number)[] = [];
  let at = from;
  for (const pick of way) {
    if (!isContainer(at)) break;
    const inner = Object.keys(at).filter((name) => isContainer((at as Loose)[name]));
    if (inner.length === 0) break;
    const name = inner[pick % inner.length];
    names.push(Array.isArray(at) ? Number(name) : name);
    at = (at as Loose)[name];
  }
  return names;
}
const reach = (from: unknown, names: readonly (string | number)[]): any =>
  names.reduce<any>((at, name) => at?.[name], from);

function run(program: readonly Step[], options: { address: string[]; delta: boolean; borrowedReads: boolean }) {
  const { address, delta, borrowedReads } = options;
  // A step in its own namespace has one key of its own and the rest from the root.
  const initial: Loose = address.length === 0 ? base() : { ...base(), runs: { c1: { deep: base().deep } } };
  const before = structuredClone(initial);
  const state = new SharedMemory(undefined, initial);
  deepFreeze(state.getState());
  const log = new EventLog(state.getState());
  const frame = new RecordFrame(state, log, address);
  frame.useEncoding({ commitValues: delta ? 'delta' : 'full', writeProvenance: 'off', borrowedReads });

  const model = base();
  const touched = new Set<string>();
  let held: { key: string; mine: any; theirs: any }[] = [];
  const release = (key: string) => (held = held.filter((one) => one.key !== key));
  /** Write, and find every value the step holds as it was. */
  const write: RecordFrame['write'] = (...args) => {
    const was = held.map(({ mine }) => structuredClone(mine));
    frame.write(...args);
    held.forEach(({ mine }, i) => expect(mine).toEqual(was[i]));
  };

  for (const one of program) {
    if (one.do === 'edit') {
      const names = walk(model[one.key], one.way);
      const theirs = reach(model[one.key], names);
      const mine: any = one.inside ? frame.own(one.key, names) : reach(frame.own(one.key), names);
      expect(mine).toEqual(theirs);
      if (!isContainer(theirs)) continue;
      apply(mine, one.change);
      apply(theirs, one.change);
      if (one.hold) held.push({ key: one.key, mine, theirs });
    } else if (one.do === 'editHeld') {
      if (held.length === 0) continue;
      const { mine, theirs } = held[one.which % held.length];
      apply(mine, one.change);
      apply(theirs, one.change);
    } else if (one.do === 'set') {
      write(frame.at([], one.key), structuredClone(one.value), 'set');
      model[one.key] = structuredClone(one.value);
      touched.add(one.key);
      release(one.key);
    } else if (one.do === 'setInside') {
      const names = walk(model[one.key], one.way);
      const parent = reach(model[one.key], names);
      if (!isContainer(parent)) continue;
      const name = Array.isArray(parent) ? 0 : 'v';
      if (address.length > 0) frame.own(one.key); // what a step in its own namespace owes a write inside a root value
      write([...frame.at([], one.key), ...names, name] as string[], structuredClone(one.value), 'set');
      (parent as Loose)[name] = structuredClone(one.value);
      const onTheWay = new Set(names.reduce<any[]>((way, at) => [...way, way[way.length - 1][at]], [model[one.key]]));
      held = held.filter(({ theirs }) => !onTheWay.has(theirs));
      touched.add(one.key);
    } else if (one.do === 'merge') {
      if (!isContainer(model[one.key]) || Array.isArray(model[one.key])) continue;
      if (address.length > 0) frame.own(one.key);
      write(frame.at([], one.key), { ...one.patch }, 'merge');
      model[one.key] = { ...model[one.key], ...one.patch };
      touched.add(one.key);
      release(one.key);
    } else if (one.do === 'delete') {
      write(frame.at([], one.key), undefined, 'delete');
      delete model[one.key];
      touched.add(one.key);
      release(one.key);
    } else if (one.do === 'move') {
      // Hold on to a value, remove it, edit it where it is now, and put it under another key.
      if (!isContainer(model[one.key]) || one.key === one.to) continue;
      const kept = frame.keep(one.key)!;
      write(frame.at([], one.key), undefined, 'delete');
      const mine = kept.own() as Loose;
      const theirs = model[one.key] as Loose;
      delete model[one.key];
      expect(mine).toEqual(theirs);
      if (!Array.isArray(theirs)) theirs.late = mine.late = one.late;
      release(one.to);
      write(frame.at([], one.to), mine, 'set');
      model[one.to] = theirs;
      touched.add(one.key).add(one.to);
      held.forEach((entry) => entry.key === one.key && (entry.key = one.to));
    } else {
      expect(frame.read([], one.key)).toEqual(model[one.key]);
    }
  }

  const edited = frame.editedKeys();
  for (const key of edited) frame.write(frame.at([], key), frame.own(key), 'set');
  for (const key of KEYS) expect(frame.read([], key)).toEqual(model[key]);
  frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
  frame.release();

  const after = state.getState() as Loose;
  expect(log.materialise()).toEqual(after);
  const bundle = log.list()[0];
  const recorded = new Set(bundle.trace.map(({ path }) => path.split('\u001f')[address.length]));
  for (const key of KEYS) {
    const mine =
      address.length === 0 ? after[key] : (key in after.runs.c1 || touched.has(key) ? after.runs.c1 : after)[key];
    expect(mine).toEqual(model[key]);
    const same = JSON.stringify(sorted(model[key])) === JSON.stringify(sorted(base()[key]));
    // A delete at the step's own address of a key it only has from the root removes nothing, so it leaves no row.
    if (!(key in model) && address.length > 0) continue;
    if (!same) expect(recorded.has(key)).toBe(true);
    else if (!touched.has(key)) expect(recorded.has(key)).toBe(false);
  }
  if (address.length > 0) {
    // The root is not the step's: nothing outside its own address moved.
    expect({ ...after, runs: undefined }).toEqual({ ...before, runs: undefined });
  }
  return edited.length;
}

/** Key order does not count in the record. */
function sorted(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(sorted);
  if (!isContainer(x)) return x ?? null;
  return Object.fromEntries(
    Object.keys(x)
      .sort()
      .map((key) => [key, sorted(x[key])]),
  );
}

describe('edits in place are recorded as plain JavaScript makes them', () => {
  const cases = [[], CHILD].flatMap((address) =>
    [false, true].flatMap((delta) => [false, true].map((borrowedReads) => ({ address, delta, borrowedReads }))),
  );
  it.each(cases)('address $address, delta $delta, borrowedReads $borrowedReads', (options) => {
    let withEdits = 0;
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 10 }), (program) => {
        if (run(program, options) > 0) withEdits += 1;
      }),
      { numRuns: RUNS, seed: 20261222 },
    );
    expect(withEdits).toBeGreaterThan(RUNS / 4); // the programs do exercise the law
  });
});
