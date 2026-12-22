---
type: fixed
bump: patch
---

- A `Date`, `Map`, `Set`, byte array, `RegExp` or `Error` inside a merged object is kept. It replaces what was there, as a number does. Before, the merge took its fields one by one, and a `Date` or a `Map` has none, so `{ at: new Date() }` merged into an object was stored as `at: {}`, in the state and in the record. JSON data merges as before.
