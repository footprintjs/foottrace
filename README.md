# foottrace

**[Website](https://footprintjs.github.io/foottrace/)** · [How it works](https://footprintjs.github.io/foottrace/how-it-works/) · [Features](https://footprintjs.github.io/foottrace/features/) · [Quick start](https://footprintjs.github.io/foottrace/getting-started/quick-start/) · Created by [Sanjay Krishna Anbalagan](https://sanjay1909.github.io/)

Execution records and the tools to read them: replay, time travel, slices, and evidence about where values came from. No flowchart engine, AI provider, or runtime dependency is required.

This package extracts FootPrint's established record layer. It does not introduce a second writer or a different replay law. The first release preserves the frozen record fixtures from footprintjs 9.48.1 and includes the coordinated 9.48.2 copy-safety correction: an own `__proto__` payload field stays data, never the copy's prototype. See the [changelog](CHANGELOG.md) for the limited rich-value behavior change.

Foottrace owns the record layer used by footprintjs since version 10. Older stored records remain readable without installing their original engine.

**Start here:** [Where it fits](#where-it-fits-in-the-ecosystem) · [Install](#install) · [Write and replay](#write-and-replay) · [Record contract](docs/guides/record-contract.md).

## Where it fits in the ecosystem

foottrace owns the record, and the readers of the record, for the [FootprintJS ecosystem](https://footprintjs.github.io/). Running a flow and drawing a screen stay in other packages. A record can come about in two different ways:

- **There is a plan.** Your code is a flow: it says which stage can come next, and an engine runs it. Each stage that runs leaves a commit in the record.
- **Nobody has to follow a plan.** The app is already there. A person or an AI agent acts in it, or the app changes by itself. Each action that takes effect, and each change that the app reports, leaves a commit in the record. An action that was refused or failed, or that the app has not reported on yet, may leave none.

A commit has the same shape in both: which step it was, and what it wrote. If the writer is set to record it, each write also names what the step had read before. So the same readers work for both. You can go back to any commit, ask why a value is what it is, or follow a value forward, as far as the recorded reads go.

| Library | One step is | What it does with foottrace |
| --- | --- | --- |
| [**footprintjs**](https://footprintjs.github.io/footPrint/) · [code](https://github.com/footprintjs/footPrint) · [npm](https://www.npmjs.com/package/footprintjs) | a stage of a flow | Its engine writes the record while the flow runs. |
| [**agentfootprint**](https://agentfootprint.dev/) · [code](https://github.com/footprintjs/agentfootprint) · [npm](https://www.npmjs.com/package/agentfootprint) | a stage of an agent's flow, for example a model call | An agent is a footprintjs flow, so its run has a record too. Its debugging tools read that record. |
| [**HACI Footprint**](https://footprintjs.github.io/hcifootprint/) (`hcifootprint`) · [code](https://github.com/footprintjs/hcifootprint) · [npm](https://www.npmjs.com/package/hcifootprint) | an action that took effect in a web app, or a change that the app reported | Its session writes the record itself, without a flow, and reads it to say why the app is in this state. Who acted is in the session's own list of transitions, which has the same IDs as the commits. |
| [**VizFootprint**](https://footprintjs.github.io/vizfootprint/) · [code](https://github.com/footprintjs/vizfootprint) | a stage of the analysis behind a chart | It reads the record of that analysis. What people and agents do on the charts is not in a foottrace record: VizFootprint keeps it in its own log. |

To look at a recorded run, there are React components: [Flow Lens](https://footprintjs.github.io/explainable-ui/) ([npm](https://www.npmjs.com/package/footprint-explainable-ui)) for flows, and [Why Lens](https://github.com/footprintjs/agentfootprint-lens) ([npm](https://www.npmjs.com/package/agentfootprint-lens)) for agents. To write a record from your own program, start at [Write and replay](#write-and-replay).

## Install

```bash
npm install foottrace
```

Use the documentation matching the version you install. A source checkout may describe later additions;
source version numbers alone do not establish npm availability.

## Entry points

| Import | Responsibility |
| --- | --- |
| `foottrace` | Record types, runtime and attempt IDs, replay, time-travel cursors, causal and variable slices (with `controlDepsFromMap` for a saved control map), honesty codes, the stored-record reader, the run-evidence reader |
| `foottrace/write` | `SharedMemory`, `EventLog`, `RecordFrame`, encoding and write types, writer-owned freezing, the record sink port and `memorySink`, a run's evidence shapes |
| `foottrace/paths` | Record-path encoding/decoding, nested access and safe diagnostic writes |
| `foottrace/cause` | Optional bounded attention, cause and impact queries; in-memory and lazily loaded stored-record adapters |
| `foottrace/metadata` | Optional bounded path-occurrence queries for value-free projections; candidate read links, no state replay |
| `foottrace/prov` | Optional bounded, asynchronous export of one recorded scope as PROV-O JSON-LD, without values |

Every declaration has one public entry point. Producer-facing `Attention` and `AttentionKind` are type-only root exports; the cause algorithms live only on `/cause`. Existing root, `/write` and `/paths` imports retain their ESM and CommonJS doors. There are no public deep imports or `/testing` entry point. FootPrint's engine, observer channels, recorders and stores remain in `footprintjs`.

## PROV-O export (since 1.6.0)

The optional `foottrace/prov` entry exports one record as JSON-LD using
[PROV-O, a W3C Recommendation](https://www.w3.org/TR/prov-o/). The asynchronous
`exportProv(record, { base })` returns `{ document, gaps, complete }`. It includes
recorded activities, write occurrences and supported control links; it exports no
values, fingerprints, inferred people or invented times. Captured reads remain
explicit candidate evidence rather than a claim of semantic derivation.

Redacted writes retain opaque placeholders: their count and position remain
visible, while their names and values are withheld. Every P1 export returns
`complete: false`; native capture and ending attestation must first be implemented
and supported by this reader. Keep its gaps with the document. See the
[export recipe and safety limits](https://github.com/footprintjs/foottrace/blob/main/docs/prov.md)
and the [runnable example](https://github.com/footprintjs/foottrace/blob/main/examples/post-execution/prov/01-export-prov.ts).

## Value-free trace metadata (since 1.10.0)

`readTraceMetadata` and `traceMetadata` on `foottrace/metadata` admit a bounded,
value-free source and inspect its path occurrences and explicitly anchored read
candidates. A recorded path occurrence is not a proven value change or origin.
Unknown reads, overlaps and projection-local addresses remain explicit; metadata
never supplies replay state. The reader uses the canonical path index and bounded
walk, while complete-record APIs keep their established semantics. See the
[metadata contract and limits](https://github.com/footprintjs/foottrace/blob/main/docs/metadata.md).

## Write and replay

```ts
import { stateAt } from 'foottrace';
import { EventLog, RecordFrame, SharedMemory } from 'foottrace/write';

const state = new SharedMemory(undefined, { count: 0 });
const log = new EventLog(state.getState());
const frame = new RecordFrame(state, log);
frame.useEncoding({ commitValues: 'full', writeProvenance: 'reads-prefix' });
const count = frame.read([], 'count') as number;
frame.noteRead([], 'count');
frame.write(frame.at([], 'count'), count + 1, 'set');
frame.commit(() => ({
  stage: 'Increment', stageId: 'increment', runtimeStageId: 'increment#0',
}));
frame.release();

const result = stateAt({ initialState: log.getInitialState(), commitLog: log.list() }, 0);
console.log(result.state); // { count: 1 }
```

Writers record during execution. Readers query what was recorded; they do not reconstruct missing events or infer certainty from absent evidence. A slice can be conservative or incomplete: retain its honesty codes when presenting it to a person or a model.

See the [record contract](docs/guides/record-contract.md), [time-travel contract](src/lib/time-travel/README.md), and [slice contract](src/lib/slice/README.md).

### Canonical nested-read prefixes (Foottrace 2.0)

These APIs belong to the 2.0 release line and first appear in `2.0.0-rc.1`. Stable 1.x packages do not provide them.

Producers can opt into `frame.useEncoding({ commitValues: 'full', writeProvenance: 'reads-prefix', nestedReadTracking: true })`
and use `frame.readTracked(path, key)` at the point a tracked read occurs. It returns the native value once and records its
canonical absolute path using the same codec as writes. A namespaced frame records the namespace actually selected by the
read, including root fallback. `readGlobalTracked(key)` retains a known live root read (for mappers), while `readGlobal`
stays silent. `readWithSource` retains the same canonical prefix in this mode; its separate bounded
scalar-source contract is unchanged. Internal `read` calls stay silent, and `noteRead` adds no legacy alias in this mode.

The record layer does not observe JavaScript property access automatically: the producer's proxy must call the tracked
port during execution. A prefix records reads preceding a write, not proof of semantic derivation. The default remains
the historical `read` plus `noteRead` behavior, including dotted nested labels. Carry the producer's canonical-mode
declaration alongside a saved log (FootprintJS uses `nestedReadTracking: true` on its snapshot). Without that declaration,
a legacy dotted read name cannot distinguish a literal key from nested segments; readers must leave it unresolved rather
than translate it or match a possibly unrelated literal key. Existing recordings cannot acquire missing leaf reads.

Keep one read-name encoding for an entire saved capture. `useEncoding` refuses to change `nestedReadTracking` on a
frame after its first captured prefix name, even after `release()` or `discard()`. Other encoding dials retain their
existing behavior. A producer that changes this mode must start a fresh capture rather than label a mixed log canonical.

## Evidence requirements — 1.3.0

`RequirementResult` and `readRequirementResults(unknown)` on the root door carry
one producer-issued requirement result per finding/window, the claims it
`affects`, explicit unresolved `RequirementReason` codes, check/evidence/attempt
references and available action references. Domain details are namespaced IDs;
raw subjects, payloads, credentials and executable actions do not enter this
contract. The bounded reader rejects malformed or oversized batches atomically
and returns detached frozen records. It works through the root ESM and CommonJS
doors without loading the optional cause reader.

`RequirementReason` is the twelve-code domain-evidence subset of the single
`GapCode` registry. Result and check reasons refuse trace-walk codes such as
`cycle` and `node-limit`; generic cause gaps and typed admission errors retain
their broader vocabulary.

Structural admission never authenticates a producer or establishes that a
`satisfied` assertion is true. The host verifies current query, run, caller scope,
artifact provenance and domain validity before rendering each claim. An unresolved
requirement blocks only its affected conclusions; independently supported facts
can remain. Valid-time and learned-time references are separate, and missing
validity is unknown. Action references resolve through a host-owned closed
registry, with permissions checked again at execution. See the [contract and
limits](src/lib/evidence/README.md) and [reference-only example](examples/post-execution/time-travel/08-evidence-requirements.ts).

## A record that survives the run

A log can also hand every entry to a sink **as it lands**, so a run that is killed still leaves its record behind. The sink sees four entries — `opened` (the base), `commit` (each bundle, after it is frozen), `note` (anything the writer wants kept beside the log, as it happens) and `closed` (how the log ended) — and `memorySink` is the reference adapter. Write your own for a file, a bucket or a table by implementing those four methods.

```ts
import { readStoredRecord, timeTravel } from 'foottrace';
import { EventLog, RecordFrame, SharedMemory, memorySink } from 'foottrace/write';

const sink = memorySink();
const state = new SharedMemory(undefined, { count: 0 });
const log = new EventLog(state.getState(), { sink, address: { logRunId: 'run-1', drillPath: [] } });
const frame = new RecordFrame(state, log);
frame.write(frame.at([], 'count'), 1, 'set');
frame.commit(() => ({ stage: 'Increment', stageId: 'increment', runtimeStageId: 'increment#0' }));
log.note('attempt', { attempt: 1, outcome: 'timeout' });
// … the process dies here: no log.close('ok') …

const run = readStoredRecord(sink.entries).root('run-1')!;
run.complete; // false — the log never closed
run.notes; // [{ kind: 'attempt', at, data: { attempt: 1, outcome: 'timeout' } }]
timeTravel(run.source()).last(); // the cursor over what landed
```

A failing sink never stops the writer: a throw or a rejected promise is counted (`log.sinkFailures`) and reported to `sink.onFailure`. The reader treats what storage gives back as untrusted (`Iterable<unknown>`) and checks each entry: one it does not read into a log is listed in `unread` by name, and a commit sits at its own index, so a commit the store lost is a gap the fold reports by index — never a shifted log. `complete` means the writer closed the log and the reader read it all. Its work is bounded by four documented limits (`StoredRecordLimits`, raised per call). A sink adds nothing to the log's bytes; `meta` and a note's data are opaque, stored and handed back, never read. See [time travel](src/lib/time-travel/README.md#6-a-stored-record-reads-back--even-a-run-that-never-ended-110) and the [record contract](docs/guides/record-contract.md#a-stored-record).

A log that declares what it collects also keeps why a stage ran: which execution led to which, what a decider weighed, why a stage stopped early. `readRunEvidence` reads that back from the file alone, and every answer says `collected`, `partial` or `not-collected`, so a file with no evidence never reads as nothing having happened. See [run-evidence](src/lib/run-evidence/README.md) and the [runnable example](examples/post-execution/time-travel/09-run-evidence.ts).

## Bounded host observations beside a native run

Optional gateway, service or queue observations can use the same storage sink on an independent log. The authorized host supplies the expected native subject; imported labels are never authentication.

```ts
import { readObservationRecord, readStoredRecord } from 'foottrace';
import { createObservationRecord, memorySink } from 'foottrace/write';

const sink = memorySink();
const address = { logRunId: 'observations-1', drillPath: [] };
const subject = {
  nativeAddress: { logRunId: 'run-1', drillPath: [] },
  runId: 'run-1', runtimeStageId: 'request#0',
  attemptId: 'request#0@1', operationRef: 'operation-1',
}; // Obtain this tuple from authorized host/native execution state.
const observations = createObservationRecord({ sink, address, subject });
observations.note({ event: 'gateway.response', facts: { status: 504 } });
observations.close(); // Seals this observation cut, not a successful business operation.
const saved = JSON.parse(JSON.stringify(sink.entries));
const evidence = readObservationRecord(readStoredRecord(saved), { address, subject });
evidence.status; // 'collected': the declared observation cut was read completely.
evidence.authenticity; // Always 'unverified'; no root cause follows from HTTP 504.
```

The host serves/redacts the facts first and owns flushing/durability. `noted` means dispatch acceptance only. The bounded reader detects missing tails and omissions, preserves unknown evidence and does not join clocks or create cause edges. See the [observation contract, fixed limits and recovery guidance](src/lib/observations/README.md). Existing native records and package entry points are unchanged.

## Attempt IDs

An attempt under a stage execution has its own ID: `charge#4@2` is attempt 2 of `charge#4`, and `charge#4@2.1@3` is attempt 3 of the first call that stage attempt made. Counts start at 1.

```ts
import { buildAttemptId, parseAttemptId } from 'foottrace';

buildAttemptId('charge#4', 2, { ordinal: 1, attempt: 3 }); // 'charge#4@2.1@3'
parseAttemptId('charge#4@2'); // { runtimeStageId: 'charge#4', attempt: 2 }
parseAttemptId('charge#4'); // undefined — a stage execution, not an attempt
```

The parser reads from the right, so a stage ID may contain `@` or `.` and no character is newly reserved. See [ids/](src/lib/ids/README.md#attempt-ids-110).

### Delivered call-answer ceilings

`TraceEntry.readAttempts?: readonly string[]` keeps canonical call-attempt IDs separate from the state paths in `readKeys`. Under the existing `writeProvenance: 'reads-prefix'` dial, a producer calls `RecordFrame.noteReadAttempt(id)` when its facade delivers the answer to the live owning stage attempt. Each write snapshots a window of the 32 most-recent distinct IDs, oldest retained to newest. A retained duplicate refreshes recency; an evicted ID can reenter. `readAttemptsOmitted?: number` counts cumulative window evictions since `discard()`, including repeat evictions, and saturates at `Number.MAX_SAFE_INTEGER` (at least that many). The window and count travel together through full/delta records; they are never unioned to resurrect an evicted witness. `readKeys` keeps its existing monotonic state-read law. Empty/off/zero writer fields are absent; `discard()` clears both source fields and keeps attempt notes. A later stage starts its own window and follows ordinary state reads instead.

Legacy rows without the counter mean **no cap recorded**, not complete external ancestry. An own encoded numeric zero is accepted and projected away without changing raw saved bytes. A positive safe-integer counter requires 1..32 canonical retained IDs; malformed, inherited and accessor counters are invalid. Whole IDs are kept: the codec has no absolute string-byte bound, so this limits membership, not arbitrary identity bytes or total trace size.

The producer owns delivery and scope attribution: transport settlement alone does not establish delivery. A delivered but unused answer may over-approximate; this is **may have used**, never proof of semantic use, successful work, receiver commitment or a write count. IDs are qualified by their actual log address; format admission is not authentication.

The [offline host-adapter example](examples/call-answer-adapter.ts) reopens stored observations and uses existing `CauseGraph` ports. It is a local synthetic producer fixture with no provider calls. Missing producer evidence stays unknown. The native record graph and value-free PROV projection disclose unprojected call ancestry rather than inventing external nodes. Stored notes remain opaque, and `memorySink` supplies no durability guarantee.

`causalChain` and `sliceForKey` remain **state-key-only** views: they do not project `readAttempts` into parents. An empty `parents` array therefore does **not** rule out external dependencies. Inspect the saved writer's `trace[].readAttempts` and use a host `CauseGraph` adapter for call context; the example retains `conservative` and `not-collected` gaps. A positive omission count also produces `truncated`; even a host projecting every retained ID cannot call the ancestry complete. Calling `callAnswerAdapterExample(34)` demonstrates why a matching stored note cannot restore an evicted per-write witness.

## Walk back from saved control edges

A control recorder saves which decision let which step run as plain data: a plain object from a step's `runtimeStageId` to `{ deciderId, label? }`. `causalChain` and `sliceForKey` take `controlDeps` as a function, so a reader that only has the saved object makes the function with `controlDepsFromMap(map)`, the control-edge twin of `keysReadFromMap`:

```ts
import { causalChain, controlDepsFromMap, keysReadFromMap } from 'foottrace';

const saved = JSON.parse(text); // { 'high#2': { deciderId: 'route#1', label: 'score over 50' } }
const reads = keysReadFromMap({ 'route#1': ['score'] });
const root = causalChain(commitLog, 'high#2', reads.lookup, { controlDeps: controlDepsFromMap(saved) });
// high (high#2) [wrote: result]
//   route (route#1) ← [control: score over 50]
//     seed (seed#0) ← via score [wrote: score]
```

The map is data from a file someone else may have written. The lookup reads own data properties only (`__proto__`, `constructor` or `toString` as a step id give `undefined`; a getter never runs), returns an edge only when `deciderId` is a string and `label` is absent or a string, and gives `undefined` for anything else; it never throws at lookup time. Like `keysReadFromMap` it reads the object you gave it live, not a copy. `controlDepsFromMap` throws a `TypeError` for an argument that is not a plain object. It does not look at the log: a `deciderId` the log does not hold gives no edge, and one that ran after the step is linked as the map says. There is one way in: a `controlDeps` that is not a function is refused at the `causalChain` or `sliceForKey` call with a `TypeError` that names the helper. Runnable: [`examples/post-execution/slice/01-saved-control-map.ts`](examples/post-execution/slice/01-saved-control-map.ts), run and checked against its printed output by `test/examples/run-examples.test.ts`.

## Paths are not interchangeable

- `idPathSegments` (root entry) splits runtime IDs on `/` and drops empty segments. `isExecutionKey` detects `#`; it is not a complete validator.
- `pathSegments` and `normaliseStateKey` (`/paths`) decode/encode record paths with the existing unit-separator codec. Empty segments and literal dots are preserved.
- `nativeGet` and `nativeHas` accept dot-selector strings or literal segment arrays. Use arrays for literal dotted keys.
- `nativeHas` recognizes own properties, including an own `undefined` and dangerous-name data keys. `nativeGet` refuses dangerous segments and returns its default for `undefined`.
- `setNestedValue` and `updateNestedValue` refuse `__proto__`, `constructor`, or `prototype` anywhere in the target address before making any write. Refusal is a silent no-op, as in 9.48.1. Payload keys are data and are not filtered. Updates retain the existing shallow object merge and duplicate-preserving array concatenation; empty arrays replace. These helpers are not the record replay merge law.

## Ownership and equality

`freezeRecord` (`/write`) operates on **writer-owned** data in place and registers mutable built-in values for safe serving. It can replace a sliced buffer view. Do not pass an object whose ownership belongs to a caller. `serveRecord` (root entry) uses that registration to serve protected copies; it does not secure an arbitrary unregistered object. The entries share one freezing module within each module format.

`deepFreeze` (`/write`) is ordinary object freezing, not full immutability of Date/Map internals, and it does not descend through an already frozen object. Do not substitute it for `freezeRecord`.

`deepEqual` is the record's equality rule, not general-purpose deep equality: absent and own-undefined properties can compare equal, signed zero compares equal, array expando properties are ignored, and the order of a `Map` and of a `Set` counts, while the order of an object's keys does not. An object used as a `Map` key is equal only to itself. The `'copies'` option, for two copies of one recorded value, treats opaque values of the same kind as equivalent and compares such keys by content. Preserve these distinctions when using it for change detection.

## Compatibility and development

Node.js 22 or newer; develop with Node.js 24 and npm 11. Both CommonJS and ESM are provided. Browser-capable source uses no Node runtime APIs. Use one module format consistently in an application; CJS and ESM have separate module instances. For a documented refusal such as `RequirementValidationError`, inspect the known operation's fixed `code` (and fixed `message` when distinguishing error kinds), rather than using `instanceof` across module formats.

```sh
npm ci
npm run check
```

No engine is installed in this package's test environment. Engine integration and the original flowchart byte fixtures are checked separately in FootPrint. Runtime dependencies remain empty. The original file history was retained with `git filter-repo`; see [extraction evidence](docs/extraction.md).

Record bytes are part of the versioning promise: refactors never re-pin; a named law fix requires a documented minor release; any other byte change requires a major. See the [fixture policy](test/fixtures/README.md).

MIT license. Contact: sanjay@footprintjs.dev.


## Cause and impact — 1.2.0

`foottrace/cause` answers bounded, read-only cause and impact queries from recorded data and control dependencies. It never reruns business code or calls a model. Findings carry evidence references, alternatives and gaps; incomplete backward evidence withholds a definite root. Confidence describes evidence coverage, not proof of a provider's internal failure.

Enable `writeProvenance: 'reads-prefix'` in the producer for precise per-write queries. Stage-level capture remains conservative, and a reader cannot restore missing provenance in old records.

The `/cause` door provides typed ESM and CommonJS exports. Use `import { explain } from 'foottrace/cause'` in ESM or `const { explain } = require('foottrace/cause')` in CommonJS. Native `import('foottrace/cause')` remains available for lazy loading.

For a public Boolean decision, [check which rule selected the branch](src/lib/cause/recordScopesFromSnapshot/decision/README.md) with an authorized policy. A rule position and known rule order together reveal the Boolean. Conflicting rule labels or native invocation counts leave the selection unknown. The optional receipt omits labels. Keep ordinary scope data private because it can include labels and values.

For recordings with capture-time chart binding and native decision evidence, [inspect possible writers on skipped paths](src/lib/cause/skippedWriters/README.md).

```ts
import type { Attention } from 'foottrace';
import { attentionList, explain, type CauseGraph } from 'foottrace/cause';

// The host owns authentication, storage, graph identities and attention rules.
// Each method receives a cancellation signal and may load only the requested node.
declare const graph: CauseGraph;
declare const selectedNodeId: string;
const marked = await attentionList(graph, {
  nodeIds: [selectedNodeId], maxNodes: 50, maxCalls: 100, timeoutMs: 500,
});
const finding = await explain(graph, selectedNodeId, {
  maxNodes: 50, maxDepth: 10, maxEdges: 100, maxCalls: 200, timeoutMs: 500,
});
// Display finding.attention, rootCause or alternatives, path, impact and gaps.
// An LLM can phrase these validated findings without inventing a cause.
```

Follow the [cause and impact manual](https://github.com/footprintjs/foottrace/blob/main/docs/cause.md) to record per-write provenance, adapt an authorized stored record, run bounded queries and interpret roots, alternatives and gaps. A complete synthetic [record example](https://github.com/footprintjs/foottrace/blob/main/examples/cause-record.ts) demonstrates both in-memory and stored adapters.


## Optional native root-read sources

`foottrace/write` provides an opt-in, value-free source descriptor for the same native scalar root read. Existing reads and record bytes stay unchanged. Authorized hosts can also supply the optional root source-evidence seam to cause and PROV readers. Exact reads establish source-to-execution usage; per-write and semantic derivation remain separate. See the [setup, bounds and limitations](https://github.com/footprintjs/foottrace/blob/main/docs/read-sources.md).

## Repeated record values — Foottrace 2.0

These entry points belong to the 2.0 release line, including its release candidates. Stable 1.x packages do not provide them.

Optional `foottrace/values` stores explicitly served JSON values once by content id, with bounded work and named omissions/refusals. `foottrace/canonical-json` is the strict bounded canonicalizer, separate from replay and PROV. Existing record formats remain unchanged. See [record values](docs/record-values.md) and its runnable sink-note example.
