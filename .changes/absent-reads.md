---
type: added
bump: minor
---

- The walk back says when a step's last read of a key got no value. `causalChain`, `sliceForKey` and `sliceToJSON` carry `absentReads` with the key names, and the text reads `last read found nothing: taxRate (written at runs › tax › taxRate by tax#2)`. A longer path is named when it held a value under the same name, because a fork branch writes under its own namespace. The names come from the execution tree, so use `keysReadFromExecutionTree`; any other reads source says nothing. A key is left out when the record shows the step may have had its value first: it held one as the step began, or the step wrote it and left it without one. `preRunReads` is unchanged.
