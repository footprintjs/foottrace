---
type: fixed
bump: minor
---

- The ORDER of a `Map` and of a `Set` is part of its value, as it is for code that goes through one. Setting a key to the same entries in another order (`$setValue('queue', new Set([...queue].reverse()))`, or a delete and an add in place) was taken for no change: no row in the log, and the committed state kept the old order. It is a change now, for the writer, `RecordFrame.editedKeys` and element provenance alike. **Record bytes:** a run that only reorders a `Map` or a `Set` gets the row it was missing. The order of an OBJECT's keys still does not count, as in JSON.
