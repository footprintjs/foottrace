---
type: changed
bump: major
---

- Migration: Use object fields for named data and canonical decimal indices for lists. Supply a list as the tail of an append. A rejected write now skips its whole commit in replay. See `docs/cause.md` for the parent merge rule and masked tails.
