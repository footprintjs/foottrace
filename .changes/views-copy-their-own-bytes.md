---
type: fixed
bump: patch
---

- The step's own copy (`RecordFrame.own`, and a read after the step's first write) of a value with a typed array or a `DataView` in it holds only the bytes the view shows. It held the whole buffer below the view, so a step that took 500 rows, each with a vector cut from one buffer of 2 MB, made 500 copies of the 2 MB. Still copied with the whole buffer: two views of one buffer inside one value (they go on sharing it), a view of a shared or resizable buffer, and a value that also holds a class instance, an error, a regular expression or a bare buffer. A plain `write` of a view is unchanged, and the log held only the visible bytes before too.
- That copy is also made faster for a value that holds a `Date`, a `Map` or a `Set`.
