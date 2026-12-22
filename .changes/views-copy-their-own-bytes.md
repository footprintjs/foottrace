---
type: fixed
bump: patch
---

- A copy of a typed array or a `DataView` holds only the bytes the view shows. A view of four bytes over a buffer of a megabyte (what `subarray` or a pooled Node `Buffer` gives) used to carry the whole buffer into the record. Two views of one buffer inside one value still share one copy of it, and a view over a shared or resizable buffer is copied with its whole buffer, as before.
