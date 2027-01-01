---
type: changed
bump: major
---

- Migration: Keep `cleared: true` on retained set rows when saving a deliberately cleared value. Readers can then restore that field or list position and replay sibling writes. Missing unmarked values remain gaps. A true deletion stays absent under later masks. A live lookup on a string can still read a character. Saved lookups use JSON fields only.
