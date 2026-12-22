---
type: fixed
bump: minor
---

- A `Date`, `Map`, `Set`, byte array, `RegExp` or `Error` inside a merged object is kept. It replaces what was there, as a number does. Before, the merge took its fields one by one, and a `Date` or a `Map` has none, so `{ at: new Date() }` merged into an object was stored as `at: {}`, in the state and in the record. JSON data merges as before.
- Two things follow. A merged value that cannot be copied (a `Promise`, a `URL`, an object that holds a function) now fails the commit, as it does with `set`; before, it was stored as `{}`. A merged `Error` keeps its message, stack and cause and, as with `set`, loses fields of its own such as `code`.
- A reader older than this version still reads such a merged value as `{}`. Upgrade the readers of a record together with its writer.
- A write below a value that the same step merged (`merge list = [item]`, then a write at `list.0.n`) no longer edits the caller's own object.
