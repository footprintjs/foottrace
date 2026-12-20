---
type: added
bump: minor
---

- Record a stage’s final equal assignments with `captureEvaluations` and read prefixes. `recordEvaluations(scope)` in `foottrace/cause` distinguishes the last recorded calculation from the state writer and can identify the calculation preceding a winning read. Missing or conflicting evidence stays unknown. Replay still uses only net changes.
