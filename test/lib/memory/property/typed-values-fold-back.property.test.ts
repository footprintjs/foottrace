/**
 * Values without fields (a Date, a Map, a Set, bytes, an Error) in the middle of a step's writes.
 *
 * The law of `record-equals-read-back.property.test.ts`, whose programs hold JSON data only, for typed values: what a
 * step read back is what it committed, in the state and in every reader of the record. And one more, which such a value
 * can break because a merge holds it by reference: a write edits nothing that somebody else made. Every value the step
 * handed in, and the state it began from, is as it was.
 *
 * The first case each clause was written for: `merge p = Date`, `set p = {}`, `merge p.x = 1` read back `{ x: 1 }` and
 * committed `{ x: undefined }`, and `merge p = date`, `set p.x = 1` put an `x` on the caller's `date`.
 *
 * `TYPED_RUNS=<n>` and `TYPED_SEED=<n>` explore past the fixed seeds.
 */
import fc from 'fast-check';
import { expect, it } from 'vitest';

import { commitValueAt } from '../../../../src/lib/memory/commitLogUtils';
import { EventLog } from '../../../../src/lib/memory/EventLog';
import { RecordFrame } from '../../../../src/lib/memory/RecordFrame';
import { SharedMemory } from '../../../../src/lib/memory/SharedMemory';

const RUNS = Number(process.env.TYPED_RUNS ?? 1_000);
const SEED = Number(process.env.TYPED_SEED ?? 20261222);

class Money {
  constructor(public amount: number) {}
}

/**
 * A value by its content, spelled here so that the oracle shares nothing with the library. `hung`: count a field that a
 * nested write hung on a Date or a Map too. A record cannot hold one, so only "nobody edited this" asks for them.
 */
function spell(v: unknown, hung = false): string {
  const inside = (x: unknown) => spell(x, hung);
  if (v === undefined) return 'absent';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${Array.from(v, inside).join(',')}]`; // a hole is an absent item
  const fields = Object.entries(v)
    .filter(([, x]) => x !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, x]) => `${key}:${inside(x)}`);
  const body = `{${fields.join(',')}}`;
  const extra = hung && fields.length > 0 ? body : '';
  if (v instanceof Date) return `Date(${v.getTime()})${extra}`;
  if (v instanceof Map) return `Map(${[...v].map(inside).join(',')})${extra}`;
  if (v instanceof Set) return `Set(${[...v].map(inside).join(',')})${extra}`;
  if (v instanceof ArrayBuffer) return `Bytes(${new Uint8Array(v).join(',')})${extra}`;
  if (v instanceof Error) return `${v.name}(${v.message})${extra}`;
  return body;
}

type Build = () => unknown;
const n = fc.integer({ min: 0, max: 9 });
const typed: fc.Arbitrary<Build> = fc.oneof(
  n.map((x) => () => new Date(x)),
  n.map((x) => () => new Map<string, unknown>([['x', { n: x }]])),
  n.map((x) => () => new Set([x])),
  n.map((x) => () => new Uint8Array([x, 1]).buffer), // not the view: an object written below one of its bytes throws
  n.map((x) => () => new TypeError(String(x))),
  n.map((x) => () => new Money(x)),
);
const plain: fc.Arbitrary<Build> = fc.oneof(
  n.map((x) => () => x),
  fc.constant(() => ({})),
  fc.constant(() => []),
  n.map((x) => () => ({ x })),
  n.map((x) => () => [{ x }]),
);
const leaf = fc.oneof(typed, plain);
const value: fc.Arbitrary<Build> = fc.oneof(
  { weight: 2, arbitrary: leaf },
  { weight: 2, arbitrary: leaf.map((make) => () => ({ x: make() })) },
  {
    weight: 1,
    arbitrary: fc.tuple(leaf, leaf).map(([a, b]) => () => ({ x: a(), y: { x: b() } })),
  },
  { weight: 1, arbitrary: leaf.map((make) => () => [make()]) },
  { weight: 2, arbitrary: leaf.map((make) => () => [{ x: make() }]) },
);

const path: fc.Arbitrary<string[]> = fc.constantFrom(
  ['a'],
  ['b'],
  ['a', 'x'],
  ['a', 'x', 'x'],
  ['a', 'y'],
  ['a', '0'],
  ['a', '0', 'x'],
  ['b', 'x'],
  ['a', '0', 'x', 'x'],
  // A refused key writes nothing, wherever it stands.
  ['a', '0', 'x', 'constructor'],
  ['a', 'x', '__proto__'],
);
type Op =
  | { t: 'set' | 'merge'; path: string[]; make: Build }
  | { t: 'delete' | 'read'; path: string[] }
  /** Hand in a value the program handed in before: the same object, in two places. */
  | { t: 'again'; verb: 'set' | 'merge'; path: string[]; of: number };
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ t: fc.constant('merge' as const), path, make: value }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('set' as const), path, make: value }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constantFrom('delete' as const, 'read' as const), path }) },
  {
    weight: 1,
    arbitrary: fc.record({
      t: fc.constant('again' as const),
      verb: fc.constantFrom('set' as const, 'merge' as const),
      path,
      of: fc.nat(5),
    }),
  },
);

/** A program as a reader can run it: what each op hands in, spelled. */
const shown = (ops: Op[]) =>
  ops.map((o) => `${o.t} ${o.path.join('.')} ${'make' in o ? spell(o.make()) : 'of' in o ? `${o.verb} #${o.of}` : ''}`);

function check(base: Record<string, Build>, steps: Op[][], commitValues: 'full' | 'delta', address: string[]): void {
  const state = new SharedMemory(undefined, Object.fromEntries(Object.entries(base).map(([k, make]) => [k, make()])));
  const log = new EventLog(state.getState());
  steps.forEach((ops, step) => {
    const frame = new RecordFrame(state, log, address);
    frame.useEncoding({ commitValues, writeProvenance: 'off', nestedReadTracking: false });
    const before = state.getState();
    const beganFrom = spell(before, true);
    const handedIn: Array<{ value: unknown; was: string }> = [];
    const hand = (v: unknown) => {
      handedIn.push({ value: v, was: spell(v, true) });
      return v;
    };
    for (const o of ops) {
      if (o.t === 'read') {
        // Before the step's first write a read hands out committed state: hand that in again too.
        const committed = !frame.hasStaged;
        const got = frame.read(o.path.slice(0, -1), o.path[o.path.length - 1]);
        if (committed && got !== undefined) hand(got);
      } else if ('make' in o) frame.write(o.path, hand(o.make()), o.t);
      else if (o.t === 'delete') frame.write(o.path, undefined, 'delete');
      else if (o.t === 'again' && handedIn.length > 0) {
        frame.write(o.path, handedIn[o.of % handedIn.length].value, o.verb);
      }
    }
    const wrote = new Set(ops.filter((o) => o.t !== 'read').map((o) => o.path[0]));
    const readBack = [...wrote].map((key) => [key, spell(frame.peek(frame.at([], key)))]);
    frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: `s#${step}` }));

    const at = (v: any) => address.reduce((below, name) => below?.[name], v);
    const folded = at(log.materialise());
    for (const [key, read] of readBack) {
      expect(spell(at(state.getState())?.[key]), `the state's ${key}`).toBe(read);
      expect(spell(folded?.[key]), `the fold's ${key}`).toBe(read);
    }
    expect(spell(before, true), 'the state the step began from').toBe(beganFrom);
    for (const { value: v, was } of handedIn) expect(spell(v, true), 'a value the step handed in').toBe(was);
  });
}

for (const commitValues of ['full', 'delta'] as const) {
  for (const address of [[], ['runs', 'r1']]) {
    it(`what a step read back is what it committed (${commitValues}, ${address.join('/') || 'root'})`, () => {
      const base = fc.record({ a: value, b: value }, { requiredKeys: [] }) as fc.Arbitrary<Record<string, Build>>;
      const steps = fc.array(fc.array(op, { minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 2 });
      fc.assert(
        fc.property(base, steps, (b, s) => {
          try {
            check(b, s, commitValues, address);
          } catch (error) {
            const from = Object.entries(b).map(([key, make]) => `${key} = ${spell(make())}`);
            throw new Error(`${(error as Error).message}\nfrom ${from.join(', ')}: ${s.map(shown).join(' | ')}`);
          }
        }),
        { numRuns: RUNS, seed: SEED },
      );
    }, 120_000);
  }
}

it('commitValueAt gives the typed value a step merged and then wrote below', () => {
  const state = new SharedMemory(undefined, {});
  const log = new EventLog(state.getState());
  const frame = new RecordFrame(state, log);
  frame.write(['p'], new Date(0), 'merge');
  frame.write(['p'], {}, 'set');
  frame.write(['p', 'x'], 1, 'merge');
  frame.commit(() => ({ stage: 's', stageId: 's', runtimeStageId: 's#0' }));
  expect(state.getState()).toEqual({ p: { x: 1 } });
  expect(commitValueAt(log.list(), 0, 'p')).toEqual({ x: 1 });
});
