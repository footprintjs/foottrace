---
type: added
bump: minor
---

- The walk back says when a step read a key and got no value. `causalChain`, `sliceForKey` and `sliceToJSON` carry `absentReads` with the key names, and the text reads `read and found nothing: taxRate (written at runs › tax › taxRate by tax#2)`. The same name written on a longer path is named because a fork branch writes under its own namespace. The names come from the execution tree, so use `keysReadFromExecutionTree`; any other reads source says nothing. `preRunReads` is unchanged. The new honesty code `absent-read` needs a case in an exhaustive map of `HonestyCode`.
