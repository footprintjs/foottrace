---
type: added
bump: minor
---

- `RecordFrame.own(key, inside?)` hands a step its own copy of a value to edit in place, and `RecordFrame.editedKeys()` names the keys it changed that way. The caller stages each one with `write(at([], key), own(key), 'set')` before the commit. An edit that is not staged is not recorded, as before.
- `RecordEncoding.borrowedReads: true` tells the frame that the caller never edits what a read returned, so a read after a write makes no private copy. Without it, reads are unchanged. Some results can differ when it is on; `RecordFrame/README.md` lists them.
- The private copy of plain data is made without `structuredClone`, with the same result. Most plain data takes less time. An object with thousands of fields, and a value with a `Date` or a `Map` in it, take somewhat more.
- Fixed: a value read after the step's first write was still shared with committed state in a field named `constructor`, `prototype` or `__proto__`.
