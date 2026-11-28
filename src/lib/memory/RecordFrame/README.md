# RecordFrame internals

Step 1 moves the existing type units and absolute-path utility whole; the shared
tracked/source read owners remove facade business logic before adding the new
paired-read wiring. The facade is 598 lines, down from 646. TransactionBuffer's
existing 708-line ratchet is untouched; its broader cleanup is not this feature.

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

The source transaction receives fixed library-owned ports, not caller-supplied
observers. Selection and retention still belong to their existing owners. Its
optional observation lets the located read share that same transaction; the
returned `visible` boolean comes from the verdict already evaluated. It never
calls privacy again or adds legacy `noteRead` bookkeeping. Read and privacy
errors remain the caller's original errors; collector failures keep their
existing poisoning behavior.

The integration controls live in `test/lib/memory/unit/readSourcesFixes.test.ts`,
`readSourcesLifecycle.test.ts` and `RecordFrame.canonicalReads.test.ts`.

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
