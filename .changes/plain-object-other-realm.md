---
type: fixed
bump: patch
---

- An object from another realm counts as a plain object. Under Jest, and in any `vm` context, `structuredClone` belongs to the outer realm, so committed objects were taken for values this library cannot read. An object written again with equal content left an extra row in the commit log, so a reader could name a stage that changed nothing as the last writer. The development check for in-place edits could report a change that did not happen, and could miss one that did.
- `keysReadFromMap` reads a `Map` from another realm. It used to answer that no step read anything.
