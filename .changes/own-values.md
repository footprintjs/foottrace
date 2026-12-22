---
type: added
bump: minor
---

- `RecordFrame.own(key, inside?)` hands a step its own copy of a value to edit in place, and `RecordFrame.editedKeys()` names the keys it changed that way. The caller stages each one with `write(at([], key), own(key), 'set')` before the commit. An edit that is not staged is not recorded, as before.
- `RecordEncoding.borrowedReads: true` tells the frame that the caller never edits what a read returned, so a read after a write makes no private copy. The default is unchanged.
- The private copy of plain data is made without `structuredClone`, with the same result.
