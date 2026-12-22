# RecordFrame internals

The first split moved the existing type units and absolute-path utility whole.
The shared tracked and source read owners moved the per-read operations
here, making room in the facade for derived writes.

The parent `RecordFrame.ts` facade owns the frame's first-touch view, staging,
read selection and lifetime. This sealed folder holds the units that do not
need to be methods on that facade.

`absolutePath.ts` retains the existing selector composition. `trackedRead.ts`
shares the old tracked-read policy with the new no-source entry, preserving
legacy notifications and the ordinary read callback when metadata is absent.

- `types.ts` owns the existing encoding, write verb and write scrub types. The
  facade keeps their existing export surface.
- `sourceRead.ts` owns one source-read transaction: reserve an ordinal, admit
  the owner, touch the frame, read once, retain any canonical prefix, select
  source evidence, evaluate the existing privacy verdict once, then retain
  the occurrence. Its `finally` accounts for omission and finishes the ordinal.
- `locatedRead.ts` owns the located read and its ordinary fallback. Both use
  the same single traversal as before.

`sourceSegment()` returns the live segment for this heap and log so a caller
can pair its number with the ordinal of an actual source read. `writeDerived()`
stages the answer through the same set path as any ordinary write. Its optional
evidence follows the [buffer admission rules](../README.md#derived-writes).
A true return value means the writer admitted the descriptor for staging.
A false return means the served answer is protected. Both keep the live
calculation. Neither says a commit has happened.
Before committing, `hiddenDerivedOutputs()` returns canonical output paths
covered by the frame's current operand marks. The list is advisory until
commit. A later ordinary replacement removes the winning computation.

`RecordFrame.supportsEvaluations` lets a host check support before a run.
`useEncoding()` accepts explicit data properties for evaluation capture
and read-prefix provenance. An enabled frame records coverage even if the
step staged no writes. Equality is relative to the pinned view, so a
concurrent commit invalidates an otherwise reportable unchanged set.

The source transaction receives fixed library-owned ports, not caller-supplied
observers. Selection and retention still belong to their existing owners. Its
optional observation lets the located read share that same transaction; the
returned `visible` boolean comes from the verdict already evaluated. It never
calls privacy again or adds legacy `noteRead` bookkeeping. Read and privacy
errors remain the caller's original errors; collector failures keep their
existing poisoning behavior.

The integration controls live in `test/lib/memory/unit/readSourcesFixes.test.ts`,
`readSourcesLifecycle.test.ts` and `RecordFrame.canonicalReads.test.ts`.

## A value handed out to be edited

A value that `read` returns is there to be looked at. `own(key, inside?)` returns the step's own copy, which the
step may edit in place. No write passes the frame for such an edit, so the caller finishes the job before the commit:

```ts
for (const item of frame.own('items') as Item[]) item.done = true;

for (const key of frame.editedKeys()) {
  frame.write(frame.at([], key), frame.own(key), 'set'); // plus the caller's scrub rule, if it has one
}
frame.commit(stampOf);
```

- `editedKeys()` compares each value handed out with what it was. It names a key once, and not when the edit was
  undone or a write of the step already covers it. The frame never stages on its own: the caller decides what
  the log may show.
- The copy is made on the first `own` of a value. A later read of the step returns the same copy, so the step
  reads back its edits.
- A step with an address of its own may have a key only from the root. `own` copies that value whole to the step's
  address, and an edit is recorded there. The root value stays as it is. A read of the copy still counts as
  a read of the root until the step writes the key.
- A write replaces the objects on its way with new ones, and a merge replaces what it merges into. An object you
  already hold stays as it was, so after a write call `own` again for the objects it passed. Those beside its way
  stay in the step's view.
- `own` returns a value the step wrote as it is. If you write a value under another key, or put it inside a value
  from `own`, and may edit it there, take it with `own` first: `write(at([], 'published'), own('draft'), 'set')`. A
  value from `read` can be the committed one, and an edit would then change committed state with no record of it.
- A write that takes a value away drops the step's copy of it too, with the edits in it. Code that removes a value and
  puts it elsewhere asks `keep(key, inside?)` right before that write. It copies nothing: `kept.own()` gives the step's
  copy when it is needed, and `kept.peek()` the value to look at. Ask once, for the widest place, and use the way
  inside: two `keep` calls for one place give two copies.
- `commit`, `release`, `discard` and `useAddress` end the hold. An edit made after that reaches nothing, in a kept
  value too. Do not hold one longer than that: with it goes the state the step began from.

Without `borrowedReads`, a `read` after the step's first write also returns a private copy, as in earlier releases, in
case the caller edits it. A caller that takes everything it edits from `own` can set `borrowedReads: true` in
`useEncoding`. Reads then never copy. These results can differ from the default, and so can the log:

- A value held from a `read` does not follow a later write below it. By default it can.
- An object that sits under two names in one value changes only under the name that was written. By default it can
  change under both.
- A merge joins two lists by object identity, so an item taken from a `read` and merged back into its own list can be
  added a second time. Take such an item with `own`.
- A field written below a `Date`, a `Map`, a `Set` or an error shows in a later step's `read`. By default it is lost
  there once that step has written.

`copyData.ts` makes the copies and `ownValues.ts` keeps what each value was; both are in the parent folder. The law
is checked against plain JavaScript in `test/lib/memory/property/own-values.property.test.ts`.

## Commit preparation and view dating

Record what the frame staged (law 6): the buffer's payload first — none, the empty commit, when
it staged nothing (#13: zero clones) — then the names (`stampOf()`), read once the payload is
built, and both to `recordCommit`. User code can run while the payload is built (a getter on a
staged value, which the net-change compare and the clone invoke); what it adds to the names —
an untracked read, say — is on the bundle.

A row the writer built on the view (`TraceEntry.builtOnView`) carries what the view held into
the record, so the commit says when that view was pinned (`CommitBundle.viewAt`). Without it
such a row would be dated at its commit, after siblings whose writes it never held. It is a
stamp of its own and NOT a look (`sawAt`): the reads of the step's code keep their dates.

## Observe one live commit

`RecordFrame.observeCommit()` is an opt-in on the existing `foottrace/write`
entry. Use a fresh handle around the one native invocation you need to observe:

```ts
const observation = frame.observeCommit();
let landing: CommitLanding | undefined;
try {
  observation.commit(stampOf);
} finally {
  landing = observation.take();
  observation.dispose();
}
```

A settled `landed` means that invocation installed a live generation with
nonempty admitted rows. The symbol identifies that observation in memory. It
contains no state, address, error or serialized data. Log and mirror writes can
still fail after the installation. `unlanded` includes net-empty patches,
even when the ordinary writer replaces the root. A pending or used-up handle
returns `undefined`. A settled outcome can be taken once. Repeating the
same handle's commit throws before preparation, including inside its stamp.
A separate handle has its own lifetime. Disposal clears the observation,
including during its commit, while the native call continues normally.
