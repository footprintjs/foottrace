---
type: changed
bump: major
---

- Saved write queries accept `{ source: 'saved' }` as the fourth argument to `findUnchangedWrites`. They respect matching restrictions and cannot certify tracking from a file. Read sources can report `redacted` alongside a writer.
- Migration: Replay and value lookups enforce each commit's declared masks. When a path crosses an array or scalar, check for `'REDACTED'` before accessing the container. Invalid path lists leave a gap. Parent attribution uses the visible child after masking. See the saved record section in `docs/cause.md`.
