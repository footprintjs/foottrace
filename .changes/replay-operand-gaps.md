---
type: changed
bump: major
---

- Migration: Handle `missing: 'log-gap'` for slices, timelines and list origins. A readable list can still have a gap warning. Store append tails in `overwrite`, merge values in `updates` and use consecutive list indices. See `docs/cause.md`.
