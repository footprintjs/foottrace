---
type: changed
bump: major
---

- Migration: Check `log-gap` on value and writer explanations. Replay skips a whole commit if a required `set` value is absent. Use explicit `delete` for saved removals. See `docs/cause.md`.
- Migration: Check `arrayProvenance` for `redacted` before reading a list's origins. A hidden list has no visible length or elements. `elementProvenance` returns `undefined` until a visible element exists again.
