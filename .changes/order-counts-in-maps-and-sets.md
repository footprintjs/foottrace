---
type: fixed
bump: minor
---

- The ORDER of a `Map` and of a `Set` is part of its value, as it is for code that goes through one. Setting a key to the same entries in another order (`$setValue('queue', new Set([...queue].reverse()))`, or a delete and an add in place) was taken for no change: no row in the log, and the committed state kept the old order. It is a change now, for the writer, `RecordFrame.editedKeys`, element provenance and `deepEqual` itself, which they all ask: `deepEqual(new Set([1, 2]), new Set([2, 1]))` is `false`. The order of an OBJECT's keys still does not count, as in JSON.
- `deepEqual(a, b, 'copies')` compares an object used as the key of a `Map` by content: two copies of one value never share it, so every such `Map` was taken for changed.
- **Record bytes:** a run that only reorders a `Map` or a `Set` gets the row it was missing. A step that merges into a value, or writes inside one, that holds a `Map` with objects as keys keeps the `merge` row it wrote; it was taken for damaged and recorded as a `set` of the whole value. The state is the same.
