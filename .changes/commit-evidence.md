---
type: added
bump: minor
---

- Read selected commit and field dependencies in `foottrace/cause` using `createStoredCommitRecordGraph` for an authorized indexed store or `createCommitRecordGraph` for a finished snapshot. An opt-in `partialCommitReads` fallback preserves bounded backward edges on oversized incomplete snapshots. Partial evidence never confirms a root or complete impact.
