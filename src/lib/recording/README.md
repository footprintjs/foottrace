# recording/ — compose a log with read-source capture

`readSourceRecord.ts` opens an opted-in log from a heap and binds its read-source capture. It composes `../memory/` with `../read-sources/`; neither imports this composition layer. The public entry is `src/write.ts`.

The factory reserves the state binding before log construction can invoke a sink, retires capture if construction fails and checks for reentrancy before binding the log. Capture and its single binding registry retain their own implementations and lifecycle laws.

The factory's complete behavior test lives beside it. Existing lifecycle and repair integration tests stay in `test/lib/memory/unit/`. Record contracts such as `LogAddress` remain type-only imports from memory; the sibling direction rule governs runtime imports.

Optional `collects` uses the canonical run-evidence declaration on this same log. It requires a real sink: `collects: { reads: 'keys' }` records admitted read names, while `reads: 'off'` keeps run evidence without names. Omitting the declaration preserves the existing source-only behavior. The factory reads own data fields only and leaves versioning, bounds, notes and counts to `EventLog`.

## Continuing a retired record

An opted-in executor can call `continueSegment()` after `retire()` on a quiet
frame boundary. At most one continuation on the same heap and log can start.
It gets a fresh segment and ordinal sequence. The origin index carries the
latest committed sources, privacy barriers and invalidations forward.
Discarded attempts remain discarded. The previous snapshot stays separate.

The book holds only a weak reference to the heap. A lost binding, stale log,
intervening write, pending read, unclosed frame or lost origin index makes
continuation unavailable. Cross-process restoration requires separate
evidence. A caller must leave those earlier sources unknown.
