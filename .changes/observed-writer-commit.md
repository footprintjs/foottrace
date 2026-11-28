---
type: added
bump: minor
---

- Add `RecordFrame.observeCommit()` on `foottrace/write` to tell whether one opt-in native commit installed a live generation with admitted writes, including when a later native operation throws. The one-use handle returns a value-free in-memory outcome and leaves ordinary writer and recording behavior unchanged.
