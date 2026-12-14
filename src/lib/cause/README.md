# cause/ — explain recorded dependencies

This library admits recorded inputs, builds a bounded dependency graph and answers cause queries with explicit gaps. Its public facade is `src/cause.ts`; the record contract is documented in `docs/cause.md`.

It reads the memory and read-source record contracts. Canonical execution admission belongs to `../ids/nativeExecution.ts`, so cause does not depend on the PROV exporter. PROV can adapt these admitted causes into its own output vocabulary.

Existing cause behavior tests remain in `test/cause/`; new utility subjects keep their own tests beside their implementation.

`recordGapEvidence.ts` composes native gap references within the same sixteen-reference and thirty-two-gap admission bounds. It keeps every fitting witness in ordered chunks and reports `truncated` when the bounded output cannot retain more. Boundary edges share its bounded reference rule.

[commits/](commits/README.md) loads value-free commit and field evidence for the backward walk.
An indexed host supplies addressed pages. A finished array supplies a bounded header directory.
Both readers use the normal node IDs and expose incomplete coverage.

[commitIndex/](commitIndex/README.md) persists those pages and verifies a single recording revision on an injected SQLite connection.
