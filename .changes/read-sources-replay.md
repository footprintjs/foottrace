---
type: fixed
bump: patch
---

- `findReadSources` now excludes commits that replay skips and clears earlier attribution across a gap. When comparing parent edits, it uses the supplied initial state to tell whether a nested value changed.
