---
type: changed
bump: major
---

- Migration: Pass `{ initialState }` as the fourth argument to `findLastWriter` or `findLastWriterWithBasis` when replaying a record with starting values. Existing calls still use the log alone. In saved write payloads, use a real object field for named values like `length`. A list supplies only indexed items. A missing operand skips the whole step.
