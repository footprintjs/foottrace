---
type: changed
bump: major
---

- Migration: When calling `findUnchangedWrites` on a saved record, pass `{source: 'saved'}` and keep the starting state and commit values with the log. An unreadable commit or an impossible list edit before the requested point can leave a `commit-gap`. A contradictory clear anywhere in the log invalidates the evidence. Live lookups keep their existing behavior.
